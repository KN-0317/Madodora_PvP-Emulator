import { applyHasteSequential, calcBaseAV, f32, f32Add, f32Div, f32Mul } from '../float32';
import type { BattleState, BattleStepKind, BattleUnit } from './types';

/**
 * Standard ability damage base formula (Exedra Damage Calculator, verified 0-error on 22 live samples):
 * baseDmg = baseStat * mul * ((baseStat / 124)^1.2 + 12) / 20
 */
export function calcDamageBase(baseStat: number, skillMul: number): number {
  const s = Math.max(0, baseStat);
  return s * skillMul * (Math.pow(s / 124, 1.2) + 12) / 20;
}

/**
 * Defense factor (verified 0-error; totalAtk preserves fractional decimals):
 * defFactor = min(((totalAtk + 10) / (totalDef + 10)) * 0.12, 2)
 */
export function calcDefenseFactor(totalAtk: number, totalDef: number): number {
  const num = Math.max(0, totalAtk) + 10;
  const den = Math.max(0, totalDef) + 10;
  return Math.min((num / den) * 0.12, 2);
}

export interface StandardDamageParams {
  baseStat: number;
  totalStat: number;
  skillMul: number;
  targetTotalDef: number;
  isCrit: boolean;
  critDmgPct: number;
  dmgDealtPct: number;
  dmgTakenPct: number;
  /** Multiplicative damage reduction product across sources: ∏(1 - r_i). Defaults to 1. */
  dmgReductionFactor?: number;
  eleResPct: number;
  weakFactor?: number;
  breakBonusPct?: number;
  isPvp: boolean;
}

/**
 * Standard attack damage (DMG_ATK / DMG_DEF). Final rounding: Math.ceil, min 1.
 * PvP applies 0.25x multiplier and forces weakFactor = 1.0 unless overridden for PvE tests.
 */
export function calcStandardDamage(p: StandardDamageParams): number {
  const base = calcDamageBase(p.baseStat, p.skillMul);
  const defFac = calcDefenseFactor(p.totalStat, p.targetTotalDef);
  const critFac = p.isCrit ? 1 + p.critDmgPct / 100 : 1;
  const dealtFac = Math.max(0, 1 + p.dmgDealtPct / 100);
  const takenFac = Math.max(0, 1 + p.dmgTakenPct / 100) * Math.max(0, p.dmgReductionFactor ?? 1);
  const resFac = Math.max(0, 1 - p.eleResPct / 100);
  const weakFac = p.isPvp ? 1.0 : (p.weakFactor ?? 1.0);
  const breakFac = (p.breakBonusPct ?? 100) / 100;
  const modeFac = p.isPvp ? 0.25 : 1.0;

  const raw = base * defFac * critFac * dealtFac * takenFac * resFac * weakFac * breakFac * modeFac;
  return Math.max(1, Math.ceil(raw));
}

export interface AdditionalDamageParams {
  casterBaseAtk: number;
  addMul: number;
  actorTotalAtk: number;
  targetTotalDef: number;
  isCrit: boolean;
  actorCritDmgPct: number;
  dmgDealtPct: number;
  dmgTakenPct: number;
  dmgReductionFactor?: number;
  actorEleResPct: number;
  weakFactor?: number;
  breakBonusPct?: number;
  isPvp: boolean;
}

/**
 * Additional damage (ADDITIONAL_DAMAGE / TSUBAME_LINK).
 * Verified 0-error:
 *  - baseDmg uses caster's baseAtk and un-amplified addMul.
 *  - defFactor uses actor's totalAtk (fractional decimals kept) and target's totalDef.
 *  - element/weak/res and critDmg use actor's attributes; crit rolls independently.
 *  - final rounding: Math.ceil, min 1.
 */
export function calcAdditionalDamage(p: AdditionalDamageParams): number {
  return calcStandardDamage({
    baseStat: p.casterBaseAtk,
    totalStat: p.actorTotalAtk,
    skillMul: p.addMul,
    targetTotalDef: p.targetTotalDef,
    isCrit: p.isCrit,
    critDmgPct: p.actorCritDmgPct,
    dmgDealtPct: p.dmgDealtPct,
    dmgTakenPct: p.dmgTakenPct,
    dmgReductionFactor: p.dmgReductionFactor,
    eleResPct: p.actorEleResPct,
    weakFactor: p.weakFactor,
    breakBonusPct: p.breakBonusPct,
    isPvp: p.isPvp,
  });
}

