import { useQuery } from '@tanstack/react-query';
import { TopBar } from '../components/ui.js';
import { AppIcon } from '../components/AppIcon.js';
import { relativeTime, useDataStatus } from '../lib/admin.js';
import { useDataset } from '../lib/dataset.js';
import { Changelog } from '../components/WhatsNew.js';
import { useLang, useT } from '../lib/i18n.js';
import { safeHttpUrl } from '../lib/safeUrl.js';
import { useEasterEgg, useTapCount } from '../components/EasterEggs.js';
import { HiddenCoin } from '../components/HiddenCoin.js';
import { HiddenLeaf } from '../components/ViridianNotebook.js';
import { useState } from 'react';

const DISCORD_SERVER_ID = '1574498006265233528';
const DISCORD_WIDGET_URL = `https://discord.com/api/guilds/${DISCORD_SERVER_ID}/widget.json`;
const DISCORD_FALLBACK = 'https://discord.gg/9P6XF7SPge';
const VERSION = import.meta.env.VITE_APP_VERSION || 'dev';
const COMMIT = (import.meta.env.VITE_APP_COMMIT as string | undefined) || '';
const BUILT = import.meta.env.VITE_BUILD_DATE as string | undefined;

interface DiscordWidgetData {
  id: string;
  name: string;
  instant_invite: string | null;
  presence_count: number;
  channels?: { id: string; name: string; position?: number }[];
  members?: { id: string; username: string; status: 'online' | 'idle' | 'dnd' | string; avatar_url?: string }[];
}

const STATUS_DOT: Record<string, string> = {
  online: 'bg-emerald-400',
  idle: 'bg-amber-400',
  dnd: 'bg-rose-500',
};

