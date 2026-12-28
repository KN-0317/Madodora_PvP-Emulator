import { describe, expect, it } from 'vitest';
import { calcBaseAV, f32, f32Add, f32Div, f32Mul } from '../../float32';
import { applyHasteToUnits, compareTimelineUnits, scaleAvOnSpdChange } from '../formulas';
import { SeededRng } from '../rng';
import type { BattleState, BattleUnit } from '../types';

function makeDummyUnit(
  uid: string,
  side: 'ally' | 'enemy',
  position: 1 | 2 | 3 | 4 | 5,
  av: number,
  lastHasteSeq = 0,
): BattleUnit {
  return {
    uid,
    side,
    position,
    sideSlotOrder: side === 'ally' ? position - 1 : 5 - position,
    kioku: { id: uid, japaneseName: uid, role: 'Buffer', element: 'Void' } as BattleUnit['kioku'],
    ascension: 5,
    specialAttackLevel: 10,
    support: null,
    portrait: null,
    crystals: [],
    baseHp: 10000,
    baseAtk: 4000,
    baseDef: 4000,
    baseSpd: 100,
    baseCritRate: 10,
    baseCritDmg: 20,
    targetingWeight: 10,
    maxBreakGauge: 165,
    maxMp: 100,
    isBpUnit: false,
    alive: true,
    hp: 10000,
    mp: 0,
    breakGauge: 165,
    isBroken: false,
    breakBonusPct: 100,
    barrier: 0,
    barrierTurns: 0,
    barrierSourceUid: null,
    barrierJustAppliedOnOwnTurn: false,
    magic: 0,
    magicMax: 5,
    countPoint: 0,
    countMax: 0,
    av,
    lastHasteSeq,
    modifiers: [],
    passives: [],
    conditionalSkillsById: new Map(),
    conditionalSkillsByName: new Map(),
    conditionalSkillTypesById: new Map(),
    stepUpLevel: 0,
    actionDamageTaken: 0,
    actionAttacked: false,
    actionBarrierAttacked: false,
    actionBarrierDestroyed: false,
    actionRecovered: false,
    actionConsumedHp: false,
    actionRemovableBuffsReceived: 0,
    actionCritHit: false,
    actionBroke: false,
    actionBreakBonusApplied: false,
    actionBreakBonusMaxed: false,
    actionKilled: false,
    actionOngoingDamaged: false,
    actionHitWithCurse: false,
    actionHitWithWeakness: false,
    actionHitWithCount: false,
  };
}

function makeDummyState(units: BattleUnit[]): BattleState {
  return {
    units,
    sp: { ally: 5, enemy: 5 },
    totalAV: 0,
    phase: 1,
    turnsExecuted: 0,
    hasteSeqCounter: 0,
    modifierSeqCounter: 0,
    zones: [],
    elementDrives: new Map(),
    rng: new SeededRng(1),
    isPvp: true,
    maxPhases: 15,
    maxTurns: 400,
    recordLog: false,
    log: [],
    uniqueStateNamesById: new Map(),
    fieldNamesById: new Map(),
    winner: null,
    endReason: null,
  };
}