export interface DotDamageParams {
  casterBaseAtk: number;
  dotMul: number;
  casterCurrentTotalAtk: number;
  targetCurrentTotalDef: number;
  slipDmgDealtPct: number;
  dmgTakenPct: number;
  dmgReductionFactor?: number;
  eleResPct: number;
  isPvp: boolean;
}

/**
 * Ongoing damage (CURSE_ATK / BURN_ATK).
 * Verified 0-error: same pipeline as standard damage, no crit (1.0x),
 * real-time caster totalAtk & target totalDef at DoT tick time, Math.ceil, min 1.
 * PvP applies 0.25x multiplier.
 */
export function calcDotDamage(p: DotDamageParams): number {
  const base = calcDamageBase(p.casterBaseAtk, p.dotMul);
  const defFac = calcDefenseFactor(p.casterCurrentTotalAtk, p.targetCurrentTotalDef);
  const dealtFac = Math.max(0, 1 + p.slipDmgDealtPct / 100);
  const takenFac = Math.max(0, 1 + p.dmgTakenPct / 100) * Math.max(0, p.dmgReductionFactor ?? 1);
  const resFac = Math.max(0, 1 - p.eleResPct / 100);
  const modeFac = p.isPvp ? 0.25 : 1.0;

  const raw = base * defFac * dealtFac * takenFac * resFac * modeFac;
  return Math.max(1, Math.ceil(raw));
}

/**
 * HP healing calculation (RECOVERY_HP / RECOVERY_HP_ATK / CONTINUOUS_RECOVERY).
 * Verified 0-error (Kyoko +367): fractional casterStat kept, Math.ceil, PvP 0.5x.
 */
export function calcHealAmount(
  casterStat: number,
  mul: number,
  flat: number,
  casterHealRatePct: number,
  isPvp: boolean,
): number {
  const raw = (Math.max(0, casterStat) * mul + flat) * Math.max(0, 1 + casterHealRatePct / 100);
  const modeFac = isPvp ? 0.5 : 1.0;
  return Math.max(0, Math.ceil(raw * modeFac));
}

/**
 * Barrier calculation (BARRIER). PvP halves barrier values (0.5x), Math.ceil.
 */
export function calcBarrierAmount(
  casterDef: number,
  mul: number,
  flat: number,
  isPvp: boolean,
): number {
  const raw = Math.max(0, casterDef) * mul + flat;
  const modeFac = isPvp ? 0.5 : 1.0;
  return Math.max(0, Math.ceil(raw * modeFac));
}

export interface ReflectDamageParams {
  barrierBeforeHit: number;
  reflectPct: number;
  defenderTotalDef: number;
  targetTotalDef: number;
  defenderDmgDealtPct?: number;
  targetDmgTakenPct?: number;
  targetDmgReductionFactor?: number;
  targetBreakBonusPct?: number;
  isPvp: boolean;
}

/**
 * Reflect damage (REFLECTION_RATIO, e.g. Kirika), verified 0-error on 24 live PvE samples + PvP footage:
 * - baseDmg = calcDamageBase(barrierBeforeHit, reflectPct / 100)
 * - defFactor = calcDefenseFactor(defenderTotalDef, targetTotalDef) (defender's own fractional total DEF)
 * - Applies defender's generic DMG dealt UP only (elemental DMG UP / elemental RES / weak / crit do NOT apply)
 * - Applies target's DMG taken UP, multiplicative DMG reduction, break bonus%, and PvP 0.25x (on top of 0.5x barrier)
 * - Final rounding: Math.ceil, min 1. Returns 0 when barrierBeforeHit <= 0 or reflectPct <= 0.
 */
