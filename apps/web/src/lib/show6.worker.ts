/// <reference lib="webworker" />
import { loadShow6Model, show6ModelContext, show6Row, type BuffMode, type Fighter, type Show6Model } from '@mydexpogo/shared';
import { loadShow6ModelFile } from './show6Models.js';

/**
 * One worker per run: a new pair of rosters terminates the old workers, so messages need no run id.
 * - `model`: rows from the league's line model (trained on games of the strong bot), given the face-off table;
 * - `sim`: rows from 3v3 battles of the simulator's own bot, for a league without a model.
 */
export type Show6WorkerRequest =
  | { mode: 'model'; league: string; table: Float32Array; lines: number[] }
  | { mode: 'sim'; teamA: Fighter[]; teamB: Fighter[]; buffMode: BuffMode; lines: number[] };

export type Show6WorkerResponse =
  | { type: 'row'; line: number; row: number[] }
  | { type: 'error'; message: string };

const models = new Map<string, Show6Model>();

self.onmessage = async (event: MessageEvent<Show6WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.mode === 'model') {
      let model = models.get(req.league);
      if (!model) {
        const file = await loadShow6ModelFile(req.league);
        if (!file) throw new Error(`no Show 6 model for ${req.league}`);
        model = loadShow6Model(file);
        models.set(req.league, model);
      }
      // A few lines at a time, so progress shows while the rest is computed.
      const rowsOf = show6ModelContext(model, req.table);
      for (let k = 0; k < req.lines.length; k += 2) {
        const chunk = req.lines.slice(k, k + 2);
        rowsOf(chunk).forEach((row, i) => {
          const msg: Show6WorkerResponse = { type: 'row', line: chunk[i]!, row };
          self.postMessage(msg);
        });
      }
      return;
    }
    for (const line of req.lines) {
      const msg: Show6WorkerResponse = { type: 'row', line, row: show6Row(req.teamA, req.teamB, line, req.buffMode) };
      self.postMessage(msg);
    }
  } catch (err) {
    const msg: Show6WorkerResponse = { type: 'error', message: err instanceof Error ? err.message : String(err) };
    self.postMessage(msg);
  }
};
