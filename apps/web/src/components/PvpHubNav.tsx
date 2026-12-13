import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLang } from '../lib/i18n.js';
import type { League } from '../lib/pvpoke.js';

export type PvpHubTab = 'battle' | 'teams' | 'rankings' | 'tools';

/**
 * Unified 4-tab PvP Hub navigation shared across `/pvp`, `/pvp/battle`, and `/pvp/team`.
 * Preserves the active league & cup in links and fits cleanly on 360 px mobile screens without horizontal scroll.
 */
export function PvpHubNav({
  active,
  league,
  cup,
}: {
  active: PvpHubTab;
  league?: League;
  cup?: string;
}) {
  const { lang } = useLang();
  const q = new URLSearchParams();
  if (league) q.set('l', league);
  if (cup && cup !== 'all') q.set('cup', cup);
  const qs = q.toString();
  const suffix = qs ? `?${qs}` : '';
  const toolsQs = new URLSearchParams(q);
  toolsQs.set('mode', 'multi');

  const items: { id: PvpHubTab; to: string; label: string; icon: ReactNode }[] = [
    {
      id: 'battle',
      to: `/pvp/battle${suffix}`,
      label: lang === 'fr' ? 'Combattre' : 'Battle',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 21 18M5 14l4 4M7 17l-3 3M3 19l2 2M14.5 6.5 18 3h3v3l-3.5 3.5" />
        </svg>
      ),
    },
    {
      id: 'teams',
      to: `/pvp/team${league ? `?l=${league}` : ''}`,
      label: lang === 'fr' ? 'Équipes' : 'Teams',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      id: 'rankings',
      to: '/pvp',
      label: lang === 'fr' ? 'Classement' : 'Rankings',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
          <path d="M4 22h16" />
          <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
          <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
          <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
        </svg>
      ),
    },
    {
      id: 'tools',
      to: `/pvp/battle?${toolsQs.toString()}`,
      label: lang === 'fr' ? 'Outils' : 'Tools',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="4" y1="21" x2="4" y2="14" />
          <line x1="4" y1="10" x2="4" y2="3" />
          <line x1="12" y1="21" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12" y2="3" />
          <line x1="20" y1="21" x2="20" y2="16" />
          <line x1="20" y1="12" x2="20" y2="3" />
          <line x1="2" y1="14" x2="6" y2="14" />
          <line x1="10" y1="8" x2="14" y2="8" />
          <line x1="18" y1="16" x2="22" y2="16" />
        </svg>
      ),
    },
  ];

  return (
    <nav
      aria-label={lang === 'fr' ? 'Navigation PvP' : 'PvP navigation'}
      className="mb-3 grid grid-cols-4 gap-1 rounded-2xl border border-line bg-card p-1 shadow-card"
    >
      {items.map((item) => {
        const isCurrent = item.id === active;
        return (
          <Link
            key={item.id}
            to={item.to}
            aria-current={isCurrent ? 'page' : undefined}
            className={`flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-bold transition sm:flex-row sm:gap-1.5 sm:text-xs ${
              isCurrent
                ? 'bg-ink text-card shadow-xs'
                : 'text-ink-2 hover:bg-paper-2 hover:text-ink'
            }`}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
