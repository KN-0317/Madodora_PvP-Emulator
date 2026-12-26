import { describe, expect, it } from 'vitest';
import {
  calcAdditionalDamage,
  calcBarrierAmount,
  calcBreakBonusIncrease,
  calcBreakGaugeDepletion,
  calcDotDamage,
  calcHealAmount,
  calcHitMpRaw,
  calcMpGain,
  calcReflectDamage,
  calcStandardDamage,
  calcStatusHitChance,
  getPhaseForTotalAV,
} from '../formulas';

describe('battle formulas — 0-error match against all live game measurements', () => {
  it('matches Nagisa skill & additional damage (weak element, DEF=1700)', () => {
    // Skill 150%, baseAtk=3934, totalAtk=3940, weak=1.2
    expect(
      calcStandardDamage({
        baseStat: 3934,
        totalStat: 3940,
        skillMul: 1.5,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 30,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(7395);

    expect(
      calcStandardDamage({
        baseStat: 3934,
        totalStat: 3940,
        skillMul: 1.5,
        targetTotalDef: 1700,
        isCrit: true,
        critDmgPct: 30,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(9613);

    // Additional damage 40% * weak(1.2 + 0.30) = 0.60 equivalent
    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: 3940,
        targetTotalDef: 1700,
        isCrit: false,
        actorCritDmgPct: 30,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        actorEleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(2465);

    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: 3940,
        targetTotalDef: 1700,
        isCrit: true,
        actorCritDmgPct: 30,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        actorEleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(3205);
  });

  it('matches Tart basic & additional damage (with Charge 20% -> ATK +5% fractional 3080.35)', () => {
    expect(
      calcStandardDamage({
        baseStat: 2927,
        totalStat: 2934,
        skillMul: 1.0,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20.9,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(2559);

    // Additional dmg after Tart passive +5% ATK (2927*1.05+7 = 3080.35) & Nagisa critDmg (+6% -> 26.9%)
    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: 2927 * 1.05 + 7,
        targetTotalDef: 1700,
        isCrit: true,
        actorCritDmgPct: 26.9,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        actorEleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(2448);
  });

  it('matches Tsukasa basic & additional damage', () => {
    expect(
      calcStandardDamage({
        baseStat: 4789,
        totalStat: 4789,
        skillMul: 1.0,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 40,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(11153);

    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: 4789,
        targetTotalDef: 1700,
        isCrit: false,
        actorCritDmgPct: 40,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        actorEleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(2995);
  });

  it('matches Kyoko skill, Nagisa w/ Hairpin=1, Kyoko basic & non-weak additional damage (Dark RES 80%)', () => {
    const kyokoAtk1 = 4651 * 1.45 + 10; // 6753.95
    const kyokoAtk2 = 4651 * 1.55 + 10; // 7219.05

    expect(
      calcStandardDamage({
        baseStat: 4651,
        totalStat: kyokoAtk1,
        skillMul: 1.35,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 80,
        isPvp: false,
      }),
    ).toBe(2666);

    expect(
      calcStandardDamage({
        baseStat: 4651,
        totalStat: kyokoAtk1,
        skillMul: 1.35,
        targetTotalDef: 1700,
        isCrit: true,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 80,
        isPvp: false,
      }),
    ).toBe(3199);

    // Nagisa w/ Hairpin=1 (+1% dmgTaken) & +3% CritDMG (from Kyoko crit * 1.5 amp)
    expect(
      calcStandardDamage({
        baseStat: 3934,
        totalStat: 3940,
        skillMul: 1.5,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 33,
        dmgDealtPct: 0,
        dmgTakenPct: 1,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(7469);
    expect(
      calcStandardDamage({
        baseStat: 3934,
        totalStat: 3940,
        skillMul: 1.5,
        targetTotalDef: 1700,
        isCrit: true,
        critDmgPct: 33,
        dmgDealtPct: 0,
        dmgTakenPct: 1,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(9933);
    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: 3940,
        targetTotalDef: 1700,
        isCrit: false,
        actorCritDmgPct: 33,
        dmgDealtPct: 0,
        dmgTakenPct: 1,
        actorEleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(2490);
    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: 3940,
        targetTotalDef: 1700,
        isCrit: true,
        actorCritDmgPct: 33,
        dmgDealtPct: 0,
        dmgTakenPct: 1,
        actorEleResPct: 0,
        weakFactor: 1.5,
        isPvp: false,
      }),
    ).toBe(3311);

    // Kyoko basic (CritDMG 20 + 3 + 6 = 29%, Hairpin=2, Dark RES 80%)
    expect(
      calcStandardDamage({
        baseStat: 4651,
        totalStat: kyokoAtk2,
        skillMul: 1.0,
        targetTotalDef: 1700,
        isCrit: true,
        critDmgPct: 29,
        dmgDealtPct: 0,
        dmgTakenPct: 2,
        eleResPct: 80,
        isPvp: false,
      }),
    ).toBe(2777);

    // Kyoko additional damage (NO buff amp on 40%, actor Dark RES 80%, Hairpin=2)
    expect(
      calcAdditionalDamage({
        casterBaseAtk: 3934,
        addMul: 0.4,
        actorTotalAtk: kyokoAtk2,
        targetTotalDef: 1700,
        isCrit: false,
        actorCritDmgPct: 29,
        dmgDealtPct: 0,
        dmgTakenPct: 2,
        actorEleResPct: 80,
        isPvp: false,
      }),
    ).toBe(614);

    // Kyoko ability heal (+367)
    expect(calcHealAmount(kyokoAtk2, 0.05, 0, 1.5, false)).toBe(367);
  });

  it('matches all 4 Curse DoT observations (including Center enemy DEF=1785)', () => {
    const kyokoAtk2 = 4651 * 1.55 + 10;
    const cases: Array<[number, number, number]> = [
      [2, 1700, 1120],
      [3, 1700, 1131],
      [5, 1700, 1153],
      [3, 1785, 1077],
    ];
    for (const [hairpin, def, expected] of cases) {
      expect(
        calcDotDamage({
          casterBaseAtk: 4651,
          dotMul: 0.4,
          casterCurrentTotalAtk: kyokoAtk2,
          targetCurrentTotalDef: def,
          slipDmgDealtPct: 30,
          dmgTakenPct: hairpin,
          eleResPct: 80,
          isPvp: false,
        }),
      ).toBe(expected);
    }
  });

  it('enforces PvP multipliers, rounding rules, and phase boundaries', () => {
    // PvP damage 0.25x & ignores weakFactor
    const pve = calcStandardDamage({
      baseStat: 4000,
      totalStat: 4000,
      skillMul: 2.0,
      targetTotalDef: 2000,
      isCrit: false,
      critDmgPct: 20,
      dmgDealtPct: 0,
      dmgTakenPct: 0,
      eleResPct: 0,
      weakFactor: 1.5,
      isPvp: false,
    });
    const pvp = calcStandardDamage({
      baseStat: 4000,
      totalStat: 4000,
      skillMul: 2.0,
      targetTotalDef: 2000,
      isCrit: false,
      critDmgPct: 20,
      dmgDealtPct: 0,
      dmgTakenPct: 0,
      eleResPct: 0,
      weakFactor: 1.5,
      isPvp: true,
    });
    expect(pvp).toBeLessThan(pve);
    expect(Math.ceil((pve / 1.5) * 0.25)).toBe(pvp);

    // PvP heal & barrier 0.5x
    expect(calcHealAmount(4000, 0.25, 450, 0, true)).toBe(725);
    expect(calcBarrierAmount(4000, 0.64, 405, true)).toBe(1483);

    // Reflect damage (barrier remaining * 50% * (1 + dmgTaken%) * dmgReductionFactor * 0.25 PvP)
    expect(calcReflectDamage(0, 50, 0, true)).toBe(0);
    expect(calcReflectDamage(1000, 0, 0, true)).toBe(0);
    expect(calcReflectDamage(1600, 50, 0, true)).toBe(200); // 1600 * 0.5 * 0.25 = 200
    expect(calcReflectDamage(1600, 50, 0, true, 0.8)).toBe(160); // 1600 * 0.5 * 0.8 * 0.25 = 160
    expect(calcReflectDamage(1, 50, 0, true)).toBe(1); // min 1
    expect(calcReflectDamage(1600, 50, 0, false)).toBe(800);

    // Multiplicative damage reduction never clamps to 1 at 102% additive sum
    const noRed = calcStandardDamage({
      baseStat: 4000,
      totalStat: 4000,
      skillMul: 2.0,
      targetTotalDef: 3000,
      isCrit: false,
      critDmgPct: 20,
      dmgDealtPct: 0,
      dmgTakenPct: 0,
      dmgReductionFactor: 1,
      eleResPct: 0,
      isPvp: true,
    });
    const stackedRedFactor = 0.8 * 0.8 * 0.8 * 0.9 * Math.pow(0.92, 4); // ~0.3302 (~67.0% reduction)
    const withRed = calcStandardDamage({
      baseStat: 4000,
      totalStat: 4000,
      skillMul: 2.0,
      targetTotalDef: 3000,
      isCrit: false,
      critDmgPct: 20,
      dmgDealtPct: 0,
      dmgTakenPct: 0,
      dmgReductionFactor: stackedRedFactor,
      eleResPct: 0,
      isPvp: true,
    });
    expect(withRed).toBeGreaterThan(10);
    expect(withRed).toBeCloseTo(noRed * stackedRedFactor, -1);

    // Break gauge ceil & break bonus floor
    expect(calcBreakGaugeDepletion(10, 5, 10)).toBe(17); // 15 * 1.1 = 16.5 -> ceil 17
    expect(calcBreakBonusIncrease(5, 30)).toBe(6); // 5 * 1.3 = 6.5 -> floor 6

    // Per-source MP gain floor (PvP Guide v3.1.0 example)
    expect(calcMpGain(20, 15) + calcMpGain(5, 15)).toBe(28);
    expect(calcHitMpRaw(10)).toBe(15);
    expect(calcHitMpRaw(40)).toBe(10);
    expect(calcHitMpRaw(41)).toBe(5);

    // Status hit chance multiplicative resistances
    expect(calcStatusHitChance(1.0, 25, 20, 48)).toBeCloseTo(1.0 * 1.25 * 0.8 * 0.52, 6);

    // Phase boundaries
    expect(getPhaseForTotalAV(0)).toBe(1);
    expect(getPhaseForTotalAV(150)).toBe(1);
    expect(getPhaseForTotalAV(150.001)).toBe(2);
    expect(getPhaseForTotalAV(250)).toBe(2);
    expect(getPhaseForTotalAV(1550)).toBe(15);
    expect(getPhaseForTotalAV(1550.1)).toBe(16);
  });
});
