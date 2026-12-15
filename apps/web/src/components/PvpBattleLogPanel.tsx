import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { PvpData, PvpPokemon } from '@mydexpogo/shared';
import { useMe } from '../lib/auth.js';
import type { DatasetIndex } from '../lib/dataset.js';
import { errorMessage } from '../lib/errors.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { teamToSlots, useDeletePvpLog, useLogPvpBattle, usePvpLogs, usePvpTeams } from '../lib/myPvp.js';
import type { League } from '../lib/pvpoke.js';
import { picture } from '../pages/PvpPage.js';
import { PickSheet, type PickedPokemon } from './PvpPickSheet.js';
import { matchPvpPokemonBySlug } from './PvpSlotEditorSheet.js';
import { ShadowBadge, ShadowIcon } from './PvpTypeIcon.js';
import { Sprite } from './Sprite.js';
import { useToast } from './toast.js';
import { Button, Chip, HoldButton } from './ui.js';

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

/** Personal Battle Log (a mini GO Battle Log): the real matches a player logs by hand, with their record per lead. */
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
  const savedTeamsQ = usePvpTeams();
  const logMut = useLogPvpBattle();
  const delMut = useDeletePvpLog();
  const myLeagueTeams = (savedTeamsQ.data ?? []).filter((x) => x.league === league && x.members.length <= 3);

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
    const v = p ? picture(idx, p, slug) : undefined;
    const isSh = slug.endsWith('_shadow');
    const lbl = p ? localized(p.name, lang).replace(/ \(.*\)$/, '') : slug.replace(/_/g, ' ');
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold">
        {v && <Sprite idx={idx} variant={v} size={size} />}
        <span className="max-w-[78px] truncate">{lbl}</span>
        {isSh && <ShadowBadge compact label={t.tag_shadow} size={12} />}
      </span>
    );
  };

  const winChar = lang === 'fr' ? 'V' : 'W';
  const lossChar = lang === 'fr' ? 'D' : 'L';
  const drawChar = lang === 'fr' ? 'N' : 'D';

  return (
    <div className="mt-3 space-y-3">
      {/* Personal quick match logger */}
      {!me.data ? (
        <section className="card space-y-2.5 p-5 text-center text-xs text-ink-2">
          <p>{t.battle_log_signin}</p>
          <Link
            to="/login"
            className="inline-flex min-h-9 items-center justify-center rounded-xl bg-go px-4 text-xs font-extrabold text-white shadow-xs hover:brightness-105"
          >
            {t.login}
          </Link>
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
                [0, teamA, setTeamA, t.battle_team_a],
                [1, teamB, setTeamB, t.battle_team_b],
              ] as const).map(([side, arr, setArr, label]) => (
                <div key={side} className="rounded-xl bg-paper-2/50 p-2">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                    <p className="text-[11px] font-bold text-ink-2">{label}</p>
                    {side === 0 && myLeagueTeams.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {myLeagueTeams.slice(0, 3).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              const loaded = teamToSlots(st);
                              setTeamA(
                                [0, 1, 2].map((idxSlot) => {
                                  const sl = loaded[idxSlot];
                                  const fp = sl ? byKey.get(sl.key) : undefined;
                                  const sh = !!sl?.shadow;
                                  return fp ? { key: fp.key, shadow: sh, slug: keyToSlug(fp, sh) } : null;
                                }),
                              );
                            }}
                            className="rounded-full bg-card px-2 py-0.5 text-[10px] font-bold text-sky ring-1 ring-line hover:bg-paper-2"
                          >
                            {st.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {arr.map((m, i) => {
                      const fp = m ? byKey.get(m.key) : undefined;
                      const v = fp ? picture(idx, fp) : undefined;
                      return (
                        <div key={i} className="flex flex-col items-center rounded-lg border border-line bg-card p-1">
                          <button
                            type="button"
                            onClick={() => setPicking({ side, slot: i })}
                            className="flex w-full flex-col items-center rounded hover:bg-paper-2"
                          >
                            <span className="text-[8px] font-bold text-ink-3">{i === 0 ? 'LEAD' : `#${i + 1}`}</span>
                            {v ? <Sprite idx={idx} variant={v} size={34} /> : <span className="flex h-[34px] items-center text-lg text-ink-3">+</span>}
                            <span className="w-full truncate text-center text-[10px] font-semibold">
                              {fp ? localized(fp.name, lang).replace(/ \(.*\)$/, '') : '—'}
                            </span>
                          </button>
                          {m && fp && (
                            <button
                              type="button"
                              aria-pressed={m.shadow}
                              onClick={() => {
                                const next = [...arr];
                                const nextSh = !m.shadow;
                                next[i] = { ...m, shadow: nextSh, slug: keyToSlug(fp, nextSh) };
                                setArr(next);
                              }}
                              className={`mt-1 inline-flex min-h-7 items-center gap-0.5 rounded-md px-1.5 text-[10px] font-bold transition ${m.shadow ? 'bg-shadow-ink/15 text-shadow-ink' : 'bg-paper-2 text-ink-3 hover:text-ink'}`}
                            >
                              {m.shadow && <ShadowIcon size={12} />}
                              {m.shadow ? t.tag_shadow : t.normal}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1" role="group" aria-label={t.battle_result}>
                {([
                  [0, t.battle_victory, 'bg-go text-white'],
                  [1, t.battle_defeat, 'bg-berry text-white'],
                  [null, t.battle_draw, 'bg-ink text-card'],
                ] as const).map(([val, lbl, cls]) => (
                  <button
                    key={String(val)}
                    type="button"
                    aria-pressed={winner === val}
                    onClick={() => setWinner(val)}
                    className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-bold transition ${winner === val ? cls : 'border border-line bg-card text-ink-2'}`}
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
                aria-label={t.battle_log_note}
                className="min-h-9 min-w-[140px] flex-1 rounded-xl border border-field bg-card px-3 text-[16px] placeholder:text-ink-3 sm:text-xs"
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
                  <span className="text-go-ink">{summary.wins}{winChar}</span> – <span className="text-berry">{summary.losses}{lossChar}</span>
                  {summary.draws > 0 ? ` – ${summary.draws}${drawChar}` : ''} ({summary.wr} %)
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
                      {l.winner === 0 ? winChar : l.winner === 1 ? lossChar : '='}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {l.teamA.map((s, i) => <span key={i}>{renderSlugChip(s, 18)}</span>)}
                      <span className="text-[10px] font-bold text-ink-3">vs</span>
                      {l.teamB.map((s, i) => <span key={i}>{renderSlugChip(s, 18)}</span>)}
                    </div>
                    {l.note && <span className="text-[11px] italic text-ink-3">« {l.note} »</span>}
                    <HoldButton
                      small
                      ms={600}
                      disabled={delMut.isPending}
                      onConfirm={async () => {
                        try {
                          await delMut.mutateAsync(l.id);
                        } catch (err) {
                          toast(errorMessage(t, err));
                        }
                      }}
                      className="ml-auto shrink-0"
                    >
                      {t.delete}
                    </HoldButton>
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