function DiscordWidgetCard() {
  const t = useT();
  const { data } = useQuery({
    queryKey: ['discord-widget', DISCORD_SERVER_ID],
    queryFn: async () => {
      const res = await fetch(DISCORD_WIDGET_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as DiscordWidgetData;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  const invite = safeHttpUrl(data?.instant_invite) ?? DISCORD_FALLBACK;
  const members = data?.members ?? [];
  const channels = data?.channels ?? [];
  const visibleMembers = members.slice(0, 8);
  const extraMembers = Math.max(0, (data?.presence_count ?? members.length) - visibleMembers.length);

  return (
    <section aria-label="Discord" className="overflow-hidden rounded-card border border-[#5865F2]/35 bg-card shadow-card">
      <div className="flex flex-wrap items-center gap-3 bg-[#5865F2] p-4 text-white">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
          <path d="M19.3 5.3A16.6 16.6 0 0 0 15.2 4l-.5 1a15.4 15.4 0 0 0-5.4 0l-.5-1a16.6 16.6 0 0 0-4.1 1.3C2.1 9.2 1.4 13 1.7 16.7a16.7 16.7 0 0 0 5 2.6l1.1-1.7a10.8 10.8 0 0 1-1.7-.8l.4-.3a11.9 11.9 0 0 0 11 0l.4.3c-.5.3-1.1.6-1.7.8l1.1 1.7a16.6 16.6 0 0 0 5-2.6c.4-4.3-.7-8-3-11.4ZM8.7 14.4c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z" />
        </svg>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-bold leading-tight">{data?.name || t.about_discord}</h2>
            {typeof data?.presence_count === 'number' && (
              <span className="tnum inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2 py-0.5 text-xs font-semibold">
                <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                {t.about_discord_online(data.presence_count)}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm opacity-90">{t.about_discord_hint}</p>
        </div>
        <a
          href={invite}
          target="_blank"
          rel="noreferrer"
          aria-label={t.about_discord}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 text-sm font-bold text-[#4752C4] shadow-sm transition hover:bg-white/90 active:scale-[0.98]"
        >
          {t.about_discord_join}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
        </a>
      </div>
      {(visibleMembers.length > 0 || channels.length > 0) && (
        <div className="space-y-2.5 p-3.5 text-xs">
          {visibleMembers.length > 0 && (
            <ul className="flex flex-wrap items-center gap-2">
              {visibleMembers.map((m) => (
                <li key={m.id} className="inline-flex items-center gap-1.5 rounded-full bg-paper-2 py-1 pl-1 pr-2.5 font-medium text-ink">
                  <span className="relative h-5 w-5 shrink-0">
                    {m.avatar_url ? (
                      <img src={m.avatar_url} alt="" width={20} height={20} loading="lazy" className="h-5 w-5 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#5865F2] text-[11px] font-bold text-white">
                        {m.username.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-paper-2 ${STATUS_DOT[m.status] ?? 'bg-emerald-400'}`} aria-hidden="true" />
                  </span>
                  <span className="max-w-[9rem] truncate">{m.username}</span>
                </li>
              ))}
              {extraMembers > 0 && (
                <li className="tnum rounded-full bg-paper-2 px-2 py-1 font-semibold text-ink-3">+{extraMembers}</li>
              )}
            </ul>
          )}
          {channels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-ink-3">
              <span className="font-semibold">{t.about_discord_channels} :</span>
              {channels.slice(0, 4).map((ch) => (
                <span key={ch.id} className="inline-flex items-center gap-1 rounded-md bg-paper-2 px-2 py-0.5 font-medium text-ink-2">
                  <span aria-hidden="true">🔊</span>
                  {ch.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Who made the app, where to talk about it, which version runs, and where its data comes from. */
export function AboutPage() {
  const t = useT();
  const { lang } = useLang();
  const status = useDataStatus();
  const dataset = useDataset();
  const ds = dataset.data?.ds;
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  const findEgg = useEasterEgg();
  // Seven taps on the version: Magikarp. Three pushes on the truck: Mew was under it.
  const tapVersion = useTapCount(7, () => void findEgg('magikarp'));
  const [shake, setShake] = useState(0);
  const [truckPushed, setTruckPushed] = useState(false);
  const pushTruck = useTapCount(
    3,
    () => {
      setTruckPushed(true);
      window.setTimeout(() => setTruckPushed(false), 4500);
      void findEgg('mew_truck');
    },
    4000,
  );

  return (
    <>
      <TopBar title={t.about_title} back />
      <main className="mx-auto max-w-6xl space-y-4 px-3 pb-24 sm:px-5">
        <section className="sky-header rounded-card p-5">
          <AppIcon size={56} className="rounded-2xl shadow-card" />
          <h2 className="mt-3 text-[26px] font-bold leading-tight">MyDexPoGo</h2>
          <p className="muted mt-1 text-sm">{t.about_pitch}</p>
          <p className="mt-3 text-sm">
            {t.about_made_by} <strong>Hakim</strong> <span className="muted">(VulkreoN)</span>
          </p>
        </section>

        <DiscordWidgetCard />

        <section className="card p-4 text-sm">
          <h2 className="mb-2 text-base font-bold">{t.about_version_title}</h2>
          <dl className="space-y-1 text-ink-2">
            <div className="flex justify-between gap-3"><dt>{t.about_version}</dt><dd className="tnum select-none text-right font-semibold text-ink" onClick={tapVersion}>{VERSION === 'dev' ? 'dev' : `v${VERSION}`}{COMMIT && COMMIT !== 'dev' && <span className="block text-xs font-normal text-ink-3">{COMMIT.slice(0, 7)}</span>}</dd></div>
            {BUILT && <div className="flex justify-between gap-3"><dt>{t.about_built}</dt><dd className="tnum text-right font-semibold text-ink">{date(BUILT)}</dd></div>}
            {ds && (
              <div className="flex justify-between gap-3">
                <dt>{t.about_dataset}</dt>
                <dd className="tnum text-right font-semibold text-ink">
                  {t.about_counts(ds.species.length, ds.variants.length)}
                  <span className="block break-all text-xs font-normal text-ink-3">v{ds.version}</span>
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section id="news" className="card scroll-mt-20 p-4">
          <h2 className="mb-3 text-base font-bold">{t.whats_new_history}</h2>
          <Changelog showToggle initialLimit={1} />
        </section>

        <section className="card p-4 text-sm text-ink-2">
          <h2 className="mb-2 text-base font-bold text-ink">{t.data_status}</h2>
          {status.data && (
            <dl className="space-y-1">
              <div className="flex justify-between gap-3"><dt>{t.data_generated_at}</dt><dd className="tnum text-right font-semibold text-ink">{relativeTime(status.data.generatedAt, lang)}</dd></div>
              <div className="flex justify-between gap-3"><dt>{t.data_next}</dt><dd className="tnum font-semibold text-ink">{status.data.running ? t.data_running : relativeTime(status.data.nextRunAt, lang)}</dd></div>
              {status.data.lastError && <div className="rounded-lg bg-berry/10 p-2 text-xs text-berry">{t.data_error} : {status.data.lastError}</div>}
            </dl>
          )}
          {status.data?.sources.length ? (
            <>
              <h3 className="mb-1 mt-3 text-xs font-semibold text-ink-3">{t.data_sources_title}</h3>
              <ul className="space-y-1">
                {status.data.sources.map((s) => (
                  <li key={s.name} className="flex justify-between gap-3">{safeHttpUrl(s.url) ? <a href={safeHttpUrl(s.url)!} target="_blank" rel="noreferrer" className="truncate">{s.label}</a> : <span className="truncate">{s.label}</span>}<span className="tnum shrink-0 font-semibold text-ink">{s.updatedAt ? relativeTime(s.updatedAt, lang) : t.source_undated}</span></li>
                ))}
              </ul>
            </>
          ) : null}
        </section>

        <section className="card p-4 text-sm text-ink-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">{t.about_thanks_title}</h2>
            <HiddenLeaf spot="about" />
          </div>
          <p>{t.about_thanks}</p>
        </section>

        <section className="card p-4 text-sm text-ink-2" aria-labelledby="privacy">
          <h2 id="privacy" className="mb-2 text-base font-bold text-ink">{t.privacy_title}</h2>
          <p>{t.privacy_intro}</p>
          {t.privacy_items.map(([title, text]) => (
            <div key={title} className="mt-3">
              <h3 className="font-semibold text-ink">{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </section>

        <p className="px-1 text-xs leading-relaxed text-ink-3">{t.about_legal}</p>
        <div className="relative flex items-end justify-between px-1 pt-2">
          <HiddenCoin spot="about" />
          <div className="ml-auto flex items-end">
          {truckPushed && (
            <span className="pointer-events-none mr-1 text-base animate-pulse" aria-hidden="true">
              ✨
            </span>
          )}
          <button
            type="button"
            title={t.egg_truck}
            aria-label={t.egg_truck}
            onClick={() => { setShake((n) => n + 1); pushTruck(); }}
            className={`group relative rounded-lg p-1 transition-transform duration-500 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky ${
              truckPushed ? '-translate-x-7' : 'hover:scale-105 active:scale-95'
            }`}
          >
            {/* Dust puffs when pushing the Vermilion Harbor truck with Strength */}
            {shake > 0 && !truckPushed && (
              <span key={`dust-${shake}`} className="egg-truck-dust pointer-events-none absolute -right-2 bottom-1.5 flex gap-0.5" aria-hidden="true">
                <span className="h-2 w-2 rounded-full bg-ink-3/45" />
                <span className="h-1.5 w-1.5 rounded-full bg-ink-3/30" />
              </span>
            )}
            {/* Iconic Pokémon FRLG / Red & Blue Vermilion Harbor S.S. Anne pixel-art truck */}
            <svg
              key={`svg-${shake}`}
              width="66"
              height="38"
              viewBox="0 0 33 19"
              shapeRendering="crispEdges"
              aria-hidden="true"
              className={`block drop-shadow-sm ${shake && !truckPushed ? 'egg-shake' : ''}`}
            >
              {/* Harbor pier ground shadow */}
              <rect x="2" y="17" width="29" height="2" fill="#0f172a" opacity="0.22" />
              {/* Dark outer chassis outline */}
              <rect x="2" y="1" width="18" height="1" fill="#1e2430" />
              <rect x="1" y="2" width="1" height="12" fill="#1e2430" />
              <rect x="20" y="2" width="1" height="12" fill="#1e2430" />
              <rect x="21" y="4" width="6" height="1" fill="#1e2430" />
              <rect x="27" y="5" width="1" height="3" fill="#1e2430" />
              <rect x="28" y="8" width="3" height="1" fill="#1e2430" />
              <rect x="31" y="9" width="1" height="5" fill="#1e2430" />
              <rect x="1" y="14" width="31" height="1" fill="#1e2430" />
              {/* Cargo box: classic cream/white upper panel & ribbed metallic shade */}
              <rect x="2" y="2" width="18" height="2" fill="#f7f2e4" />
              <rect x="2" y="4" width="18" height="5" fill="#ebe3cf" />
              <rect x="4" y="4" width="1" height="5" fill="#d5cbb3" />
              <rect x="8" y="4" width="1" height="5" fill="#d5cbb3" />
              <rect x="12" y="4" width="1" height="5" fill="#d5cbb3" />
              <rect x="16" y="4" width="1" height="5" fill="#d5cbb3" />
              {/* Cargo box lower red stripe & chassis */}
              <rect x="2" y="9" width="18" height="1" fill="#f05a46" />
              <rect x="2" y="10" width="18" height="3" fill="#cf3327" />
              <rect x="2" y="13" width="18" height="1" fill="#981f17" />
              {/* Rear taillight & bumper */}
              <rect x="1" y="10" width="1" height="2" fill="#ef4444" />
              <rect x="0" y="13" width="2" height="2" fill="#94a3b8" />
              {/* Cab roof & pillars (red/cream two-tone) */}
              <rect x="21" y="5" width="6" height="1" fill="#f05a46" />
              <rect x="21" y="6" width="1" height="4" fill="#cf3327" />
              {/* Sky-blue windshield & side window with crisp white pixel glare */}
              <rect x="22" y="6" width="5" height="3" fill="#63b8e8" />
              <rect x="22" y="6" width="2" height="1" fill="#c7ecff" />
              <rect x="25" y="6" width="1" height="2" fill="#3a8ec4" />
              <rect x="23" y="7" width="1" height="1" fill="#eef9ff" />
              {/* Red cab door, hood & door handle */}
              <rect x="21" y="9" width="10" height="1" fill="#f05a46" />
              <rect x="21" y="10" width="10" height="3" fill="#cf3327" />
              <rect x="21" y="13" width="10" height="1" fill="#981f17" />
              <rect x="22" y="10" width="2" height="1" fill="#e2e8f0" />
              {/* Headlight & chrome front bumper */}
              <rect x="30" y="10" width="1" height="2" fill="#fde047" />
              <rect x="31" y="12" width="2" height="2" fill="#cbd5e1" />
              <rect x="31" y="14" width="2" height="1" fill="#64748b" />
              {/* Wheel arches */}
              <rect x="5" y="13" width="5" height="2" fill="#1e2430" />
              <rect x="23" y="13" width="5" height="2" fill="#1e2430" />
              {/* Rear tire + silver hubcap */}
              <rect x="6" y="13" width="3" height="5" fill="#1f2937" />
              <rect x="5" y="14" width="5" height="3" fill="#1f2937" />
              <rect x="7" y="15" width="1" height="1" fill="#cbd5e1" />
              {/* Front tire + silver hubcap */}
              <rect x="24" y="13" width="3" height="5" fill="#1f2937" />
              <rect x="23" y="14" width="5" height="3" fill="#1f2937" />
              <rect x="25" y="15" width="1" height="1" fill="#cbd5e1" />
            </svg>
          </button>
          </div>
        </div>
      </main>
    </>
  );
}
