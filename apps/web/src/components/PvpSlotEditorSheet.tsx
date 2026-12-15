import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  bestUnderCap,
  cpOf,
  cpmAt,
  defaultIvs,
  exportPvpokeCsv,
  isLegacyMove,
  moveCounts,
  parsePvpokeCsv,
  rankTable,
  toBattleMove,
  type PvpData,
  type PvpPokemon,
  type PvpTeam,
  type PvpTeamSlot,
} from '@mydexpogo/shared';
import { normalize } from '../lib/dataset.js';
import { errorMessage } from '../lib/errors.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { teamToSlots, useSavePvpTeam } from '../lib/myPvp.js';
import {
  LEAGUE_CP,
  maxLevelForSpecies,
  megaOptionLabel,
  moveName,
  megasOf,
  resolveSpeciesMoves,
  speciesFor,
  useBattleData,
  type League,
} from '../lib/pvpoke.js';
import type { ArenaFighterMeta } from './BattleArena.js';
import type { SlotSpec } from './BattleTeamArenaPanel.js';
import { ShadowIcon } from './PvpTypeIcon.js';
import { useToast } from './toast.js';
import { Button, Chip, CopyButton, Sheet, Spinner, TextField } from './ui.js';

/** Modal sheet for customizing a single team slot's Shadow flag (or Mega form), Fast/Charged moves, IVs & level. */
export function SlotEditorSheet({
  open,
  slot,
  form,
  league,
  pvp,
  onClose,
  onSave,
  cup = 'all',
}: {
  open: boolean;
  slot: SlotSpec | null;
  form: PvpPokemon | undefined;
  league: League;
  pvp: PvpData;
  onClose: () => void;
  onSave: (next: SlotSpec) => void;
  /** In GBL's Mega Edition (`mega`), the slot may battle as one of its Mega forms. */
  cup?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const dataQ = useBattleData(open ? form?.dex : undefined);
  const mega = cup === 'mega' ? slot?.mega : undefined;
  const shadow = !!slot?.shadow && !mega;
  const sp = useMemo(
    () => (dataQ.data && form ? speciesFor(dataQ.data.species, form, shadow, mega) : undefined),
    [dataQ.data, form, shadow, mega],
  );
  const megas = cup === 'mega' && dataQ.data && form ? megasOf(dataQ.data.species, form) : [];
  const megaSlot = !!(sp?.tags?.includes('mega') && sp.extraChargedMoves?.length);
  const movesMap = useMemo(
    () => new Map((dataQ.data?.moves ?? []).map((m) => [m.moveId, m])),
    [dataQ.data],
  );
  const recLeague: League = league;
  const cap = LEAGUE_CP[league] >= 10000 ? Infinity : LEAGUE_CP[league];

  const hasShadow = !mega && !!(dataQ.data && form && dataQ.data.species.some((p) => p.dex === form.dex && p.tags?.includes('shadow')));
  const rec = sp && dataQ.data ? dataQ.data.recommended[sp.speciesId]?.[recLeague] : undefined;
  const currentMoves = sp ? resolveSpeciesMoves(sp, slot?.moves, rec) : [];
  const [dl, da, dd, ds] = sp ? defaultIvs(sp, LEAGUE_CP[league], pvp.cpm) : [40, 15, 15, 15];
  const iv = slot?.iv ?? { atk: da, def: dd, sta: ds };
  const level = slot?.level ?? dl;
  const maxSelectableLevel = maxLevelForSpecies(sp, pvp.maxLevel);
  const base = sp ? { atk: sp.baseStats.atk, def: sp.baseStats.def, sta: sp.baseStats.hp } : null;
  const liveCp = base ? cpOf(base, iv, cpmAt(pvp.cpm, level)) : null;
  const overCap = liveCp !== null && Number.isFinite(cap) && liveCp > cap;

  const mvLabel = (id: string) => {
    const raw = movesMap.get(id);
    const lbl = raw ? moveName(pvp, { id, name: raw.name }, lang) : id;
    return sp && isLegacyMove(sp, id) ? `${lbl} *` : lbl;
  };
  const fastGain = movesMap.get(currentMoves[0] ?? '')?.energyGain ?? 0;

  const patch = (p: Partial<SlotSpec>) => {
    if (!slot) return;
    onSave({ ...slot, ...p });
  };

  return (
    <Sheet open={open} onClose={onClose} title={form ? `${localized(form.name, lang)} · ${t.battle_slot_edit}` : t.battle_slot_edit}>
      {!slot || !form ? null : dataQ.isPending ? (
        <Spinner />
      ) : !sp ? (
        <p className="text-sm text-ink-3">{t.pvp_unavailable}</p>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between rounded-xl bg-paper-2/70 px-3 py-2">
            <span className={`tnum text-sm font-black ${overCap ? 'text-berry' : 'text-ink'}`}>
              {liveCp} {lang === 'fr' ? 'PC' : 'CP'}
              {overCap && ` (> ${cap} !)`}
            </span>
            {megas.length > 0 && (
              <label className="inline-flex items-center gap-1.5 font-semibold">
                {t.battle_mega_form}
                <select
                  value={mega ?? ''}
                  onChange={(e) => patch({ mega: e.target.value || undefined, shadow: false, moves: undefined, iv: undefined, level: undefined })}
                  className="rounded-lg border border-field bg-card px-1.5 py-1 text-ink"
                >
                  <option value="">{t.battle_mega_normal}</option>
                  {megas.map((m) => (
                    <option key={m.speciesId} value={m.speciesId}>
                      {megaOptionLabel(m, lang, t.tag_mega)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasShadow && (
              <label className="inline-flex items-center gap-1.5 font-semibold text-shadow-ink">
                <input
                  type="checkbox"
                  checked={shadow}
                  onChange={(e) => patch({ shadow: e.target.checked, moves: undefined })}
                  className="h-4 w-4 accent-go"
                />
                <ShadowIcon size={15} />
                {t.tag_shadow}
              </label>
            )}
          </div>

          <label className="block">
            <span className="mb-1 block font-semibold text-ink-2">{t.move_fast}</span>
            <select
              value={currentMoves[0] ?? ''}
              onChange={(e) => patch({ moves: [e.target.value, ...currentMoves.slice(1)].filter(Boolean) })}
              className="min-h-10 w-full rounded-xl border border-field bg-card px-2.5 text-sm text-ink"
            >
              {sp.fastMoves.map((id) => {
                const raw = movesMap.get(id);
                const bm = raw ? toBattleMove(raw) : null;
                return (
                  <option key={id} value={id}>
                    {mvLabel(id)}
                    {bm ? ` · ${bm.turns}t (+${bm.energyGain}E)` : ''}
                  </option>
                );
              })}
            </select>
          </label>

          {(megaSlot ? [1, 2, 3] : [1, 2]).map((ci) => (
            <label key={ci} className="block">
              <span className="mb-1 block font-semibold text-ink-2">
                {ci === 3 ? t.battle_charged_mega : `${t.battle_charged} ${ci}`}
              </span>
              <select
                value={currentMoves[ci] ?? ''}
                onChange={(e) => {
                  const maxSlots = megaSlot ? 4 : 3;
                  const next = Array.from({ length: maxSlots }, (_, idxMv) => currentMoves[idxMv] ?? '');
                  next[0] = next[0] || sp.fastMoves[0]!;
                  next[ci] = e.target.value;
                  patch({ moves: [next[0]!, ...next.slice(1).filter(Boolean)] });
                }}
                className="min-h-10 w-full rounded-xl border border-field bg-card px-2.5 text-sm text-ink"
              >
                {ci >= 2 && <option value="">—</option>}
                {(ci === 3 ? (sp.extraChargedMoves ?? []) : sp.chargedMoves).map((id) => {
                  const raw = movesMap.get(id);
                  const cnt = raw && fastGain > 0 ? moveCounts(fastGain, raw.energy, 1)[0] : undefined;
                  return (
                    <option key={id} value={id}>
                      {mvLabel(id)} ({raw?.energy}E{cnt ? ` · ${cnt}×` : ''})
                    </option>
                  );
                })}
              </select>
            </label>
          ))}

          {/* IVs & presets */}
          <div className="rounded-xl bg-paper-2/60 p-2.5">
            <div className="mb-2 flex flex-wrap items-center gap-1">
              <span className="mr-auto font-semibold text-ink-2">IVs & {t.pvp_level}</span>
              <button
                type="button"
                onClick={() => patch({ iv: undefined, level: undefined })}
                className="rounded bg-card px-2 py-0.5 text-[11px] font-bold ring-1 ring-line"
              >
                {t.battle_iv_default}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!base) return;
                  const r1 = rankTable(pvp, base, cap, pvp.maxLevel)[0]!;
                  patch({ iv: r1.ivs, level: r1.level });
                }}
                className="rounded bg-card px-2 py-0.5 text-[11px] font-bold ring-1 ring-line"
              >
                {t.pvp_rank1_preset}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!base) return;
                  const fit = bestUnderCap(pvp, base, { atk: 15, def: 15, sta: 15 }, cap, pvp.maxLevel);
                  patch({ iv: { atk: 15, def: 15, sta: 15 }, level: fit.level });
                }}
                className="rounded bg-card px-2 py-0.5 text-[11px] font-bold ring-1 ring-line"
              >
                15/15/15
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['atk', 'def', 'sta'] as const).map((k) => (
                <label key={k} className="block">
                  <span className="block text-[10px] text-ink-3">
                    {k === 'atk' ? t.stat_atk : k === 'def' ? t.stat_def : lang === 'fr' ? 'PV' : 'HP'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={iv[k]}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(15, Number(e.target.value) || 0));
                      const nextIv = { ...iv, [k]: val };
                      const fit = base ? bestUnderCap(pvp, base, nextIv, cap, Math.min(maxSelectableLevel, pvp.maxLevel)) : null;
                      patch({ iv: nextIv, level: fit?.level ?? level });
                    }}
                    className="tnum min-h-9 w-full rounded-lg border border-field bg-card px-1 text-center font-bold text-ink"
                  />
                </label>
              ))}
              <label className="block">
                <span className="block text-[10px] text-ink-3">{t.pvp_level}</span>
                <input
                  type="number"
                  min={1}
                  max={maxSelectableLevel}
                  step={0.5}
                  value={level}
                  onChange={(e) => patch({ level: Math.max(1, Math.min(maxSelectableLevel, Number(e.target.value) || level)) })}
                  className="tnum min-h-9 w-full rounded-lg border border-field bg-card px-1 text-center font-bold text-ink"
                />
              </label>
            </div>
          </div>

          <p className="text-[11px] text-ink-3">* {t.pvp_legacy_move}</p>

          <Button tone="primary" className="w-full" onClick={onClose}>
            OK
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** Match a PvPoke speciesId (e.g. `marowak_alolan_shadow`, `stunfisk_galarian`, `groudon_primal`, `azumarill`) to our `PvpPokemon`. */
export function matchPvpPokemonBySlug(pvp: PvpData, rawId: string): PvpPokemon | undefined {
  const clean = rawId
    .toLowerCase()
    .replace(/_shadow$/, '')
    .replace(/_shadow_/, '_')
    .replace(/_(mega(_[xy])?|primal)$/, '')
    .trim();
  const regionMap: [string, string][] = [
    ['_alolan', 'ALOLA'],
    ['_galarian', 'GALARIAN'],
    ['_hisuian', 'HISUIAN'],
    ['_paldean', 'PALDEA'],
    ['_origin', 'ORIGIN'],
    ['_altered', 'ALTERED'],
    ['_therian', 'THERIAN'],
    ['_incarnate', 'INCARNATE'],
    ['_defense', 'DEFENSE'],
    ['_attack', 'ATTACK'],
    ['_speed', 'SPEED'],
    ['_armored', '.fA'],
    ['_crowned_sword', 'CROWNED_SWORD'],
    ['_crowned_shield', 'CROWNED_SHIELD'],
    ['_dusk_mane', 'DUSK_MANE'],
    ['_dawn_wings', 'DAWN_WINGS'],
    ['_rapid_strike', 'RAPID_STRIKE'],
    ['_single_strike', 'SINGLE_STRIKE'],
    ['_full_belly', 'FULL_BELLY'],
    ['_resolute', 'RESOLUTE'],
    ['_ordinary', 'ORDINARY'],
    ['_complete', '.fCOMPLETE'],
    ['_standard', '.fSTANDARD'],
    ['_black', 'BLACK'],
    ['_white', 'WHITE'],
    ['_trash', 'TRASH'],
    ['_sandy', 'SANDY'],
    ['_plant', 'PLANT'],
    ['_aria', 'ARIA'],
    ['_burn', 'BURN'],
    ['_chill', 'CHILL'],
    ['_douse', 'DOUSE'],
    ['_shock', 'SHOCK'],
    ['_hero', 'HERO'],
    ['_female', 'FEMALE'],
  ];
  let baseSlug = clean;
  let formHint = '';
  for (const [suf, tok] of regionMap) {
    if (baseSlug.endsWith(suf)) {
      baseSlug = baseSlug.slice(0, -suf.length);
      formHint = tok;
      break;
    }
  }
  const nb = normalize(baseSlug.replace(/_/g, ' '));
  const candidates = pvp.pokemon.filter((p) => {
    const enBase = normalize(p.name.en.replace(/ \(.*\)$/, ''));
    const frBase = normalize((p.name.fr ?? '').replace(/ \(.*\)$/, ''));
    return enBase === nb || frBase === nb || enBase.replace(/[^a-z0-9]/g, '') === baseSlug.replace(/[^a-z0-9]/g, '');
  });
  if (!candidates.length) {
    const full = normalize(clean.replace(/_/g, ' '));
    return pvp.pokemon.find((p) => normalize(`${p.name.en} ${p.name.fr ?? ''}`).includes(full));
  }
  if (formHint) {
    const exact = formHint.startsWith('.')
      ? candidates.find((p) => p.key.toUpperCase().endsWith(formHint.toUpperCase()))
      : candidates.find((p) => p.key.toUpperCase().endsWith(`.F${formHint}`));
    if (exact) return exact;
    const hit = candidates.find((p) => p.key.toUpperCase().includes(formHint.replace(/^\./, '')));
    if (hit) return hit;
  }
  return candidates.find((p) => !p.key.includes('.f')) ?? candidates[0];
}