export function calcReflectDamage(p: ReflectDamageParams): number {
  if (p.barrierBeforeHit <= 0 || p.reflectPct <= 0) return 0;
  const base = calcDamageBase(p.barrierBeforeHit, p.reflectPct / 100);
  const defFac = calcDefenseFactor(p.defenderTotalDef, p.targetTotalDef);
  const dealtFac = Math.max(0, 1 + (p.defenderDmgDealtPct ?? 0) / 100);
  const takenFac =
    Math.max(0, 1 + (p.targetDmgTakenPct ?? 0) / 100) *
    Math.max(0, p.targetDmgReductionFactor ?? 1);
  const breakFac = (p.targetBreakBonusPct ?? 100) / 100;
  const modeFac = p.isPvp ? 0.25 : 1.0;

  const raw = base * defFac * dealtFac * takenFac * breakFac * modeFac;
  return Math.max(1, Math.ceil(raw));
}

export interface BreakDamageParams {
  attackerBaseAtk: number;
  attackerTotalAtk: number;
  targetTotalDef: number;
  targetMaxBreakGauge: number;
  breakEffectPct: number;
  dmgTakenPct: number;
  /** Multiplicative damage reduction (DWN_RCV_DMG_RATIO only; Break Damage bypasses SHIELD/BARRIER). */
  dmgReductionFactor?: number;
  eleResPct: number;
  isPvp: boolean;
}

/**
 * Tentative Break Damage formula (barrier & shield bypassing HP damage on break).
 * Calibrated against 9 live PvP samples:
 *   - 4 new samples at BG 150 (119, 111, 111, 111): 0-error match
 *   - 5 Matchup 01 samples (17, 20, 24, 24, 26): conservative within 3–4
 *   mul = 0.125 * (maxBreakGauge / 150)  (clamped maxBreakGauge >= 1)
 *   raw = calcDamageBase(baseAtk, mul) * calcDefenseFactor(totalAtk, totalDef)
 *       * (1 + breakEffectPct / 100) * (1 + dmgTakenPct / 100) * dmgReductionFactor
 *       * (1 - eleResPct / 100) * (isPvp ? 0.25 : 1.0)
 * Final rounding: Math.max(1, Math.ceil(raw)). Exact formula TBD (PVP_SPEC Q2-2).
 */
export function calcBreakDamage(p: BreakDamageParams): number {
  const bgScale = Math.max(1, p.targetMaxBreakGauge) / 150;
  const mul = 0.125 * bgScale;
  const base = calcDamageBase(p.attackerBaseAtk, mul);
  const defFac = calcDefenseFactor(p.attackerTotalAtk, p.targetTotalDef);
  const breakEffFac = Math.max(0, 1 + p.breakEffectPct / 100);
  const takenFac = Math.max(0, 1 + p.dmgTakenPct / 100) * Math.max(0, p.dmgReductionFactor ?? 1);
  const resFac = Math.max(0, 1 - p.eleResPct / 100);
  const modeFac = p.isPvp ? 0.25 : 1.0;
  const raw = base * defFac * breakEffFac * takenFac * resFac * modeFac;
  return Math.max(1, Math.ceil(raw));
}

/**
 * Break gauge depletion: fixed add first, then multiplicative target ratio, Math.ceil.
 */
export function calcBreakGaugeDepletion(
  baseVal: number,
  fixedAdd: number,
  targetRcvBreakRatioPct: number,
): number {
  const raw = (Math.max(0, baseVal) + fixedAdd) * Math.max(0, 1 + targetRcvBreakRatioPct / 100);
  return Math.max(0, Math.ceil(raw));
}

/**
 * Break bonus increase modifier: multiplicative then Math.floor.
 */
export function calcBreakBonusIncrease(baseBonusPct: number, increaseRatioPct: number): number {
  return Math.max(0, Math.floor(baseBonusPct * Math.max(0, 1 + increaseRatioPct / 100)));
}

/**
 * Individual MP gain with MP recovery rate applied per source and floored.
 */
export function calcMpGain(rawAmount: number, mpRecoveryRatePct: number): number {
  return Math.max(0, Math.floor(rawAmount * Math.max(0, 1 + mpRecoveryRatePct / 100)));
}

/**
 * Raw MP gained when hit, based on target's remaining HP%.
 * Applies even when damage is absorbed by a barrier.
 */
export function calcHitMpRaw(remainingHpPct: number): number {
  if (remainingHpPct <= 10) return 15;
  if (remainingHpPct <= 40) return 10;
  return 5;
}