describe('timeline 4-key tie-break & HASTE ordering (PVP_SPEC Q1-1)', () => {
  it('breaks exact opening ties in favor of defense (enemy), then sideSlotOrder', () => {
    const units = [
      makeDummyUnit('ally-1', 'ally', 1, 50),
      makeDummyUnit('ally-2', 'ally', 2, 50),
      makeDummyUnit('enemy-1', 'enemy', 1, 50),
      makeDummyUnit('enemy-5', 'enemy', 5, 50),
    ];
    units.sort(compareTimelineUnits);
    expect(units.map((u) => u.uid)).toEqual(['enemy-5', 'enemy-1', 'ally-1', 'ally-2']);
  });

  it('reproduces mirror Mabayu match: later HASTE on ally beats earlier HASTE on enemy', () => {
    const enemyHomura = makeDummyUnit('enemy-homura', 'enemy', 1, 10);
    const enemyMami = makeDummyUnit('enemy-mami', 'enemy', 2, 10);
    const allyHomura = makeDummyUnit('ally-homura', 'ally', 1, 10);
    const allyMami = makeDummyUnit('ally-mami', 'ally', 2, 10);
    const state = makeDummyState([enemyHomura, enemyMami, allyHomura, allyMami]);
    const getSpd = () => 100;

    // 1. Enemy Mabayu casts team-wide HASTE +10%
    applyHasteToUnits(state, [enemyHomura, enemyMami], 10, getSpd);
    // 2. Ally Mabayu casts team-wide HASTE +10% later
    applyHasteToUnits(state, [allyHomura, allyMami], 10, getSpd);

    const sorted = state.units.slice().sort(compareTimelineUnits);
    expect(sorted.map((u) => u.uid)).toEqual([
      'ally-homura',
      'ally-mami',
      'enemy-mami',
      'enemy-homura',
    ]);
  });

  it('reproduces exact 2nd-break timeline (まばゆ → 悪ほむ → ふうか → まどか → メガほむ)', () => {
    const madoka = makeDummyUnit('madoka', 'ally', 1, 0);
    const moemura = makeDummyUnit('moemura', 'ally', 2, 0);
    const fuuka = makeDummyUnit('fuuka', 'ally', 3, 0);
    const akuhomu = makeDummyUnit('akuhomu', 'ally', 4, 0);
    const mabayu = makeDummyUnit('mabayu', 'ally', 5, 0);
    const all = [madoka, moemura, fuuka, akuhomu, mabayu];
    const state = makeDummyState(all);
    const getSpd = () => 100;

    // まどか4凸(全体) → まどか天恵 → メガほむ天恵 → ふうか4凸(全体) → ふうか天恵 → 悪ほむアビ → まばゆ天恵
    applyHasteToUnits(state, all, 20, getSpd);
    applyHasteToUnits(state, [madoka], 20, getSpd);
    applyHasteToUnits(state, [moemura], 20, getSpd);
    applyHasteToUnits(state, all, 20, getSpd);
    applyHasteToUnits(state, [fuuka], 20, getSpd);
    applyHasteToUnits(state, [akuhomu], 20, getSpd);
    applyHasteToUnits(state, [mabayu], 20, getSpd);

    const sorted = state.units.slice().sort(compareTimelineUnits);
    expect(sorted.map((u) => u.uid)).toEqual([
      'mabayu',
      'akuhomu',
      'fuuka',
      'madoka',
      'moemura',
    ]);

    // Next Mabayu team-wide HASTE re-sorts everyone into formation order (#1→#5)
    applyHasteToUnits(state, all, 10, getSpd);
    const ressorted = state.units.slice().sort(compareTimelineUnits);
    expect(ressorted.map((u) => u.uid)).toEqual([
      'madoka',
      'moemura',
      'fuuka',
      'akuhomu',
      'mabayu',
    ]);
  });

  it('aligns enemy simultaneous HASTE in right-to-left order (#5 → #1)', () => {
    const e1 = makeDummyUnit('e1', 'enemy', 1, 0);
    const e2 = makeDummyUnit('e2', 'enemy', 2, 0);
    const e3 = makeDummyUnit('e3', 'enemy', 3, 0);
    const e4 = makeDummyUnit('e4', 'enemy', 4, 0);
    const e5 = makeDummyUnit('e5', 'enemy', 5, 0);
    const all = [e1, e2, e3, e4, e5];
    const state = makeDummyState(all);

    applyHasteToUnits(state, all, 20, () => 100);
    const sorted = state.units.slice().sort(compareTimelineUnits);
    expect(sorted.map((u) => u.uid)).toEqual(['e5', 'e4', 'e3', 'e2', 'e1']);
  });

  it('preserves 32-bit float sequential SPD scaling order sensitivity (Homura→Mami→Hazuki vs Hazuki→Mami→Homura)', () => {
    // Hazuki base SPD 116 + portrait 20% + support 20% + crystals +8+12 + haste 65%
    const applyOrder = (ratios: number[]): number => {
      let spd = Math.fround(116 * 1.4 + 20);
      let av = f32Div(10000, spd);
      for (const r of ratios) {
        const nextSpd = Math.fround(spd + Math.fround(116 * (r / 100)));
        av = f32Mul(av, f32Div(spd, nextSpd));
        spd = nextSpd;
      }
      return av;
    };
    const avA = applyOrder([26, 30, 10]); // Homura -> Mami -> Hazuki
    const avB = applyOrder([10, 30, 26]); // Hazuki -> Mami -> Homura
    expect(avA).not.toBe(avB);
  });

  it('keeps Fuka (227.46→250.26→273.06 + 20%×5) at exact AV=0 ahead of Hazuki (310.6 + 20%×5)', () => {
    const hazuki = makeDummyUnit('hazuki', 'ally', 4, 0, 20);
    const fuka = makeDummyUnit('fuka', 'ally', 5, 0, 20);
    const hazukiSpd = f32(310.6);
    const fukaSpd0 = f32Add(f32Mul(114, f32Add(1, f32Div(89, 100))), 12); // 227.46
    const fukaSpd1 = f32Add(f32Mul(114, f32Add(1, f32Div(109, 100))), 12); // 250.26
    const fukaSpd2 = f32Add(f32Mul(114, f32Add(1, f32Div(129, 100))), 12); // 273.06

    hazuki.av = calcBaseAV(hazukiSpd);
    fuka.av = calcBaseAV(fukaSpd0);
    scaleAvOnSpdChange(fuka, fukaSpd0, fukaSpd1);
    scaleAvOnSpdChange(fuka, fukaSpd1, fukaSpd2);

    const state = makeDummyState([hazuki, fuka]);
    for (let i = 0; i < 5; i++) {
      applyHasteToUnits(state, [hazuki, fuka], 20, (u) => (u.uid === 'hazuki' ? hazukiSpd : fukaSpd2));
    }

    expect(fuka.av).toBe(0);
    expect(hazuki.av).toBeGreaterThan(0);

    const sorted = [hazuki, fuka].sort(compareTimelineUnits);
    expect(sorted.map((u) => u.uid)).toEqual(['fuka', 'hazuki']);
  });
});
