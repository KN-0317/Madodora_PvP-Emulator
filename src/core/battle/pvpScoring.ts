import type { BattleSide } from './types';

export const PVP_CHALLENGE_POINTS = [45, 90, 135] as const;
export type PvpChallengePoint = (typeof PVP_CHALLENGE_POINTS)[number];

export const PVP_MAX_PHASE_POINTS = 72;
export const PVP_MAX_HP_POINTS = 68;
export const PVP_MIN_HP_POINTS = 45;
export const PVP_MAX_BONUS_POINTS = PVP_MAX_PHASE_POINTS + PVP_MAX_HP_POINTS; // 140
export const PVP_DEFEAT_POINTS = -30;
export const PVP_MAX_STREAK = 10;

export const PVP_STREAK_PCT_TABLE = [100, 104, 106, 108, 110, 112, 114, 116, 118, 120] as const;

export interface PvpStreakOption {
  streak: number;
  multiplierPct: number;
  multiplier: number;
  label: string;
  shortLabel: string;
}

export const PVP_STREAK_OPTIONS: readonly PvpStreakOption[] = PVP_STREAK_PCT_TABLE.map(
  (pct, idx) => {
    const streak = idx + 1;
    const multiplier = pct / 100;
    const isMax = streak === PVP_MAX_STREAK;
    const shortLabel = isMax ? '10連勝+' : `${streak}連勝`;
    return {
      streak,
      multiplierPct: pct,
      multiplier,
      label: `${shortLabel} (×${multiplier.toFixed(2)})`,
      shortLabel,
    };
  },
);

export function clampPvpStreak(streak: number): number {
  if (!Number.isFinite(streak)) return PVP_MAX_STREAK;
  return Math.max(1, Math.min(PVP_MAX_STREAK, Math.floor(streak)));
}

export function getPvpStreakMultiplierPct(streak: number): number {
  return PVP_STREAK_PCT_TABLE[clampPvpStreak(streak) - 1];
}

export function getPvpStreakMultiplier(streak: number): number {
  return getPvpStreakMultiplierPct(streak) / 100;
}

export function getPvpStreakShortLabel(streak: number): string {
  const s = clampPvpStreak(streak);
  return s === PVP_MAX_STREAK ? '10連勝+' : `${s}連勝`;
}

/**
 * Victory round (phase) points calibrated to PvP Guide Season 6 docu v3.1.0:
 * P1=72, P2=69, ..., P8=51, P9=48, ..., P15=30 (-3 per phase).
 */
export function calcPvpPhasePoints(phase: number): number {
  const p = Number.isFinite(phase) ? Math.max(1, Math.floor(phase)) : 1;
  return Math.max(0, PVP_MAX_PHASE_POINTS - 3 * (p - 1));
}

/**
 * Remaining HP points (45..68), tentative approximation calibrated to PvP Guide Season 6 docu v3.1.0:
 * 96–100% -> 68, 92–95% -> 67, 88–89% -> 66, 84% -> 65, 68–70% -> 61, 65% -> 60, 32% -> 53, 1% -> 45.
 */
export function calcPvpRemainingHpPoints(hpRatioPct: number): number {
  const clamped = Number.isFinite(hpRatioPct) ? Math.max(0, Math.min(100, hpRatioPct)) : 0;
  return Math.min(
    PVP_MAX_HP_POINTS,
    Math.max(PVP_MIN_HP_POINTS, PVP_MIN_HP_POINTS + Math.round(23.5 * (clamped / 100))),
  );
}

/**
 * Exact integer floor multiplication to avoid floating-point drift (e.g. 184 * 1.20 = 220.8 -> 220).
 */
export function calcPvpPointsFromBonus(
  challengePoint: PvpChallengePoint,
  bonusPoints: number,
  streak: number,
): number {
  const pct = getPvpStreakMultiplierPct(streak);
  return Math.floor(((challengePoint + bonusPoints) * pct) / 100);
}

export function calcPvpMaxPoints(challengePoint: PvpChallengePoint, streak: number): number {
  return calcPvpPointsFromBonus(challengePoint, PVP_MAX_BONUS_POINTS, streak);
}

export interface PvpChallengeScoreEntry {
  challengePoint: PvpChallengePoint;
  basePoints: number;
  points: number;
  maxPoints: number;
  diffFromMax: number;
  defeatSingleSwing: number;
  defeatStreakRebuildLoss: number;
  defeatEffectiveLoss: number;
}

export interface PvpMatchScore {
  winner: BattleSide;
  streak: number;
  multiplierPct: number;
  multiplier: number;
  phase: number;
  allyHpRatioPct: number;
  phasePoints: number;
  hpPoints: number;
  bonusPoints: number;
  isPerfect: boolean;
  entries: Record<PvpChallengePoint, PvpChallengeScoreEntry>;
}

