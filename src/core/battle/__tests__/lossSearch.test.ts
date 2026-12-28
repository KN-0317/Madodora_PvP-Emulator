import { describe, expect, it } from 'vitest';
import { createEmptyParty } from '../../serialization';
import type { AscensionLevel, PartyPreset } from '../../types';
import { loadDatabaseFromDisk } from '../../__tests__/testDb';
import {
  createEmptyLossSearchStats,
  finalizeLossSearchSummary,
  getLossSearchCandidateSeed,
  mergeLossSearchStats,
  runLossSearchBatch,
  simulateBattle,
  sliceDatabaseForMatchup,
  startParallelLossSearch,
  type LossSearchSummary,
} from '../index';

const db = loadDatabaseFromDisk();

function makeParty(name: string, ids: string[], ascension: AscensionLevel = 5): PartyPreset {
  const p = createEmptyParty(name);
  ids.forEach((id, idx) => {
    if (idx >= 5) return;
    p.slots[idx] = {
      position: (idx + 1) as 1 | 2 | 3 | 4 | 5,
      kiokuId: id,
      ascension,
      support: null,
      portraitId: null,
      crystals: [],
    };
  });
  return p;
}

describe('lossSearch core and parallel pool', () => {
  it('sliceDatabaseForMatchup produces identical simulateBattle results to full db', () => {
    const ally = makeParty('slice-ally', ['10030101', '11460101', '10020101']);
    ally.slots[0]!.support = { kiokuId: '10010301', ascension: 0 };
    ally.slots[0]!.portraitId = '126_new_specs_to_a_new_perspective';
    ally.slots[0]!.crystals = [
      { type: 'shared', id: 'heroic_grace_s', boosts: ['boost_spd_flat_r4'] },
    ];
    ally.slots[1]!.crystals = [{ type: 'unique', id: 'unique:11460101', boosts: [] }];

    const enemy = makeParty('slice-enemy', ['10040101', '11250101', '10110101']);
    enemy.slots[1]!.portraitId = '108_best_friend_required';
    enemy.slots[2]!.crystals = [{ type: 'unique', id: 'unique:10110101', boosts: [] }];

    const sliced = sliceDatabaseForMatchup(db, ally, enemy);
    // Sliced DB contains only the referenced records
    expect(sliced.charactersById.size).toBe(7); // 3 ally + 1 support + 3 enemy
    expect(sliced.portraitsById.size).toBe(2);
    expect(sliced.sharedCrystalsById.size).toBe(1);
    expect(sliced.boostsById.size).toBe(1);
    expect(Object.keys(sliced.growthTables.kiokuLevels).length).toBe(7);

    const fullRes = simulateBattle(db, ally, enemy, { seed: 4242, isPvp: true, recordLog: true });
    const sliceRes = simulateBattle(sliced, ally, enemy, { seed: 4242, isPvp: true, recordLog: true });

    expect(sliceRes.winner).toBe(fullRes.winner);
    expect(sliceRes.endReason).toBe(fullRes.endReason);
    expect(sliceRes.turnsExecuted).toBe(fullRes.turnsExecuted);
    expect(sliceRes.phase).toBe(fullRes.phase);
    expect(sliceRes.totalAV).toBe(fullRes.totalAV);
    expect(sliceRes.units).toEqual(fullRes.units);
    expect(sliceRes.log).toEqual(fullRes.log);
  });

  it('merges chunked batches identically to a single continuous run', () => {
    const ally = makeParty('merge-ally', ['10030101', '11460101', '10020101', '11240101']);
    const enemy = makeParty('merge-enemy', ['10820101', '10110101']); // weaker enemy => all wins
    const baseSeed = 12345;
    const initialSeed = 12347;
    const maxRuns = 35;

    const single = runLossSearchBatch(db, ally, enemy, baseSeed, initialSeed, 0, maxRuns, maxRuns);
    const singleSummary = finalizeLossSearchSummary(single, single.lossRun ? 'found_loss' : 'all_wins', 10);

    const acc = createEmptyLossSearchStats();
    const ranges: Array<[number, number]> = [
      [0, 10],
      [10, 10],
      [20, 7],
      [27, 8],
    ];
    for (const [start, count] of ranges) {
      const chunk = runLossSearchBatch(db, ally, enemy, baseSeed, initialSeed, start, count, maxRuns);
      mergeLossSearchStats(acc, chunk);
    }
    const mergedSummary = finalizeLossSearchSummary(acc, acc.lossRun ? 'found_loss' : 'all_wins', 10);

    expect(mergedSummary).toEqual(singleSummary);
    expect(mergedSummary.perfectWinCount + mergedSummary.droppedPerfectWinCount).toBe(
      mergedSummary.winCount,
    );
    const histTotal = Object.values(mergedSummary.winBaseBonusCounts).reduce((a, b) => a + b, 0);
    expect(histTotal).toBe(mergedSummary.winCount);
    expect(mergedSummary.lowestScoreWinRun).not.toBeNull();
    // Verify candidate seed skips initialSeed properly
    expect(getLossSearchCandidateSeed(baseSeed, initialSeed, 2, maxRuns)).toBe(baseSeed + maxRuns + 2);
  });

  it('stops batch immediately on first loss with tried === winCount + 1', () => {
    // Weak ally vs strong enemy guarantees immediate loss on first simulation
    const weakAlly = makeParty('weak-ally', ['10820101'], 0);
    const strongEnemy = makeParty('strong-enemy', ['10030101', '11460101', '10020101', '11240101', '10040101'], 5);

    const chunk = runLossSearchBatch(db, weakAlly, strongEnemy, 5000, 1, 0, 20, 20);
    expect(chunk.lossRun).not.toBeNull();
    expect(chunk.tried).toBe(1);
    expect(chunk.winCount).toBe(0);
    expect(chunk.tried).toBe(chunk.winCount + 1);
    expect(chunk.lossRun!.winner).toBe('enemy');
  });

  it('runs startParallelLossSearch cleanly in Node fallback mode (completion + progress + cancel)', async () => {
    const ally = makeParty('pool-ally', ['10030101', '11460101', '10020101', '11240101']);
    const enemy = makeParty('pool-enemy', ['10820101', '10110101']);

    const progressEvents: Array<{ tried: number; max: number; workers: number }> = [];
    const summary = await new Promise<LossSearchSummary>((resolve, reject) => {
      startParallelLossSearch({
        db,
        allyParty: ally,
        enemyParty: enemy,
        baseSeed: 9000,
        initialSeed: 1,
        maxRuns: 25,
        onProgress: (info) => progressEvents.push(info),
        onComplete: resolve,
        onError: (msg) => reject(new Error(msg)),
      });
    });

    expect(summary.status).toBe('all_wins');
    expect(summary.tried).toBe(25);
    expect(summary.winCount).toBe(25);
    expect(progressEvents.length).toBeGreaterThanOrEqual(1);
    expect(progressEvents[0]).toEqual({ tried: 0, max: 25, workers: 1 });

    // Cancel immediately before timer fires
    let completed = false;
    const handle = startParallelLossSearch({
      db,
      allyParty: ally,
      enemyParty: enemy,
      baseSeed: 9100,
      initialSeed: 1,
      maxRuns: 100,
      onProgress: () => {},
      onComplete: () => {
        completed = true;
      },
    });
    const cancelled = handle.cancel();
    expect(cancelled).toBeNull();
    await new Promise((r) => setTimeout(r, 30));
    expect(completed).toBe(false);
  });
});
