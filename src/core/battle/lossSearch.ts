import type {
  CrystalBoost,
  GameDatabase,
  Kioku,
  KiokuLevelBreakpoints,
  PartyPreset,
  Portrait,
  SharedCrystal,
} from '../types';
import { simulateBattle } from './engine';
import {
  calcPvpPhasePoints,
  calcPvpRemainingHpPoints,
  PVP_MAX_BONUS_POINTS,
} from './pvpScoring';
import type { BattleResult, BattleSide } from './types';

export interface LossSearchRunInfo {
  seed: number;
  turnsExecuted: number;
  phase: number;
  totalAV: number;
  allySurvivors: number;
  allyHpRatioPct: number;
  phasePoints: number;
  hpPoints: number;
  bonusPoints: number;
  winner: BattleSide;
  endReason: BattleResult['endReason'];
}

export interface LossSearchSummary {
  status: 'found_loss' | 'all_wins' | 'cancelled';
  tried: number;
  winCount: number;
  perfectWinCount: number;
  droppedPerfectWinCount: number;
  winBaseBonusCounts: Record<number, number>;
  elapsedMs: number;
  avgTurns: number;
  avgPhase: number;
  minPhase: number;
  maxPhase: number;
  phaseCounts: Record<number, number>;
  avgWinHpPct: number | null;
  minWinHpPct: number | null;
  maxWinHpPct: number | null;
  lossRun: LossSearchRunInfo | null;
  longestRun: LossSearchRunInfo | null;
  maxPhaseRun: LossSearchRunInfo | null;
  lowestHpWinRun: LossSearchRunInfo | null;
  lowestScoreWinRun: LossSearchRunInfo | null;
}

export interface LossSearchChunkStats {
  tried: number;
  winCount: number;
  perfectWinCount: number;
  winBaseBonusCounts: Record<number, number>;
  sumTurns: number;
  sumPhase: number;
  minPhase: number;
  maxPhase: number;
  phaseCounts: Record<number, number>;
  sumWinHpPct: number;
  minWinHpPct: number | null;
  maxWinHpPct: number | null;
  lossRun: LossSearchRunInfo | null;
  longestRun: LossSearchRunInfo | null;
  maxPhaseRun: LossSearchRunInfo | null;
  lowestHpWinRun: LossSearchRunInfo | null;
  lowestScoreWinRun: LossSearchRunInfo | null;
}

export function calcAllyHpRatioPct(
  units: Array<{ side: BattleSide; hp: number; maxHp: number }>,
): number {
  let totalHp = 0;
  let totalMaxHp = 0;
  for (const u of units) {
    if (u.side !== 'ally') continue;
    totalHp += Math.max(0, u.hp);
    totalMaxHp += Math.max(0, u.maxHp);
  }
  return totalMaxHp > 0 ? (totalHp / totalMaxHp) * 100 : 0;
}

export function createEmptyLossSearchStats(): LossSearchChunkStats {
  return {
    tried: 0,
    winCount: 0,
    perfectWinCount: 0,
    winBaseBonusCounts: {},
    sumTurns: 0,
    sumPhase: 0,
    minPhase: Number.POSITIVE_INFINITY,
    maxPhase: 0,
    phaseCounts: {},
    sumWinHpPct: 0,
    minWinHpPct: null,
    maxWinHpPct: null,
    lossRun: null,
    longestRun: null,
    maxPhaseRun: null,
    lowestHpWinRun: null,
    lowestScoreWinRun: null,
  };
}

export function getLossSearchCandidateSeed(
  baseSeed: number,
  initialSeed: number,
  index: number,
  maxRuns: number,
): number {
  const candidate = baseSeed + index;
  return candidate === initialSeed ? baseSeed + maxRuns + index : candidate;
}

function isBetterLongestRun(candidate: LossSearchRunInfo, current: LossSearchRunInfo | null): boolean {
  if (!current) return true;
  return (
    candidate.turnsExecuted > current.turnsExecuted ||
    (candidate.turnsExecuted === current.turnsExecuted && candidate.totalAV > current.totalAV)
  );
}