/** Modal sheet to import or export PvPoke / GO Battle Log CSV team strings (3 or 6 Pokémon). */
export function PvpokeCsvSheet({
  open,
  maxSlots,
  currentResolved,
  pvp,
  onClose,
  onImport,
}: {
  open: boolean;
  maxSlots: 3 | 6;
  currentResolved: ArenaFighterMeta[];
  pvp: PvpData;
  onClose: () => void;
  onImport: (slots: (SlotSpec | null)[]) => void;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const exportText = useMemo(
    () =>
      exportPvpokeCsv(
        currentResolved.map((m) => ({
          speciesId: m.speciesId,
          fast: m.fighter.fast.id,
          charged: m.fighter.charged.map((c) => c.id),
          level: m.fighter.level,
          iv: m.fighter.iv,
        })),
      ),
    [currentResolved],
  );

  const handleImport = () => {
    const parsed = parsePvpokeCsv(text);
    if (!parsed.length) {
      setErr(t.battle_csv_empty);
      return;
    }
    const matched: (SlotSpec | null)[] = Array.from({ length: maxSlots }, () => null);
    let count = 0;
    for (const line of parsed.slice(0, maxSlots)) {
      const p = matchPvpPokemonBySlug(pvp, line.speciesId);
      if (!p) continue;
      matched[count++] = {
        key: p.key,
        shadow: line.shadow,
        ...(line.fast && line.charged?.length ? { moves: [line.fast, ...line.charged] } : {}),
        ...(line.iv ? { iv: line.iv } : {}),
        ...(line.level ? { level: line.level } : {}),
      };
    }
    if (count === 0) {
      setErr(t.battle_csv_nomatch);
      return;
    }
    setErr(null);
    setText('');
    onImport(matched);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={t.battle_csv_title}>
      <div className="space-y-3 text-xs">
        {exportText && (
          <div className="rounded-xl bg-paper-2/70 p-2.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-bold text-ink-2">{t.battle_csv_export}</span>
              <CopyButton text={exportText} label={t.copy} className="min-h-7 px-2.5 text-[11px]" />
            </div>
            <pre className="tnum max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-card p-2 text-[10px] text-ink-2">
              {exportText}
            </pre>
          </div>
        )}
        <div>
          <label htmlFor="pvpoke-csv-input" className="mb-1 block font-bold text-ink-2">{t.battle_csv_import}</label>
          <p className="mb-1.5 text-[11px] text-ink-3">{t.battle_csv_hint}</p>
          <textarea
            id="pvpoke-csv-input"
            rows={5}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setErr(null);
            }}
            placeholder={'azumarill,BUBBLE,ICE_BEAM,PLAY_ROUGH\nmedicham,COUNTER,ICE_PUNCH,PSYCHIC\nskarmory,STEEL_WING,SKY_ATTACK,BRAVE_BIRD'}
            className="tnum w-full rounded-xl border border-field bg-card p-2.5 text-[16px] text-ink placeholder:text-ink-3 sm:text-[12px]"
          />
          {err && <p className="mt-1 font-semibold text-berry">{err}</p>}
        </div>
        <Button tone="primary" className="w-full" onClick={handleImport} disabled={!text.trim()}>
          {t.battle_csv_apply}
        </Button>
      </div>
    </Sheet>
  );
}