/**
 * Multiplicative status/debuff hit chance calculation.
 */
export function calcStatusHitChance(
  baseChance: number,
  hitRatePct: number,
  individualResPct: number,
  genericDebuffResPct: number,
): number {
  const hitFac = Math.max(0, 1 + hitRatePct / 100);
  const indFac = Math.max(0, 1 - individualResPct / 100);
  const genFac = Math.max(0, 1 - genericDebuffResPct / 100);
  return Math.max(0, Math.min(1, baseChance * hitFac * indFac * genFac));
}

/**
 * Phase number from cumulative AV: Phase 1 is [0, 150], each subsequent phase is +100 AV.
 */
export function getPhaseForTotalAV(totalAV: number): number {
  if (totalAV <= 150) return 1;
  return 1 + Math.ceil((totalAV - 150) / 100);
}

/**
 * Base AV subtracted when rendering integer AV differences on the simulator timeline.
 * Live game shows offset from the first actor before battle starts (`initial` / `battle_start`),
 * and raw remaining AV (base 0) during active/mid-turn steps (`action`, `ultimate`, `extra_turn`, etc.).
 */
export function getTimelineDisplayBaseAV(stepKind: BattleStepKind, firstAv: number): number {
  return stepKind === 'initial' || stepKind === 'battle_start' ? firstAv : 0;
}

/**
 * Strict 4-key deterministic timeline comparator (PVP_SPEC Q1-1):
 *  1. av ASC (exact 32-bit float)
 *  2. lastHasteSeq DESC (more recently hasted unit acts first)
 *  3. isDefense DESC (enemy/defense team wins exact ties)
 *  4. sideSlotOrder ASC (ally #1→#5, enemy #5→#1)
 */
export function compareTimelineUnits(a: BattleUnit, b: BattleUnit): number {
  const avA = f32(a.av);
  const avB = f32(b.av);
  if (avA !== avB) return avA - avB;
  if (a.lastHasteSeq !== b.lastHasteSeq) return b.lastHasteSeq - a.lastHasteSeq;
  if (a.side !== b.side) return a.side === 'enemy' ? -1 : 1;
  return a.sideSlotOrder - b.sideSlotOrder;
}

/**
 * Dynamically scales remaining AV when SPD changes using 32-bit float math:
 * AV_new = f32Mul(AV_rem, f32Div(oldSpd, newSpd))
 */
export function scaleAvOnSpdChange(unit: BattleUnit, oldSpd: number, newSpd: number): void {
  const o = f32(oldSpd);
  const n = f32(newSpd);
  if (o > 0 && n > 0 && unit.av > 0) {
    // Distance-preserving 32-bit float scaling: av * oldSpd / newSpd
    // Prevents +1 ULP drift across chained SPD buffs (e.g. Fuka 227.46 -> 250.26 -> 273.06).
    unit.av = f32Div(f32Mul(unit.av, o), n);
  }
}

/**
 * Applies a HASTE effect to one or more units simultaneously.
 * Assigns a single shared new `lastHasteSeq` to all targets so that:
 *  - Single/self HASTE elevates that unit above tied units with older seq.
 *  - Party-wide HASTE resets all tied units to the same seq, re-sorting them
 *    by formation order (ally #1→#5, enemy #5→#1).
 */
export function applyHasteToUnits(
  state: BattleState,
  targets: BattleUnit[],
  pct: number,
  getSpd: (u: BattleUnit) => number,
): void {
  if (targets.length === 0) return;
  state.hasteSeqCounter += 1;
  const seq = state.hasteSeqCounter;
  for (const u of targets) {
    if (!u.alive) continue;
    const baseAV = calcBaseAV(getSpd(u));
    u.av = applyHasteSequential(u.av, baseAV, [pct], true);
    u.lastHasteSeq = seq;
  }
}

/**
 * Applies a SLOW (action order delay) effect using 32-bit float arithmetic.
 */
export function applySlowToUnit(
  unit: BattleUnit,
  pct: number,
  unitSpd: number,
): void {
  if (!unit.alive) return;
  const baseAV = calcBaseAV(unitSpd);
  const delta = f32Mul(baseAV, f32Div(pct, 100));
  unit.av = f32Add(unit.av, delta);
}
