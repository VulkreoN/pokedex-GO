import { noteBellTap } from '../lib/eggBus.js';
import { useState } from 'react';
import { Link } from 'react-router';
import { isUnknownMiniorKey, type AppNotification, type EntryGender, type Variant } from '@mydexpogo/shared';
import { Sparkle, Sprite } from '../components/Sprite.js';
import { Button, Chip, Empty, HoldButton, IconButton, Spinner, TopBar } from '../components/ui.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { entryVariant, useDataset } from '../lib/dataset.js';
import { useDeleteNotification, useMarkRead, useNotifications } from '../lib/social.js';
import { useMe } from '../lib/auth.js';
import { useFriendRequests, useRespondFriendRequest } from '../lib/lists.js';

function target(n: AppNotification): string {
  if (n.type === 'raid') return '/game?tab=raids&onlyHunts=1';
  if (n.type === 'spawn') return '/game?tab=spawns&onlyHunts=1';
  if (n.type === 'quest') return '/game?tab=research&onlyHunts=1';
  if (n.type === 'account') return '/me';
  if (n.type === 'admin') return n.data.kind === 'report' ? '/review' : '/admin?tab=health';
  if (n.type === 'offer' && n.list) return `/lists/${n.list.id}?filter=offered`;
  if (n.type === 'offer_caught' && n.list) return `/lists/${n.list.id}`;
  if (n.type === 'friend_accepted' && n.actor) return `/friends/${n.actor.id}`;
  return '/friends';
}