function isBetterMaxPhaseRun(candidate: LossSearchRunInfo, current: LossSearchRunInfo | null): boolean {
  if (!current) return true;
  return (
    candidate.phase > current.phase ||
    (candidate.phase === current.phase && candidate.turnsExecuted > current.turnsExecuted) ||
    (candidate.phase === current.phase &&
      candidate.turnsExecuted === current.turnsExecuted &&
      candidate.totalAV > current.totalAV)
  );
}

function isBetterLowestHpWinRun(candidate: LossSearchRunInfo, current: LossSearchRunInfo | null): boolean {
  if (!current) return true;
  return (
    candidate.allyHpRatioPct < current.allyHpRatioPct ||
    (candidate.allyHpRatioPct === current.allyHpRatioPct &&
      candidate.allySurvivors < current.allySurvivors) ||
    (candidate.allyHpRatioPct === current.allyHpRatioPct &&
      candidate.allySurvivors === current.allySurvivors &&
      candidate.turnsExecuted > current.turnsExecuted)
  );
}

export function isBetterLowestScoreWinRun(
  candidate: LossSearchRunInfo,
  current: LossSearchRunInfo | null,
): boolean {
  if (!current) return true;
  if (candidate.bonusPoints !== current.bonusPoints) {
    return candidate.bonusPoints < current.bonusPoints;
  }
  if (candidate.allyHpRatioPct !== current.allyHpRatioPct) {
    return candidate.allyHpRatioPct < current.allyHpRatioPct;
  }
  if (candidate.phase !== current.phase) {
    return candidate.phase > current.phase;
  }
  if (candidate.allySurvivors !== current.allySurvivors) {
    return candidate.allySurvivors < current.allySurvivors;
  }
  return candidate.turnsExecuted > current.turnsExecuted;
}

/**
 * Runs a batch of loss-search simulations starting at `startIdx` for up to `count` runs.
 * Stops immediately upon encountering the first ally loss in this batch.
 */
export function runLossSearchBatch(
  db: GameDatabase,
  allyParty: PartyPreset,
  enemyParty: PartyPreset,
  baseSeed: number,
  initialSeed: number,
  startIdx: number,
  count: number,
  maxRuns: number,
): LossSearchChunkStats {
  const stats = createEmptyLossSearchStats();
  const endIdx = Math.min(maxRuns, startIdx + count);

  for (let i = startIdx; i < endIdx; i++) {
    const candidateSeed = getLossSearchCandidateSeed(baseSeed, initialSeed, i, maxRuns);
    const r = simulateBattle(db, allyParty, enemyParty, {
      seed: candidateSeed,
      isPvp: true,
      recordLog: false,
      recordSteps: false,
    });
    const allyHpRatioPct = calcAllyHpRatioPct(r.units);
    const isWin = r.winner === 'ally';
    const phasePoints = isWin ? calcPvpPhasePoints(r.phase) : 0;
    const hpPoints = isWin ? calcPvpRemainingHpPoints(allyHpRatioPct) : 0;
    const bonusPoints = phasePoints + hpPoints;
    const runInfo: LossSearchRunInfo = {
      seed: candidateSeed,
      turnsExecuted: r.turnsExecuted,
      phase: r.phase,
      totalAV: r.totalAV,
      allySurvivors: r.allySurvivors,
      allyHpRatioPct,
      phasePoints,
      hpPoints,
      bonusPoints,
      winner: r.winner,
      endReason: r.endReason,
    };

    stats.tried += 1;
    stats.sumTurns += r.turnsExecuted;
    stats.sumPhase += r.phase;
    if (r.phase < stats.minPhase) stats.minPhase = r.phase;
    if (r.phase > stats.maxPhase) stats.maxPhase = r.phase;
    stats.phaseCounts[r.phase] = (stats.phaseCounts[r.phase] ?? 0) + 1;

    if (isBetterLongestRun(runInfo, stats.longestRun)) {
      stats.longestRun = runInfo;
    }
    if (isBetterMaxPhaseRun(runInfo, stats.maxPhaseRun)) {
      stats.maxPhaseRun = runInfo;
    }

    if (isWin) {
      stats.winCount += 1;
      if (bonusPoints >= PVP_MAX_BONUS_POINTS) {
        stats.perfectWinCount += 1;
      }
      stats.winBaseBonusCounts[bonusPoints] =
        (stats.winBaseBonusCounts[bonusPoints] ?? 0) + 1;
      stats.sumWinHpPct += allyHpRatioPct;
      if (stats.minWinHpPct === null || allyHpRatioPct < stats.minWinHpPct) {
        stats.minWinHpPct = allyHpRatioPct;
      }
      if (stats.maxWinHpPct === null || allyHpRatioPct > stats.maxWinHpPct) {
        stats.maxWinHpPct = allyHpRatioPct;
      }
      if (isBetterLowestHpWinRun(runInfo, stats.lowestHpWinRun)) {
        stats.lowestHpWinRun = runInfo;
      }
      if (isBetterLowestScoreWinRun(runInfo, stats.lowestScoreWinRun)) {
        stats.lowestScoreWinRun = runInfo;
      }
    } else {
      stats.lossRun = runInfo;
      break;
    }
  }

  return stats;
}

