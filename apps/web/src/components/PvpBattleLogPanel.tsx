import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { PvpData, PvpPokemon } from '@mydexpogo/shared';
import { useMe } from '../lib/auth.js';
import type { DatasetIndex } from '../lib/dataset.js';
import { errorMessage } from '../lib/errors.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { useDeletePvpLog, useLogPvpBattle, usePvpLogs } from '../lib/myPvp.js';
import { useCommunityMeta, type League } from '../lib/pvpoke.js';
import { picture } from '../pages/PvpPage.js';
import { PickSheet, type PickedPokemon } from './PvpPickSheet.js';
import { matchPvpPokemonBySlug } from './PvpSlotEditorSheet.js';
import { Sprite } from './Sprite.js';
import { useToast } from './toast.js';
import { Button, Chip, Spinner } from './ui.js';

interface DraftMon {
  key: string;
  shadow: boolean;
  slug: string;
}

function keyToSlug(p: PvpPokemon, shadow: boolean): string {
  const base = p.name.en
    .toLowerCase()
    .replace(/\(([^)]+)\)/g, ' $1')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return shadow ? `${base}_shadow` : base;
}

/**
 * Personal Battle Log (mini GO Battle Log) + live anonymized "🔥 Méta MyDex" leaderboard
 * built from every GBL / 3v3 / Show-6 match logged by MyDexPoGo players.
 */
