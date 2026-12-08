import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useMe } from '../lib/auth.js';
import { useT } from '../lib/i18n.js';
import { Spinner, TopBar } from './ui.js';

/**
 * The PvP module is being reworked: only admins get in, players see a "rework in progress" screen.
 * The end-to-end build opens it (VITE_PVP_OPEN=1 in scripts/test-all.sh) so its tests keep running; set to true to reopen it.
 */
export const PVP_OPEN = import.meta.env.VITE_PVP_OPEN === '1';

export function PvpGate({ children }: { children: ReactNode }) {
  const me = useMe();
  if (PVP_OPEN) return <>{children}</>;
  if (me.isPending) return <Spinner />;
  if (me.data?.role === 'admin') return <>{children}</>;
  return <PvpRework />;
}

function PvpRework() {
  const t = useT();
  return (
    <>
      <TopBar title={t.nav_pvp} />
      <main className="mx-auto max-w-md px-4 pb-24 pt-10 text-center">
        <div className="card px-5 py-8">
          <div className="text-5xl" aria-hidden="true">
            🛠️
          </div>
          <h1 className="mt-3 text-lg font-extrabold text-ink">{t.pvp_rework_title}</h1>
          <p className="mt-2 text-[15px] text-ink-2">{t.pvp_rework_text}</p>
          <Link
            to="/dex"
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-paper-2 px-4 text-[15px] font-semibold text-ink hover:brightness-95"
          >
            {t.pvp_rework_back}
          </Link>
        </div>
      </main>
    </>
  );
}
