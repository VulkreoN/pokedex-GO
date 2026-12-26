import { FixGuideSheet } from '../components/events/FixGuide.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Lang } from '@mydexpogo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Chip, CopyButton, HoldButton, PasswordField, Sheet, SwitchThumb, TopBar, buttonClass } from '../components/ui.js';
import { BannerSlot } from '../components/BannerSlot.js';
import { FriendQr } from '../components/FriendQr.js';
import { PushSettings } from '../components/PushSettings.js';
import { TrainerMedalsCard } from '../components/Medals.js';
import { InstallBanner } from '../components/InstallBanner.js';
import { PageTourButton, PageTourSheet } from '../components/PageTour.js';
import { useToast } from '../components/toast.js';
import { api } from '../lib/api.js';
import { useLogout, useMe } from '../lib/auth.js';
import { clearAccountClientState } from '../lib/persist.js';
import { disablePush } from '../lib/social.js';
import { useLang, useT } from '../lib/i18n.js';
import { useFriends, useLists, useMyPostcards } from '../lib/lists.js';
import { applyTheme, getTheme, useTheme, type Theme } from '../lib/theme.js';
import { errorMessage, fmtCode } from '../lib/errors.js';
import { useAdminStats, useDataStatus } from '../lib/admin.js';
import { playCgearBeep, playDeoxysPulse, playPoketchBeep, playSinnohFlute, playSuzu, playThemePreview, playUnovaChime, setFeedbackPref, useFeedbackPref } from '../lib/feedback.js';
import { DEOXYS_FORM_PREFS, JOHTO_GUARDIAN_META, JOHTO_GUARDIAN_PREFS, SECRET_TEAMS, SINNOH_POLE_META, SINNOH_POLE_PREFS, TEAMS, UNOVA_POLE_META, UNOVA_POLE_PREFS, UNOVA_SEASON_PREFS, isReleasedTeam, rollRandomFavoriteTeam, setCgearVisible, setDeoxysFormPref, setJohtoGuardianPref, setPoketchVisible, setRandomTeamMode, setSinnohPolePref, setTeam, setUnovaPolePref, setUnovaSeasonPref, TEAM_META, toggleFavoriteTeam, useCgearVisible, useDeoxysFormPref, useFavoriteTeams, useJohtoGuardianPref, usePoketchVisible, useRandomTeamMode, useSinnohPolePref, useTeam, useUnlockedTeams, useUnovaPolePref, useUnovaSeasonPref, type SecretTeam } from '../lib/team.js';
import { DPPT_SPRITE } from '../lib/sinnohQuest.js';
import { BW_SPRITE } from '../lib/unovaQuest.js';
import { emitEgg, isCryQuizUnlocked, markCryQuizUnlocked, noteThemeChange, onOpenCryQuiz, openCryQuiz } from '../lib/eggBus.js';
import { START_PAGES, setStartPage, useStartPage, type StartPage } from '../lib/startPage.js';
import { resetAllTours, useTourState } from '../lib/tour.js';