export function PvpBattleLogPanel({
  league,
  pvp,
  byKey,
  idx,
}: {
  league: League;
  pvp: PvpData;
  byKey: Map<string, PvpPokemon>;
  idx: DatasetIndex;
}) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const me = useMe();
  const logsQ = usePvpLogs();
  const logMut = useLogPvpBattle();
  const delMut = useDeletePvpLog();
  const commQ = useCommunityMeta(league);

  const [format, setFormat] = useState<'gbl' | 's6p3' | '3v3'>('gbl');
  const [teamA, setTeamA] = useState<(DraftMon | null)[]>([null, null, null]);
  const [teamB, setTeamB] = useState<(DraftMon | null)[]>([null, null, null]);
  const [winner, setWinner] = useState<0 | 1 | null>(0);
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState<{ side: 0 | 1; slot: number } | null>(null);

  const myLogs = useMemo(() => (logsQ.data ?? []).filter((l) => l.league === league), [logsQ.data, league]);
  const summary = useMemo(() => {
    const wins = myLogs.filter((l) => l.winner === 0).length;
    const losses = myLogs.filter((l) => l.winner === 1).length;
    const draws = myLogs.length - wins - losses;
    const wr = myLogs.length ? Math.round(((wins + draws * 0.5) / myLogs.length) * 1000) / 10 : 0;
    const byLead = new Map<string, { games: number; wins: number }>();
    for (const l of myLogs) {
      const lead = l.teamA[0];
      if (!lead) continue;
      const cur = byLead.get(lead) ?? { games: 0, wins: 0 };
      cur.games++;
      if (l.winner === 0) cur.wins++;
      byLead.set(lead, cur);
    }
    const topLeads = [...byLead.entries()]
      .map(([slug, s]) => ({ slug, ...s, wr: Math.round((s.wins / s.games) * 100) }))
      .sort((a, b) => b.games - a.games || b.wr - a.wr)
      .slice(0, 4);
    return { wins, losses, draws, wr, topLeads };
  }, [myLogs]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const aSlugs = teamA.flatMap((m) => (m ? [m.slug] : []));
    const bSlugs = teamB.flatMap((m) => (m ? [m.slug] : []));
    if (!aSlugs.length || !bSlugs.length) return;
    try {
      await logMut.mutateAsync({
        league,
        format,
        teamA: aSlugs,
        teamB: bSlugs,
        winner,
        source: 'manual',
        note: note.trim() || null,
      });
      toast(t.battle_log_saved);
      setTeamB([null, null, null]);
      setNote('');
    } catch (err) {
      toast(errorMessage(t, err));
    }
  };

  const renderSlugChip = (slug: string, size = 24) => {
    const p = matchPvpPokemonBySlug(pvp, slug);
    const v = p ? picture(idx, p) : undefined;
    const isSh = slug.endsWith('_shadow');
    const lbl = p ? localized(p.name, lang).replace(/ \(.*\)$/, '') : slug.replace(/_/g, ' ');
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold">
        {v && <Sprite idx={idx} variant={v} size={size} />}
        <span className="max-w-[78px] truncate">{lbl}</span>
        {isSh && <span className="text-[9px]">🔥</span>}
      </span>
    );
  };

  return (
    <div className="mt-3 space-y-3">
      {/* Community "🔥 Méta MyDex" adaptive leaderboard */}
      <section className="card p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold sm:text-base">🔥 {t.pvp_mydex_meta_title}</h2>
            <p className="text-xs text-ink-3">{t.pvp_mydex_meta_hint(commQ.data?.totalGames ?? 0)}</p>
          </div>
          {commQ.data && commQ.data.totalGames > 0 && (
            <span className="tnum rounded-full bg-go-soft px-2.5 py-0.5 text-xs font-bold text-go-ink">
              {commQ.data.totalGames} {lang === 'fr' ? 'matchs (90j)' : 'matches (90d)'}
            </span>
          )}
        </div>

        {commQ.isPending ? (
          <Spinner />
        ) : !commQ.data || commQ.data.species.length === 0 ? (
          <p className="mt-3 rounded-xl bg-paper-2/60 p-3 text-center text-xs text-ink-3">{t.pvp_mydex_meta_empty}</p>
        ) : (
          <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {commQ.data.species.slice(0, 18).map((s, i) => {
              const p = matchPvpPokemonBySlug(pvp, s.speciesId);
              const v = p ? picture(idx, p) : undefined;
              const isSh = s.speciesId.endsWith('_shadow');
              const name = p ? localized(p.name, lang).replace(/ \(.*\)$/, '') : s.speciesId;
              const inner = (
                <div className="flex items-center gap-2 rounded-xl border border-line/70 bg-paper-2/40 p-2">
                  <span className="tnum w-6 shrink-0 text-center text-xs font-black text-ink-3">#{i + 1}</span>
                  {v && <Sprite idx={idx} variant={v} size={36} />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold">
                      {name}
                      {isSh ? ' 🔥' : ''}
                    </div>
                    <div className="tnum text-[10px] text-ink-3">
                      {s.wins}–{s.losses}
                      {s.draws ? `–${s.draws}` : ''} · {s.usagePct} % {lang === 'fr' ? 'usage' : 'use'}
                    </div>
                  </div>
                  <div className="tnum text-right">
                    <span className={`block rounded-md px-1.5 py-0.5 text-xs font-extrabold ${s.smoothedWinPct >= 52 ? 'bg-go-soft text-go-ink' : s.smoothedWinPct <= 48 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-2'}`}>
                      {s.smoothedWinPct} %
                    </span>
                    <span className="text-[9px] text-ink-3">{lang === 'fr' ? 'lissé' : 'adj.'}</span>
                  </div>
                </div>
              );
              return (
                <li key={s.speciesId}>
                  {p ? <Link to={`/pvp/${encodeURIComponent(p.key)}`}>{inner}</Link> : inner}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Personal quick match logger */}
      {!me.data ? (
        <section className="card p-4 text-center text-xs text-ink-2">
          <p>{t.battle_log_signin}</p>
        </section>
      ) : (
        <>
          <form onSubmit={submit} className="card space-y-3 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-sm font-extrabold">📓 {t.battle_log_add}</h3>
              {(['gbl', 's6p3', '3v3'] as const).map((fmt) => (
                <Chip key={fmt} active={format === fmt} onClick={() => setFormat(fmt)} className="min-h-7 px-2 text-[11px] uppercase">
                  {fmt === 's6p3' ? 'Show 6' : fmt}
                </Chip>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {([
                [0, teamA, t.battle_team_a],
                [1, teamB, t.battle_team_b],
              ] as const).map(([side, arr, label]) => (
                <div key={side} className="rounded-xl bg-paper-2/50 p-2">
                  <p className="mb-1.5 text-[11px] font-bold text-ink-2">{label}</p>
                  <div className="grid grid-cols-3 gap-1">
                    {arr.map((m, i) => {
                      const fp = m ? byKey.get(m.key) : undefined;
                      const v = fp ? picture(idx, fp) : undefined;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setPicking({ side, slot: i })}
                          className="flex flex-col items-center rounded-lg border border-line bg-card p-1 hover:bg-paper-2"
                        >
                          <span className="text-[8px] font-bold text-ink-3">{i === 0 ? 'LEAD' : `#${i + 1}`}</span>
                          {v ? <Sprite idx={idx} variant={v} size={34} /> : <span className="flex h-[34px] items-center text-lg text-ink-3">+</span>}
                          <span className="w-full truncate text-center text-[10px] font-semibold">
                            {fp ? localized(fp.name, lang).replace(/ \(.*\)$/, '') : '—'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1">
                {([
                  [0, t.battle_victory, 'bg-go text-white'],
                  [1, t.battle_defeat, 'bg-berry text-white'],
                  [null, t.battle_draw, 'bg-ink text-card'],
                ] as const).map(([val, lbl, cls]) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setWinner(val)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${winner === val ? cls : 'border border-line bg-card text-ink-2'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={160}
                placeholder={t.battle_log_note}
                className="min-h-9 min-w-[140px] flex-1 rounded-xl border border-field bg-card px-3 text-xs placeholder:text-ink-3"
              />
              <Button
                tone="primary"
                type="submit"
                disabled={logMut.isPending || !teamA.some(Boolean) || !teamB.some(Boolean)}
              >
                {t.save}
              </Button>
            </div>
          </form>

          {/* Personal stats & log list */}
          {myLogs.length > 0 && (
            <section className="card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">
                  {t.battle_log_mine} ({myLogs.length})
                </h3>
                <span className="tnum text-xs font-extrabold">
                  <span className="text-go-ink">{summary.wins}V</span> – <span className="text-berry">{summary.losses}D</span>
                  {summary.draws > 0 ? ` – ${summary.draws}N` : ''} ({summary.wr} %)
                </span>
              </div>
              {summary.topLeads.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="self-center font-semibold text-ink-3">Leads :</span>
                  {summary.topLeads.map((ld) => (
                    <span key={ld.slug} className="tnum inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 font-semibold">
                      {matchPvpPokemonBySlug(pvp, ld.slug) ? localized(matchPvpPokemonBySlug(pvp, ld.slug)!.name, lang).replace(/ \(.*\)$/, '') : ld.slug} ·{' '}
                      <strong className={ld.wr >= 50 ? 'text-go-ink' : 'text-berry'}>{ld.wr}%</strong> ({ld.games})
                    </span>
                  ))}
                </div>
              )}
              <ul className="mt-2.5 max-h-80 space-y-1.5 overflow-y-auto text-xs">
                {myLogs.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-paper-2/45 px-2.5 py-1.5">
                    <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${l.winner === 0 ? 'bg-go-soft text-go-ink' : l.winner === 1 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-2'}`}>
                      {l.winner === 0 ? 'W' : l.winner === 1 ? 'L' : '='}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {l.teamA.map((s, i) => <span key={i}>{renderSlugChip(s, 18)}</span>)}
                      <span className="text-[10px] font-bold text-ink-3">vs</span>
                      {l.teamB.map((s, i) => <span key={i}>{renderSlugChip(s, 18)}</span>)}
                    </div>
                    {l.note && <span className="text-[11px] italic text-ink-3">« {l.note} »</span>}
                    <button
                      type="button"
                      onClick={() => void delMut.mutateAsync(l.id)}
                      className="ml-auto text-[11px] text-ink-3 hover:text-berry"
                      aria-label={t.delete}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <PickSheet
        open={picking !== null}
        league={league}
        onClose={() => setPicking(null)}
        onPick={() => {}}
        onPickDetail={(picked: PickedPokemon) => {
          if (!picking) return;
          const p = byKey.get(picked.key);
          if (!p) return;
          const next = [...(picking.side === 0 ? teamA : teamB)];
          next[picking.slot] = { key: p.key, shadow: !!picked.shadow, slug: keyToSlug(p, !!picked.shadow) };
          (picking.side === 0 ? setTeamA : setTeamB)(next);
          setPicking(null);
        }}
        onClear={
          picking && (picking.side === 0 ? teamA : teamB)[picking.slot]
            ? () => {
                const next = [...(picking.side === 0 ? teamA : teamB)];
                next[picking.slot] = null;
                (picking.side === 0 ? setTeamA : setTeamB)(next);
                setPicking(null);
              }
            : undefined
        }
      />
    </div>
  );
}
