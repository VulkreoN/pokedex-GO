import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { relativeTime } from '../lib/admin.js';
import { useLang } from '../lib/i18n.js';
import { Button, CopyButton } from './ui.js';

interface BucketStats {
  games: number;
  humanWins: number;
  botWins: number;
  draws: number;
  botWinPct: number;
}

interface MatchRow {
  id: string;
  league: 'great' | 'ultra' | 'master';
  format: '1v1' | '3v3' | 's6p3';
  difficulty: 'rival' | 'veteran' | 'legend';
  teamA: string[];
  teamB: string[];
  winner: 0 | 1 | null;
  turns: number;
  shieldsUsedA: number;
  shieldsUsedB: number;
  hiddenInfo: boolean;
  coachMode: boolean;
  log: string | null;
  appVersion: string | null;
  createdAt: string;
}

interface TelemetryResponse {
  overall: BucketStats;
  byDifficulty: Record<'legend' | 'veteran' | 'rival', BucketStats>;
  byLeague: Record<'great' | 'ultra' | 'master', BucketStats>;
  recentBotLosses: MatchRow[];
  recentMatches?: MatchRow[];
}

const DIFF_LABELS: Record<'legend' | 'veteran' | 'rival', { fr: string; en: string }> = {
  legend: { fr: 'Légende (1024)', en: 'Legend (1024)' },
  veteran: { fr: 'Vétéran (384)', en: 'Veteran (384)' },
  rival: { fr: 'Rival (96)', en: 'Rival (96)' },
};

const LEAGUE_LABELS: Record<'great' | 'ultra' | 'master', { fr: string; en: string }> = {
  great: { fr: 'Super', en: 'Great' },
  ultra: { fr: 'Hyper', en: 'Ultra' },
  master: { fr: 'Master', en: 'Master' },
};

/** Admin card showing anonymous Human-vs-Bot live arena results & recent bot losses. */
export function AdminPvpTelemetry() {
  const { lang } = useLang();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['pvp-telemetry'],
    queryFn: () => api<TelemetryResponse>('/pvp-telemetry'),
  });
  const clear = useMutation({
    mutationFn: () => api('/pvp-telemetry', { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pvp-telemetry'] }),
  });

  if (q.isPending || !q.data) return null;
  const { overall, byDifficulty, byLeague, recentBotLosses, recentMatches } = q.data;
  const shownMatches = recentMatches ?? recentBotLosses;

  return (
    <section className="card p-3">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex-1 text-sm font-bold">
          {lang === 'fr' ? 'Arène PvP · Humains vs Bot (anonyme)' : 'PvP Arena · Human vs Bot (anonymous)'}
        </h2>
        {overall.games > 0 && (
          <Button tone="ghost" className="min-h-7 px-2 text-xs" disabled={clear.isPending} onClick={() => clear.mutate()}>
            {lang === 'fr' ? 'Réinitialiser' : 'Reset'}
          </Button>
        )}
      </div>

      {overall.games === 0 ? (
        <p className="text-xs text-ink-3">
          {lang === 'fr' ? 'Aucun combat live enregistré pour le moment.' : 'No live matches recorded yet.'}
        </p>
      ) : (
        <div className="space-y-2.5 text-xs">
          <div className="tnum flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span>
              <strong className="text-sm">{overall.games}</strong> {lang === 'fr' ? 'combats' : 'matches'}
            </span>
            <span>
              {lang === 'fr' ? 'Victoires bot :' : 'Bot winrate:'}{' '}
              <strong className={overall.botWinPct >= 50 ? 'text-go-ink' : 'text-berry'}>{overall.botWinPct.toFixed(1)} %</strong>{' '}
              <span className="text-ink-3">
                ({overall.botWins}W–{overall.humanWins}L{overall.draws ? `–${overall.draws}D` : ''})
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-xl bg-paper-2/70 p-2">
              <p className="mb-1 text-[11px] font-bold text-ink-2">{lang === 'fr' ? 'Par niveau IA' : 'By AI level'}</p>
              <ul className="tnum space-y-0.5">
                {(['legend', 'veteran', 'rival'] as const).map((d) => {
                  const s = byDifficulty[d];
                  return (
                    <li key={d} className="flex justify-between gap-2">
                      <span>{DIFF_LABELS[d][lang]}</span>
                      <span className="font-semibold">
                        {s.games ? `${s.botWinPct.toFixed(1)} % (${s.games})` : '—'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="rounded-xl bg-paper-2/70 p-2">
              <p className="mb-1 text-[11px] font-bold text-ink-2">{lang === 'fr' ? 'Par ligue' : 'By league'}</p>
              <ul className="tnum space-y-0.5">
                {(['great', 'ultra', 'master'] as const).map((l) => {
                  const s = byLeague[l];
                  return (
                    <li key={l} className="flex justify-between gap-2">
                      <span>{LEAGUE_LABELS[l][lang]}</span>
                      <span className="font-semibold">
                        {s.games ? `${s.botWinPct.toFixed(1)} % (${s.games})` : '—'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {shownMatches.length > 0 && (
            <details className="rounded-xl border border-line/70 bg-paper-2/40 p-2">
              <summary className="cursor-pointer font-bold text-ink-2">
                {lang === 'fr'
                  ? `Combats récents avec logs (${shownMatches.length} · ${recentBotLosses.length} défaites bot)`
                  : `Recent matches with logs (${shownMatches.length} · ${recentBotLosses.length} bot losses)`}
              </summary>
              <ul className="tnum mt-2 divide-y divide-line/60">
                {shownMatches.map((m) => (
                  <li key={m.id} className="py-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                      <span>
                        <span className={m.winner === 0 ? 'text-berry' : m.winner === 1 ? 'text-go-ink' : 'text-ink-3'}>
                          {m.winner === 0 ? (lang === 'fr' ? 'Joueur' : 'Human') : m.winner === 1 ? 'Bot' : '='}
                        </span>{' '}
                        · {m.teamA.join(' / ')} <span className="text-ink-3">vs</span> {m.teamB.join(' / ')}
                      </span>
                      <span className="text-[10px] text-ink-3">{relativeTime(m.createdAt, lang)}</span>
                    </div>
                    <div className="text-[10px] text-ink-3">
                      {LEAGUE_LABELS[m.league][lang]} · {m.format} · {DIFF_LABELS[m.difficulty][lang]} · {(m.turns / 2).toFixed(1)}s · 🛡️ {m.shieldsUsedA}-{m.shieldsUsedB}
                      {m.hiddenInfo ? (lang === 'fr' ? ' · Caché' : ' · Hidden') : ''}
                      {m.coachMode ? ' · Coach' : ''}
                    </div>
                    {m.log && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[10px] font-semibold text-sky">
                          {lang === 'fr' ? 'Voir le log tour par tour' : 'View turn-by-turn log'}
                        </summary>
                        <div className="mt-1 flex justify-end">
                          <CopyButton text={m.log} className="min-h-7 px-2 text-[10px]" />
                        </div>
                        <pre className="mt-1 max-h-52 overflow-auto whitespace-pre-wrap rounded-lg bg-card p-2 text-[10px] leading-snug">
                          {m.log}
                        </pre>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