export function MePage() {
  const t = useT();
  const { lang, setLang } = useLang();
  const me = useMe();
  const logout = useLogout();
  const lists = useLists();
  const friends = useFriends();
  const postcards = useMyPostcards(!!me.data);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [theme, setTheme] = useState<Theme>(getTheme());
  const [deleting, setDeleting] = useState(false);
  const [changing, setChanging] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [delError, setDelError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [fixGuideOpen, setFixGuideOpen] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'prefs' ? 'prefs' : 'profile';
  const status = useDataStatus();
  const tour = useTourState();
  const isAdmin = me.data?.role === 'admin';
  const toast = useToast();

  const pick = (th: Theme) => { if (th !== theme) noteThemeChange(); setTheme(th); applyTheme(th); };
  const { dark } = useTheme();
  const team = useTeam();
  const unlockedTeams = useUnlockedTeams().filter((tm) => isAdmin || isReleasedTeam(tm));
  // Keep secret themes in a fixed order so clicking a preview or active theme never swaps tiles under the cursor.
  // Released secret themes require their medal for everyone (including admins); only unreleased test themes (holo) preview for admins.
  const secretVisible: SecretTeam[] = SECRET_TEAMS.filter(
    (tm) => (isAdmin && !isReleasedTeam(tm)) || (isReleasedTeam(tm) && (unlockedTeams.includes(tm) || tm === team)),
  );
  const deoxysForm = useDeoxysFormPref();
  const johtoGuardian = useJohtoGuardianPref();
  const sinnohPole = useSinnohPolePref();
  const poketchVisible = usePoketchVisible();
  const unovaPole = useUnovaPolePref();
  const unovaSeason = useUnovaSeasonPref();
  const cgearVisible = useCgearVisible();
  const favTeams = useFavoriteTeams(isAdmin);
  const randomMode = useRandomTeamMode();
  const startPage = useStartPage();
  const startPageLabels: Record<StartPage, string> = {
    '/dex': t.nav_dex,
    '/lists': t.nav_lists,
    '/lists/last': t.start_page_last_list,
    '/game': t.nav_game,
    '/pvp': t.nav_pvp,
    '/friends': t.nav_friends,
  };
  const totalEntries = (lists.data ?? []).reduce((n, l) => n + l.entryCount, 0);
  const totalDone = (lists.data ?? []).reduce((n, l) => n + l.doneCount, 0);

  return (
    <>
      <TopBar title={t.nav_me} actions={<PageTourButton page="me" />}>
        <div className="mx-auto flex max-w-6xl gap-2 px-3 pb-2 sm:px-5" role="tablist">
          <Chip role="tab" aria-selected={tab === 'profile'} active={tab === 'profile'} onClick={() => setParams({}, { replace: true })}>
            {t.me_tab_profile}
          </Chip>
          <Chip role="tab" aria-selected={tab === 'prefs'} active={tab === 'prefs'} onClick={() => setParams({ tab: 'prefs' }, { replace: true })}>
            {t.me_tab_prefs}
          </Chip>
        </div>
      </TopBar>
      <main className="mx-auto max-w-6xl space-y-6 px-3 pb-24 sm:px-5">
        <BannerSlot page="me" />
        {tab === 'profile' ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
            <div className="space-y-6">
              {me.data ? (
                <section className="card p-4">
                  <div className="flex items-center gap-2 text-[22px] font-bold">{me.data.username} {me.data.role !== 'user' && <Badge tone="grass">{t[`role_${me.data.role}`]}</Badge>}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="tnum text-sm text-ink-2">{t.my_code} · {fmtCode(me.data.friendCode)}</span>
                    <CopyButton text={me.data.friendCode} className="min-h-8 px-2.5 text-xs" />
                    <Button tone="ghost" className="min-h-8 bg-paper-2 px-2.5 text-xs" aria-expanded={showQr} onClick={() => setShowQr((v) => !v)}>
                      {showQr ? t.qr_hide : 'QR'}
                    </Button>
                  </div>
                  {showQr && (
                    <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl bg-paper-2/60 p-3">
                      <FriendQr code={me.data.friendCode} size={160} />
                      <p className="text-center text-xs text-ink-2">{t.qr_show_hint}</p>
                    </div>
                  )}
                  {(lists.data || friends.data) && (
                    <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-semibold">
                      {lists.data && (
                        <Link to="/lists" className="tnum rounded-full bg-paper-2 px-2.5 py-1 text-ink-2 hover:text-ink">
                          {t.me_stats_lists(lists.data.length)}{totalEntries > 0 ? ` · ${t.progress(totalDone, totalEntries)}` : ''}
                        </Link>
                      )}
                      {friends.data && (
                        <Link to="/friends" className="tnum rounded-full bg-paper-2 px-2.5 py-1 text-ink-2 hover:text-ink">
                          {t.me_stats_friends(friends.data.length)}
                        </Link>
                      )}
                      {postcards.data && (
                        <Link to="/game?tab=tools&tool=vivillon" className="tnum rounded-full bg-paper-2 px-2.5 py-1 text-ink-2 hover:text-ink">
                          🦋 {t.me_stats_postcards(postcards.data.length)}
                        </Link>
                      )}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={async () => { await logout.mutateAsync(); navigate('/login'); }}>{t.logout}</Button>
                    <Button tone="ghost" onClick={() => { setPwError(null); setChanging(true); }}>{t.change_password}</Button>
                  </div>
                </section>
              ) : me.isPending ? (
                <section className="card p-6 text-center text-sm text-ink-2">…</section>
              ) : me.isError ? (
                <section className="card p-4">
                  <p className="font-bold">{lang === 'fr' ? 'Connexion au serveur interrompue' : 'Connection interrupted'}</p>
                  <p className="mt-1 text-sm text-ink-2">
                    {lang === 'fr'
                      ? 'Impossible de vérifier ta session pour le moment.'
                      : 'Unable to check your session right now.'}
                  </p>
                  <Button tone="primary" className="mt-3" onClick={() => void me.refetch()}>
                    {lang === 'fr' ? 'Réessayer' : 'Try again'}
                  </Button>
                </section>
              ) : (
                <section className="sky-header rounded-card p-4">
                  <h2 className="text-[22px] font-bold leading-tight">{t.welcome_title}</h2>
                  <p className="muted mt-1 text-sm">{t.welcome_text}</p>
                  <Link to="/login" className={buttonClass('primary', 'mt-3')}>{t.login}</Link>
                </section>
              )}
              {isAdmin && <AdminCard />}
              {(me.data?.role === 'manager' || me.data?.role === 'admin') && (
                <Link to="/review" className="card flex items-center gap-3 p-4">
                  <span className="flex-1">
                    <span className="block font-bold">{t.review_title}</span>
                    <span className="block text-sm text-ink-2">{t.review_pending(status.data?.feed?.pending ?? 0)}</span>
                  </span>
                  {(status.data?.feed?.pending ?? 0) > 0 && <span className="tnum rounded-full bg-berry px-2 py-0.5 text-xs font-bold text-on-berry">{status.data?.feed?.pending}</span>}
                  <span className="text-ink-3">›</span>
                </Link>
              )}
            </div>

            <div className="space-y-6">
              {me.data && <TrainerMedalsCard />}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <InstallBanner dismissible={false} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
              <div className="space-y-6">
                {me.data && <PushSettings />}
                <FeedbackSettings />
              </div>

              <div className="space-y-6">
                {me.data && (
                  <section>
                    <h2 className="mb-1 text-base font-bold">{t.start_page}</h2>
                    <p className="mb-2 text-xs text-ink-3">{t.start_page_hint}</p>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.start_page}>
                      {START_PAGES.map((p) => (
                        <Chip key={p} active={startPage === p} onClick={() => setStartPage(p)}>{startPageLabels[p]}</Chip>
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <h2 className="mb-2 text-base font-bold">{t.language}</h2>
                  <div className="flex gap-2">
                    {(['fr', 'en'] as Lang[]).map((l) => (
                      <Chip key={l} active={lang === l} onClick={() => setLang(l)}>{l === 'fr' ? 'Français' : 'English'}</Chip>
                    ))}
                  </div>
                </section>

                <section>
                  <h2 className="mb-2 text-base font-bold">{t.theme}</h2>
                  <div className="flex gap-2">
                    {(['auto', 'light', 'dark'] as Theme[]).map((th) => (
                      <Chip key={th} active={theme === th} onClick={() => pick(th)}>{{ auto: t.theme_auto, light: t.theme_light, dark: t.theme_dark }[th]}</Chip>
                    ))}
                  </div>
                  <div className="mt-4 mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink-2">{t.team_colour}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip
                        active={randomMode}
                        aria-pressed={randomMode}
                        onClick={() => {
                          const next = !randomMode;
                          const picked = setRandomTeamMode(next, isAdmin);
                          if (picked) {
                            playThemePreview(picked);
                            toast(t.team_random_picked(t.team_names[picked]));
                          }
                        }}
                        className="min-h-8 px-2.5 text-xs"
                      >
                        <span aria-hidden="true">🎲</span>
                        <span>{t.team_random_mode}</span>
                        {favTeams.length > 0 && (
                          <span className="tnum rounded-full bg-black/10 px-1.5 py-0.2 text-[10px] font-bold dark:bg-white/15">
                            ★ {favTeams.length}
                          </span>
                        )}
                      </Chip>
                      {(randomMode || favTeams.length >= 2) && (
                        <Button
                          tone="quiet"
                          className="min-h-8 px-2.5 text-xs"
                          onClick={() => {
                            const picked = rollRandomFavoriteTeam(isAdmin);
                            if (picked) {
                              playThemePreview(picked);
                              toast(t.team_random_picked(t.team_names[picked]));
                            }
                          }}
                        >
                          ↻ {t.team_random_reroll}
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="mb-2 text-[11px] text-ink-3">{t.team_random_hint}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4" role="group" aria-label={t.team_colour}>
                    {[...TEAMS, ...secretVisible].map((tm) => {
                      const p = TEAM_META[tm].preview;
                      const active = team === tm;
                      const isFav = favTeams.includes(tm);
                      const isPreview = isAdmin && !isReleasedTeam(tm);
                      const isSecretTheme = !isPreview && (SECRET_TEAMS as string[]).includes(tm);
                      return (
                        <div
                          key={tm}
                          className={`card relative flex flex-col overflow-hidden p-0 transition ${active ? 'ring-2 ring-go' : isSecretTheme ? 'ring-1 ring-amber-400/60' : isPreview ? 'opacity-80 ring-1 ring-ink-3/40 hover:opacity-100' : ''}`}
                        >
                          <button
                            type="button"
                            aria-pressed={active && !randomMode}
                            onClick={() => {
                              setTeam(tm);
                              playThemePreview(tm);
                            }}
                            title={isPreview ? t.admin_theme_preview : undefined}
                            className="flex flex-1 cursor-pointer flex-col text-left transition hover:brightness-[0.98] active:scale-[0.98]"
                          >
                            <div className="flex h-10 w-full flex-col justify-between p-1.5 pr-8" style={{ background: dark ? p.darkPaper : p.paper }}>
                              <div className="h-3 w-full rounded-sm" style={{ background: `linear-gradient(135deg, ${dark ? (p.darkTop ?? p.top) : p.top}, ${dark ? (p.darkBottom ?? p.bottom) : p.bottom})` }} />
                              <div className="flex items-center gap-1">
                                <span className="h-2.5 w-8 rounded-full" style={{ background: dark ? p.darkAccent : p.accent }} />
                                <span className="h-2 w-4 rounded-full opacity-35" style={{ background: dark ? '#fff' : '#000' }} />
                              </div>
                            </div>
                            <div className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold">
                              {isSecretTheme && <span className="shrink-0 text-[11px]" aria-hidden="true">✨</span>}
                              {isPreview && <span className="shrink-0 text-[11px]" aria-hidden="true">👁</span>}
                              <span className="min-w-0 flex-1 truncate">{t.team_names[tm]}</span>
                              {active && <span className="text-go-ink" aria-hidden="true">{randomMode ? '🎲' : '✓'}</span>}
                            </div>
                          </button>
                          <button
                            type="button"
                            aria-pressed={isFav}
                            aria-label={isFav ? t.team_fav_remove(t.team_names[tm]) : t.team_fav_add(t.team_names[tm])}
                            title={isFav ? t.team_fav_remove(t.team_names[tm]) : t.team_fav_add(t.team_names[tm])}
                            onClick={() => toggleFavoriteTeam(tm)}
                            className={`absolute right-1 top-1 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-xs transition duration-150 active:scale-90 ${
                              isFav
                                ? 'bg-amber-400 text-stone-950 shadow-xs'
                                : 'bg-black/20 text-white/80 hover:bg-black/35 hover:text-white'
                            }`}
                          >
                            {isFav ? '★' : '☆'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {team === 'deoxys' && (
                    <div className="card mt-3 p-3">
                      <p className="text-xs font-bold">{t.deoxys_form_title}</p>
                      <p className="mb-2 text-[11px] text-ink-3">{t.deoxys_form_hint}</p>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.deoxys_form_title}>
                        {DEOXYS_FORM_PREFS.map((f) => (
                          <Chip
                            key={f}
                            active={deoxysForm === f}
                            onClick={() => {
                              setDeoxysFormPref(f);
                              playDeoxysPulse(f === 'auto' ? 'normal' : f);
                            }}
                            className="min-h-8 px-2.5 text-xs"
                          >
                            {f !== 'auto' ? (
                              <img
                                src={`/icons/team-deoxys-${f}${dark ? '' : '-shiny'}.png`}
                                alt=""
                                className="h-4 w-4 object-contain"
                              />
                            ) : (
                              <span aria-hidden="true">☄️</span>
                            )}
                            {t.deoxys_forms[f]}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  )}
                  {team === 'hooh' && (
                    <div className="card mt-3 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="johto-serif text-xs font-bold">{t.johto_guardian_title}</p>
                          <p className="mb-2 text-[11px] text-ink-3">{t.johto_guardian_hint}</p>
                        </div>
                        <span className="johto-daisen hidden border-l border-line/70 pl-1.5 text-[9px] font-bold text-ink-3 sm:inline" aria-hidden="true">
                          城都六神
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.johto_guardian_title}>
                        {JOHTO_GUARDIAN_PREFS.map((g) => (
                          <Chip
                            key={g}
                            active={johtoGuardian === g}
                            onClick={() => {
                              setJohtoGuardianPref(g);
                              playSuzu(g === 'auto' ? 'lugia' : g);
                            }}
                            className="min-h-8 px-2.5 text-xs"
                          >
                            {g !== 'auto' ? (
                              <img
                                src={`/icons/team-${g}.png`}
                                alt=""
                                className="h-4 w-4 object-contain"
                              />
                            ) : (
                              <span aria-hidden="true">🔔</span>
                            )}
                            <span>{t.johto_guardians[g]}</span>
                            {g !== 'auto' && (
                              <span className="johto-serif text-[10px] font-black opacity-75" aria-hidden="true">
                                {JOHTO_GUARDIAN_META[g].kanji}
                              </span>
                            )}
                            {g !== 'auto' && johtoGuardian === 'auto' && (
                              <span className="text-[10px] opacity-65">{t.johto_tabs[g]}</span>
                            )}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  )}
                  {team === 'sinnoh' && (
                    <div className="card mt-3 space-y-2.5 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold">{t.sinnoh_pole_title}</p>
                          <p className="text-[11px] text-ink-3">{t.sinnoh_pole_hint}</p>
                        </div>
                        <span className="rounded bg-paper-2 px-1.5 py-0.5 font-mono text-[10px] font-black text-ink-2">
                          DPPt
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.sinnoh_pole_title}>
                        {SINNOH_POLE_PREFS.map((p) => (
                          <Chip
                            key={p}
                            active={sinnohPole === p}
                            onClick={() => {
                              setSinnohPolePref(p);
                              playPoketchBeep('tap');
                              if (p !== 'auto') playSinnohFlute(p, 0.85);
                            }}
                            className="min-h-8 px-2.5 text-xs"
                          >
                            {p !== 'auto' ? (
                              <img
                                src={DPPT_SPRITE(dark ? SINNOH_POLE_META[p].dexDark : SINNOH_POLE_META[p].dexLight)}
                                alt=""
                                className="pk-pixel h-5 w-5 object-contain"
                              />
                            ) : (
                              <span aria-hidden="true">✦</span>
                            )}
                            <span>{t.sinnoh_poles[p]}</span>
                            {p !== 'auto' && sinnohPole === 'auto' && (
                              <span className="text-[10px] opacity-65">{t.sinnoh_tabs[p]}</span>
                            )}
                          </Chip>
                        ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2">
                        <span className="text-xs font-semibold text-ink-2">⌚ {t.sinnoh_poketch_toggle}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={poketchVisible}
                          onClick={() => {
                            const next = !poketchVisible;
                            setPoketchVisible(next);
                            playPoketchBeep(next ? 'next' : 'prev');
                          }}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                            poketchVisible ? 'border-go bg-go' : 'border-line bg-paper-2'
                          }`}
                        >
                          <SwitchThumb on={poketchVisible} />
                        </button>
                      </div>
                    </div>
                  )}
                  {team === 'unova' && (
                    <div className="card mt-3 space-y-2.5 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold">{t.unova_pole_title}</p>
                          <p className="text-[11px] text-ink-3">{t.unova_pole_hint}</p>
                        </div>
                        <span className="rounded bg-paper-2 px-1.5 py-0.5 font-mono text-[10px] font-black text-ink-2">
                          B&amp;W
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.unova_pole_title}>
                        {UNOVA_POLE_PREFS.map((p) => (
                          <Chip
                            key={p}
                            active={unovaPole === p}
                            onClick={() => {
                              setUnovaPolePref(p);
                              playCgearBeep('ok');
                              if (p !== 'auto') playUnovaChime(p, 0.85);
                            }}
                            className="min-h-8 px-2.5 text-xs"
                          >
                            {p !== 'auto' ? (
                              <img
                                src={BW_SPRITE(dark ? UNOVA_POLE_META[p].dexDark : UNOVA_POLE_META[p].dexLight)}
                                alt=""
                                className="pk-pixel h-5 w-5 object-contain"
                              />
                            ) : (
                              <span aria-hidden="true">⬡</span>
                            )}
                            <span>{t.unova_poles[p]}</span>
                            {p !== 'auto' && unovaPole === 'auto' && (
                              <span className="text-[10px] opacity-65">{t.unova_tabs[p]}</span>
                            )}
                          </Chip>
                        ))}
                      </div>
                      <div className="space-y-1.5 border-t border-line/70 pt-2">
                        <p className="text-[11px] font-bold text-ink-2">{t.unova_season_title}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {UNOVA_SEASON_PREFS.map((s) => (
                            <Chip
                              key={s}
                              active={unovaSeason === s}
                              onClick={() => {
                                setUnovaSeasonPref(s);
                                playCgearBeep('next');
                              }}
                              className="min-h-7 px-2 text-[11px]"
                            >
                              {t.unova_seasons[s]}
                            </Chip>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2">
                        <span className="text-xs font-semibold text-ink-2">⬡ {t.unova_cgear_toggle}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={cgearVisible}
                          onClick={() => {
                            const next = !cgearVisible;
                            setCgearVisible(next);
                            playCgearBeep(next ? 'ok' : 'prev');
                          }}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                            cgearVisible ? 'border-go bg-go' : 'border-line bg-paper-2'
                          }`}
                        >
                          <SwitchThumb on={cgearVisible} />
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Unified Help & Guided Tours card */}
                <section className="card p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky/15 text-lg" aria-hidden="true">🧭</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{t.me_help_title}</p>
                      <p className="text-xs text-ink-2">{t.tour_me_hint(tour.seenCount, tour.totalCount)}</p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <Button tone="quiet" className="min-h-9 px-3 text-xs" onClick={() => setGuideOpen(true)}>
                          {t.tour_me_browse}
                        </Button>
                        <Button
                          tone="ghost"
                          className="min-h-9 px-3 text-xs"
                          onClick={() => {
                            resetAllTours();
                            toast(t.tour_me_enabled_toast);
                          }}
                        >
                          {t.tour_me_enable}
                        </Button>
                        {me.data && (
                          <Link to="/welcome" className={buttonClass('ghost', 'min-h-9 px-3 text-xs')}>
                            {t.welcome_replay}
                          </Link>
                        )}
                        {(me.data?.role === 'manager' || me.data?.role === 'admin') && (
                          <Button tone="ghost" className="min-h-9 px-3 text-xs" onClick={() => setFixGuideOpen(true)}>
                            📘 {t.me_fix_guide}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                <Link to="/about" className="card flex items-center gap-3 p-3 transition hover:brightness-[0.98] active:scale-[0.99]">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper-2 text-lg" aria-hidden="true">ℹ️</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t.about_title}</span>
                    <span className="block text-sm text-ink-2">{t.about_link_hint}</span>
                  </span>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-3" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                </Link>
              </div>
            </div>
            {/* Out of the way, at the very end of preferences. */}
            {me.data && (
              <div className="pt-2 text-center">
                <button type="button" onClick={() => { setDelError(null); setDeleting(true); }} className="text-sm font-semibold text-berry hover:underline">{t.delete_account}</button>
              </div>
            )}
          </div>
        )}
      </main>
      <PageTourSheet open={guideOpen} initialPage="dex" onClose={() => setGuideOpen(false)} />
      <FixGuideSheet open={fixGuideOpen} onClose={() => setFixGuideOpen(false)} />
      <Sheet open={changing} onClose={() => setChanging(false)} title={t.change_password}>
        {changing && (
          <div className="space-y-3">
            <PasswordField label={t.current_password} value={curPw} onChange={(e) => { setCurPw(e.target.value); setPwError(null); }} autoComplete="current-password" />
            <PasswordField label={t.new_password} value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" minLength={8} />
            <PasswordField label={t.password_confirm} value={newPw2} onChange={(e) => setNewPw2(e.target.value)} autoComplete="new-password" minLength={8} aria-invalid={!!newPw2 && newPw2 !== newPw} />
            {!!newPw2 && newPw2 !== newPw && <p role="alert" className="text-sm text-berry">{t.password_mismatch}</p>}
            {pwError && <p role="alert" className="text-sm text-berry">{pwError}</p>}
            <Button tone="primary" className="w-full" disabled={!curPw || newPw.length < 8 || newPw2 !== newPw} onClick={async () => {
              setPwError(null);
              try {
                await api('/auth/password', { body: { current: curPw, password: newPw } });
                toast(t.password_changed); setChanging(false); setCurPw(''); setNewPw(''); setNewPw2('');
              } catch (err) { setPwError(errorMessage(t, err)); }
            }}>{t.save}</Button>
          </div>
        )}
      </Sheet>
      <Sheet open={deleting} onClose={() => setDeleting(false)} title={t.delete_account}>
        {deleting && (
          <>
            <p className="mb-3 text-sm text-ink-2">{t.confirm_delete_account}</p>
            <PasswordField label={t.password} value={password} onChange={(e) => { setPassword(e.target.value); setDelError(null); }} autoComplete="current-password" />
            {delError && <p role="alert" className="mt-2 text-sm text-berry">{delError}</p>}
            <HoldButton
              className="mt-3 w-full"
              disabled={!password}
              onConfirm={async () => {
                setDelError(null);
                try {
                  await disablePush().catch(() => {});
                  await api('/auth/me', { method: 'DELETE', body: { password } });
                  await clearAccountClientState(qc);
                  qc.setQueryData(['me'], null);
                  setDeleting(false);
                  navigate('/');
                } catch (err) {
                  setDelError(errorMessage(t, err));
                }
              }}
            >
              {t.delete_account}
            </HoldButton>
          </>
        )}
      </Sheet>
    </>
  );
}

/** Admins: the way into the panel, with what waits for them. */
function AdminCard() {
  const t = useT();
  const stats = useAdminStats();
  const waiting = (stats.data?.openReports ?? 0) + (stats.data?.errorsToday ?? 0);
  return (
    <Link to="/admin" className="sky-header flex items-center gap-3 rounded-card p-4 hover:brightness-105">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold">{t.admin_panel}</span>
        <span className="muted block text-sm">{t.admin_panel_hint}</span>
      </span>
      {waiting > 0 && <span className="tnum rounded-full bg-berry px-2 py-0.5 text-sm font-bold text-on-berry">{waiting}</span>}
    </Link>
  );
}

/** Sounds and vibrations on ticks, saved on this device (+ secret 5-tap entry to the Cry Quiz arena). */
function FeedbackSettings() {
  const t = useT();
  const sounds = useFeedbackPref('sounds');
  const haptics = useFeedbackPref('haptics');
  const [quizUnlocked, setQuizUnlocked] = useState(isCryQuizUnlocked);
  const [wiggle, setWiggle] = useState(0);
  const tapsRef = useRef<number[]>([]);

  useEffect(() => onOpenCryQuiz(() => setQuizUnlocked(true)), []);

  const tapSoundsSecret = (): boolean => {
    const now = Date.now();
    tapsRef.current = [...tapsRef.current.filter((ts) => now - ts < 4000), now];
    if (tapsRef.current.length === 3 || tapsRef.current.length === 4) {
      setWiggle((n) => n + 1);
    }
    if (tapsRef.current.length >= 5) {
      tapsRef.current = [];
      setFeedbackPref('sounds', true);
      markCryQuizUnlocked();
      setQuizUnlocked(true);
      emitEgg('cry_quiz');
      return true;
    }
    return false;
  };

  return (
    <section aria-label={t.feedback_title} className="card divide-y divide-line overflow-hidden">
      <div className="flex w-full items-center gap-2.5 px-3 py-2.5">
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => { tapSoundsSecret(); }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-paper-2/80 text-ink-2 transition hover:text-ink active:scale-95"
        >
          <svg
            key={wiggle}
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={wiggle > 0 ? 'cry-wiggle' : ''}
          >
            <path d="M11 5 6 9H2v6h4l5 4V5Z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M19 5a10 10 0 0 1 0 14" />
          </svg>
        </button>
        <button
          type="button"
          aria-pressed={sounds}
          onClick={() => {
            if (!tapSoundsSecret()) setFeedbackPref('sounds', !sounds);
          }}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t.feedback_sounds}</span>
            <span className="block text-xs text-ink-3">{t.feedback_sounds_hint}</span>
          </span>
          <SwitchThumb on={sounds} />
        </button>
      </div>
      {'vibrate' in navigator && (
        <button type="button" aria-pressed={haptics} onClick={() => setFeedbackPref('haptics', !haptics)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t.feedback_haptics}</span>
            <span className="block text-xs text-ink-3">{t.feedback_haptics_hint}</span>
          </span>
          <SwitchThumb on={haptics} />
        </button>
      )}
      {quizUnlocked && (
        <button
          type="button"
          onClick={() => openCryQuiz()}
          className="pop flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-paper-2/50 active:scale-[0.99]"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-go-soft text-base" aria-hidden="true">🎧</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t.cry_quiz_title}</span>
            <span className="block text-xs text-ink-3">{t.cry_quiz_shortcut_hint}</span>
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-3" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </button>
      )}
    </section>
  );
}
