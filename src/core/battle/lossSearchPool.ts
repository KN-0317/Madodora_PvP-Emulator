import type { GameDatabase, PartyPreset } from '../types';
import {
  createEmptyLossSearchStats,
  finalizeLossSearchSummary,
  isBetterLowestScoreWinRun,
  mergeLossSearchStats,
  runLossSearchBatch,
  sliceDatabaseForMatchup,
  type LossSearchSummary,
} from './lossSearch';
import type { LossSearchWorkerInbound, LossSearchWorkerOutbound } from './lossSearchWorker';

const INITIAL_CHUNK_SIZE = 10;
const STEADY_CHUNK_SIZE = 20;
const PROGRESS_THROTTLE_MS = 50;
const MAX_WORKERS = 32;

export interface LossSearchProgressInfo {
  tried: number;
  max: number;
  workers: number;
}

export interface StartLossSearchOptions {
  db: GameDatabase;
  allyParty: PartyPreset;
  enemyParty: PartyPreset;
  baseSeed: number;
  initialSeed: number;
  maxRuns: number;
  workerCount?: number;
  onProgress: (info: LossSearchProgressInfo) => void;
  onComplete: (summary: LossSearchSummary) => void;
  onError?: (message: string) => void;
}

export interface LossSearchHandle {
  /** Stops the search and returns the partial cancelled summary (or null if already finished). */
  cancel: () => LossSearchSummary | null;
}

export function getDefaultLossSearchWorkerCount(): number {
  if (typeof navigator === 'undefined' || typeof navigator.hardwareConcurrency !== 'number') {
    return 1;
  }
  const hc = navigator.hardwareConcurrency;
  if (!Number.isFinite(hc) || hc < 2) return 1;
  return Math.min(MAX_WORKERS, Math.floor(hc) - 1);
}

interface PoolEntry {
  worker: Worker;
  busy: boolean;
}

let workerPool: PoolEntry[] = [];
let globalRunSeq = 0;

