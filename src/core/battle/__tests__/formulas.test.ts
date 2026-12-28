import { describe, expect, it } from 'vitest';
import {
  calcAdditionalDamage,
  calcBarrierAmount,
  calcBreakBonusIncrease,
  calcBreakDamage,
  calcBreakGaugeDepletion,
  calcDotDamage,
  calcHealAmount,
  calcHitMpRaw,
  calcMpGain,
  calcReflectDamage,
  calcStandardDamage,
  calcStatusHitChance,
  getPhaseForTotalAV,
  getTimelineDisplayBaseAV,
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

    // Reflect damage (verified 0-error on 24 live PvE samples + PvP footage)
    expect(
      calcReflectDamage({
        barrierBeforeHit: 0,
        reflectPct: 50,
        defenderTotalDef: 6000,
        targetTotalDef: 1700,
        isPvp: true,
      }),
    ).toBe(0);
    expect(
      calcReflectDamage({
        barrierBeforeHit: 1000,
        reflectPct: 0,
        defenderTotalDef: 6000,
        targetTotalDef: 1700,
        isPvp: true,
      }),
    ).toBe(0);

    // Step 2 (Forest Extra, no DMG dealt UP, fractional DEF preserved: 6138.45 -> 3888, floored 6138 -> 3887)
    const kDef1 = 4447 * 1.35 + 135; // 6138.45
    const hDef1 = 3633 * 1.35 + 10; // 4914.55
    expect(
      calcReflectDamage({ barrierBeforeHit: 4334, reflectPct: 50, defenderTotalDef: kDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(3888);
    expect(
      calcReflectDamage({ barrierBeforeHit: 4334, reflectPct: 50, defenderTotalDef: Math.floor(kDef1), targetTotalDef: 1700, isPvp: false }),
    ).toBe(3887);
    expect(
      calcReflectDamage({ barrierBeforeHit: 4334, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(3114);
    expect(
      calcReflectDamage({ barrierBeforeHit: 3453, reflectPct: 50, defenderTotalDef: kDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(2465);
    expect(
      calcReflectDamage({ barrierBeforeHit: 2959, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(1458);
    expect(
      calcReflectDamage({ barrierBeforeHit: 2572, reflectPct: 50, defenderTotalDef: kDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(1389);
    expect(
      calcReflectDamage({ barrierBeforeHit: 1584, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(456);
    expect(
      calcReflectDamage({ barrierBeforeHit: 2572, reflectPct: 50, defenderTotalDef: kDef1, targetTotalDef: 1785, isPvp: false }),
    ).toBe(1323);
    expect(
      calcReflectDamage({ barrierBeforeHit: 1584, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1785, isPvp: false }),
    ).toBe(434);

    // Step 3 (barrier break on hit 244 -> 31/29, remaining 254 -> 40/38)
    expect(
      calcReflectDamage({ barrierBeforeHit: 244, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(31);
    expect(
      calcReflectDamage({ barrierBeforeHit: 244, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1785, isPvp: false }),
    ).toBe(29);
    expect(
      calcReflectDamage({ barrierBeforeHit: 254, reflectPct: 50, defenderTotalDef: kDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(40);
    expect(
      calcReflectDamage({ barrierBeforeHit: 254, reflectPct: 50, defenderTotalDef: kDef1, targetTotalDef: 1785, isPvp: false }),
    ).toBe(38);

    // Step 4 (Dark Extra, Kirika generic DMG dealt +15%, Homura +0%, weak ignored)
    const kDef2 = 4622 * 1.35 + 135; // 6374.7
    expect(
      calcReflectDamage({ barrierBeforeHit: 4485, reflectPct: 50, defenderTotalDef: kDef2, targetTotalDef: 1700, defenderDmgDealtPct: 15, isPvp: false }),
    ).toBe(4977);
    expect(
      calcReflectDamage({ barrierBeforeHit: 4485, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(3338);
    expect(
      calcReflectDamage({ barrierBeforeHit: 4060, reflectPct: 50, defenderTotalDef: kDef2, targetTotalDef: 1700, defenderDmgDealtPct: 15, isPvp: false }),
    ).toBe(4069);
    expect(
      calcReflectDamage({ barrierBeforeHit: 3110, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(1607);
    expect(
      calcReflectDamage({ barrierBeforeHit: 3741, reflectPct: 50, defenderTotalDef: kDef2, targetTotalDef: 1700, defenderDmgDealtPct: 15, isPvp: false }),
    ).toBe(3452);
    expect(
      calcReflectDamage({ barrierBeforeHit: 2079, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(745);
    expect(
      calcReflectDamage({ barrierBeforeHit: 3741, reflectPct: 50, defenderTotalDef: kDef2, targetTotalDef: 1785, defenderDmgDealtPct: 15, isPvp: false }),
    ).toBe(3289);
    expect(
      calcReflectDamage({ barrierBeforeHit: 2079, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1785, isPvp: false }),
    ).toBe(710);

    // Step 6 (Dark Extra, Dark DMG +20% portrait ignored -> defenderDmgDealtPct=0)
    const kDef3 = 4632 * 1.35 + 135; // 6388.2
    expect(
      calcReflectDamage({ barrierBeforeHit: 4494, reflectPct: 50, defenderTotalDef: kDef3, targetTotalDef: 1700, isPvp: false }),
    ).toBe(4354);
    expect(
      calcReflectDamage({ barrierBeforeHit: 4494, reflectPct: 50, defenderTotalDef: hDef1, targetTotalDef: 1700, isPvp: false }),
    ).toBe(3352);

    // Break bonus, dmgReductionFactor, PvP 0.25x, min 1
    expect(
      calcReflectDamage({ barrierBeforeHit: 4494, reflectPct: 50, defenderTotalDef: kDef3, targetTotalDef: 1700, targetBreakBonusPct: 150, isPvp: false }),
    ).toBe(Math.ceil(4353.9421 * 1.5));
    expect(
      calcReflectDamage({ barrierBeforeHit: 4494, reflectPct: 50, defenderTotalDef: kDef3, targetTotalDef: 1700, targetDmgReductionFactor: 0.8, isPvp: true }),
    ).toBe(Math.ceil(4353.9421 * 0.8 * 0.25));
    expect(
      calcReflectDamage({ barrierBeforeHit: 1, reflectPct: 50, defenderTotalDef: 100, targetTotalDef: 5000, isPvp: true }),
    ).toBe(1);

    // Standard DMG_DEF live matches (2540 / 19681 / 20671)
    expect(
      calcStandardDamage({
        baseStat: 4447,
        totalStat: kDef1,
        skillMul: 1.55,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 80,
        isPvp: false,
      }),
    ).toBe(2540);
    expect(
      calcStandardDamage({
        baseStat: 4622,
        totalStat: kDef2,
        skillMul: 1.55,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 15,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(19681);
    expect(
      calcStandardDamage({
        baseStat: 4632,
        totalStat: kDef3,
        skillMul: 1.55,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 20,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(20671);

    // Sayaka solo live matches (Dark Extra, baseDef=4289, Water weak 1.2x, non-crit)
    const sBaseDef = 4289;
    expect(
      calcStandardDamage({
        baseStat: sBaseDef,
        totalStat: sBaseDef * 1.2, // Magic 0, A4 DEF +20%
        skillMul: 0.5,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(3831);
    expect(
      calcStandardDamage({
        baseStat: sBaseDef,
        totalStat: sBaseDef * 1.24, // Magic 2, DEF +24%
        skillMul: 0.5,
        targetTotalDef: 1700,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(3958);
    expect(
      calcStandardDamage({
        baseStat: sBaseDef,
        totalStat: sBaseDef * 1.28, // Magic 4, DEF +28%
        skillMul: 0.5,
        targetTotalDef: 1785, // Center enemy DEF +5%
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: 0,
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(3892);
    expect(
      calcStandardDamage({
        baseStat: sBaseDef,
        totalStat: sBaseDef * 1.32, // Magic 6, DEF +32%
        skillMul: 1.75,
        targetTotalDef: 1785,
        isCrit: false,
        critDmgPct: 20,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: -5, // Counter elemental RES down -5%
        weakFactor: 1.2,
        isPvp: false,
      }),
    ).toBe(14749);
    expect(calcBarrierAmount(sBaseDef * 1.32, 0.7, 527, false)).toBe(4491);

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

    // Simulator timeline display base AV matches live game
    expect(getTimelineDisplayBaseAV('initial', 11.267)).toBe(11.267);
    expect(getTimelineDisplayBaseAV('battle_start', 11.267)).toBe(11.267);
    expect(getTimelineDisplayBaseAV('action', 7.866)).toBe(0);
    expect(getTimelineDisplayBaseAV('ultimate', 7.866)).toBe(0);
    expect(getTimelineDisplayBaseAV('extra_turn', 7.866)).toBe(0);
    expect(getTimelineDisplayBaseAV('follow_up', 7.866)).toBe(0);
    expect(getTimelineDisplayBaseAV('dot', 7.866)).toBe(0);
    expect(getTimelineDisplayBaseAV('stun_skip', 7.866)).toBe(0);
  });

  it('matches live PvP Step 1 SHIELD 20% with single Math.ceil (no double-ceil)', () => {
    // Matchup 01 Step 1 (Fuka Battle Skill 135%, baseAtk=4255, totalAtk=4637.95, dealt=+8%,
    // dmgRed = 0.37985577926551145 * 0.8 (SHIELD 20%), isPvp=true):
    const baseRed = 0.37985577926551145;
    const withShield = baseRed * 0.8;
    const common = {
      baseStat: 4255,
      totalStat: 4637.95,
      skillMul: 1.35,
      critDmgPct: 50,
      dmgDealtPct: 8,
      dmgTakenPct: 0,
      dmgReductionFactor: withShield,
      eleResPct: 0,
      isPvp: true,
    };
    // 敵#3 さな (non-crit): single ceil = 111 (old double-ceil was 112)
    expect(calcStandardDamage({ ...common, targetTotalDef: 9693.3, isCrit: false })).toBe(111);
    // 敵#2 キリカ (non-crit): single ceil = 103 (old double-ceil was 104)
    expect(calcStandardDamage({ ...common, targetTotalDef: 10443, isCrit: false })).toBe(103);
    // 敵#1 さやか (crit): single ceil = 158
    expect(calcStandardDamage({ ...common, targetTotalDef: 10220.2, isCrit: true })).toBe(158);
  });

  it('matches all 4 new live Break Damage samples and stays conservative on Matchup 01 (mul = 0.125 * BG/150)', () => {
    // 2026-12-29 live Fuka Lv.9 Ult samples (BG 150, baseAtk 4644, totalAtk 4644*1.34, eleRes -2%, isPvp true)
    const m02 = {
      attackerBaseAtk: 4644,
      attackerTotalAtk: 4644 * 1.34,
      targetMaxBreakGauge: 150,
      breakEffectPct: 0,
      dmgTakenPct: 0,
      eleResPct: -2,
      isPvp: true,
    };
    expect(calcBreakDamage({ ...m02, targetTotalDef: 3730, dmgReductionFactor: 0.9 })).toBe(119);
    expect(calcBreakDamage({ ...m02, targetTotalDef: 4448, dmgReductionFactor: 1.0 })).toBe(111);
    expect(calcBreakDamage({ ...m02, targetTotalDef: 4450, dmgReductionFactor: 1.0 })).toBe(111);
    expect(calcBreakDamage({ ...m02, targetTotalDef: 4448, dmgReductionFactor: 1.0 })).toBe(111);

    // Matchup 01 5 samples (17, 20, 24, 24, 26) — conservative within 5 using actual Step 4 / Step 5 totalAtk
    const dmgRed = 0.37985577926551145;
    const fukaStep4 = { attackerBaseAtk: 4255, attackerTotalAtk: 4637.95, breakEffectPct: 0, dmgTakenPct: 0, dmgReductionFactor: dmgRed, isPvp: true };
    const fukaStep5 = { attackerBaseAtk: 4255, attackerTotalAtk: 6339.95, breakEffectPct: 0, dmgTakenPct: 0, dmgReductionFactor: dmgRed, isPvp: true };
    const sFuka = calcBreakDamage({ ...fukaStep4, targetTotalDef: 8412.9, targetMaxBreakGauge: 150, eleResPct: 0 });
    const sHomura = calcBreakDamage({ ...fukaStep4, targetTotalDef: 7774.32, targetMaxBreakGauge: 165, eleResPct: 0 });
    const sSayaka = calcBreakDamage({ ...fukaStep5, targetTotalDef: 10432.52, targetMaxBreakGauge: 195, eleResPct: -2 });
    const sKirika = calcBreakDamage({ ...fukaStep5, targetTotalDef: 10649.6, targetMaxBreakGauge: 195, eleResPct: -2 });
    const sSana = calcBreakDamage({ ...fukaStep5, targetTotalDef: 9895.98, targetMaxBreakGauge: 195, eleResPct: -2 });

    expect(sFuka).toBeGreaterThanOrEqual(1);
    expect(sFuka).toBeLessThanOrEqual(20);
    expect(sHomura).toBeLessThanOrEqual(25);
    expect(sSayaka).toBeLessThanOrEqual(30);
    expect(sKirika).toBeLessThanOrEqual(30);
    expect(sSana).toBeLessThanOrEqual(30);
    expect(Math.abs(sFuka - 17)).toBeLessThanOrEqual(5);
    expect(Math.abs(sHomura - 20)).toBeLessThanOrEqual(5);
    expect(Math.abs(sSayaka - 24)).toBeLessThanOrEqual(5);
    expect(Math.abs(sKirika - 24)).toBeLessThanOrEqual(5);
    expect(Math.abs(sSana - 26)).toBeLessThanOrEqual(5);

    // UP_BREAK_EFFECT scales Break Damage proportionally; PvE removes the 0.25x factor
    const doubledEff = calcBreakDamage({ ...fukaStep5, breakEffectPct: 100, targetTotalDef: 9895.98, targetMaxBreakGauge: 195, eleResPct: -2 });
    expect(doubledEff).toBeGreaterThan(sSana);
    expect(doubledEff).toBeLessThanOrEqual(sSana * 2 + 1);

    const pve = calcBreakDamage({ ...fukaStep5, isPvp: false, targetTotalDef: 9895.98, targetMaxBreakGauge: 195, eleResPct: -2 });
    expect(pve).toBeGreaterThan(sSana * 3);
    expect(pve).toBeLessThanOrEqual(sSana * 4 + 3);
  });
});