export function mergeLossSearchStats(
  acc: LossSearchChunkStats,
  chunk: LossSearchChunkStats,
): void {
  if (chunk.tried === 0) return;
  acc.tried += chunk.tried;
  acc.winCount += chunk.winCount;
  acc.perfectWinCount += chunk.perfectWinCount;
  for (const [bonusKey, count] of Object.entries(chunk.winBaseBonusCounts)) {
    const b = Number(bonusKey);
    acc.winBaseBonusCounts[b] = (acc.winBaseBonusCounts[b] ?? 0) + count;
  }
  acc.sumTurns += chunk.sumTurns;
  acc.sumPhase += chunk.sumPhase;
  if (chunk.minPhase < acc.minPhase) acc.minPhase = chunk.minPhase;
  if (chunk.maxPhase > acc.maxPhase) acc.maxPhase = chunk.maxPhase;

  for (const [phaseKey, count] of Object.entries(chunk.phaseCounts)) {
    const p = Number(phaseKey);
    acc.phaseCounts[p] = (acc.phaseCounts[p] ?? 0) + count;
  }

  acc.sumWinHpPct += chunk.sumWinHpPct;
  if (
    chunk.minWinHpPct !== null &&
    (acc.minWinHpPct === null || chunk.minWinHpPct < acc.minWinHpPct)
  ) {
    acc.minWinHpPct = chunk.minWinHpPct;
  }
  if (
    chunk.maxWinHpPct !== null &&
    (acc.maxWinHpPct === null || chunk.maxWinHpPct > acc.maxWinHpPct)
  ) {
    acc.maxWinHpPct = chunk.maxWinHpPct;
  }

  if (chunk.longestRun && isBetterLongestRun(chunk.longestRun, acc.longestRun)) {
    acc.longestRun = chunk.longestRun;
  }
  if (chunk.maxPhaseRun && isBetterMaxPhaseRun(chunk.maxPhaseRun, acc.maxPhaseRun)) {
    acc.maxPhaseRun = chunk.maxPhaseRun;
  }
  if (chunk.lowestHpWinRun && isBetterLowestHpWinRun(chunk.lowestHpWinRun, acc.lowestHpWinRun)) {
    acc.lowestHpWinRun = chunk.lowestHpWinRun;
  }
  if (
    chunk.lowestScoreWinRun &&
    isBetterLowestScoreWinRun(chunk.lowestScoreWinRun, acc.lowestScoreWinRun)
  ) {
    acc.lowestScoreWinRun = chunk.lowestScoreWinRun;
  }
  if (chunk.lossRun && !acc.lossRun) {
    acc.lossRun = chunk.lossRun;
  }
}

