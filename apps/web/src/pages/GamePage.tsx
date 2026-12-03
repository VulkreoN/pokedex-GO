import { BannerSlot } from '../components/BannerSlot.js';
import { HiddenCoin } from '../components/HiddenCoin.js';
import { PageTourButton } from '../components/PageTour.js';
import { useSearchParams } from 'react-router';
import { Chip, TopBar } from '../components/ui.js';
import { useT } from '../lib/i18n.js';
import { RocketTab } from '../components/GameTools.js';
import type { HuntSource } from '@mydexpogo/shared';
import type { RaidTier } from '../lib/live.js';
import { Eggs } from './game/EggsTab.js';
import { Events } from './game/EventsTab.js';
import { MyHuntsOverview, useLiveHunts } from './game/Hunts.js';
import { MaxBattles } from './game/MaxTab.js';
import { Raids } from './game/RaidsTab.js';
import { Research } from './game/ResearchTab.js';
import { EventSpawnsTab } from './game/SpawnsTab.js';
import { Tools } from './game/ToolsTab.js';
import { useNowMinute } from './game/shared.js';
import { useHouseFixes } from '../lib/houseFixes.js';

export type Tab = 'events' | 'hunts' | 'raids' | 'spawns' | 'max' | 'rocket' | 'research' | 'eggs' | 'tools';

const TABS: Tab[] = ['events', 'hunts', 'raids', 'spawns', 'max', 'rocket', 'research', 'eggs', 'tools'];

export const raidSource = (b: { tier: RaidTier }): HuntSource => (b.tier === 'mega' ? 'megaRaid' : b.tier.startsWith('shadow') ? 'shadowRaid' : 'raid');

export function GamePage() {
  const t = useT();
  const now = useNowMinute();
  // A manager's correction shows on every tab as soon as it is saved.
  useHouseFixes();
  // The tab lives in the URL: coming back from a Pokémon page lands on the same tab.
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((x) => x === params.get('tab')) ?? 'events';
  const setTab = (id: Tab) => setParams(id === 'events' ? {} : { tab: id }, { replace: true });
  const hunts = useLiveHunts(now);
  const labels: Record<Tab, string> = {
    events: t.tab_events,
    hunts: t.tab_hunts,
    raids: t.tab_raids,
    spawns: t.tab_spawns,
    max: t.tab_max,
    rocket: t.tab_rocket,
    research: t.tab_research,
    eggs: t.tab_eggs,
    tools: t.tab_tools,
  };
  return (
    <>
      <TopBar title={t.nav_game} actions={<PageTourButton page="game" />}>
        {/* Nine tabs scroll on phones, and wrap cleanly on desktop so every tab stays visible and clickable. */}
        <div className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-3 pb-2 [mask-image:linear-gradient(to_right,#000_88%,transparent)] [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:px-5 sm:[mask-image:none]" role="tablist">
          {TABS.map((id) => (
            <Chip
              key={id}
              role="tab"
              aria-selected={tab === id}
              active={tab === id}
              ref={(el) => { if (el && tab === id) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}
              onClick={() => setTab(id)}
            >
              {labels[id]}
              {id === 'hunts' && hunts.total > 0 && (
                <span className={`tnum rounded-full px-1.5 text-[11px] font-bold leading-4 ${tab === 'hunts' ? 'bg-white/25 text-white' : 'bg-go text-white'}`}>
                  {hunts.total > 99 ? '99+' : hunts.total}
                </span>
              )}
            </Chip>
          ))}
        </div>
      </TopBar>
      <main className="mx-auto max-w-6xl px-3 pb-24 sm:px-5">
        <BannerSlot page="game" />
        {tab === 'events' && <Events now={now} huntsTotal={hunts.total} onGoHunts={() => setTab('hunts')} />}
        {tab === 'hunts' && <MyHuntsOverview now={now} hunts={hunts} onGoTab={setTab} />}
        {tab === 'raids' && <Raids now={now} />}
        {tab === 'spawns' && <EventSpawnsTab now={now} />}
        {tab === 'max' && <MaxBattles now={now} />}
        {tab === 'rocket' && <RocketTab />}
        {tab === 'research' && <Research />}
        {tab === 'eggs' && <Eggs />}
        {tab === 'tools' && <Tools />}
        {tab !== 'tools' && (
          <div className="mt-8 flex items-center justify-center gap-1.5 text-xs text-ink-3">
            <p>{t.live_source}</p>
            <HiddenCoin spot="game" />
          </div>
        )}
      </main>
    </>
  );
}
