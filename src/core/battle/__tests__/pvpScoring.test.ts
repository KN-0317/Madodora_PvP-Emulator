import { describe, expect, it } from 'vitest';
import {
  calcPvpMatchScore,
  calcPvpMaxPoints,
  calcPvpPhasePoints,
  calcPvpPointsFromBonus,
  calcPvpRemainingHpPoints,
  clampPvpStreak,
  getPvpStreakMultiplierPct,
  PVP_DEFEAT_POINTS,
  PVP_MAX_BONUS_POINTS,
  summarizeLossSearchPvpScores,
} from '../pvpScoring';

describe('pvpScoring', () => {
  it('clamps streak and maps multipliers 1..10', () => {
    expect(clampPvpStreak(0)).toBe(1);
    expect(clampPvpStreak(-5)).toBe(1);
    expect(clampPvpStreak(15)).toBe(10);
    expect(clampPvpStreak(Number.NaN)).toBe(10);
    expect(getPvpStreakMultiplierPct(1)).toBe(100);
    expect(getPvpStreakMultiplierPct(2)).toBe(104);
    expect(getPvpStreakMultiplierPct(5)).toBe(110);
    expect(getPvpStreakMultiplierPct(10)).toBe(120);
  });

  it('calculates phase points with -3 per phase', () => {
    expect(calcPvpPhasePoints(1)).toBe(72);
    expect(calcPvpPhasePoints(2)).toBe(69);
    expect(calcPvpPhasePoints(3)).toBe(66);
    expect(calcPvpPhasePoints(7)).toBe(54);
    expect(calcPvpPhasePoints(8)).toBe(51);
    expect(calcPvpPhasePoints(9)).toBe(48);
    expect(calcPvpPhasePoints(15)).toBe(30);
    expect(calcPvpPhasePoints(0)).toBe(72);
  });

  it('approximates remaining HP points aligned with PvP Guide Season 6 v3.1.0', () => {
    expect(calcPvpRemainingHpPoints(100)).toBe(68);
    expect(calcPvpRemainingHpPoints(96)).toBe(68);
    expect(calcPvpRemainingHpPoints(95)).toBe(67);
    expect(calcPvpRemainingHpPoints(92)).toBe(67);
    expect(calcPvpRemainingHpPoints(89)).toBe(66);
    expect(calcPvpRemainingHpPoints(88)).toBe(66);
    expect(calcPvpRemainingHpPoints(84)).toBe(65);
    expect(calcPvpRemainingHpPoints(70)).toBe(61);
    expect(calcPvpRemainingHpPoints(68)).toBe(61);
    expect(calcPvpRemainingHpPoints(65)).toBe(60);
    expect(calcPvpRemainingHpPoints(32)).toBe(53);
    expect(calcPvpRemainingHpPoints(1)).toBe(45);
    expect(calcPvpRemainingHpPoints(0)).toBe(45);
  });

  it('floors integer-scaled points without floating-point drift', () => {
    expect(calcPvpMaxPoints(45, 10)).toBe(222);
    expect(calcPvpMaxPoints(90, 10)).toBe(276);
    expect(calcPvpMaxPoints(135, 10)).toBe(330);

    // 1-point bonus drop: (45+139)*1.2 = 220.8 -> 220, (90+139)*1.2 = 274.8 -> 274, (135+139)*1.2 = 328.8 -> 328
    expect(calcPvpPointsFromBonus(45, 139, 10)).toBe(220);
    expect(calcPvpPointsFromBonus(90, 139, 10)).toBe(274);
    expect(calcPvpPointsFromBonus(135, 139, 10)).toBe(328);

    // Streak 1 (x1.00)
    expect(calcPvpMaxPoints(45, 1)).toBe(185);
    expect(calcPvpMaxPoints(90, 1)).toBe(230);
    expect(calcPvpMaxPoints(135, 1)).toBe(275);
  });

  it('computes match score for perfect win, dropped win, and defeat with rebuild loss', () => {
    const perfect = calcPvpMatchScore({
      winner: 'ally',
      phase: 1,
      allyHpRatioPct: 98.5,
      streak: 10,
    });
    expect(perfect.isPerfect).toBe(true);
    expect(perfect.bonusPoints).toBe(PVP_MAX_BONUS_POINTS);
    expect(perfect.entries[45].points).toBe(222);
    expect(perfect.entries[90].points).toBe(276);
    expect(perfect.entries[135].points).toBe(330);
    expect(perfect.entries[135].diffFromMax).toBe(0);

    const dropped = calcPvpMatchScore({
      winner: 'ally',
      phase: 1,
      allyHpRatioPct: 94.0,
      streak: 10,
    });
    expect(dropped.isPerfect).toBe(false);
    expect(dropped.phasePoints).toBe(72);
    expect(dropped.hpPoints).toBe(67);
    expect(dropped.entries[45].points).toBe(220);
    expect(dropped.entries[45].diffFromMax).toBe(-2);
    expect(dropped.entries[90].points).toBe(274);
    expect(dropped.entries[135].points).toBe(328);

    const defeat10 = calcPvpMatchScore({
      winner: 'enemy',
      phase: 2,
      allyHpRatioPct: 0,
      streak: 10,
    });
    expect(defeat10.entries[45].points).toBe(PVP_DEFEAT_POINTS);
    expect(defeat10.entries[45].defeatSingleSwing).toBe(-252);
    expect(defeat10.entries[90].defeatSingleSwing).toBe(-306);
    expect(defeat10.entries[135].defeatSingleSwing).toBe(-360);
    expect(defeat10.entries[45].defeatStreakRebuildLoss).toBeLessThan(0);
    expect(defeat10.entries[135].defeatEffectiveLoss).toBe(
      defeat10.entries[135].defeatSingleSwing + defeat10.entries[135].defeatStreakRebuildLoss,
    );

    const defeat1 = calcPvpMatchScore({
      winner: 'enemy',
      phase: 1,
      allyHpRatioPct: 0,
      streak: 1,
    });
    expect(defeat1.entries[45].defeatStreakRebuildLoss).toBe(0);
    expect(defeat1.entries[45].defeatSingleSwing).toBe(-215);
  });

  it('summarizes loss-search histograms accurately across streaks', () => {
    expect(summarizeLossSearchPvpScores({}, 0, 10)).toBeNull();

    const hist = { 140: 3, 139: 1 };
    const s10 = summarizeLossSearchPvpScores(hist, 4, 10)!;
    expect(s10.perfectWinCount).toBe(3);
    expect(s10.droppedPerfectWinCount).toBe(1);
    expect(s10.perfectRatePct).toBe(75);
    expect(s10.entries[135].avgPoints).toBeCloseTo((330 * 3 + 328) / 4);
    expect(s10.entries[135].minPoints).toBe(328);
    expect(s10.entries[135].maxObservedPoints).toBe(330);

    const s1 = summarizeLossSearchPvpScores(hist, 4, 1)!;
    expect(s1.entries[135].avgPoints).toBeCloseTo((275 * 3 + 274) / 4);
    expect(s1.entries[135].minPoints).toBe(274);
  });
});
