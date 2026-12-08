import { useMemo, useState } from 'react';
import type { PvpPokemon } from '@mydexpogo/shared';
import { normalize } from '../lib/dataset.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { useMyPvp } from '../lib/myPvp.js';
import { formOf, useCupRankings, usePvpRankings, type League, type SimLeague } from '../lib/pvpoke.js';
import { picture, usePvp } from '../pages/PvpPage.js';
import { Sprite } from './Sprite.js';
import { Sheet } from './ui.js';

export interface PickedPokemon {
  key: string;
  shadow?: boolean;
  iv?: { atk: number; def: number; sta: number };
  level?: number | null;
}

/**
 * Shared Pokémon picker sheet: shows the player's own saved Pokémon (preserving IVs, level & Shadow!),
 * top meta picks for the selected league, and instant FR/EN/dex search.
 */
export function PickSheet({
  open,
  league,
  onClose,
  onPick,
  onPickDetail,
  onClear,
}: {
  open: boolean;
  league: SimLeague;
  onClose: () => void;
  onPick: (key: string) => void;
  onPickDetail?: (picked: PickedPokemon) => void;
  onClear?: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const { ds, pvp, byKey } = usePvp();
  const mine = useMyPvp();
  const rankings = usePvpRankings();
  const littleCup = useCupRankings(league === 'little' ? 'little' : null, 500);
  const [q, setQ] = useState('');

  const { searchList, mineList, metaList } = useMemo(() => {
    if (!pvp) {
      return {
        searchList: [] as PvpPokemon[],
        mineList: [] as { id: string; p: PvpPokemon; shadow: boolean; iv: { atk: number; def: number; sta: number }; level: number | null; sub: string }[],
        metaList: [] as { p: PvpPokemon; shadow: boolean; rank: number }[],
      };
    }
    const nq = normalize(q);
    if (nq) {
      return {
        searchList: pvp.pokemon.filter((p) => normalize(`${p.dex} ${p.name.en} ${p.name.fr ?? ''}`).includes(nq)).slice(0, 36),
        mineList: [],
        metaList: [],
      };
    }
    const mineOut: { id: string; p: PvpPokemon; shadow: boolean; iv: { atk: number; def: number; sta: number }; level: number | null; sub: string }[] = [];
    for (const m of mine.data ?? []) {
      const p = byKey.get(m.formKey);
      if (p) {
        mineOut.push({
          id: m.id,
          p,
          shadow: m.shadow,
          iv: { atk: m.atk, def: m.def, sta: m.sta },
          level: m.level,
          sub: `${m.atk}/${m.def}/${m.sta}`,
        });
      }
    }
    const rawMeta =
      league === 'little'
        ? (littleCup.data?.rankings ?? rankings.data?.great ?? [])
        : (rankings.data?.[league as League] ?? []);
    const metaSeen = new Set<string>();
    const metaOut: { p: PvpPokemon; shadow: boolean; rank: number }[] = [];
    for (const r of rawMeta) {
      const p = formOf(pvp, r);
      const id = p ? `${p.key}|${r.shadow ? '1' : '0'}` : '';
      if (p && !metaSeen.has(id)) {
        metaSeen.add(id);
        metaOut.push({ p, shadow: r.shadow, rank: r.rank });
      }
      if (metaOut.length >= 28) break;
    }
    return { searchList: [], mineList: mineOut, metaList: metaOut };
  }, [pvp, q, mine.data, rankings.data, littleCup.data, league, byKey]);

  const choose = (picked: PickedPokemon) => {
    setQ('');
    if (onPickDetail) onPickDetail(picked);
    else onPick(picked.key);
  };

  const tile = (id: string, p: PvpPokemon, opts?: { sub?: string; shadow?: boolean; rank?: number; iv?: { atk: number; def: number; sta: number }; level?: number | null }) => {
    const v = ds.data ? picture(ds.data, p) : undefined;
    return (
      <li key={id}>
        <button
          type="button"
          onClick={() => choose({ key: p.key, shadow: opts?.shadow, iv: opts?.iv, level: opts?.level })}
          className="relative flex w-full flex-col items-center rounded-lg py-1 transition hover:bg-paper-2 active:scale-95"
        >
          {opts?.rank !== undefined && (
            <span className="tnum absolute left-1 top-0.5 text-[10px] font-bold text-ink-3">#{opts.rank}</span>
          )}
          {v && ds.data && <Sprite idx={ds.data} variant={v} size={48} />}
          <span className="w-full truncate text-center text-[11px] font-semibold">{localized(p.name, lang)}</span>
          {opts?.sub && <span className="tnum text-[10px] text-ink-3">{opts.sub}</span>}
          {opts?.shadow && <span className="text-[10px] font-semibold text-berry">{t.tag_shadow}</span>}
        </button>
      </li>
    );
  };

  return (
    <Sheet open={open} onClose={onClose} title={t.team_pick}>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t.pvp_search}
        aria-label={t.pvp_search}
        className="mb-2 min-h-11 w-full rounded-xl border border-field bg-card px-3 text-[16px] placeholder:text-ink-3"
      />
      {q.trim() ? (
        <ul className="grid grid-cols-4 gap-1.5">
          {searchList.map((p) => tile(p.key, p))}
        </ul>
      ) : (
        <div className="space-y-3">
          {mineList.length > 0 && (
            <section>
              <p className="mb-1 text-xs font-bold tracking-wide text-ink-3">{t.pvp_pick_mine}</p>
              <ul className="grid grid-cols-4 gap-1.5">
                {mineList.map((item) =>
                  tile(`mine-${item.id}`, item.p, { sub: item.sub, shadow: item.shadow, iv: item.iv, level: item.level }),
                )}
              </ul>
            </section>
          )}
          {metaList.length > 0 && (
            <section>
              <p className="mb-1 text-xs font-bold tracking-wide text-ink-3">{t.pvp_pick_meta}</p>
              <ul className="grid grid-cols-4 gap-1.5">
                {metaList.map((item) => tile(`meta-${item.p.key}-${item.shadow}`, item.p, { shadow: item.shadow, rank: item.rank }))}
              </ul>
            </section>
          )}
        </div>
      )}
      {onClear && (
        <button type="button" onClick={onClear} className="mt-3 w-full rounded-xl py-2 text-sm font-semibold text-berry hover:bg-berry/10">
          {t.team_remove}
        </button>
      )}
    </Sheet>
  );
}