/** Snapshot non-null team slots with their resolved IVs, level, moveset, Shadow & Mega form so saved teams replay identically. */
export function snapshotTeamSlots(
  slots: (SlotSpec | null)[],
  resolved: ((ArenaFighterMeta & { form: PvpPokemon }) | null)[],
  cup = 'all',
): PvpTeamSlot[] {
  const out: PvpTeamSlot[] = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s) continue;
    const r = resolved[i];
    const mega = cup === 'mega' && s.mega ? s.mega : undefined;
    const shadow = !mega && !!s.shadow;
    const moves = r
      ? [r.fighter.fast.id, ...r.fighter.charged.map((c) => c.id)]
      : s.moves?.length
        ? s.moves
        : undefined;
    const iv = s.iv ?? r?.fighter.iv;
    const level = s.level ?? r?.fighter.level;
    out.push({
      key: s.key,
      ...(shadow ? { shadow: true } : {}),
      ...(mega ? { mega } : {}),
      ...(moves?.length ? { moves } : {}),
      ...(iv ? { iv: { atk: iv.atk, def: iv.def, sta: iv.sta } } : {}),
      ...(level ? { level } : {}),
    });
  }
  return out;
}

/** Reusable modal sheet to save a 3- or 6-Pokémon team with full IV, level, moveset, Shadow & Mega specs. */
export function SaveTeamSheet({
  open,
  league,
  defaultName,
  slots,
  onClose,
}: {
  open: boolean;
  league: League;
  defaultName: string;
  slots: PvpTeamSlot[];
  onClose: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const saveTeam = useSavePvpTeam();
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (open) setName(defaultName);
  }, [open, defaultName]);

  return (
    <Sheet open={open} onClose={onClose} title={t.pvp_save_team}>
      {open && (
        <form
          className="space-y-3"
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            const clean = name.trim();
            if (!clean || !slots.length) return;
            try {
              await saveTeam.mutateAsync({
                name: clean,
                league,
                members: slots.map((s) => s.key),
                slots,
              });
              toast(t.pvp_team_saved);
              onClose();
            } catch (err) {
              toast(errorMessage(t, err));
            }
          }}
        >
          <p className="text-xs text-ink-3">
            {lang === 'fr'
              ? 'Enregistre tes Pokémon avec leurs IV, niveau, attaques, statut Obscur et forme Méga.'
              : 'Saves your Pokémon with their IVs, level, moveset, Shadow status and Mega form.'}
          </p>
          <TextField
            label={t.pvp_team_name}
            placeholder={t.pvp_team_name_placeholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoFocus
          />
          <Button tone="primary" type="submit" className="w-full" disabled={saveTeam.isPending || !name.trim() || !slots.length}>
            {t.save}
          </Button>
        </form>
      )}
    </Sheet>
  );
}