export function finalizeLossSearchSummary(
  acc: LossSearchChunkStats,
  status: LossSearchSummary['status'],
  elapsedMs: number,
): LossSearchSummary {
  const tried = acc.tried;
  const safePerfect = Math.min(acc.winCount, acc.perfectWinCount);
  return {
    status,
    tried,
    winCount: acc.winCount,
    perfectWinCount: safePerfect,
    droppedPerfectWinCount: Math.max(0, acc.winCount - safePerfect),
    winBaseBonusCounts: { ...acc.winBaseBonusCounts },
    elapsedMs,
    avgTurns: tried > 0 ? acc.sumTurns / tried : 0,
    avgPhase: tried > 0 ? acc.sumPhase / tried : 0,
    minPhase: Number.isFinite(acc.minPhase) ? acc.minPhase : acc.lossRun?.phase ?? 0,
    maxPhase: acc.maxPhase,
    phaseCounts: { ...acc.phaseCounts },
    avgWinHpPct: acc.winCount > 0 ? acc.sumWinHpPct / acc.winCount : null,
    minWinHpPct: acc.minWinHpPct,
    maxWinHpPct: acc.maxWinHpPct,
    lossRun: status === 'found_loss' ? acc.lossRun : null,
    longestRun: acc.longestRun,
    maxPhaseRun: acc.maxPhaseRun,
    lowestHpWinRun: acc.lowestHpWinRun,
    lowestScoreWinRun: acc.lowestScoreWinRun,
  };
}

/**
 * Produces a minimal GameDatabase slice containing only the records referenced by
 * `allyParty` and `enemyParty` so Web Worker structuredClone transfers stay tiny.
 */
export function sliceDatabaseForMatchup(
  db: GameDatabase,
  allyParty: PartyPreset,
  enemyParty: PartyPreset,
): GameDatabase {
  const kiokuIds = new Set<string>();
  const portraitIds = new Set<string>();
  const sharedCrystalIds = new Set<string>();
  const boostIds = new Set<string>();

  for (const party of [allyParty, enemyParty]) {
    for (const slot of party.slots) {
      if (!slot) continue;
      kiokuIds.add(slot.kiokuId);
      if (slot.support) {
        kiokuIds.add(slot.support.kiokuId);
      }
      if (slot.portraitId) {
        portraitIds.add(slot.portraitId);
      }
      for (const crystal of slot.crystals ?? []) {
        if (crystal.type === 'shared') {
          sharedCrystalIds.add(crystal.id);
        }
        for (const boostId of crystal.boosts ?? []) {
          boostIds.add(boostId);
        }
      }
    }
  }

  const charactersById = new Map<string, Kioku>();
  const characters: Kioku[] = [];
  const kiokuLevels: Record<string, KiokuLevelBreakpoints> = {};
  for (const id of kiokuIds) {
    const k = db.charactersById.get(id);
    if (k) {
      charactersById.set(id, k);
      characters.push(k);
    }
    const lvl = db.growthTables.kiokuLevels[id];
    if (lvl) {
      kiokuLevels[id] = lvl;
    }
  }

  const portraitsById = new Map<string, Portrait>();
  const portraits: Portrait[] = [];
  for (const id of portraitIds) {
    const p = db.portraitsById.get(id);
    if (p) {
      portraitsById.set(id, p);
      portraits.push(p);
    }
  }

  const sharedCrystalsById = new Map<string, SharedCrystal>();
  const sharedAbilities: SharedCrystal[] = [];
  for (const id of sharedCrystalIds) {
    const sc = db.sharedCrystalsById.get(id);
    if (sc) {
      sharedCrystalsById.set(id, sc);
      sharedAbilities.push(sc);
    }
  }

  const boostsById = new Map<string, CrystalBoost>();
  const boosts: CrystalBoost[] = [];
  for (const id of boostIds) {
    const b = db.boostsById.get(id);
    if (b) {
      boostsById.set(id, b);
      boosts.push(b);
    }
  }

  return {
    characters,
    charactersById,
    portraits,
    portraitsById,
    crystals: {
      rules: db.crystals.rules,
      sharedAbilities,
      boosts,
    },
    sharedCrystalsById,
    sharedCrystalsByFamily: new Map(),
    boostsById,
    boostsByStat: new Map(),
    master: db.master,
    growthTables: {
      generatedAt: db.growthTables.generatedAt,
      heartphial: db.growthTables.heartphial,
      magicLevel: db.growthTables.magicLevel,
      kiokuLevels,
    },
  };
}
