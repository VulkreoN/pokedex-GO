/// <reference lib="webworker" />
import { solveMcts3v3, type BuffMode, type Fighter, type MctsResult } from '@mydexpogo/shared';

export interface MctsWorkerRequest {
  runId: number;
  teamA: Fighter[];
  teamB: Fighter[];
  shields: [number, number];
  buffMode: BuffMode;
  iterations: number;
  useNn: boolean;
  seed: number;
}

export type MctsWorkerResponse =
  | { type: 'progress'; runId: number; done: number; total: number; winRateA: number }
  | { type: 'done'; runId: number; result: MctsResult }
  | { type: 'error'; runId: number; message: string };

self.onmessage = (event: MessageEvent<MctsWorkerRequest>) => {
  const { runId, teamA, teamB, shields, buffMode, iterations, useNn, seed } = event.data;
  try {
    const result = solveMcts3v3(teamA, teamB, {
      shields,
      buffMode,
      iterations,
      useNn,
      seed,
      onProgress: (done, total, winRateA) => {
        const msg: MctsWorkerResponse = { type: 'progress', runId, done, total, winRateA };
        self.postMessage(msg);
      },
    });
    const doneMsg: MctsWorkerResponse = { type: 'done', runId, result };
    self.postMessage(doneMsg);
  } catch (err) {
    const errMsg: MctsWorkerResponse = {
      type: 'error',
      runId,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(errMsg);
  }
};