function buildChallengeScoreEntry(
  challengePoint: PvpChallengePoint,
  winner: BattleSide,
  bonusPoints: number,
  streak: number,
): PvpChallengeScoreEntry {
  const maxPoints = calcPvpMaxPoints(challengePoint, streak);
  const isWin = winner === 'ally';
  const basePoints = isWin ? challengePoint + bonusPoints : 0;
  const points = isWin
    ? calcPvpPointsFromBonus(challengePoint, bonusPoints, streak)
    : PVP_DEFEAT_POINTS;
  const defeatSingleSwing = PVP_DEFEAT_POINTS - maxPoints;

  let defeatStreakRebuildLoss = 0;
  for (let k = 1; k < streak; k++) {
    defeatStreakRebuildLoss -= maxPoints - calcPvpMaxPoints(challengePoint, k);
  }

  return {
    challengePoint,
    basePoints,
    points,
    maxPoints,
    diffFromMax: points - maxPoints,
    defeatSingleSwing,
    defeatStreakRebuildLoss,
    defeatEffectiveLoss: defeatSingleSwing + defeatStreakRebuildLoss,
  };
}

export function calcPvpMatchScore(params: {
  winner: BattleSide;
  phase: number;
  allyHpRatioPct: number;
  streak?: number;
}): PvpMatchScore {
  const streak = clampPvpStreak(params.streak ?? PVP_MAX_STREAK);
  const multiplierPct = getPvpStreakMultiplierPct(streak);
  const isWin = params.winner === 'ally';
  const phasePoints = isWin ? calcPvpPhasePoints(params.phase) : 0;
  const hpPoints = isWin ? calcPvpRemainingHpPoints(params.allyHpRatioPct) : 0;
  const bonusPoints = phasePoints + hpPoints;

  return {
    winner: params.winner,
    streak,
    multiplierPct,
    multiplier: multiplierPct / 100,
    phase: params.phase,
    allyHpRatioPct: params.allyHpRatioPct,
    phasePoints,
    hpPoints,
    bonusPoints,
    isPerfect:
      isWin && phasePoints === PVP_MAX_PHASE_POINTS && hpPoints === PVP_MAX_HP_POINTS,
    entries: {
      45: buildChallengeScoreEntry(45, params.winner, bonusPoints, streak),
      90: buildChallengeScoreEntry(90, params.winner, bonusPoints, streak),
      135: buildChallengeScoreEntry(135, params.winner, bonusPoints, streak),
    },
  };
}

export interface PvpLossSearchScoreEntry {
  challengePoint: PvpChallengePoint;
  maxPoints: number;
  avgPoints: number;
  minPoints: number;
  maxObservedPoints: number;
  avgDiffFromMax: number;
}

export interface PvpLossSearchScoreSummary {
  streak: number;
  winCount: number;
  perfectWinCount: number;
  droppedPerfectWinCount: number;
  perfectRatePct: number;
  entries: Record<PvpChallengePoint, PvpLossSearchScoreEntry>;
}

export function summarizeLossSearchPvpScores(
  winBaseBonusCounts: Record<number, number>,
  winCount: number,
  streak: number = PVP_MAX_STREAK,
): PvpLossSearchScoreSummary | null {
  if (winCount <= 0) return null;
  const clampedStreak = clampPvpStreak(streak);
  const buckets = Object.entries(winBaseBonusCounts)
    .map(([bonusKey, count]) => ({ bonus: Number(bonusKey), count }))
    .filter((b) => Number.isFinite(b.bonus) && b.count > 0);

  let perfectWinCount = 0;
  for (const b of buckets) {
    if (b.bonus >= PVP_MAX_BONUS_POINTS) {
      perfectWinCount += b.count;
    }
  }
  const safePerfect = Math.min(winCount, perfectWinCount);

  const buildEntry = (cp: PvpChallengePoint): PvpLossSearchScoreEntry => {
    const maxPoints = calcPvpMaxPoints(cp, clampedStreak);
    let sum = 0;
    let totalCount = 0;
    let minPoints = Number.POSITIVE_INFINITY;
    let maxObservedPoints = Number.NEGATIVE_INFINITY;

    for (const b of buckets) {
      const pts = calcPvpPointsFromBonus(cp, b.bonus, clampedStreak);
      sum += pts * b.count;
      totalCount += b.count;
      if (pts < minPoints) minPoints = pts;
      if (pts > maxObservedPoints) maxObservedPoints = pts;
    }

    const avgPoints = totalCount > 0 ? sum / totalCount : maxPoints;
    return {
      challengePoint: cp,
      maxPoints,
      avgPoints,
      minPoints: Number.isFinite(minPoints) ? minPoints : maxPoints,
      maxObservedPoints: Number.isFinite(maxObservedPoints) ? maxObservedPoints : maxPoints,
      avgDiffFromMax: avgPoints - maxPoints,
    };
  };

  return {
    streak: clampedStreak,
    winCount,
    perfectWinCount: safePerfect,
    droppedPerfectWinCount: Math.max(0, winCount - safePerfect),
    perfectRatePct: (safePerfect / winCount) * 100,
    entries: {
      45: buildEntry(45),
      90: buildEntry(90),
      135: buildEntry(135),
    },
  };
}
