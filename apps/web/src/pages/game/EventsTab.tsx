/** Game tab: the events, the weekly schedule and the promo codes. */

import { useMemo, useState } from 'react';
import { EventFeed } from '../../components/EventInfographic.js';
import { useDataset } from '../../lib/dataset.js';
import { CopyButton } from '../../components/ui.js';
import { Badge } from '../../components/ui.js';
import { useLang, useT } from '../../lib/i18n.js';
import { promoTextFr } from '@mydexpogo/shared';
import { usePromoCodes } from '../../lib/live.js';
import { useNowMinute } from './shared.js';

const HIDDEN_PROMOS_KEY = 'hiddenPromoCodes';

function readHiddenPromos(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HIDDEN_PROMOS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveHiddenPromos(codes: string[]) {
  try {
    if (codes.length) localStorage.setItem(HIDDEN_PROMOS_KEY, JSON.stringify(codes));
    else localStorage.removeItem(HIDDEN_PROMOS_KEY);
  } catch {}
}

export function Events({ huntsTotal, onGoHunts }: { huntsTotal: number; onGoHunts: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const now = useNowMinute();
  const idx = useDataset().data;
  const promo = usePromoCodes();
  const [promoOpen, setPromoOpen] = useState(false);
  const [hiddenCodes, setHiddenCodes] = useState<string[]>(readHiddenPromos);

  const allPromos = promo.data ?? [];
  const hiddenSet = useMemo(() => new Set(hiddenCodes), [hiddenCodes]);
  const visiblePromos = allPromos.filter((c) => !hiddenSet.has(c.code));
  const hiddenCount = allPromos.length - visiblePromos.length;

  const hidePromos = (codes: string[]) => {
    const next = [...new Set([...hiddenCodes, ...codes])];
    setHiddenCodes(next);
    saveHiddenPromos(next);
  };
  const restorePromos = () => {
    setHiddenCodes([]);
    saveHiddenPromos([]);
  };

  return (
    <>
      {huntsTotal > 0 && (
        <button
          type="button"
          onClick={onGoHunts}
          className="mb-3 flex w-full items-center gap-2.5 rounded-2xl border border-go/35 bg-go-soft/55 px-3.5 py-2.5 text-left transition hover:brightness-[0.98] active:scale-[0.99]"
        >
          <span className="text-base" aria-hidden="true">🎯</span>
          <span className="tnum min-w-0 flex-1 text-sm font-bold text-go-ink dark:text-go">{t.hunts_banner(huntsTotal)}</span>
          <span className="shrink-0 text-xs font-bold text-go-ink dark:text-go">{t.hunts_banner_cta} ›</span>
        </button>
      )}
      {visiblePromos.length > 0 && (
        <section className="card mb-4 overflow-hidden">
          <div className="flex items-center">
            <button
              type="button"
              aria-expanded={promoOpen}
              onClick={() => setPromoOpen((v) => !v)}
              className="flex min-w-0 flex-1 items-center gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-paper-2/50"
            >
              <span className="text-base" aria-hidden="true">🎁</span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{t.promo_title}</span>
              <Badge tone="grass">{visiblePromos.length}</Badge>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`shrink-0 text-ink-3 transition-transform ${promoOpen ? 'rotate-180' : ''}`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => { hidePromos(visiblePromos.map((c) => c.code)); setPromoOpen(false); }}
              className="mr-2 shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-ink-3 transition hover:bg-paper-2 hover:text-ink"
            >
              {t.promo_hide_all}
            </button>
          </div>
          {promoOpen && (
            <div className="border-t border-line p-3">
              <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {visiblePromos.map((c) => (
                  <li key={c.code} className="rounded-xl border border-line bg-paper-2/35 p-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1 font-semibold">{promoTextFr(c.title, idx?.speciesByDex, lang)}</div>
                      <button
                        type="button"
                        aria-label={`${t.promo_hide_one} ${c.code}`}
                        title={t.promo_hide_one}
                        onClick={() => hidePromos([c.code])}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs text-ink-3 transition hover:bg-card hover:text-ink"
                      >
                        ✕
                      </button>
                    </div>
                    {c.rewards.length > 0 && (
                      <div className="mt-0.5 text-xs text-ink-2">
                        {c.rewards.map((r) => promoTextFr(r, idx?.speciesByDex, lang)).join(' · ')}
                      </div>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <code className="flex-1 truncate rounded-lg bg-card px-2 py-1.5 text-sm">{c.code}</code>
                      <CopyButton className="min-h-9 px-3 text-sm" text={c.code} />
                      <a href={c.redeemUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center rounded-xl bg-go px-3 text-sm font-semibold text-white">{t.redeem}</a>
                    </div>
                  </li>
                ))}
              </ul>
              {hiddenCount > 0 && (
                <div className="mt-2.5 flex items-center justify-end gap-2 text-xs text-ink-3">
                  <span>{t.promo_hidden_count(hiddenCount)}</span>
                  <button type="button" onClick={restorePromos} className="font-semibold text-sky hover:underline">
                    {t.promo_show_hidden}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <EventFeed now={now} />

      {visiblePromos.length === 0 && hiddenCount > 0 && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-dashed border-line px-3 py-2 text-xs text-ink-3">
          <span>🎁 {t.promo_hidden_count(hiddenCount)}</span>
          <button type="button" onClick={restorePromos} className="font-semibold text-sky hover:underline">
            {t.promo_show_hidden}
          </button>
        </div>
      )}
    </>
  );
}