export function NotificationsPage() {
  const t = useT();
  const [rang, setRang] = useState(0);
  const { lang } = useLang();
  const q = useNotifications();
  const me = useMe();
  const requests = useFriendRequests();
  const respond = useRespondFriendRequest();
  /** Requests still pending, by who sent them. */
  const pendingFrom = new Map((requests.data ?? []).filter((r) => r.to.id === me.data?.id).map((r) => [r.from.id, r.id]));
  const dataset = useDataset();
  const read = useMarkRead();
  const clear = useDeleteNotification();
  const [filter, setFilter] = useState<'all' | 'social' | 'game'>('all');
  const unread = q.data?.unread ?? 0;

  const coreHint = (wantedKeys?: string[]): string => {
    if (!wantedKeys?.length) return '';
    const idx = dataset.data;
    if (idx && wantedKeys.length <= 3) {
      const labels = wantedKeys
        .map((k) => {
          const v = idx.variantByKey.get(k);
          const raw = v?.label ? localized(v.label, lang) : '';
          return raw.replace(/^Noyau\s+/i, '').replace(/\s+Core$/i, '').trim();
        })
        .filter(Boolean);
      if (labels.length) return labels.join(', ');
    }
    return t.notif_maybe_count(wantedKeys.length);
  };

  const text = (n: AppNotification) => {
    const who = n.actor?.username ?? '?';
    if (n.type === 'friend_request') return t.notif_friend_request(who);
    if (n.type === 'friend_accepted') return t.notif_friend_accepted(who);
    if (n.type === 'raid') {
      const bosses = (n.data.bosses as { key: string; shadow: boolean; maybe?: boolean; wantedKeys?: string[] }[] | undefined) ?? [];
      if (bosses.length === 1 && (bosses[0]!.maybe || isUnknownMiniorKey(bosses[0]!.key))) {
        const b = bosses[0]!;
        const spName = dataset.data ? localized(dataset.data.speciesByDex.get(Number(b.key.split('.')[0]))?.name, lang) : 'Météno';
        const base = b.shadow ? (lang === 'fr' ? `${spName} ${t.tag_shadow.toLowerCase()}` : `${t.tag_shadow} ${spName}`) : spName;
        return t.notif_raid_maybe(base, coreHint(b.wantedKeys));
      }
      return t.notif_raid(raidNames(n));
    }
    if (n.type === 'spawn' || n.type === 'quest') {
      const mons = (n.data.mons as { key?: string; where: string; whereFr?: string | null; from: string | null; maybe?: boolean; wantedKeys?: string[] }[] | undefined) ?? [];
      const idx = dataset.data;
      const first = mons[0];
      const where = (lang === 'fr' && first?.whereFr) || first?.where || '';
      if (mons.length === 1 && first?.key && (first.maybe || isUnknownMiniorKey(first.key))) {
        const spName = idx ? localized(idx.speciesByDex.get(Number(first.key.split('.')[0]))?.name, lang) : 'Météno';
        const hint = coreHint(first.wantedKeys);
        if (n.data.remind) return t.notif_remind_maybe(spName, (lang === 'fr' && (n.data.eventFr as string | undefined)) || String(n.data.event ?? ''), String(n.data.start ?? ''), hint);
        return n.type === 'spawn' ? t.notif_spawn_maybe(spName, where, first.from ?? null, hint) : t.notif_quest_maybe(spName, where, hint);
      }
      const names =
        idx && mons.length && mons.every((m) => m.key)
          ? mons.map((m) => {
              const spName = localized(idx.speciesByDex.get(Number(m.key!.split('.')[0]))?.name, lang);
              if (m.maybe || isUnknownMiniorKey(m.key!)) return `${spName} (${t.notif_unknown_color})`;
              const v = idx.variantByKey.get(m.key!);
              return [spName, v?.kind !== 'base' && v?.label ? localized(v.label, lang) : ''].filter(Boolean).join(' ');
            })
          : ((n.data.names as string[] | undefined) ?? []);
      if (n.data.remind) return t.notif_remind(names, (lang === 'fr' && (n.data.eventFr as string | undefined)) || String(n.data.event ?? ''), String(n.data.start ?? ''));
      return n.type === 'spawn' ? t.notif_spawn(names, where, first?.from ?? null) : t.notif_quest(names, where);
    }
    if (n.type === 'admin') {
      if (n.data.kind === 'report') return t.notif_admin_report(String(n.data.by ?? '?'), String(n.data.variant ?? ''));
      if (n.data.kind === 'source_down') return t.notif_admin_source(t.admin_source[String(n.data.source) as keyof typeof t.admin_source] ?? String(n.data.source), String(n.data.error ?? ''));
      return t.notif_admin_data(String(n.data.error ?? ''));
    }
    if (n.type === 'account') return t.notif_account(String(n.data.change), String(n.data.role ?? n.data.value ?? ''));
    if (n.type === 'offer_caught') return t.notif_offer_caught(who, Number(n.data.count ?? 1), n.list?.name ?? '');
    return t.notif_offer(who, Number(n.data.count ?? 1), n.list?.name ?? '');
  };
  /** The bosses in the app language when the Pokédex is loaded, the server's French names otherwise. */
  const raidNames = (n: AppNotification): string[] => {
    const bosses = (n.data.bosses as { key: string; shadow: boolean; maybe?: boolean }[] | undefined) ?? [];
    const idx = dataset.data;
    if (!idx || !bosses.length) return (n.data.names as string[] | undefined) ?? [];
    return bosses.map((b) => {
      const name = localized(idx.speciesByDex.get(Number(b.key.split('.')[0]))?.name, lang);
      const isMaybe = !!b.maybe || isUnknownMiniorKey(b.key);
      const v = isMaybe ? undefined : idx.variantByKey.get(b.key);
      const base = [name, v?.kind !== 'base' && v?.label ? localized(v.label, lang) : ''].filter(Boolean).join(' ');
      const withShadow = !b.shadow ? base : lang === 'fr' ? `${base} ${t.tag_shadow.toLowerCase()}` : `${t.tag_shadow} ${base}`;
      return isMaybe ? `${withShadow} (${t.notif_unknown_color})` : withShadow;
    });
  };
  const when = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const isSocial = (n: AppNotification) => n.type === 'friend_request' || n.type === 'friend_accepted' || n.type === 'offer' || n.type === 'offer_caught';
  const isGame = (n: AppNotification) => n.type === 'raid' || n.type === 'spawn' || n.type === 'quest';
  const allItems = q.data?.items ?? [];
  const hasCategories = allItems.some(isSocial) && allItems.some(isGame);
  const shownItems = filter === 'all' ? allItems : allItems.filter(filter === 'social' ? isSocial : isGame);

  /** Mini-sprites extracted from offer / raid notifications when the Pokédex is loaded. */
  const spritesOf = (n: AppNotification): { v: Variant; shiny: boolean; id: string; maybe?: boolean; rawImg?: string }[] => {
    const idx = dataset.data;
    if (!idx) return [];
    if (n.type === 'offer' || n.type === 'offer_caught') {
      const vs = (n.data.variants as { key: string; gender?: EntryGender; shiny?: boolean }[] | undefined) ?? [];
      return vs.slice(0, 4).flatMap((x) => {
        const v = entryVariant(idx, x.key, x.gender ?? '');
        return v ? [{ v, shiny: !!x.shiny, id: `${x.key}-${x.gender ?? ''}-${x.shiny ? 1 : 0}` }] : [];
      });
    }
    if (n.type === 'raid') {
      const bs = (n.data.bosses as { key: string; maybe?: boolean }[] | undefined) ?? [];
      return bs.slice(0, 4).flatMap((b) => {
        const isMaybe = !!b.maybe || isUnknownMiniorKey(b.key);
        const v = idx.variantByKey.get(b.key) ?? idx.coverOf.get(Number(b.key.split('.')[0]));
        return v ? [{ v, shiny: false, id: b.key, maybe: isMaybe, rawImg: isUnknownMiniorKey(b.key) && idx.ds.assetBase ? `${idx.ds.assetBase}pm774.fMETEOR.icon.png` : undefined }] : [];
      });
    }
    if (n.type === 'spawn' || n.type === 'quest') {
      const ms = (n.data.mons as { key: string; maybe?: boolean }[] | undefined) ?? [];
      return ms.slice(0, 4).flatMap((m) => {
        const isMaybe = !!m.maybe || isUnknownMiniorKey(m.key);
        const v = idx.variantByKey.get(m.key) ?? idx.coverOf.get(Number(m.key.split('.')[0]));
        return v ? [{ v, shiny: false, id: m.key, maybe: isMaybe, rawImg: isUnknownMiniorKey(m.key) && idx.ds.assetBase ? `${idx.ds.assetBase}pm774.fMETEOR.icon.png` : undefined }] : [];
      });
    }
    return [];
  };

  return (
    <>
      <TopBar
        title={t.notifications}
        back
        actions={
          // The bell is here too: it does nothing but ring (tapped again and again, something wakes up in it).
          <button
            type="button"
            key={rang}
            onClick={() => { setRang((n) => n + 1); noteBellTap(); }}
            aria-label={t.notifications}
            className={`icon-btn inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 ${rang ? 'egg-shake' : ''}`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>
          </button>
        }
      />
      <main className="mx-auto max-w-6xl px-3 pb-24 pt-2 sm:px-5">
        {q.isPending && <Spinner />}
        {q.data?.items.length === 0 && <Empty>{t.notifications_empty}</Empty>}
        {!!allItems.length && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {hasCategories && (
              <div className="mr-auto flex gap-1.5">
                {(['all', 'social', 'game'] as const).map((f) => (
                  <Chip key={f} active={filter === f} onClick={() => setFilter(f)} className="min-h-8 px-2.5 text-xs">
                    {t[`notif_filter_${f}`]}
                  </Chip>
                ))}
              </div>
            )}
            <div className="ml-auto flex gap-2">
              {unread > 0 && <Button tone="ghost" className="min-h-9 whitespace-nowrap px-3 text-sm" onClick={() => read.mutate(undefined)}>{t.notifications_read_all}</Button>}
              <HoldButton small ms={800} className="whitespace-nowrap" onConfirm={() => clear.mutate(undefined)}>{t.notifications_clear}</HoldButton>
            </div>
          </div>
        )}
        <ul className="space-y-2">
          {shownItems.map((n) => {
            const thumbs = spritesOf(n);
            return (
              <li key={n.id} className="relative">
                <Link to={target(n)} onClick={() => { if (!n.readAt) read.mutate([n.id]); }} className={`card flex items-start gap-3 p-3 pr-12 ${n.readAt ? '' : 'ring-2 ring-sky/60'}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-sky'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{text(n)}</span>
                    {thumbs.length > 0 && dataset.data && (
                      <span className="mt-1 flex items-center gap-1">
                        {thumbs.map((th, i) => (
                          <span key={`${th.id}-${i}`} className="relative">
                            {th.rawImg ? (
                              <img src={th.rawImg} alt="" width={32} height={32} className="h-8 w-8 object-contain" />
                            ) : (
                              <Sprite idx={dataset.data} variant={th.v} shiny={th.shiny} size={32} />
                            )}
                            {th.shiny && <Sparkle className="absolute -right-0.5 top-0 h-2.5 w-2.5 text-shiny" />}
                            {th.maybe && (
                              <span className="absolute -left-0.5 top-0 rounded-full bg-amber-500 px-1 text-[8px] font-black leading-3 text-slate-950" title={t.game_maybe_badge}>
                                ?
                              </span>
                            )}
                          </span>
                        ))}
                      </span>
                    )}
                    <span className="tnum block text-xs text-ink-3">{when.format(new Date(n.createdAt))}</span>
                  </span>
                </Link>
                {/* A friend request still waiting: answered from here. */}
                {n.type === 'friend_request' && n.actor && pendingFrom.get(n.actor.id) && (
                  <div className="mt-1.5 flex gap-2 pl-8">
                    <Button tone="primary" className="min-h-9 flex-1 text-sm" disabled={respond.isPending} onClick={() => respond.mutate({ id: pendingFrom.get(n.actor!.id)!, action: 'accept' })}>{t.accept}</Button>
                    <Button tone="ghost" className="min-h-9 flex-1 text-sm" disabled={respond.isPending} onClick={() => respond.mutate({ id: pendingFrom.get(n.actor!.id)!, action: 'decline' })}>{t.decline}</Button>
                  </div>
                )}
                <IconButton label={t.notification_delete} className="absolute right-1 top-1.5 h-9 w-9" onClick={() => clear.mutate(n.id)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
                </IconButton>
              </li>
            );
          })}
        </ul>
      </main>
    </>
  );
}
