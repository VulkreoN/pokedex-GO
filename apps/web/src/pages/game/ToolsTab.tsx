/** Game tab: the tools (counters, evolutions, costs, buddy, bottle caps). */

import { useEffect, useState } from 'react';
import { BottleCaps } from '../../components/BottleCaps.js';
import { useSearchParams } from 'react-router';
import { Chip } from '../../components/ui.js';
import { useT } from '../../lib/i18n.js';
import { BuddyTool, CostsTool, CountersTool, EvolutionsTool } from '../../components/GameTools.js';
import { VivillonHub } from '../../components/VivillonPostcards.js';
import { HiddenLeaf } from '../../components/ViridianNotebook.js';

const TOOL_IDS = ['counters', 'evolutions', 'costs', 'buddy', 'caps', 'vivillon'] as const;

type ToolId = (typeof TOOL_IDS)[number];

/** Small helpers for the game, one at a time, remembered in the URL so back from a Pokémon returns to the same tool. */
export function Tools() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const urlTool = TOOL_IDS.find((x) => x === params.get('tool')) ?? 'counters';
  // Local state updates synchronously on click (no React Router transition lag); URL syncs Back/Forward navigation.
  const [tool, setToolState] = useState<ToolId>(urlTool);
  useEffect(() => {
    setToolState(urlTool);
  }, [urlTool]);
  const setTool = (id: ToolId) => {
    setToolState(id);
    setParams(id === 'counters' ? { tab: 'tools' } : { tab: 'tools', tool: id }, { replace: true });
  };
  const tools: readonly [ToolId, string][] = [
    ['counters', t.tool_counters],
    ['evolutions', t.tool_evolutions],
    ['costs', t.tool_costs],
    ['buddy', t.tool_buddy],
    ['caps', t.tool_caps],
    ['vivillon', `🦋 ${t.tool_vivillon}`],
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        {tools.map(([id, label]) => <Chip key={id} active={tool === id} onClick={() => setTool(id)}>{label}</Chip>)}
      </div>
      {tool === 'counters' && <CountersTool />}
      {tool === 'evolutions' && <EvolutionsTool />}
      {tool === 'costs' && <CostsTool />}
      {tool === 'buddy' && (
        <>
          <BuddyTool />
          <div className="mt-3 flex justify-end px-1">
            <HiddenLeaf spot="buddy" />
          </div>
        </>
      )}
      {tool === 'caps' && <BottleCaps />}
      {tool === 'vivillon' && <VivillonHub initialPattern={params.get('pattern')} />}
    </>
  );
}