function ensurePoolSize(targetCount: number): PoolEntry[] {
  while (workerPool.length < targetCount) {
    const worker = new Worker(new URL('./lossSearchWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerPool.push({ worker, busy: false });
  }
  return workerPool.slice(0, targetCount);
}

function removeWorkerFromPool(entry: PoolEntry): void {
  try {
    entry.worker.onmessage = null;
    entry.worker.onerror = null;
    entry.worker.terminate();
  } catch {
    // Ignore termination errors
  }
  const idx = workerPool.indexOf(entry);
  if (idx >= 0) {
    workerPool.splice(idx, 1);
  }
}

export function terminateLossSearchPool(): void {
  for (const entry of workerPool) {
    try {
      entry.worker.onmessage = null;
      entry.worker.onerror = null;
      entry.worker.terminate();
    } catch {
      // Ignore termination errors
    }
  }
  workerPool = [];
}

function startSingleThreadedLossSearch(
  options: StartLossSearchOptions,
): LossSearchHandle {
  const {
    db,
    allyParty,
    enemyParty,
    baseSeed,
    initialSeed,
    maxRuns,
    onProgress,
    onComplete,
    onError,
  } = options;

  const startTime = performance.now();
  const acc = createEmptyLossSearchStats();
  let nextIdx = 0;
  let done = false;
  let timerId: number | null = null;
  let lastProgressAt = 0;

  onProgress({ tried: 0, max: maxRuns, workers: 1 });

  const stepChunk = () => {
    timerId = null;
    if (done) return;
    try {
      const t0 = performance.now();
      while (nextIdx < maxRuns) {
        const batchSize = Math.min(INITIAL_CHUNK_SIZE, maxRuns - nextIdx);
        const chunk = runLossSearchBatch(
          db,
          allyParty,
          enemyParty,
          baseSeed,
          initialSeed,
          nextIdx,
          batchSize,
          maxRuns,
        );
        nextIdx += batchSize;
        mergeLossSearchStats(acc, chunk);

        if (chunk.lossRun) {
          done = true;
          onComplete(finalizeLossSearchSummary(acc, 'found_loss', performance.now() - startTime));
          return;
        }
        if (performance.now() - t0 >= 20) break;
      }

      if (nextIdx >= maxRuns) {
        done = true;
        onComplete(finalizeLossSearchSummary(acc, 'all_wins', performance.now() - startTime));
        return;
      }

      const now = performance.now();
      if (now - lastProgressAt >= PROGRESS_THROTTLE_MS) {
        lastProgressAt = now;
        onProgress({ tried: acc.tried, max: maxRuns, workers: 1 });
      }
      timerId = globalThis.setTimeout(stepChunk, 0) as unknown as number;
    } catch (err) {
      done = true;
      onError?.(err instanceof Error ? err.message : String(err));
    }
  };

  timerId = globalThis.setTimeout(stepChunk, 0) as unknown as number;

  return {
    cancel: () => {
      if (done) return null;
      done = true;
      if (timerId !== null) {
        globalThis.clearTimeout(timerId);
        timerId = null;
      }
      return acc.tried > 0
        ? finalizeLossSearchSummary(acc, 'cancelled', performance.now() - startTime)
        : null;
    },
  };
}

export function startParallelLossSearch(
  options: StartLossSearchOptions,
): LossSearchHandle {
  const {
    db,
    allyParty,
    enemyParty,
    baseSeed,
    initialSeed,
    maxRuns,
    onProgress,
    onComplete,
    onError,
  } = options;

  const requestedWorkers = options.workerCount ?? getDefaultLossSearchWorkerCount();
  const effectiveWorkers = Math.min(
    Math.max(1, requestedWorkers),
    Math.max(1, Math.ceil(maxRuns / INITIAL_CHUNK_SIZE)),
  );

  if (typeof Worker === 'undefined' || effectiveWorkers < 2) {
    return startSingleThreadedLossSearch(options);
  }

  let activeEntries: PoolEntry[];
  try {
    activeEntries = ensurePoolSize(effectiveWorkers);
  } catch {
    return startSingleThreadedLossSearch(options);
  }

  const runId = (globalRunSeq += 1);
  const startTime = performance.now();
  const acc = createEmptyLossSearchStats();
  const initialPhaseLimit = effectiveWorkers * INITIAL_CHUNK_SIZE;
  const slicedDb = sliceDatabaseForMatchup(db, allyParty, enemyParty);

  let nextIdx = 0;
  let inFlight = 0;
  let done = false;
  let lastProgressAt = 0;
  let fallbackHandle: LossSearchHandle | null = null;

  onProgress({ tried: 0, max: maxRuns, workers: activeEntries.length });

  const detachHandlers = () => {
    for (const entry of activeEntries) {
      entry.worker.onmessage = null;
      entry.worker.onerror = null;
      entry.busy = false;
    }
  };

  const emitProgress = (force = false) => {
    const now = performance.now();
    if (force || now - lastProgressAt >= PROGRESS_THROTTLE_MS) {
      lastProgressAt = now;
      onProgress({ tried: acc.tried, max: maxRuns, workers: activeEntries.length });
    }
  };

  const dispatchNext = (entry: PoolEntry) => {
    if (done || nextIdx >= maxRuns) {
      entry.busy = false;
      return;
    }
    const startIdx = nextIdx;
    const chunkSize = startIdx < initialPhaseLimit ? INITIAL_CHUNK_SIZE : STEADY_CHUNK_SIZE;
    const count = Math.min(chunkSize, maxRuns - startIdx);
    nextIdx += count;
    inFlight += 1;
    entry.busy = true;
    const msg: LossSearchWorkerInbound = {
      type: 'chunk',
      runId,
      startIdx,
      count,
    };
    entry.worker.postMessage(msg);
  };

  const finishRun = (status: LossSearchSummary['status']) => {
    if (done) return;
    done = true;
    detachHandlers();
    onComplete(finalizeLossSearchSummary(acc, status, performance.now() - startTime));
  };

  const handleWorkerFailure = (entry: PoolEntry, message: string) => {
    if (done) return;
    removeWorkerFromPool(entry);
    activeEntries = activeEntries.filter((e) => e !== entry);

    if (activeEntries.length === 0) {
      // All workers failed: fall back to single-threaded search for the remaining range
      done = true;
      onError?.(`Worker error (${message}); falling back to single-threaded mode`);
      fallbackHandle = startSingleThreadedLossSearch({
        ...options,
        baseSeed: baseSeed + nextIdx,
        maxRuns: Math.max(0, maxRuns - nextIdx),
        workerCount: 1,
        onComplete: (subSummary) => {
          // Merge single-threaded fallback results with already collected stats if possible
          const merged = {
            ...acc,
            tried: acc.tried + subSummary.tried,
            winCount: acc.winCount + subSummary.winCount,
            perfectWinCount: acc.perfectWinCount + subSummary.perfectWinCount,
            winBaseBonusCounts: { ...acc.winBaseBonusCounts },
            sumTurns: acc.sumTurns + subSummary.avgTurns * subSummary.tried,
            sumPhase: acc.sumPhase + subSummary.avgPhase * subSummary.tried,
            minPhase:
              subSummary.tried > 0
                ? Math.min(acc.minPhase, subSummary.minPhase)
                : acc.minPhase,
            maxPhase: Math.max(acc.maxPhase, subSummary.maxPhase),
            phaseCounts: { ...acc.phaseCounts },
            sumWinHpPct:
              acc.sumWinHpPct + (subSummary.avgWinHpPct ?? 0) * subSummary.winCount,
            minWinHpPct:
              subSummary.minWinHpPct !== null &&
              (acc.minWinHpPct === null || subSummary.minWinHpPct < acc.minWinHpPct)
                ? subSummary.minWinHpPct
                : acc.minWinHpPct,
            maxWinHpPct:
              subSummary.maxWinHpPct !== null &&
              (acc.maxWinHpPct === null || subSummary.maxWinHpPct > acc.maxWinHpPct)
                ? subSummary.maxWinHpPct
                : acc.maxWinHpPct,
            lossRun: subSummary.lossRun,
            longestRun: subSummary.longestRun ?? acc.longestRun,
            maxPhaseRun: subSummary.maxPhaseRun ?? acc.maxPhaseRun,
            lowestHpWinRun: subSummary.lowestHpWinRun ?? acc.lowestHpWinRun,
            lowestScoreWinRun:
              subSummary.lowestScoreWinRun &&
              isBetterLowestScoreWinRun(subSummary.lowestScoreWinRun, acc.lowestScoreWinRun)
                ? subSummary.lowestScoreWinRun
                : acc.lowestScoreWinRun,
          };
          for (const [k, v] of Object.entries(subSummary.winBaseBonusCounts)) {
            const b = Number(k);
            merged.winBaseBonusCounts[b] = (merged.winBaseBonusCounts[b] ?? 0) + v;
          }
          for (const [k, v] of Object.entries(subSummary.phaseCounts)) {
            const p = Number(k);
            merged.phaseCounts[p] = (merged.phaseCounts[p] ?? 0) + v;
          }
          onComplete(finalizeLossSearchSummary(merged, subSummary.status, performance.now() - startTime));
        },
      });
    } else if (nextIdx >= maxRuns && inFlight === 0) {
      finishRun('all_wins');
    }
  };

  for (const entry of activeEntries) {
    entry.worker.onmessage = (ev: MessageEvent<LossSearchWorkerOutbound>) => {
      if (done) return;
      const msg = ev.data;
      if (msg.runId !== runId) return;

      inFlight = Math.max(0, inFlight - 1);
      entry.busy = false;

      if (msg.type === 'error') {
        handleWorkerFailure(entry, msg.message);
        return;
      }

      mergeLossSearchStats(acc, msg.stats);
      if (msg.stats.lossRun) {
        finishRun('found_loss');
        return;
      }

      if (nextIdx < maxRuns) {
        dispatchNext(entry);
        emitProgress(false);
      } else if (inFlight === 0) {
        finishRun('all_wins');
      } else {
        emitProgress(false);
      }
    };

    entry.worker.onerror = (err: ErrorEvent) => {
      if (done) return;
      inFlight = Math.max(0, inFlight - 1);
      handleWorkerFailure(entry, err.message || 'Worker runtime error');
    };

    const setupMsg: LossSearchWorkerInbound = {
      type: 'setup',
      runId,
      db: slicedDb,
      allyParty,
      enemyParty,
      baseSeed,
      initialSeed,
      maxRuns,
    };
    entry.worker.postMessage(setupMsg);
    dispatchNext(entry);
  }

  return {
    cancel: () => {
      if (fallbackHandle) {
        const res = fallbackHandle.cancel();
        fallbackHandle = null;
        return res;
      }
      if (done) return null;
      done = true;
      detachHandlers();
      return acc.tried > 0
        ? finalizeLossSearchSummary(acc, 'cancelled', performance.now() - startTime)
        : null;
    },
  };
}
