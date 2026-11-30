/**
 * Admin tab "Translations": every correction of the managers (texts and Pokémon pictures), those back to automatic
 * too, each with its versions newest first; any version can be put back, or the automatic translation.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { api } from '../lib/api.js';
import { relativeTime, useAdminAction } from '../lib/admin.js';
import { imageUrl, useDataset } from '../lib/dataset.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { useToast } from './toast.js';
import { Badge, Button, Empty, Spinner, TextField } from './ui.js';

interface FixVersion {
  id: string;
  action: string;
  value: string | null;
  by: string | null;
  at: string;
  undone: boolean;
}
interface FixEntry {
  kind: 'text' | 'mon';
  source: string;
  eventId: string;
  value: string | null;
  by: string | null;
  at: string;
  versions: FixVersion[];
}

export function AdminFixes() {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const qc = useQueryClient();
  const dataset = useDataset();
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ['admin', 'fixes', q], queryFn: () => api<{ fixes: FixEntry[] }>(`/admin/fixes${q ? `?q=${encodeURIComponent(q)}` : ''}`).then((r) => r.fixes) });
  const restore = useAdminAction((b: { kind: FixEntry['kind']; source: string; eventId: string; value: string | null; version?: string }) => api('/admin/fixes/restore', { body: b }));
  const [open, setOpen] = useState<string | null>(null);

  const put = async (f: FixEntry, value: string | null, version?: string) => {
    await restore.mutateAsync({ kind: f.kind, source: f.source, eventId: f.eventId, value, ...(version ? { version } : {}) });
    // This device's app shows it at once too.
    void qc.invalidateQueries({ queryKey: ['house-fixes'] });
    toast(value === null ? t.fix_reset_done : t.admin_fixes_restored);
  };

  /** "Pikachu · Casque" for a variant key; a Pokémon source is "<picture>|<name>". */
  const variantName = (key: string) => {
    const idx = dataset.data;
    const sp = idx?.speciesByDex.get(Number(key.split('.')[0]));
    const v = idx?.variantByKey.get(key);
    if (key.endsWith('.fUNKNOWN')) return `${sp ? localized(sp.name, lang) : key} · ${t.fix_mon_unknown}`;
    return sp ? [localized(sp.name, lang), v?.label ? localized(v.label, lang) : ''].filter(Boolean).join(' · ') : key;
  };
  const variantImg = (key: string) => {
    const idx = dataset.data;
    const v = idx?.variantByKey.get(key);
    return idx && v ? imageUrl(idx, v) : null;
  };
  const shown = (f: FixEntry, value: string | null) =>
    value === null ? <span className="italic text-ink-3">{t.admin_fixes_auto}</span> : f.kind === 'mon' ? variantName(value) : value;

  return (
    <section className="space-y-3">
      <p className="text-xs text-ink-3">{t.admin_fixes_hint}</p>
      <TextField placeholder={t.admin_fixes_search} value={search} onChange={(e) => setSearch(e.target.value)} />
      {!list.data && <Spinner />}
      {list.data?.length === 0 && <Empty>{t.nothing_here}</Empty>}
      <ul className="space-y-2">
        {list.data?.map((f) => {
          const id = `${f.kind}|${f.eventId}|${f.source}`;
          const expanded = open === id;
          const [monImage, monName] = f.kind === 'mon' ? f.source.split('|') : [];
          return (
            <li key={id} className="card p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={f.kind === 'text' ? 'muted' : 'grass'}>{f.kind === 'text' ? t.admin_fixes_text : t.admin_fixes_mon}</Badge>
                <Badge tone="muted">{f.eventId ? t.admin_fixes_event(f.eventId) : t.admin_fixes_everywhere}</Badge>
                {f.value === null && <Badge tone="muted">{t.admin_fixes_auto}</Badge>}
              </div>
              <div className="mt-2 flex items-start gap-2">
                {monImage && <img src={monImage} alt="" width={40} height={40} className="h-10 w-10 shrink-0 object-contain" />}
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <p className="break-words font-mono text-xs text-ink-2">{monName ?? f.source}</p>
                  <p className="flex items-center gap-1.5 break-words font-semibold">
                    <span aria-hidden="true">→</span>
                    {f.kind === 'mon' && f.value && variantImg(f.value) && <img src={variantImg(f.value)!} alt="" width={28} height={28} className="h-7 w-7 object-contain" />}
                    {shown(f, f.value)}
                  </p>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="tnum mr-auto text-xs text-ink-3">
                  {f.versions[0] ? t.admin_fixes_last(f.versions[0].by ?? '?', relativeTime(f.versions[0].at, lang)) : ''}
                </span>
                {f.versions.length > 0 && (
                  <Button tone="ghost" className="min-h-8 px-2.5 text-xs" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : id)}>
                    {t.admin_fixes_history(f.versions.length)}
                  </Button>
                )}
                {f.value !== null && (
                  <Button tone="ghost" className="min-h-8 px-2.5 text-xs" disabled={restore.isPending} onClick={() => void put(f, null)}>
                    {t.fix_reset}
                  </Button>
                )}
              </div>
              {expanded && (
                <ol className="mt-2 space-y-1.5 border-t border-line pt-2">
                  {f.versions.map((v, i) => {
                    const isCurrent = v.value === f.value && i === f.versions.findIndex((x) => x.value === f.value);
                    return (
                      <li key={v.id} className={`flex items-start gap-2 rounded-lg p-2 text-sm ${isCurrent ? 'bg-go-soft/40' : 'bg-paper-2/50'}`}>
                        <span className="min-w-0 flex-1">
                          <span className={`block break-words ${v.undone ? 'text-ink-3 line-through' : ''}`}>{shown(f, v.value)}</span>
                          <span className="tnum block text-xs text-ink-3">
                            {t.admin_fixes_action[v.action as keyof typeof t.admin_fixes_action] ?? v.action} · {v.by ?? '?'} · {new Date(v.at).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        </span>
                        {isCurrent ? (
                          <Badge tone="grass">{t.admin_fixes_current}</Badge>
                        ) : (
                          <Button tone="quiet" className="min-h-8 shrink-0 px-2.5 text-xs" disabled={restore.isPending} onClick={() => void put(f, v.value, v.id)}>
                            {t.admin_fixes_restore}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