/** Compact saved-team picker shown inside 3v3 & Show 6 battle boxes: loads full IV/moveset/Shadow/Mega builds in 1 tap. */
export function SavedTeamBar({
  teams,
  onPick,
  prefix = '',
}: {
  teams: PvpTeam[];
  onPick: (slots: PvpTeamSlot[], team: PvpTeam) => void;
  prefix?: string;
}) {
  const { lang } = useLang();
  if (!teams.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      <span className="text-[10px] font-bold text-ink-3">
        {lang === 'fr' ? 'Mes équipes :' : 'My teams:'}
      </span>
      {teams.length <= 4 ? (
        teams.map((st) => (
          <Chip
            key={st.id}
            onClick={() => onPick(teamToSlots(st), st)}
            className="min-h-7 px-2 text-[11px]"
          >
            {prefix}{st.name}
          </Chip>
        ))
      ) : (
        <select
          aria-label={lang === 'fr' ? 'Charger une de mes équipes' : 'Load one of my teams'}
          defaultValue=""
          onChange={(e) => {
            const hit = teams.find((x) => x.id === e.target.value);
            if (hit) onPick(teamToSlots(hit), hit);
            e.target.value = '';
          }}
          className="min-h-7 max-w-full rounded-full border border-field bg-card px-2.5 text-[11px] font-semibold text-ink"
        >
          <option value="">{lang === 'fr' ? `Choisir (${teams.length})…` : `Pick (${teams.length})…`}</option>
          {teams.map((st) => (
            <option key={st.id} value={st.id}>
              {prefix}{st.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
