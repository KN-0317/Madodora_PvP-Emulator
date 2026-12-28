import type { GameDatabase, PartyPreset } from '../types';
import { runLossSearchBatch, type LossSearchChunkStats } from './lossSearch';

export type LossSearchWorkerInbound =
  | {
      type: 'setup';
      runId: number;
      db: GameDatabase;
      allyParty: PartyPreset;
      enemyParty: PartyPreset;
      baseSeed: number;
      initialSeed: number;
      maxRuns: number;
    }
  | {
      type: 'chunk';
      runId: number;
      startIdx: number;
      count: number;
    };

export type LossSearchWorkerOutbound =
  | {
      type: 'chunk_done';
      runId: number;
      stats: LossSearchChunkStats;
    }
  | {
      type: 'error';
      runId: number;
      message: string;
    };

interface MinimalWorkerScope {
  onmessage: ((ev: MessageEvent<LossSearchWorkerInbound>) => void) | null;
  postMessage: (msg: LossSearchWorkerOutbound) => void;
}

const workerScope = self as unknown as MinimalWorkerScope;

let cachedSetup: Extract<LossSearchWorkerInbound, { type: 'setup' }> | null = null;

workerScope.onmessage = (ev: MessageEvent<LossSearchWorkerInbound>) => {
  const msg = ev.data;
  if (msg.type === 'setup') {
    cachedSetup = msg;
    return;
  }

  if (msg.type === 'chunk') {
    if (!cachedSetup || cachedSetup.runId !== msg.runId) {
      return;
    }
    try {
      const stats = runLossSearchBatch(
        cachedSetup.db,
        cachedSetup.allyParty,
        cachedSetup.enemyParty,
        cachedSetup.baseSeed,
        cachedSetup.initialSeed,
        msg.startIdx,
        msg.count,
        cachedSetup.maxRuns,
      );
      workerScope.postMessage({
        type: 'chunk_done',
        runId: msg.runId,
        stats,
      });
    } catch (err) {
      workerScope.postMessage({
        type: 'error',
        runId: msg.runId,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
};
