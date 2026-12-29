import type {
  DslEffect,
  ElementType,
  GameDatabase,
  PartyPreset,
  RoleType,
  SkillBlock,
} from '../types';
import { calcBaseAV, f32Add, f32Div, f32Mul, f32Sub } from '../float32';
import { getSpecialAttackLevelEntry } from '../specialAttackLevels';
import {
  chooseActionType,
  chooseAllyTarget,
  chooseEnemyTarget,
  expandTargets,
  isAllyTargetingSingleSkill,
} from './ai';
import { evaluateConditions } from './conditions';
import {
  applyHasteToUnits,
  applySlowToUnit,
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
  compareTimelineUnits,
  getPhaseForTotalAV,
  scaleAvOnSpdChange,
} from './formulas';
import { createInitialBattleState, resolveSwitchSkillEffects } from './unitInit';
import type {
  ActionSkillType,
  BattleEvent,
  BattleModifier,
  BattleModifierSnapshot,
  BattleOptions,
  BattleResult,
  BattleSide,
  BattleState,
  BattleStepKind,
  BattleStepSnapshot,
  BattleUnit,
  BattleUnitSnapshot,
  MonteCarloOptions,
  MonteCarloSummary,
} from './types';

const MAX_SP = 6;
const MAX_FOLLOWUP_DEPTH = 10;
const MAX_EXTRA_TURNS_PER_STEP = 6;

const ALLY_TARGET_OPCODES = new Set([
  'UP_ATK_RATIO', 'UP_ATK_FIXED', 'UP_ATK_ACCUM_RATIO',
  'UP_DEF_RATIO', 'UP_DEF_FIXED', 'UP_DEF_ACCUM_RATIO',
  'UP_HP_RATIO', 'UP_HP_FIXED',
  'UP_SPD_RATIO', 'UP_SPD_FIXED', 'UP_SPD_ACCUM_RATIO',
  'UP_CTR_FIXED', 'UP_CTR_RATIO', 'UP_CTR_ACCUM_RATIO',
  'UP_CTD_FIXED', 'UP_CTD_RATIO', 'UP_CTD_ACCUM_RATIO',
  'UP_GIV_DMG_RATIO', 'UP_GIV_DMG_ACCUM_RATIO',
  'DWN_RCV_DMG_RATIO',
  'UP_WEAK_ELEMENT_DMG_RATIO', 'UP_ELEMENT_DMG_RATE_RATIO',
  'UP_HEAL_RATE_RATIO', 'UP_EP_RECOVER_RATE_RATIO',
  'UP_BREAK_EFFECT', 'UP_BREAK_DAMAGE_RECEIVE_RATIO',
  'UP_GIV_BREAK_POINT_DMG_FIXED', 'DRIVE_UP_BREAK_POINT_DMG_FIXED',
  'UP_GIV_SLIP_DMG_RATIO',
  'UP_ABNORMAL_HIT_RATE_RATIO', 'UP_DEBUFF_HIT_RATE_RATIO',
  'UP_ABNORMAL_RESIST_RATIO', 'UP_DEBUFF_RESIST_RATIO',
  'UP_BUFF_EFFECT_VALUE', 'UP_DEBUFF_EFFECT_VALUE',
  'ADD_BUFF_TURN', 'ADD_BUFF_TURN_IMM', 'ADD_DEBUFF_TURN', 'ADD_DEBUFF_TURN_IMM',
  'UP_HATE',
  'BARRIER', 'SHIELD', 'RECOVERY_HP', 'RECOVERY_HP_ATK', 'CONTINUOUS_RECOVERY',
  'GAIN_EP_FIXED', 'GAIN_EP_RATIO', 'GAIN_SP_FIXED',
  'HASTE', 'CUTOUT', 'ADDITIONAL_DAMAGE', 'TSUBAME_CORE', 'TSUBAME_LINK',
  'UNIQUE_BUFF', 'UNIQUE_BUFF_ACCUM', 'RESET_UNIQUE_BUFF',
  'REMOVE_ALL_DEBUFF', 'REMOVE_ALL_ABNORMAL',
  'CHARGE', 'GAIN_CHARGE_POINT', 'CONSUME_CHARGE_POINT',
  'COUNT', 'GAIN_COUNT_POINT', 'CONSUME_COUNT_POINT',
  'ADDITIONAL_TURN_UNIT_ACT', 'RE_ACTION_TURN_UNIT_ACT',
  'UNIQUE_ELEMENT_DRIVE', 'OVER_BREAK_DAMAGE_RECEIVE_RATE_DRIVE',
  'REFLECTION_RATIO', 'CONSUME_SELF_HP',
  'ZONE_EXPAND', 'UNIQUE_ZONE', 'ZONE_STACK', 'GAIN_ZONE_STACK', 'CONSUME_ZONE_STACK',
  'SWITCH_SKILL', 'STEP_UP_SKILL', 'ADDITIONAL_SKILL_ACT',
]);

const BUFF_AMP_EXCLUDED_OPCODES = new Set([
  'HASTE', 'SLOW', 'GAIN_EP_FIXED', 'GAIN_EP_RATIO', 'GAIN_SP_FIXED',
  'ADDITIONAL_DAMAGE', 'TSUBAME_CORE', 'TSUBAME_LINK',
  'UP_BUFF_EFFECT_VALUE', 'UP_DEBUFF_EFFECT_VALUE',
  'ADD_BUFF_TURN', 'ADD_BUFF_TURN_IMM', 'ADD_DEBUFF_TURN', 'ADD_DEBUFF_TURN_IMM',
  'BARRIER', 'SHIELD', 'RECOVERY_HP', 'RECOVERY_HP_ATK', 'CONTINUOUS_RECOVERY',
  'CHARGE', 'GAIN_CHARGE_POINT', 'CONSUME_CHARGE_POINT',
  'COUNT', 'GAIN_COUNT_POINT', 'CONSUME_COUNT_POINT',
  'CUTOUT', 'UNIQUE_BUFF', 'UNIQUE_BUFF_ACCUM', 'RESET_UNIQUE_BUFF',
  'REMOVE_ALL_BUFF', 'REMOVE_ALL_DEBUFF', 'REMOVE_ALL_ABNORMAL',
  'SWITCH_SKILL', 'STEP_UP_SKILL', 'ADDITIONAL_SKILL_ACT',
  'ADDITIONAL_TURN_UNIT_ACT', 'RE_ACTION_TURN_UNIT_ACT',
  'UP_GIV_BREAK_POINT_DMG_FIXED', 'DRIVE_UP_BREAK_POINT_DMG_FIXED',
  'UNIQUE_ELEMENT_DRIVE', 'OVER_BREAK_DAMAGE_RECEIVE_RATE_DRIVE',
]);

const DEBUFF_AMP_EXCLUDED_OPCODES = new Set([
  'SLOW', 'STUN', 'UNIQUE_DEBUFF', 'UNIQUE_DEBUFF_ACCUM',
]);

const PRE_BATTLE_START_AMPLIFIER_OPCODES = new Set([
  'UP_BUFF_EFFECT_VALUE',
  'UP_DEBUFF_EFFECT_VALUE',
  'ADD_BUFF_TURN',
  'ADD_DEBUFF_TURN',
]);

const PASSIVE_ONLY_STAT_OPCODES = new Set([
  'UP_HP_RATIO', 'UP_HP_FIXED',
  'UP_ATK_RATIO', 'UP_ATK_FIXED', 'UP_ATK_ACCUM_RATIO',
  'UP_DEF_RATIO', 'UP_DEF_FIXED', 'UP_DEF_ACCUM_RATIO',
  'UP_SPD_RATIO', 'UP_SPD_FIXED', 'UP_SPD_ACCUM_RATIO',
  'UP_CTR_FIXED', 'UP_CTR_RATIO', 'UP_CTR_ACCUM_RATIO',
  'UP_CTD_FIXED', 'UP_CTD_RATIO', 'UP_CTD_ACCUM_RATIO',
  'UP_GIV_DMG_RATIO', 'UP_GIV_DMG_ACCUM_RATIO', 'DWN_RCV_DMG_RATIO',
  'UP_WEAK_ELEMENT_DMG_RATIO', 'UP_ELEMENT_DMG_RATE_RATIO',
  'UP_HEAL_RATE_RATIO', 'UP_EP_RECOVER_RATE_RATIO',
  'UP_BREAK_EFFECT', 'UP_BREAK_DAMAGE_RECEIVE_RATIO',
  'UP_GIV_BREAK_POINT_DMG_FIXED', 'DRIVE_UP_BREAK_POINT_DMG_FIXED',
  'UP_GIV_SLIP_DMG_RATIO',
  'UP_ABNORMAL_HIT_RATE_RATIO', 'UP_DEBUFF_HIT_RATE_RATIO',
  'UP_ABNORMAL_RESIST_RATIO', 'UP_DEBUFF_RESIST_RATIO',
  'UP_BUFF_EFFECT_VALUE', 'UP_DEBUFF_EFFECT_VALUE',
  'ADD_BUFF_TURN', 'ADD_DEBUFF_TURN',
  'UP_HATE', 'UP_RCV_CTR_RATIO',
  'DWN_ATK_RATIO', 'DWN_DEF_RATIO', 'DWN_DEF_ACCUM_RATIO', 'DWN_SPD_RATIO',
  'DWN_ELEMENT_RESIST_ACCUM_RATIO',
  'UP_RCV_DMG_RATIO', 'UP_AIM_RCV_DMG_RATIO', 'UP_RCV_BREAK_POINT_DMG_RATIO',
  'REFLECTION_RATIO', 'OVER_BREAK_DAMAGE_RECEIVE_RATE_DRIVE',
  'ADDITIONAL_DAMAGE',
]);

const DAMAGE_ELEMENT_SCOPED_OPCODES = new Set([
  'UP_ELEMENT_DMG_RATE_RATIO',
  'UP_AIM_RCV_DMG_RATIO',
  'DWN_ELEMENT_RESIST_ACCUM_RATIO',
  'UP_WEAK_ELEMENT_DMG_RATIO',
  'DRIVE_UP_BREAK_POINT_DMG_FIXED',
  'OVER_BREAK_DAMAGE_RECEIVE_RATE_DRIVE',
]);

interface PendingFollowUp {
  owner: BattleUnit;
  skillId: string;
  targetSide: BattleSide;
  mainTarget: BattleUnit | null;
  depth: number;
}

type ExtraTurnKind = 'additional_turn' | 're_action';

interface PendingExtraTurn {
  unit: BattleUnit;
  kind: ExtraTurnKind;
}

interface PendingActionMeta {
  pendingFollowUps: PendingFollowUp[];
  pendingExtraTurns: PendingExtraTurn[];
  /** Keys `${unitUid}:${skillId}` already triggered this turn (1-per-turn cap per condition). */
  triggeredFollowUpKeys: Set<string>;
  /** Sides that already fired a post-action interrupt Ultimate in this turn (including spawned Extra Turns). */
  interruptUltUsedSides: Set<BattleSide>;
  turnActorUid: string;
  recordStep?: (
    kind: BattleStepKind,
    actor: BattleUnit | null,
    pendingExtraTurns?: PendingExtraTurn[],
  ) => void;
}

function isUnitIncapacitated(u: BattleUnit): boolean {
  return u.isBroken || u.modifiers.some((m) => m.opcode === 'STUN');
}

function parsePct(raw: string | undefined): number {
  if (!raw) return 0;
  const n = Number.parseFloat(raw.trim().replace(/%$/, ''));
  return Number.isFinite(n) ? n : 0;
}

function parseIntParam(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) ? n : fallback;
}

function emitEvent(state: BattleState, ev: Omit<BattleEvent, 'phase' | 'totalAV'>): void {
  if (!state.recordLog) return;
  state.log.push({
    phase: state.phase,
    totalAV: state.totalAV,
    ...ev,
  });
}

function getLivingAllies(state: BattleState, side: BattleSide): BattleUnit[] {
  return state.units
    .filter((u) => u.side === side && u.alive)
    .sort((a, b) => a.sideSlotOrder - b.sideSlotOrder);
}

function getLivingOpponents(state: BattleState, side: BattleSide): BattleUnit[] {
  return getLivingAllies(state, side === 'ally' ? 'enemy' : 'ally');
}

function getAllUnitsInActivationOrder(state: BattleState): BattleUnit[] {
  // Passive activation order is left-to-right (position ASC #1→#5) for BOTH ally and enemy,
  // independent of timeline tie-break sideSlotOrder (enemy #5→#1).
  const allies = state.units
    .filter((u) => u.side === 'ally' && u.alive)
    .sort((a, b) => a.position - b.position);
  const enemies = state.units
    .filter((u) => u.side === 'enemy' && u.alive)
    .sort((a, b) => a.position - b.position);
  return [...allies, ...enemies];
}

function getModifierActive(
  state: BattleState,
  unit: BattleUnit,
  mod: BattleModifier,
  ctx?: {
    actor?: BattleUnit | null;
    actorSkillType?: ActionSkillType | null;
    actorSkillRange?: string | null;
    mainTarget?: BattleUnit | null;
    eachTarget?: BattleUnit | null;
    allTargets?: BattleUnit[];
  },
): boolean {
  if (!mod.effectConditions || mod.effectConditions.length === 0) return true;
  return evaluateConditions(mod.effectConditions, {
    state,
    self: unit,
    actor: ctx?.actor ?? unit,
    actorSkillType: ctx?.actorSkillType ?? null,
    actorSkillRange: ctx?.actorSkillRange ?? null,
    mainTarget: ctx?.mainTarget ?? null,
    eachTarget: ctx?.eachTarget ?? null,
    allTargets: ctx?.allTargets,
    getUnitMaxHp: (u) => getUnitMaxHp(state, u),
  });
}

function sumMods(
  state: BattleState,
  unit: BattleUnit,
  opcodes: readonly string[],
  ctx?: {
    actor?: BattleUnit | null;
    actorSkillType?: ActionSkillType | null;
    actorSkillRange?: string | null;
    mainTarget?: BattleUnit | null;
    eachTarget?: BattleUnit | null;
    allTargets?: BattleUnit[];
    element?: ElementType | null;
  },
): number {
  let total = 0;
  for (const m of unit.modifiers) {
    if (!opcodes.includes(m.opcode)) continue;
    if (m.element && ctx?.element === null) continue;
    if (m.element && ctx?.element && m.element !== ctx.element) continue;
    if (m.element && !ctx?.element && (m.opcode === 'UP_ELEMENT_DMG_RATE_RATIO' || m.opcode === 'UP_AIM_RCV_DMG_RATIO' || m.opcode === 'DWN_ELEMENT_RESIST_ACCUM_RATIO')) {
      continue;
    }
    if (!getModifierActive(state, unit, m, ctx)) continue;
    total += m.amount * m.stacks;
  }
  return total;
}

export function getUnitMaxHp(state: BattleState, u: BattleUnit): number {
  const ratio = sumMods(state, u, ['UP_HP_RATIO']);
  const flat = sumMods(state, u, ['UP_HP_FIXED']);
  return Math.max(1, Math.floor(u.baseHp * Math.max(0, 1 + ratio / 100) + flat));
}

/** Keeps fractional decimals (verified 0-error in PVP_SPEC Q3-1 / Q3-2). */
export function getUnitTotalAtk(state: BattleState, u: BattleUnit): number {
  const ratio = sumMods(state, u, ['UP_ATK_RATIO', 'UP_ATK_ACCUM_RATIO']) - sumMods(state, u, ['DWN_ATK_RATIO']);
  const flat = sumMods(state, u, ['UP_ATK_FIXED']);
  return Math.max(0, u.baseAtk * Math.max(0, 1 + ratio / 100) + flat);
}

/** Separate DEF debuff sources multiply (PVP_SPEC Q3-1). */
export function getUnitTotalDef(state: BattleState, u: BattleUnit): number {
  const ratioUp = sumMods(state, u, ['UP_DEF_RATIO', 'UP_DEF_ACCUM_RATIO']);
  const flat = sumMods(state, u, ['UP_DEF_FIXED']);
  let def = Math.max(0, u.baseDef * (1 + ratioUp / 100) + flat);
  for (const m of u.modifiers) {
    if (m.opcode === 'DWN_DEF_RATIO' || m.opcode === 'DWN_DEF_ACCUM_RATIO') {
      if (!getModifierActive(state, u, m)) continue;
      def *= Math.max(0, 1 - (m.amount * m.stacks) / 100);
    }
  }
  return Math.max(0, def);
}

export function getUnitSpd(state: BattleState, u: BattleUnit): number {
  const ratioUp = sumMods(state, u, ['UP_SPD_RATIO', 'UP_SPD_ACCUM_RATIO']);
  const flat = sumMods(state, u, ['UP_SPD_FIXED']);
  const buffed = Math.max(1, f32Add(f32Mul(u.baseSpd, f32Add(1, f32Div(ratioUp, 100))), flat));
  const ratioDown = sumMods(state, u, ['DWN_SPD_RATIO', 'TSUBAME_CORE']);
  return Math.max(1, f32Mul(buffed, Math.max(0.05, f32Sub(1, f32Div(ratioDown, 100)))));
}

function snapshotLivingSpds(state: BattleState): Map<string, number> {
  const map = new Map<string, number>();
  for (const u of state.units) {
    if (!u.alive) continue;
    map.set(u.uid, getUnitSpd(state, u));
  }
  return map;
}

function syncSpdAvChanges(state: BattleState, prevSpds: Map<string, number>): void {
  for (const u of state.units) {
    if (!u.alive) continue;
    const oldSpd = prevSpds.get(u.uid);
    if (oldSpd === undefined) continue;
    const newSpd = getUnitSpd(state, u);
    if (newSpd !== oldSpd) {
      scaleAvOnSpdChange(u, oldSpd, newSpd);
    }
  }
}

function cleanupExpiredTsubameLinks(state: BattleState, owner: BattleUnit): void {
  const hasCore = owner.alive && owner.modifiers.some((m) => m.opcode === 'TSUBAME_CORE');
  if (hasCore) return;
  for (const u of state.units) {
    u.modifiers = u.modifiers.filter(
      (m) => !(m.sourceUnitUid === owner.uid && m.uniqueSkillId === 'TSUBAME_LINK'),
    );
  }
}

function getUnitCritRate(
  state: BattleState,
  u: BattleUnit,
  target?: BattleUnit | null,
  skillType?: ActionSkillType | null,
): number {
  const ctx = {
    actor: u,
    actorSkillType: skillType ?? null,
    eachTarget: target ?? null,
    mainTarget: target ?? null,
  };
  const fixed = sumMods(state, u, ['UP_CTR_FIXED', 'UP_CTR_ACCUM_RATIO'], ctx);
  const ratio = sumMods(state, u, ['UP_CTR_RATIO'], ctx);
  const targetRcv = target ? sumMods(state, target, ['UP_RCV_CTR_RATIO']) : 0;
  return Math.max(0, Math.min(100, u.baseCritRate * (1 + ratio / 100) + fixed + targetRcv));
}

function getUnitCritDmg(
  state: BattleState,
  u: BattleUnit,
  target?: BattleUnit | null,
  skillType?: ActionSkillType | null,
): number {
  const ctx = {
    actor: u,
    actorSkillType: skillType ?? null,
    eachTarget: target ?? null,
    mainTarget: target ?? null,
  };
  const fixed = sumMods(state, u, ['UP_CTD_FIXED', 'UP_CTD_ACCUM_RATIO'], ctx);
  const ratio = sumMods(state, u, ['UP_CTD_RATIO'], ctx);
  return Math.max(0, u.baseCritDmg * (1 + ratio / 100) + fixed);
}

function getUnitBuffAmpMultiplier(state: BattleState, u: BattleUnit): number {
  return 1 + sumMods(state, u, ['UP_BUFF_EFFECT_VALUE']) / 100;
}

function getUnitDebuffAmpMultiplier(state: BattleState, u: BattleUnit): number {
  return 1 + sumMods(state, u, ['UP_DEBUFF_EFFECT_VALUE']) / 100;
}

function getUnitMpRecoveryRatePct(state: BattleState, u: BattleUnit): number {
  return sumMods(state, u, ['UP_EP_RECOVER_RATE_RATIO']);
}

function getUnitHealRatePct(
  state: BattleState,
  u: BattleUnit,
  target?: BattleUnit | null,
): number {
  return sumMods(state, u, ['UP_HEAL_RATE_RATIO'], {
    actor: u,
    eachTarget: target ?? null,
    mainTarget: target ?? null,
  });
}

function getUnitBreakBonusIncreaseRatePct(
  state: BattleState,
  u: BattleUnit,
  skillType?: ActionSkillType | null,
): number {
  return sumMods(state, u, ['UP_BREAK_DAMAGE_RECEIVE_RATIO'], {
    actor: u,
    actorSkillType: skillType ?? null,
  });
}

function getUnitBreakBonusCap(state: BattleState, actor: BattleUnit): number {
  let cap = 200;
  for (const drive of state.elementDrives.values()) {
    if (drive.ownerSide === actor.side && drive.remainingTurns > 0) {
      for (const ally of getLivingAllies(state, actor.side)) {
        for (const m of ally.modifiers) {
          if (m.opcode === 'OVER_BREAK_DAMAGE_RECEIVE_RATE_DRIVE' && (!m.element || m.element === drive.element)) {
            cap = Math.max(cap, 200 + m.amount);
          }
        }
      }
    }
  }
  return cap;
}

function getUnitFixedBreakBonus(state: BattleState, actor: BattleUnit, skillType: ActionSkillType): number {
  let fixed = 0;
  for (const m of actor.modifiers) {
    if (m.opcode === 'UP_GIV_BREAK_POINT_DMG_FIXED') {
      if (!getModifierActive(state, actor, m, { actor, actorSkillType: skillType })) continue;
      fixed += m.amount * m.stacks;
    } else if (m.opcode === 'DRIVE_UP_BREAK_POINT_DMG_FIXED') {
      if (m.attackTypeFilter && m.attackTypeFilter !== skillType) continue;
      if (m.roleFilter && m.roleFilter !== actor.kioku.role) continue;
      const drive = m.element ? state.elementDrives.get(`${actor.side}:${m.element}`) : null;
      if (drive && drive.remainingTurns > 0 && drive.level >= (m.driveLevelReq ?? 1)) {
        fixed += m.amount;
      }
    }
  }
  return fixed;
}

function getBaseBreakBonusForRole(role: RoleType): number {
  switch (role) {
    case 'Buffer':
    case 'Debuffer':
      return 12;
    case 'Defender':
    case 'Healer':
      return 10;
    case 'Attacker':
      return 5;
    case 'Breaker':
      return 20;
  }
}

function getUnitDmgDealtPct(
  state: BattleState,
  actor: BattleUnit,
  skillType: ActionSkillType,
  element: ElementType,
  isDot = false,
  eachTarget?: BattleUnit | null,
  mainTarget?: BattleUnit | null,
): number {
  const ctx = {
    actor,
    actorSkillType: skillType,
    element,
    eachTarget: eachTarget ?? null,
    mainTarget: mainTarget ?? eachTarget ?? null,
  };
  if (isDot) {
    return sumMods(state, actor, ['UP_GIV_SLIP_DMG_RATIO'], ctx);
  }
  const gen = sumMods(state, actor, ['UP_GIV_DMG_RATIO', 'UP_GIV_DMG_ACCUM_RATIO'], ctx);
  const ele = sumMods(state, actor, ['UP_ELEMENT_DMG_RATE_RATIO'], ctx);
  return gen + ele;
}

function getUnitReflectDmgDealtPct(state: BattleState, defender: BattleUnit): number {
  return sumMods(state, defender, ['UP_GIV_DMG_RATIO', 'UP_GIV_DMG_ACCUM_RATIO'], {
    actor: defender,
    actorSkillType: null,
    element: null,
  });
}

function getUnitDmgTakenPct(
  state: BattleState,
  target: BattleUnit,
  element: ElementType | null,
): number {
  const up = sumMods(state, target, ['UP_RCV_DMG_RATIO'], { element });
  const aim = sumMods(state, target, ['UP_AIM_RCV_DMG_RATIO'], { element });
  return up + aim;
}

/**
 * Multiplicative damage reduction across separate DWN_RCV_DMG_RATIO sources:
 * ∏(1 - r_i), matching game behavior (never sums additively to 100%+ immunity).
 * When `includeShield` is true, active SHIELD modifiers are folded into the same
 * multiplicative product so damage is rounded only once with Math.ceil (no double-ceil).
 */
function getUnitDmgReductionFactor(
  state: BattleState,
  target: BattleUnit,
  element: ElementType | null,
  includeShield = false,
): number {
  let factor = 1;
  for (const m of target.modifiers) {
    if (m.opcode === 'DWN_RCV_DMG_RATIO') {
      if (m.element && m.element !== element) continue;
      if (!getModifierActive(state, target, m)) continue;
      factor *= Math.max(0, 1 - (m.amount * m.stacks) / 100);
    } else if (includeShield && m.opcode === 'SHIELD' && (m.remainingHits ?? 1) > 0) {
      factor *= Math.max(0, 1 - m.amount / 100);
    }
  }
  return factor;
}

function getUnitEleResPct(state: BattleState, target: BattleUnit, element: ElementType): number {
  return -sumMods(state, target, ['DWN_ELEMENT_RESIST_ACCUM_RATIO'], { element });
}

function addOrUpdateModifier(
  state: BattleState,
  target: BattleUnit,
  mod: Omit<BattleModifier, 'id'>,
  ownTurnActorUid: string | null,
): void {
  const prevSpds = snapshotLivingSpds(state);

  // Deduplicate / stack logic (keep unique states & CUTOUT keyed without sourceLabel so stacks combine)
  const defaultKey =
    !mod.uniqueStateName && mod.opcode !== 'CUTOUT'
      ? `${mod.sourceUnitUid}:${mod.sourceLabel}:${mod.opcode}:${mod.element ?? ''}`
      : `${mod.sourceUnitUid}:${mod.opcode}:${mod.uniqueStateName ?? ''}:${mod.element ?? ''}`;
  const key = mod.dedupeKey ?? defaultKey;
  const isAccum = mod.opcode.includes('ACCUM') || mod.maxStacks > 1;
  const existing = target.modifiers.find((m) => {
    const mKey =
      m.dedupeKey ??
      (!m.uniqueStateName && m.opcode !== 'CUTOUT'
        ? `${m.sourceUnitUid}:${m.sourceLabel}:${m.opcode}:${m.element ?? ''}`
        : `${m.sourceUnitUid}:${m.opcode}:${m.uniqueStateName ?? ''}:${m.element ?? ''}`);
    return mKey === key;
  });

  if (existing) {
    if (isAccum) {
      existing.stacks = Math.min(existing.maxStacks, existing.stacks + mod.stacks);
      existing.amount = Math.max(existing.amount, mod.amount);
    } else {
      existing.amount = mod.amount;
      existing.stacks = mod.stacks;
    }
    if (mod.remainingTurns !== null) {
      existing.remainingTurns = Math.max(existing.remainingTurns ?? 0, mod.remainingTurns);
    }
    if (mod.remainingHits !== null) {
      existing.remainingHits = Math.max(existing.remainingHits ?? 0, mod.remainingHits);
    }
    if (ownTurnActorUid === target.uid && existing.remainingTurns !== null) {
      existing.justAppliedOnOwnTurn = true;
    }
  } else {
    state.modifierSeqCounter += 1;
    target.modifiers.push({
      ...mod,
      id: `mod-${state.modifierSeqCounter}`,
      dedupeKey: key,
      justAppliedOnOwnTurn: ownTurnActorUid === target.uid && mod.remainingTurns !== null,
    });
  }

  if (mod.category === 'buff' && mod.remainingTurns !== null) {
    target.actionRemovableBuffsReceived += 1;
  }

  syncSpdAvChanges(state, prevSpds);
}

function grantMp(state: BattleState, unit: BattleUnit, rawAmount: number, label: string): void {
  if (!unit.alive || rawAmount <= 0) return;
  const gain = calcMpGain(rawAmount, getUnitMpRecoveryRatePct(state, unit));
  if (gain <= 0) return;
  const before = unit.mp;
  unit.mp = Math.min(unit.maxMp, unit.mp + gain);
  if (unit.mp !== before) {
    emitEvent(state, { type: 'mp', targetUid: unit.uid, value: gain, label });
  }
}

function grantSp(state: BattleState, side: BattleSide, amount: number, label: string): void {
  if (amount <= 0) return;
  const before = state.sp[side];
  state.sp[side] = Math.min(MAX_SP, state.sp[side] + amount);
  if (state.sp[side] !== before) {
    emitEvent(state, { type: 'sp', value: state.sp[side] - before, label, detail: side });
  }
}

function checkWinner(state: BattleState): boolean {
  const allyAlive = state.units.some((u) => u.side === 'ally' && u.alive);
  const enemyAlive = state.units.some((u) => u.side === 'enemy' && u.alive);
  if (!enemyAlive) {
    state.winner = 'ally';
    state.endReason = 'elimination';
    return true;
  }
  if (!allyAlive) {
    state.winner = 'enemy';
    state.endReason = 'elimination';
    return true;
  }
  return false;
}

function clearActionFlags(state: BattleState): void {
  for (const u of state.units) {
    u.actionDamageTaken = 0;
    u.actionAttacked = false;
    u.actionBarrierAttacked = false;
    u.actionBarrierDestroyed = false;
    u.actionRecovered = false;
    u.actionConsumedHp = false;
    u.actionRemovableBuffsReceived = 0;
    u.actionCritHit = false;
    u.actionBroke = false;
    u.actionBreakBonusApplied = false;
    u.actionBreakBonusMaxed = false;
    u.actionKilled = false;
    u.actionOngoingDamaged = false;
    u.actionHitWithCurse = false;
    u.actionHitWithWeakness = false;
    u.actionHitWithCount = false;
  }
}

/**
 * Applies damage to a target through Shield (simultaneous reduction, NOT halved in PvP)
 * and Barrier (PvP 0.5x; HP takes 0 until barrier breaks).
 */
function applyDamageToUnit(
  state: BattleState,
  attacker: BattleUnit | null,
  target: BattleUnit,
  rawDamage: number,
  options: {
    bypassBarrier?: boolean;
    bypassBarrierAndShield?: boolean;
    shieldAlreadyApplied?: boolean;
    isCrit?: boolean;
    isDot?: boolean;
    isAdditional?: boolean;
    isReflection?: boolean;
    nonLethal?: boolean;
    nonCritDamage?: number;
    critDamage?: number;
    label?: string;
  } = {},
): number {
  if (!target.alive) return 0;

  let dmg = Math.max(1, rawDamage);
  let barrierAbsorbed = 0;
  const barrierBeforeHit = target.barrier;

  if (!options.bypassBarrierAndShield) {
    // Shield reduces incoming damage and consumes 1 hit.
    // Callers that already folded SHIELD into dmgReductionFactor pass shieldAlreadyApplied: true
    // to avoid double Math.ceil rounding (verified live PvP 0-error match).
    const shields = target.modifiers.filter((m) => m.opcode === 'SHIELD' && (m.remainingHits ?? 1) > 0);
    if (shields.length > 0) {
      if (!options.shieldAlreadyApplied) {
        let shieldFac = 1;
        for (const sh of shields) {
          shieldFac *= Math.max(0, 1 - sh.amount / 100);
        }
        dmg = Math.max(1, Math.ceil(dmg * shieldFac));
      }
      for (const sh of shields) {
        if (sh.remainingHits !== null) {
          sh.remainingHits -= 1;
        }
      }
      target.modifiers = target.modifiers.filter((m) => m.opcode !== 'SHIELD' || (m.remainingHits ?? 1) > 0);
    }

    if (!options.isReflection) {
      target.actionAttacked = true;
      if (options.isCrit) target.actionCritHit = true;
    }

    if (!options.bypassBarrier && target.barrier > 0) {
      if (!options.isReflection) target.actionBarrierAttacked = true;
      if (dmg <= target.barrier) {
        barrierAbsorbed = dmg;
        target.barrier -= dmg;
        if (target.barrier === 0) {
          target.barrierTurns = 0;
          target.barrierSourceUid = null;
          target.barrierJustAppliedOnOwnTurn = false;
          if (!options.isReflection) target.actionBarrierDestroyed = true;
        }
        dmg = 0;
      } else {
        barrierAbsorbed = target.barrier;
        dmg -= target.barrier;
        target.barrier = 0;
        target.barrierTurns = 0;
        target.barrierSourceUid = null;
        target.barrierJustAppliedOnOwnTurn = false;
        if (!options.isReflection) target.actionBarrierDestroyed = true;
      }
    }
  }

  let prevSpdsBeforeDmg: Map<string, number> | null = null;
  if (dmg > 0) {
    prevSpdsBeforeDmg = snapshotLivingSpds(state);
    target.hp = Math.max(options.nonLethal ? 1 : 0, target.hp - dmg);
    if (target.hp > 0) {
      syncSpdAvChanges(state, prevSpdsBeforeDmg);
    }
    if (!options.isReflection) {
      target.actionDamageTaken += dmg;
      if (options.isDot) {
        target.actionOngoingDamaged = true;
      }
      if (target.modifiers.some((m) => m.opcode === 'CURSE_ATK')) {
        target.actionHitWithCurse = true;
      }
      if (target.modifiers.some((m) => m.opcode === 'WEAKNESS')) {
        target.actionHitWithWeakness = true;
      }
      if (target.countPoint > 0) {
        target.actionHitWithCount = true;
      }
    }
  }

  emitEvent(state, {
    type: options.isDot ? 'dot' : options.isAdditional ? 'additional_damage' : 'damage',
    actorUid: attacker?.uid,
    targetUid: target.uid,
    value: dmg,
    barrierAbsorbed: barrierAbsorbed > 0 ? barrierAbsorbed : undefined,
    isCrit: options.isCrit,
    nonCritDamage: options.nonCritDamage,
    critDamage: options.critDamage,
    label: options.label,
  });

  // MP on hit (including barrier-absorbed hits and DoT)
  if (target.hp > 0) {
    if (options.isDot) {
      grantMp(state, target, 2, 'dot_mp');
    } else if (!options.isAdditional && !options.isReflection) {
      const maxHp = getUnitMaxHp(state, target);
      const hpPct = maxHp > 0 ? (target.hp / maxHp) * 100 : 100;
      grantMp(state, target, calcHitMpRaw(hpPct), 'hit_mp');
    }
  } else {
    target.alive = false;
    target.actionKilled = true;
    const prevSpds = prevSpdsBeforeDmg ?? snapshotLivingSpds(state);
    cleanupExpiredTsubameLinks(state, target);
    syncSpdAvChanges(state, prevSpds);
    emitEvent(state, { type: 'ko', actorUid: attacker?.uid, targetUid: target.uid });
    if (attacker && attacker.alive) {
      grantMp(state, attacker, 10, 'kill_mp');
    }
  }

  // Reflection (REFLECTION_RATIO): based on target's remaining barrier durability at hit time.
  // Hits ALL living units on the attacking side (TIP-13); can be absorbed by barrier; grants 0 MP; non-lethal.
  if (
    !options.bypassBarrierAndShield &&
    !options.bypassBarrier &&
    !options.isAdditional &&
    barrierBeforeHit > 0 &&
    attacker &&
    attacker.side !== target.side
  ) {
    const reflPct = sumMods(state, target, ['REFLECTION_RATIO']);
    if (reflPct > 0) {
      const defenderTotalDef = getUnitTotalDef(state, target);
      const defenderDmgDealtPct = getUnitReflectDmgDealtPct(state, target);
      const reflTargets = getLivingAllies(state, attacker.side);
      for (const reflTarget of reflTargets) {
        const reflDmg = calcReflectDamage({
          barrierBeforeHit,
          reflectPct: reflPct,
          defenderTotalDef,
          targetTotalDef: getUnitTotalDef(state, reflTarget),
          defenderDmgDealtPct,
          targetDmgTakenPct: getUnitDmgTakenPct(state, reflTarget, null),
          targetDmgReductionFactor: getUnitDmgReductionFactor(state, reflTarget, null, true),
          targetBreakBonusPct: reflTarget.isBroken ? reflTarget.breakBonusPct : 100,
          isPvp: state.isPvp,
        });
        if (reflDmg > 0) {
          applyDamageToUnit(state, target, reflTarget, reflDmg, {
            shieldAlreadyApplied: true,
            isAdditional: true,
            isReflection: true,
            nonLethal: true,
            label: 'reflection',
          });
        }
      }
    }
  }

  return dmg;
}

function parseBreakDepletionParam(raw: string | undefined): number[] | null {
  if (!raw) return null;
  const parts = raw
    .split('/')
    .map((p) => Number.parseFloat(p.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return parts.length > 0 ? parts : null;
}

function getBreakDepletionForTarget(
  skill: SkillBlock | null,
  targetIndex: number,
  skillType: ActionSkillType,
  range: string | undefined,
  actor?: BattleUnit,
  effectParams?: Record<string, string>,
): number {
  if (skillType === 'Special Attack' && actor && actor.specialAttackLevel < 10) {
    const entry = getSpecialAttackLevelEntry(actor.kioku.id, actor.specialAttackLevel);
    if (entry && entry.breakGaugeDepletion.length > 0) {
      const vals = entry.breakGaugeDepletion;
      return targetIndex === 0 ? vals[0] : (vals[Math.min(targetIndex, vals.length - 1)] ?? vals[0]);
    }
  }
  const paramVals = parseBreakDepletionParam(effectParams?.['Break Gauge Depletion']);
  if (paramVals && paramVals.length > 0) {
    return targetIndex === 0 ? paramVals[0] : (paramVals[Math.min(targetIndex, paramVals.length - 1)] ?? paramVals[0]);
  }
  const vals = skill?.breakGaugeDepletion?.values;
  if (vals && vals.length > 0) {
    return targetIndex === 0 ? vals[0] : (vals[Math.min(targetIndex, vals.length - 1)] ?? vals[0]);
  }
  const r = (range ?? 'Target').trim();
  if (skillType === 'Basic Attack') return 10;
  if (skillType === 'Battle Skill') {
    if (r === 'All') return 12;
    if (r === 'Proximity') return targetIndex === 0 ? 15 : 10;
    return 20;
  }
  if (skillType === 'Special Attack') {
    if (r === 'All') return 25;
    if (r === 'Proximity') return targetIndex === 0 ? 30 : 20;
    return 35;
  }
  return targetIndex === 0 ? 5 : 2;
}

function applyBreakGaugeDamage(
  state: BattleState,
  actor: BattleUnit,
  target: BattleUnit,
  baseDepletion: number,
  skillType: ActionSkillType,
): boolean {
  if (!target.alive || target.isBroken) return false;

  const fixedAdd = getUnitFixedBreakBonus(state, actor, skillType);
  const rcvRatio = sumMods(state, target, ['UP_RCV_BREAK_POINT_DMG_RATIO']);
  const depletion = calcBreakGaugeDepletion(baseDepletion, fixedAdd, rcvRatio);
  target.breakGauge = Math.max(0, target.breakGauge - depletion);

  if (target.breakGauge <= 0) {
    target.isBroken = true;
    target.breakBonusPct = 100;
    target.actionBroke = true;
    // Delay by 25% of base AV (PVP_SPEC Q2-2)
    applySlowToUnit(target, 25, getUnitSpd(state, target));
    emitEvent(state, { type: 'break', actorUid: actor.uid, targetUid: target.uid });
    return true;
  }
  return false;
}

/**
 * Increments Break Bonus AFTER damage calculation (verified live PvP 31/31 hits).
 * Default rule (TIP-12): at most 1 Break Bonus increment per target per action (multi-hit capped).
 */
function applyBreakBonusIncrement(
  state: BattleState,
  actor: BattleUnit,
  target: BattleUnit,
  skillType: ActionSkillType,
): void {
  if (!target.alive || !target.isBroken) return;
  if (target.actionBreakBonusApplied) return;
  target.actionBreakBonusApplied = true;
  const baseInc = getBaseBreakBonusForRole(actor.kioku.role);
  const incRatio = getUnitBreakBonusIncreaseRatePct(state, actor, skillType);
  const inc = calcBreakBonusIncrease(baseInc, incRatio);
  const cap = getUnitBreakBonusCap(state, actor);
  const before = target.breakBonusPct;
  target.breakBonusPct = Math.min(cap, target.breakBonusPct + inc);
  if (before < cap && target.breakBonusPct >= cap) {
    target.actionBreakBonusMaxed = true;
  }
}

function applyAdditionalDamageProcs(
  state: BattleState,
  actor: BattleUnit,
  target: BattleUnit,
  skillType: ActionSkillType,
): void {
  if (!target.alive) return;
  for (const m of actor.modifiers) {
    if (m.opcode !== 'ADDITIONAL_DAMAGE' && m.opcode !== 'TSUBAME_LINK') continue;
    if (!getModifierActive(state, actor, m, { actor, actorSkillType: skillType, mainTarget: target, eachTarget: target })) {
      continue;
    }
    const caster = state.units.find((u) => u.uid === m.sourceUnitUid);
    const casterBaseAtk = m.casterBaseAtk ?? caster?.baseAtk ?? actor.baseAtk;
    const critRate = getUnitCritRate(state, actor, target, skillType);
    const isCrit = state.rng.chance(critRate / 100);
    const addParams = {
      casterBaseAtk,
      addMul: m.amount / 100,
      actorTotalAtk: getUnitTotalAtk(state, actor),
      targetTotalDef: getUnitTotalDef(state, target),
      isCrit,
      actorCritDmgPct: getUnitCritDmg(state, actor, target, skillType),
      dmgDealtPct: getUnitDmgDealtPct(state, actor, skillType, actor.kioku.element, false, target, target),
      dmgTakenPct: getUnitDmgTakenPct(state, target, actor.kioku.element),
      dmgReductionFactor: getUnitDmgReductionFactor(state, target, actor.kioku.element, true),
      actorEleResPct: getUnitEleResPct(state, target, actor.kioku.element),
      breakBonusPct: target.isBroken ? target.breakBonusPct : 100,
      isPvp: state.isPvp,
    };
    const dmg = calcAdditionalDamage(addParams);
    let nonCritDamage: number | undefined;
    let critDamage: number | undefined;
    if (state.recordLog) {
      const altDmg = calcAdditionalDamage({ ...addParams, isCrit: !isCrit });
      nonCritDamage = isCrit ? altDmg : dmg;
      critDamage = isCrit ? dmg : altDmg;
    }
    applyDamageToUnit(state, actor, target, dmg, {
      shieldAlreadyApplied: true,
      isCrit,
      isAdditional: true,
      nonCritDamage,
      critDamage,
      label: m.sourceLabel,
    });
  }
}

function executeSingleEffect(
  state: BattleState,
  sourceUnit: BattleUnit,
  sourceLabel: string,
  effect: DslEffect,
  opts: {
    allowBuffAmp: boolean;
    allowDebuffAmp: boolean;
    isPassiveInit: boolean;
    skill: SkillBlock | null;
    skillType: ActionSkillType;
    mainTarget: BattleUnit | null;
    actionActor?: BattleUnit | null;
    triggerActor?: BattleUnit | null;
    allTargets?: BattleUnit[];
    meta: PendingActionMeta;
    followUpDepth: number;
  },
): void {
  const { opcode, params } = effect;
  const range = params.Range ?? 'Self';

  // Evaluate effect.condition (trigger gate)
  // If any clause references EachTarget.*, evaluate per expanded target instead of upfront
  const hasEachTargetCondition = Boolean(
    effect.condition?.some((group) => group.some((clause) => clause.includes('EachTarget.'))),
  );
  const conditionActor = opts.actionActor ?? opts.triggerActor ?? sourceUnit;

  if (!opts.isPassiveInit && !hasEachTargetCondition && effect.condition && effect.condition.length > 0) {
    const ok = evaluateConditions(effect.condition, {
      state,
      self: sourceUnit,
      actor: conditionActor,
      actorSkillType: opts.skillType,
      actorSkillRange: range,
      mainTarget: opts.mainTarget,
      eachTarget: opts.mainTarget,
      allTargets: opts.allTargets,
      getUnitMaxHp: (u) => getUnitMaxHp(state, u),
    });
    if (!ok) return;
  }

  // Decide target side
  const oppSide: BattleSide = sourceUnit.side === 'ally' ? 'enemy' : 'ally';
  const isAllyOp = ALLY_TARGET_OPCODES.has(opcode);
  const targetSide: BattleSide = isAllyOp ? sourceUnit.side : oppSide;
  const baseTarget = range === 'Self'
    ? sourceUnit
    : targetSide === sourceUnit.side
      ? (opts.mainTarget?.side === sourceUnit.side ? opts.mainTarget : sourceUnit)
      : (opts.mainTarget?.side === oppSide ? opts.mainTarget : getLivingOpponents(state, sourceUnit.side)[0] ?? null);

  let targets = expandTargets(state, targetSide, baseTarget, range);
  // Apply Element / role target filters on party-wide ally buffs (e.g. Flame-only DEF, Attacker-only SPD)
  if (isAllyOp && range === 'All' && !DAMAGE_ELEMENT_SCOPED_OPCODES.has(opcode)) {
    if (params.Element) {
      targets = targets.filter((t) => t.kioku.element === params.Element);
    }
    if (params.role) {
      targets = targets.filter((t) => t.kioku.role === params.role);
    }
  }
  if (!opts.isPassiveInit && hasEachTargetCondition && effect.condition && effect.condition.length > 0) {
    targets = targets.filter((t) =>
      evaluateConditions(effect.condition, {
        state,
        self: sourceUnit,
        actor: conditionActor,
        actorSkillType: opts.skillType,
        actorSkillRange: range,
        mainTarget: opts.mainTarget,
        eachTarget: t,
        allTargets: opts.allTargets,
        getUnitMaxHp: (u) => getUnitMaxHp(state, u),
      }),
    );
  }
  if (targets.length === 0 && opcode !== 'ZONE_EXPAND' && opcode !== 'UNIQUE_ZONE' && opcode !== 'GAIN_SP_FIXED') {
    return;
  }

  // Buff / debuff amp
  const buffAmp = opts.allowBuffAmp && !BUFF_AMP_EXCLUDED_OPCODES.has(opcode)
    ? getUnitBuffAmpMultiplier(state, sourceUnit)
    : 1;
  const debuffAmp = opts.allowDebuffAmp && !DEBUFF_AMP_EXCLUDED_OPCODES.has(opcode)
    ? getUnitDebuffAmpMultiplier(state, sourceUnit)
    : 1;

  // ADD_BUFF_TURN / ADD_DEBUFF_TURN only extend effects from the Kioku's own kit
  // (skills, ability, ascensions), NOT crystals / supports / portraits.
  const extraBuffTurns = opts.allowBuffAmp
    ? Math.floor(
        sumMods(state, sourceUnit, opcode === 'ADDITIONAL_TURN_UNIT_ACT' ? [] : ['ADD_BUFF_TURN']),
      )
    : 0;
  const extraDebuffTurns = opts.allowDebuffAmp
    ? Math.floor(sumMods(state, sourceUnit, ['ADD_DEBUFF_TURN']))
    : 0;
  const rawTurn = params.Turn ? parseIntParam(params.Turn, 1) : null;

  // --- Damage opcodes ---
  if (opcode === 'DMG_ATK' || opcode === 'DMG_DEF' || opcode === 'DMG_RANDOM') {
    const rawDmgPct = parsePct(params.Damage);
    const rawProxPct = params['Proximity Damage'] ? parsePct(params['Proximity Damage']) : null;
    let mul = rawDmgPct / 100;
    let proxMul = rawProxPct !== null ? rawProxPct / 100 : null;
    if (opts.skillType === 'Special Attack' && sourceUnit.specialAttackLevel < 10) {
      const entry = getSpecialAttackLevelEntry(sourceUnit.kioku.id, sourceUnit.specialAttackLevel);
      if (entry) {
        mul = entry.damagePct / 100;
        if (rawProxPct !== null && rawDmgPct > 0) {
          proxMul = (rawProxPct * (entry.damagePct / rawDmgPct)) / 100;
        }
      }
    }
    const hitCount = opcode === 'DMG_RANDOM' ? Math.max(1, parseIntParam(params.Hits ?? params['Hit Count'], 1)) : 1;
    const ele = (params.Element as ElementType | undefined) ?? sourceUnit.kioku.element;
    const isDefScaling = opcode === 'DMG_DEF';

    for (let h = 0; h < hitCount; h++) {
      const hitTargets = opcode === 'DMG_RANDOM'
        ? (() => {
            const t = chooseEnemyTarget(state, sourceUnit);
            return t ? [t] : [];
          })()
        : targets;

      hitTargets.forEach((t, idx) => {
        if (!t.alive) return;
        const wasBroken = t.isBroken;
        const preHitBreakBonusPct = wasBroken ? t.breakBonusPct : 100;

        // 1. Break gauge depletion (Break Bonus itself increments AFTER damage; PVP_SPEC Q2-2)
        const baseDep = getBreakDepletionForTarget(opts.skill, idx, opts.skillType, range, sourceUnit, params);
        const justBroke = !wasBroken && applyBreakGaugeDamage(state, sourceUnit, t, baseDep, opts.skillType);

        // 2. Calculate & apply damage using pre-hit Break Bonus and unified SHIELD reduction
        // (Ether Blow cannot crit and bypasses barriers, while still respecting DEF/SHIELD and granting on-hit MP)
        const isEtherBlow = opts.skillType === 'Ether Blow';
        const canCrit = !isEtherBlow;
        const critRate = canCrit ? getUnitCritRate(state, sourceUnit, t, opts.skillType) : 0;
        const isCrit = canCrit && state.rng.chance(critRate / 100);
        const baseStat = isDefScaling ? sourceUnit.baseDef : sourceUnit.baseAtk;
        const totalStat = isDefScaling ? getUnitTotalDef(state, sourceUnit) : getUnitTotalAtk(state, sourceUnit);
        const skillMul = idx > 0 && proxMul !== null ? proxMul : mul;
        const dmgParams = {
          baseStat,
          totalStat,
          skillMul,
          targetTotalDef: getUnitTotalDef(state, t),
          isCrit,
          critDmgPct: getUnitCritDmg(state, sourceUnit, t, opts.skillType),
          dmgDealtPct: getUnitDmgDealtPct(state, sourceUnit, opts.skillType, ele, false, t, opts.mainTarget ?? t),
          dmgTakenPct: getUnitDmgTakenPct(state, t, ele),
          dmgReductionFactor: getUnitDmgReductionFactor(state, t, ele, true),
          eleResPct: getUnitEleResPct(state, t, ele),
          breakBonusPct: preHitBreakBonusPct,
          isPvp: state.isPvp,
        };
        const dmg = calcStandardDamage(dmgParams);
        let nonCritDamage: number | undefined;
        let critDamage: number | undefined;
        if (canCrit && state.recordLog) {
          const altDmg = calcStandardDamage({ ...dmgParams, isCrit: !isCrit });
          nonCritDamage = isCrit ? altDmg : dmg;
          critDamage = isCrit ? dmg : altDmg;
        }
        applyDamageToUnit(state, sourceUnit, t, dmg, {
          bypassBarrier: isEtherBlow,
          isCrit,
          shieldAlreadyApplied: true,
          nonCritDamage,
          critDamage,
          label: sourceLabel,
        });

        // 3. Tentative Break Damage (bypasses barrier & shield, counts toward OpponentTeam.TotalDamage >= 1)
        if (justBroke && t.alive) {
          const breakDmg = calcBreakDamage({
            attackerBaseAtk: sourceUnit.baseAtk,
            attackerTotalAtk: getUnitTotalAtk(state, sourceUnit),
            targetTotalDef: getUnitTotalDef(state, t),
            targetMaxBreakGauge: t.maxBreakGauge,
            breakEffectPct: sumMods(state, sourceUnit, ['UP_BREAK_EFFECT']),
            dmgTakenPct: getUnitDmgTakenPct(state, t, ele),
            dmgReductionFactor: getUnitDmgReductionFactor(state, t, ele, false),
            eleResPct: getUnitEleResPct(state, t, ele),
            isPvp: state.isPvp,
          });
          applyDamageToUnit(state, sourceUnit, t, breakDmg, {
            bypassBarrierAndShield: true,
            isAdditional: true,
            label: 'break_damage',
          });
        }

        // 4. Trigger additional damage procs (on last hit of target, using pre-hit Break Bonus)
        if (h === hitCount - 1 && t.alive) {
          applyAdditionalDamageProcs(state, sourceUnit, t, opts.skillType);
        }

        // 5. Increment Break Bonus AFTER damage calculation (verified live PvP 31/31 hits)
        if (wasBroken && t.alive) {
          applyBreakBonusIncrement(state, sourceUnit, t, opts.skillType);
        }
      });
    }
    return;
  }

  // --- Healing & Barrier ---
  if (opcode === 'RECOVERY_HP' || opcode === 'RECOVERY_HP_ATK') {
    const mul = parsePct(params.Amount) / 100;
    const flat = parsePct(params.Base);
    const stat = opcode === 'RECOVERY_HP_ATK' ? getUnitTotalAtk(state, sourceUnit) : getUnitMaxHp(state, sourceUnit);
    for (const t of targets) {
      if (!t.alive) continue;
      const healRate = getUnitHealRatePct(state, sourceUnit, t);
      const amt = calcHealAmount(stat, mul, flat, healRate, state.isPvp);
      const maxHp = getUnitMaxHp(state, t);
      const before = t.hp;
      const prevSpds = snapshotLivingSpds(state);
      t.hp = Math.min(maxHp, t.hp + amt);
      syncSpdAvChanges(state, prevSpds);
      t.actionRecovered = true;
      emitEvent(state, { type: 'heal', actorUid: sourceUnit.uid, targetUid: t.uid, value: t.hp - before, label: sourceLabel });
    }
    return;
  }

  if (opcode === 'CONTINUOUS_RECOVERY') {
    const amt = parsePct(params.Amount);
    const turns = (rawTurn ?? 2) + extraBuffTurns;
    for (const t of targets) {
      addOrUpdateModifier(state, t, {
        sourceUnitUid: sourceUnit.uid,
        sourceLabel,
        opcode,
        category: 'buff',
        amount: amt,
        stacks: 1,
        maxStacks: 1,
        remainingTurns: turns,
        remainingHits: null,
        dedupeKey: opts.isPassiveInit ? `passive:${sourceUnit.uid}:${state.modifierSeqCounter + 1}` : undefined,
      }, opts.meta.turnActorUid);
    }
    return;
  }

  if (opcode === 'BARRIER') {
    const mul = parsePct(params.Amount) / 100;
    const flat = parsePct(params.Base);
    const turns = (rawTurn ?? 2) + extraBuffTurns;
    const def = getUnitTotalDef(state, sourceUnit);
    let amount = calcBarrierAmount(def, mul, flat, state.isPvp);
    if (params.Scaling !== undefined) {
      const maxMul = Number.parseFloat(params.Scaling) / 1000;
      if (Number.isFinite(maxMul) && maxMul > 0) {
        const maxCap = calcBarrierAmount(sourceUnit.baseDef, maxMul, 0, state.isPvp);
        amount = Math.min(amount, maxCap);
      }
    }
    for (const t of targets) {
      if (!t.alive) continue;
      // Overwrite with max(existing, new) (PVP_SPEC Q3-4)
      if (amount >= t.barrier) {
        t.barrier = amount;
        t.barrierTurns = turns;
        t.barrierSourceUid = sourceUnit.uid;
        t.barrierJustAppliedOnOwnTurn = !opts.isPassiveInit && opts.meta.turnActorUid === t.uid;
      }
      emitEvent(state, { type: 'barrier', actorUid: sourceUnit.uid, targetUid: t.uid, value: t.barrier, label: sourceLabel });
    }
    return;
  }

  if (opcode === 'SHIELD') {
    const amt = parsePct(params.Amount);
    const hits = parseIntParam(params.RemainCount, 1);
    for (const t of targets) {
      addOrUpdateModifier(state, t, {
        sourceUnitUid: sourceUnit.uid,
        sourceLabel,
        opcode,
        category: 'buff',
        amount: amt,
        stacks: 1,
        maxStacks: 1,
        remainingTurns: null,
        remainingHits: hits,
        dedupeKey: opts.isPassiveInit ? `passive:${sourceUnit.uid}:${state.modifierSeqCounter + 1}` : undefined,
      }, opts.meta.turnActorUid);
    }
    return;
  }

  if (opcode === 'CONSUME_SELF_HP') {
    const pct = parsePct(params['HP Cost (% of max HP)'] ?? params.Amount);
    const cost = Math.floor(getUnitMaxHp(state, sourceUnit) * (pct / 100));
    const prevSpds = snapshotLivingSpds(state);
    sourceUnit.hp = Math.max(1, sourceUnit.hp - cost);
    syncSpdAvChanges(state, prevSpds);
    sourceUnit.actionConsumedHp = true;
    return;
  }

  // --- Resources ---
  if (opcode === 'GAIN_EP_FIXED') {
    const amt = parsePct(params.Amount);
    for (const t of targets) grantMp(state, t, amt, sourceLabel);
    return;
  }

  if (opcode === 'GAIN_EP_RATIO') {
    const pct = parsePct(params.Amount);
    for (const t of targets) grantMp(state, t, Math.floor(t.maxMp * (pct / 100)), sourceLabel);
    return;
  }

  if (opcode === 'GAIN_SP_FIXED') {
    grantSp(state, sourceUnit.side, parseIntParam(params.Amount, 1), sourceLabel);
    return;
  }

  if (opcode === 'CHARGE') {
    sourceUnit.magicMax = parseIntParam(params['Max Stacks'], 5);
    const initAmt = parseIntParam(params.Amount, 0);
    if (initAmt > 0) {
      sourceUnit.magic = Math.min(sourceUnit.magicMax, sourceUnit.magic + initAmt);
    }
    return;
  }

  if (opcode === 'GAIN_CHARGE_POINT') {
    const amt = parseIntParam(params.Amount, 1);
    for (const t of targets) {
      const cap = t.magicMax > 0 ? t.magicMax : 9999;
      t.magic = Math.min(cap, t.magic + amt);
    }
    return;
  }

  if (opcode === 'CONSUME_CHARGE_POINT') {
    const amt = parseIntParam(params.Amount, 1);
    for (const t of targets) {
      t.magic = Math.max(0, t.magic - amt);
    }
    return;
  }

  if (opcode === 'COUNT') {
    sourceUnit.countMax = parseIntParam(params['Max Stacks'], 10);
    return;
  }

  if (opcode === 'GAIN_COUNT_POINT') {
    const amt = parseIntParam(params.Amount, 1);
    for (const t of targets) {
      const cap = t.countMax > 0 ? t.countMax : 99;
      t.countPoint = Math.min(cap, t.countPoint + amt);
    }
    return;
  }

  if (opcode === 'CONSUME_COUNT_POINT') {
    const amt = parseIntParam(params.Amount, 1);
    for (const t of targets) {
      t.countPoint = Math.max(0, t.countPoint - amt);
    }
    return;
  }

  // --- Action order manipulation ---
  if (opcode === 'HASTE') {
    const pct = parsePct(params.Amount);
    applyHasteToUnits(state, targets, pct, (u) => getUnitSpd(state, u));
    emitEvent(state, {
      type: 'haste',
      actorUid: sourceUnit.uid,
      targetUid: targets.length === 1 ? targets[0].uid : undefined,
      value: pct,
      label: sourceLabel,
      detail: targets.length > 1 ? `${targets[0].side}:${targets.length}` : undefined,
    });
    return;
  }

  if (opcode === 'SLOW') {
    const pct = parsePct(params.Amount);
    for (const t of targets) {
      const hitChance = calcStatusHitChance(
        1.0,
        sumMods(state, sourceUnit, ['UP_DEBUFF_HIT_RATE_RATIO']),
        0,
        sumMods(state, t, ['UP_DEBUFF_RESIST_RATIO']),
      );
      if (state.rng.chance(hitChance)) {
        applySlowToUnit(t, pct, getUnitSpd(state, t));
        emitEvent(state, { type: 'slow', actorUid: sourceUnit.uid, targetUid: t.uid, value: pct, label: sourceLabel });
      }
    }
    return;
  }

  // --- Extra turns / Follow-ups / Switches ---
  if (opcode === 'ADDITIONAL_TURN_UNIT_ACT' || opcode === 'RE_ACTION_TURN_UNIT_ACT') {
    const kind: ExtraTurnKind =
      opcode === 'ADDITIONAL_TURN_UNIT_ACT' ? 'additional_turn' : 're_action';
    for (const t of targets) {
      if (t.alive && opts.meta.pendingExtraTurns.length < MAX_EXTRA_TURNS_PER_STEP) {
        opts.meta.pendingExtraTurns.push({ unit: t, kind });
      }
    }
    return;
  }

  if (opcode === 'ADDITIONAL_SKILL_ACT') {
    const skillId = params['Skill ID'] ?? '';
    // Broken or stunned units cannot trigger follow-ups/counters/assists/Ether Blow.
    if (!skillId || opts.followUpDepth >= MAX_FOLLOWUP_DEPTH || isUnitIncapacitated(sourceUnit)) {
      return;
    }
    // Non-active actions trigger at most once per turn per condition (Skill ID).
    const key = `${sourceUnit.uid}:${skillId}`;
    if (opts.meta.triggeredFollowUpKeys.has(key)) {
      return;
    }
    opts.meta.triggeredFollowUpKeys.add(key);

    const isCounter = (params.Target ?? '').toLowerCase().includes('counter');
    const resolvedTarget = isCounter
      ? (opts.triggerActor && opts.triggerActor.alive && opts.triggerActor.side === oppSide
          ? opts.triggerActor
          : null)
      : (opts.mainTarget?.side === oppSide ? opts.mainTarget : null);

    opts.meta.pendingFollowUps.push({
      owner: sourceUnit,
      skillId,
      targetSide: oppSide,
      mainTarget: resolvedTarget,
      depth: opts.followUpDepth + 1,
    });
    return;
  }

  if (opcode === 'SWITCH_SKILL') {
    // Handled dynamically when resolving unit's Battle Skill via effectConditions
    return;
  }

  if (opcode === 'STEP_UP_SKILL') {
    sourceUnit.stepUpLevel = Math.min(3, sourceUnit.stepUpLevel + 1);
    return;
  }

  // --- Zones & Element Drives ---
  if (opcode === 'ZONE_EXPAND' || opcode === 'UNIQUE_ZONE') {
    const prevSpds = snapshotLivingSpds(state);
    const fieldId = params['Field ID'];
    const zoneName =
      (fieldId ? state.fieldNamesById.get(fieldId) : undefined) ??
      params['Zone Name'] ??
      params.Field ??
      params['Unique Skill ID'] ??
      'Field';
    const turns = rawTurn ?? 3;
    const existing = state.zones.find((z) => z.name === zoneName);
    if (existing) {
      existing.remainingTurns = Math.max(existing.remainingTurns, turns);
      existing.ownerSide = sourceUnit.side;
      existing.ownerUid = sourceUnit.uid;
      existing.justAppliedOnOwnTurn = opts.meta.turnActorUid === sourceUnit.uid;
    } else {
      state.zones.push({
        name: zoneName,
        ownerSide: sourceUnit.side,
        ownerUid: sourceUnit.uid,
        stacks: 1,
        maxStacks: 3,
        remainingTurns: turns,
        justAppliedOnOwnTurn: opts.meta.turnActorUid === sourceUnit.uid,
      });
    }
    syncSpdAvChanges(state, prevSpds);
    return;
  }

  if (opcode === 'ZONE_STACK') {
    // Declares max stacks for active zone
    return;
  }

  if (opcode === 'GAIN_ZONE_STACK') {
    const amt = parseIntParam(params.Amount, 1);
    for (const z of state.zones) {
      if (z.ownerSide === sourceUnit.side) {
        z.stacks = Math.min(z.maxStacks, z.stacks + amt);
      }
    }
    return;
  }

  if (opcode === 'CONSUME_ZONE_STACK') {
    const amt = parseIntParam(params.Amount, 1);
    for (const z of state.zones) {
      if (z.ownerSide === sourceUnit.side) {
        z.stacks = Math.max(0, z.stacks - amt);
      }
    }
    return;
  }

  if (opcode === 'UNIQUE_ELEMENT_DRIVE') {
    const ele = (params.Element as ElementType | undefined) ?? sourceUnit.kioku.element;
    const key = `${sourceUnit.side}:${ele}`;
    const existing = state.elementDrives.get(key);
    const turns = rawTurn ?? 2;
    const role = (params.role as RoleType | undefined) ?? null;
    const perUlt = parseIntParam(params['Levels per Special Attack (matching role; others +1)'], 1);
    if (existing) {
      existing.remainingTurns = Math.max(existing.remainingTurns, turns);
      existing.ownerUid = sourceUnit.uid;
      existing.justAppliedOnOwnTurn = opts.meta.turnActorUid === sourceUnit.uid;
    } else {
      state.elementDrives.set(key, {
        element: ele,
        role,
        ownerSide: sourceUnit.side,
        ownerUid: sourceUnit.uid,
        level: 0,
        maxLevel: 3,
        levelsPerMatchingUlt: perUlt,
        remainingTurns: turns,
        justAppliedOnOwnTurn: opts.meta.turnActorUid === sourceUnit.uid,
      });
    }
    return;
  }

  // --- Immediate duration extensions ---
  if (opcode === 'ADD_BUFF_TURN_IMM') {
    const addTurns = parseIntParam(params.Amount, 1);
    const maxTurns = parseIntParam(params['Max Turns'], 99);
    const onlyOwn = Boolean(params['Only Effect ID']);
    for (const t of targets) {
      for (const m of t.modifiers) {
        if (m.category !== 'buff' || m.remainingTurns === null) continue;
        if (onlyOwn && m.sourceUnitUid !== sourceUnit.uid) continue;
        m.remainingTurns = Math.min(maxTurns, m.remainingTurns + addTurns);
      }
    }
    return;
  }

  if (opcode === 'ADD_DEBUFF_TURN_IMM') {
    const addTurns = parseIntParam(params.Amount, 1);
    const maxTurns = parseIntParam(params['Max Turns'], 99);
    for (const t of targets) {
      for (const m of t.modifiers) {
        if ((m.category !== 'debuff' && m.category !== 'ailment') || m.remainingTurns === null) continue;
        m.remainingTurns = Math.min(maxTurns, m.remainingTurns + addTurns);
      }
    }
    return;
  }

  // --- Tsubame Link (Ui 10220101) ---
  if (opcode === 'TSUBAME_CORE') {
    const spdDownPct = parsePct(params['SPD%-']);
    const turns = (rawTurn ?? 1) + extraBuffTurns;
    for (const t of targets) {
      addOrUpdateModifier(state, t, {
        sourceUnitUid: sourceUnit.uid,
        sourceLabel,
        opcode: 'TSUBAME_CORE',
        category: 'buff',
        amount: spdDownPct,
        stacks: 1,
        maxStacks: 1,
        remainingTurns: turns,
        remainingHits: null,
        uniqueSkillId: 'TSUBAME_CORE',
        uniqueStateName: 'Tsubame',
        dedupeKey: `${sourceUnit.uid}:TSUBAME_CORE`,
      }, opts.meta.turnActorUid);
    }
    return;
  }

  if (opcode === 'TSUBAME_LINK') {
    const spdUpPct = parsePct(params['SPD%+']);
    const atkUpPct = parsePct(params['ATK%+']);
    const addDmgPct = parsePct(params['Additional DMG%+']);
    for (const t of targets) {
      if (spdUpPct > 0) {
        addOrUpdateModifier(state, t, {
          sourceUnitUid: sourceUnit.uid,
          sourceLabel,
          opcode: 'UP_SPD_RATIO',
          category: 'buff',
          amount: spdUpPct,
          stacks: 1,
          maxStacks: 1,
          remainingTurns: null,
          remainingHits: null,
          uniqueSkillId: 'TSUBAME_LINK',
          dedupeKey: `${sourceUnit.uid}:TSUBAME_LINK:SPD`,
        }, opts.meta.turnActorUid);
      }
      if (atkUpPct > 0) {
        addOrUpdateModifier(state, t, {
          sourceUnitUid: sourceUnit.uid,
          sourceLabel,
          opcode: 'UP_ATK_RATIO',
          category: 'buff',
          amount: atkUpPct,
          stacks: 1,
          maxStacks: 1,
          remainingTurns: null,
          remainingHits: null,
          uniqueSkillId: 'TSUBAME_LINK',
          dedupeKey: `${sourceUnit.uid}:TSUBAME_LINK:ATK`,
        }, opts.meta.turnActorUid);
      }
      if (addDmgPct > 0) {
        addOrUpdateModifier(state, t, {
          sourceUnitUid: sourceUnit.uid,
          sourceLabel,
          opcode: 'TSUBAME_LINK',
          category: 'buff',
          amount: addDmgPct,
          stacks: 1,
          maxStacks: 1,
          remainingTurns: null,
          remainingHits: null,
          uniqueSkillId: 'TSUBAME_LINK',
          casterBaseAtk: sourceUnit.baseAtk,
          dedupeKey: `${sourceUnit.uid}:TSUBAME_LINK:ADD`,
        }, opts.meta.turnActorUid);
      }
    }
    return;
  }

  // --- Removals ---
  if (opcode === 'REMOVE_ALL_DEBUFF') {
    const prevSpds = snapshotLivingSpds(state);
    const count = params.Amount ? parseIntParam(params.Amount, 1) : Number.POSITIVE_INFINITY;
    for (const t of targets) {
      let removed = 0;
      t.modifiers = t.modifiers.filter((m) => {
        if (removed < count && (m.category === 'debuff' || m.category === 'ailment')) {
          removed += 1;
          return false;
        }
        return true;
      });
    }
    syncSpdAvChanges(state, prevSpds);
    return;
  }

  if (opcode === 'REMOVE_ALL_ABNORMAL') {
    const prevSpds = snapshotLivingSpds(state);
    const count = params.Amount ? parseIntParam(params.Amount, 1) : Number.POSITIVE_INFINITY;
    for (const t of targets) {
      let removed = 0;
      t.modifiers = t.modifiers.filter((m) => {
        if (removed < count && m.category === 'ailment') {
          removed += 1;
          return false;
        }
        return true;
      });
    }
    syncSpdAvChanges(state, prevSpds);
    return;
  }

  if (opcode === 'REMOVE_ALL_BUFF') {
    const prevSpds = snapshotLivingSpds(state);
    const count = params.Amount ? parseIntParam(params.Amount, 1) : Number.POSITIVE_INFINITY;
    for (const t of targets) {
      let removed = 0;
      t.modifiers = t.modifiers.filter((m) => {
        if (removed < count && m.category === 'buff' && m.remainingTurns !== null) {
          removed += 1;
          return false;
        }
        return true;
      });
    }
    syncSpdAvChanges(state, prevSpds);
    return;
  }

  if (opcode === 'RESET_UNIQUE_BUFF') {
    const prevSpds = snapshotLivingSpds(state);
    const uid = params['Unique Skill ID'];
    const name = uid ? state.uniqueStateNamesById.get(uid) : null;
    for (const t of targets) {
      t.modifiers = t.modifiers.filter((m) => {
        if (uid && m.uniqueSkillId === uid) return false;
        if (name && m.uniqueStateName === name) return false;
        return true;
      });
    }
    syncSpdAvChanges(state, prevSpds);
    return;
  }

  // --- Ailments & DoTs ---
  if (opcode === 'CURSE_ATK' || opcode === 'BURN_ATK' || opcode === 'STUN' || opcode === 'WEAKNESS') {
    const probStr = params.Probability ?? params.Chance;
    const baseProb = probStr ? parsePct(probStr) / 100 : 1.0;
    const hitRate = sumMods(state, sourceUnit, ['UP_ABNORMAL_HIT_RATE_RATIO']);
    const amt = parsePct(params.Damage || params.Amount);
    const turns = rawTurn !== null ? rawTurn + (opcode === 'STUN' ? 0 : extraDebuffTurns) : 2;
    for (const t of targets) {
      if (!t.alive) continue;
      const indRes = sumMods(state, t, ['UP_ABNORMAL_RESIST_RATIO']);
      const genRes = sumMods(state, t, ['UP_DEBUFF_RESIST_RATIO']);
      const chance = calcStatusHitChance(baseProb, hitRate, indRes, genRes);
      if (state.rng.chance(chance)) {
        addOrUpdateModifier(state, t, {
          sourceUnitUid: sourceUnit.uid,
          sourceLabel,
          opcode,
          category: 'ailment',
          amount: amt,
          stacks: 1,
          maxStacks: 1,
          remainingTurns: turns,
          remainingHits: null,
          element: opcode === 'CURSE_ATK' ? 'Dark' : opcode === 'BURN_ATK' ? 'Flame' : null,
          casterBaseAtk: sourceUnit.baseAtk,
        }, opts.meta.turnActorUid);
        emitEvent(state, { type: 'status_apply', actorUid: sourceUnit.uid, targetUid: t.uid, label: opcode });
      } else {
        emitEvent(state, { type: 'status_resist', actorUid: sourceUnit.uid, targetUid: t.uid, label: opcode });
      }
    }
    return;
  }

  // --- Unique buffs / debuffs / CUTOUT ---
  if (opcode === 'UNIQUE_BUFF' || opcode === 'UNIQUE_BUFF_ACCUM' || opcode === 'CUTOUT') {
    const uid = params['Unique Skill ID'];
    const isCutout = opcode === 'CUTOUT';
    const uniqueName = uid ? (state.uniqueStateNamesById.get(uid) ?? `State_${uid}`) : (isCutout ? 'Cutout' : null);
    const maxStacks = opcode === 'UNIQUE_BUFF_ACCUM' ? parseIntParam(params['Max Stacks'], 10) : 1;
    const turns = isCutout ? null : rawTurn !== null ? rawTurn + extraBuffTurns : null;
    const amount = isCutout
      ? (parsePct(params.Haste || params.Amount) || 100)
      : parsePct(params.Amount);
    const debuffsRemoved = isCutout ? parseIntParam(params['Debuffs Removed'], 2) : undefined;
    for (const t of targets) {
      addOrUpdateModifier(state, t, {
        sourceUnitUid: sourceUnit.uid,
        sourceLabel,
        opcode,
        category: 'buff',
        amount,
        stacks: 1,
        maxStacks,
        remainingTurns: turns,
        remainingHits: null,
        debuffsRemoved,
        uniqueSkillId: uid ?? null,
        uniqueStateName: uniqueName,
      }, opts.meta.turnActorUid);
    }
    return;
  }

  if (opcode === 'UNIQUE_DEBUFF' || opcode === 'UNIQUE_DEBUFF_ACCUM') {
    const uid = params['Unique Skill ID'];
    const uniqueName = uid ? (state.uniqueStateNamesById.get(uid) ?? `State_${uid}`) : null;
    const maxStacks = opcode === 'UNIQUE_DEBUFF_ACCUM' ? parseIntParam(params['Max Stacks'], 20) : 1;
    const turns = rawTurn !== null ? rawTurn + extraDebuffTurns : null;
    for (const t of targets) {
      addOrUpdateModifier(state, t, {
        sourceUnitUid: sourceUnit.uid,
        sourceLabel,
        opcode,
        category: 'debuff',
        amount: parsePct(params.Amount),
        stacks: 1,
        maxStacks,
        remainingTurns: turns,
        remainingHits: null,
        uniqueSkillId: uid ?? null,
        uniqueStateName: uniqueName,
      }, opts.meta.turnActorUid);
    }
    return;
  }

  // --- Standard stat / damage / utility buffs & debuffs ---
  if (PASSIVE_ONLY_STAT_OPCODES.has(opcode)) {
    const isDebuff =
      opcode.startsWith('DWN_') && opcode !== 'DWN_RCV_DMG_RATIO' ||
      opcode === 'UP_RCV_DMG_RATIO' ||
      opcode === 'UP_AIM_RCV_DMG_RATIO' ||
      opcode === 'UP_RCV_BREAK_POINT_DMG_RATIO' ||
      opcode === 'UP_RCV_CTR_RATIO';

    let rawAmt = parsePct(
      params.Amount ?? params.Damage ?? params['Break Gauge Depletion +'] ?? params['Over Break Cap (break DMG rate +)'],
    );
    if (opts.skillType === 'Special Attack' && sourceUnit.specialAttackLevel < 10) {
      const overrideVal = getSpecialAttackLevelEntry(
        sourceUnit.kioku.id,
        sourceUnit.specialAttackLevel,
      )?.effectOverrides?.[opcode];
      if (overrideVal !== undefined) {
        rawAmt = overrideVal;
      }
    }
    const amp = isDebuff ? debuffAmp : buffAmp;
    const effAmt = rawAmt * amp;
    const maxStacks = opcode.includes('ACCUM') ? parseIntParam(params['Max Stacks'], 10) : 1;
    const turns = rawTurn !== null
      ? rawTurn + (isDebuff ? extraDebuffTurns : extraBuffTurns)
      : null;

    for (const t of targets) {
      if (isDebuff && !opts.isPassiveInit) {
        const hitRate = sumMods(state, sourceUnit, ['UP_DEBUFF_HIT_RATE_RATIO']);
        const genRes = sumMods(state, t, ['UP_DEBUFF_RESIST_RATIO']);
        const chance = calcStatusHitChance(1.0, hitRate, 0, genRes);
        if (!state.rng.chance(chance)) {
          emitEvent(state, { type: 'status_resist', actorUid: sourceUnit.uid, targetUid: t.uid, label: opcode });
          continue;
        }
      }
      const modElement =
        DAMAGE_ELEMENT_SCOPED_OPCODES.has(opcode) || (opcode === 'UP_GIV_DMG_RATIO' && params.Element)
          ? ((params.Element as ElementType | undefined) ?? null)
          : null;
      addOrUpdateModifier(state, t, {
        sourceUnitUid: sourceUnit.uid,
        sourceLabel,
        opcode,
        category: isDebuff ? 'debuff' : opts.isPassiveInit ? 'passive' : 'buff',
        amount: effAmt,
        stacks: 1,
        maxStacks,
        remainingTurns: turns,
        remainingHits: null,
        element: modElement,
        roleFilter: (params.role as RoleType | undefined) ?? null,
        attackTypeFilter: (params['Attack Type'] as ActionSkillType | undefined) ?? null,
        driveLevelReq: params['Needs Drive Level'] ? parseIntParam(params['Needs Drive Level'], 1) : null,
        casterBaseAtk: opcode === 'ADDITIONAL_DAMAGE' ? sourceUnit.baseAtk : undefined,
        effectConditions: effect.effectConditions,
        dedupeKey: opts.isPassiveInit ? `passive:${sourceUnit.uid}:${state.modifierSeqCounter + 1}` : undefined,
      }, opts.isPassiveInit ? null : opts.meta.turnActorUid);
      if (opts.isPassiveInit && (opcode === 'UP_HP_RATIO' || opcode === 'UP_HP_FIXED')) {
        t.hp = getUnitMaxHp(state, t);
      }
    }
  }
}

function firePassivesByTrigger(
  state: BattleState,
  trigger: 'BATTLE_START' | 'TURN_START' | 'ATTACK_END' | 'AFTER_PROCESS',
  meta: PendingActionMeta,
  ctx?: {
    actor?: BattleUnit | null;
    actorSkillType?: ActionSkillType | null;
    mainTarget?: BattleUnit | null;
    allTargets?: BattleUnit[];
  },
  opcodeFilter?: (opcode: string) => boolean,
): void {
  const ordered = getAllUnitsInActivationOrder(state);
  for (const unit of ordered) {
    if (!unit.alive) continue;
    for (const p of unit.passives) {
      if (!p.effect.triggers || !p.effect.triggers.includes(trigger)) continue;
      if (opcodeFilter && !opcodeFilter(p.effect.opcode)) continue;

      if (p.effect.condition && p.effect.condition.length > 0) {
        const hasEachTargetCondition = p.effect.condition.some((group) =>
          group.some((clause) => clause.includes('EachTarget.')),
        );
        if (!hasEachTargetCondition) {
          const ok = evaluateConditions(p.effect.condition, {
            state,
            self: unit,
            actor: ctx?.actor ?? unit,
            actorSkillType: ctx?.actorSkillType ?? null,
            mainTarget: ctx?.mainTarget ?? null,
            allTargets: ctx?.allTargets,
            getUnitMaxHp: (u) => getUnitMaxHp(state, u),
          });
          if (!ok) continue;
        }
      }

      executeSingleEffect(state, unit, p.sourceLabel, p.effect, {
        allowBuffAmp: p.allowBuffAmp,
        allowDebuffAmp: p.allowDebuffAmp,
        isPassiveInit: trigger === 'BATTLE_START',
        skill: null,
        skillType: ctx?.actorSkillType ?? 'Basic Attack',
        mainTarget: ctx?.mainTarget ?? null,
        actionActor: ctx?.actor ?? unit,
        triggerActor: ctx?.actor ?? unit,
        allTargets: ctx?.allTargets,
        meta,
        followUpDepth: 0,
      });
    }
  }
}

function resolvePendingFollowUps(state: BattleState, meta: PendingActionMeta): void {
  while (meta.pendingFollowUps.length > 0) {
    if (checkWinner(state)) return;
    const fu = meta.pendingFollowUps.shift()!;
    if (!fu.owner.alive || isUnitIncapacitated(fu.owner)) continue;
    const effects = fu.owner.conditionalSkillsById.get(fu.skillId);
    if (!effects || effects.length === 0) continue;

    clearActionFlags(state);
    const mainTarget =
      fu.mainTarget && fu.mainTarget.alive
        ? fu.mainTarget
        : chooseEnemyTarget(state, fu.owner);
    if (!mainTarget) continue;

    const fuSkillType: ActionSkillType = fu.owner.conditionalSkillTypesById.get(fu.skillId) ?? 'Follow-up';
    emitEvent(state, {
      type: 'follow_up',
      actorUid: fu.owner.uid,
      targetUid: mainTarget.uid,
      skillType: fuSkillType,
      label: `${fu.owner.kioku.japaneseName}（追撃 ${fu.skillId}）`,
    });

    for (const eff of effects) {
      executeSingleEffect(state, fu.owner, `${fu.owner.kioku.japaneseName}（追撃）`, eff, {
        allowBuffAmp: true,
        allowDebuffAmp: true,
        isPassiveInit: false,
        skill: null,
        skillType: fuSkillType,
        mainTarget,
        actionActor: fu.owner,
        triggerActor: fu.owner,
        meta,
        followUpDepth: fu.depth,
      });
    }

    firePassivesByTrigger(state, 'ATTACK_END', meta, {
      actor: fu.owner,
      actorSkillType: fuSkillType,
      mainTarget,
    });

    meta.recordStep?.('follow_up', fu.owner, meta.pendingExtraTurns);
  }
}

function executeSkillEffects(
  state: BattleState,
  actor: BattleUnit,
  skillType: ActionSkillType,
  meta: PendingActionMeta,
  stepKindOverride?: 'extra_turn',
): boolean {
  if (!actor.alive) return false;
  if (checkWinner(state)) return false;

  const kioku = actor.kioku;
  let skill: SkillBlock | null = null;
  let effects: DslEffect[] = [];

  if (skillType === 'Basic Attack') {
    skill = kioku.skills.basicAttack;
    effects = skill.logic?.effects ?? [];
  } else if (skillType === 'Battle Skill') {
    skill = kioku.skills.battleSkill;
    effects = skill.logic?.effects ?? [];
    // Check dynamic SWITCH_SKILL overrides
    for (const p of actor.passives) {
      if (
        p.effect.opcode === 'SWITCH_SKILL' &&
        (!p.effect.params.Replaces || p.effect.params.Replaces === 'Battle Skill')
      ) {
        const active = evaluateConditions(p.effect.effectConditions, {
          state,
          self: actor,
          actor,
          actorSkillType: skillType,
          getUnitMaxHp: (u) => getUnitMaxHp(state, u),
        });
        if (active && p.effect.params['Switches To']) {
          const switched = resolveSwitchSkillEffects(actor, p.effect.params['Switches To']);
          if (switched) {
            effects = switched;
            break;
          }
        }
      }
    }
  } else if (skillType === 'Special Attack') {
    skill = kioku.skills.specialAttack;
    effects = skill?.logic?.effects ?? [];
  }

  // Choose main target
  let mainTarget: BattleUnit | null = null;
  if (skillType === 'Battle Skill' && isAllyTargetingSingleSkill(kioku.id)) {
    mainTarget = chooseAllyTarget(state, actor);
  } else {
    mainTarget = chooseEnemyTarget(state, actor);
  }

  // Update SP & MP
  if (skillType === 'Basic Attack') {
    grantSp(state, actor.side, 1, 'basic_sp');
    grantMp(state, actor, skill?.mpGain ?? 15, 'basic_mp');
  } else if (skillType === 'Battle Skill') {
    const isFreeSkill = actor.kioku.id === '10020901' && actor.magic >= 15;
    if (!isFreeSkill) {
      state.sp[actor.side] = Math.max(0, state.sp[actor.side] - 1);
    }
    grantMp(state, actor, skill?.mpGain ?? 30, 'skill_mp');
  } else if (skillType === 'Special Attack') {
    actor.mp = 0;
    grantMp(state, actor, skill?.mpGain ?? 5, 'ult_mp');
    // Advance matching element drives on Special Attack
    for (const drive of state.elementDrives.values()) {
      if (drive.ownerSide === actor.side && drive.remainingTurns > 0) {
        const inc = drive.role && actor.kioku.role === drive.role ? drive.levelsPerMatchingUlt : 1;
        drive.level = Math.min(drive.maxLevel, drive.level + inc);
      }
    }
  }

  clearActionFlags(state);

  emitEvent(state, {
    type: skillType === 'Special Attack' ? 'ultimate' : 'action',
    actorUid: actor.uid,
    targetUid: mainTarget?.uid,
    skillType,
    label: skill?.japaneseName ?? skill?.name ?? skillType,
  });

  // Execute DSL effects
  // Defer CONSUME_CHARGE_POINT until after sibling effects so conditions like
  // Self.Magic == 10 and Self.Magic < 10 evaluate against the skill-start Magic value.
  const allTargets = mainTarget
    ? expandTargets(state, mainTarget.side, mainTarget, effects[0]?.params?.Range ?? 'Target')
    : [];
  const deferredConsumes: DslEffect[] = [];
  const normalEffects: DslEffect[] = [];
  for (const eff of effects) {
    if (eff.opcode === 'CONSUME_CHARGE_POINT') {
      const condOk =
        !eff.condition ||
        eff.condition.length === 0 ||
        evaluateConditions(eff.condition, {
          state,
          self: actor,
          actor,
          actorSkillType: skillType,
          actorSkillRange: eff.params.Range ?? 'Self',
          mainTarget,
          eachTarget: mainTarget,
          allTargets,
          getUnitMaxHp: (u) => getUnitMaxHp(state, u),
        });
      if (condOk) deferredConsumes.push(eff);
    } else {
      normalEffects.push(eff);
    }
  }
  for (const eff of normalEffects) {
    executeSingleEffect(state, actor, `${kioku.japaneseName}（${skillType}）`, eff, {
      allowBuffAmp: true,
      allowDebuffAmp: true,
      isPassiveInit: false,
      skill,
      skillType,
      mainTarget,
      actionActor: actor,
      allTargets,
      meta,
      followUpDepth: 0,
    });
  }
  for (const eff of deferredConsumes) {
    executeSingleEffect(state, actor, `${kioku.japaneseName}（${skillType}）`, { ...eff, condition: null }, {
      allowBuffAmp: true,
      allowDebuffAmp: true,
      isPassiveInit: false,
      skill,
      skillType,
      mainTarget,
      actionActor: actor,
      allTargets,
      meta,
      followUpDepth: 0,
    });
  }

  // Trigger ATTACK_END passives (break-once-per-action guaranteed by actionBroke flag)
  firePassivesByTrigger(state, 'ATTACK_END', meta, {
    actor,
    actorSkillType: skillType,
    mainTarget,
    allTargets,
  });

  // Record granular action step BEFORE follow-ups resolve
  let didRecordStep = false;
  if (skillType === 'Special Attack') {
    meta.recordStep?.('ultimate', actor, meta.pendingExtraTurns);
    didRecordStep = true;
  } else if (stepKindOverride === 'extra_turn') {
    meta.recordStep?.('extra_turn', actor, meta.pendingExtraTurns);
    didRecordStep = true;
  } else if (meta.pendingFollowUps.length > 0 || checkWinner(state)) {
    meta.recordStep?.('action', actor, meta.pendingExtraTurns);
    didRecordStep = true;
  }

  // Resolve follow-ups spawned by this action
  resolvePendingFollowUps(state, meta);
  return didRecordStep;
}

function getReadyUltUnits(state: BattleState, side: BattleSide): BattleUnit[] {
  return state.units.filter(
    (u) =>
      u.side === side &&
      u.alive &&
      !u.isBroken &&
      !u.modifiers.some((m) => m.opcode === 'STUN') &&
      u.kioku.skills.specialAttack != null &&
      u.mp >= u.maxMp,
  );
}

function fireInterruptUltimate(
  state: BattleState,
  meta: PendingActionMeta,
  restrictToSide?: BattleSide,
): void {
  if (checkWinner(state)) return;

  // Post-action interrupt: strictly Ally (offense) priority, at most 1 per side per turn
  // (including any Extra Turns spawned within that turn).
  let candidates: BattleUnit[] = [];
  if (restrictToSide) {
    if (!meta.interruptUltUsedSides.has(restrictToSide)) {
      candidates = getReadyUltUnits(state, restrictToSide);
    }
  } else {
    const allyReady = !meta.interruptUltUsedSides.has('ally')
      ? getReadyUltUnits(state, 'ally')
      : [];
    if (allyReady.length > 0) {
      candidates = allyReady;
    } else if (!meta.interruptUltUsedSides.has('enemy')) {
      candidates = getReadyUltUnits(state, 'enemy');
    }
  }

  if (candidates.length === 0) return;
  const chosen = state.rng.pickOne(candidates);
  meta.interruptUltUsedSides.add(chosen.side);
  executeSkillEffects(state, chosen, 'Special Attack', meta);
}

function firePreActionAllUltimates(
  state: BattleState,
  side: BattleSide,
  meta: PendingActionMeta,
): void {
  // Acting side fires ALL ready ultimates in random order (PVP_SPEC Q1-2)
  for (let safety = 0; safety < 10; safety++) {
    if (checkWinner(state)) return;
    const ready = getReadyUltUnits(state, side);
    if (ready.length === 0) return;
    const chosen = state.rng.pickOne(ready);
    executeSkillEffects(state, chosen, 'Special Attack', meta);
  }
}

function processTurnStartDotsAndRegen(state: BattleState, unit: BattleUnit): void {
  if (!unit.alive) return;

  // 1. DoT (Curse / Burn) ticks BEFORE unit's own TURN_START buffs (verified on Center enemy 1120)
  const dots = unit.modifiers.filter((m) => m.opcode === 'CURSE_ATK' || m.opcode === 'BURN_ATK');
  for (const dot of dots) {
    if (!unit.alive) break;
    const caster = state.units.find((u) => u.uid === dot.sourceUnitUid);
    const ele: ElementType = dot.opcode === 'CURSE_ATK' ? 'Dark' : 'Flame';
    const slipPct = caster ? sumMods(state, caster, ['UP_GIV_SLIP_DMG_RATIO']) : 0;
    const dmg = calcDotDamage({
      casterBaseAtk: dot.casterBaseAtk ?? caster?.baseAtk ?? 0,
      dotMul: dot.amount / 100,
      casterCurrentTotalAtk: caster ? getUnitTotalAtk(state, caster) : 0,
      targetCurrentTotalDef: getUnitTotalDef(state, unit),
      slipDmgDealtPct: slipPct,
      dmgTakenPct: getUnitDmgTakenPct(state, unit, ele),
      dmgReductionFactor: getUnitDmgReductionFactor(state, unit, ele),
      eleResPct: getUnitEleResPct(state, unit, ele),
      isPvp: state.isPvp,
    });
    applyDamageToUnit(state, caster ?? null, unit, dmg, {
      bypassBarrierAndShield: true,
      isDot: true,
      label: dot.opcode,
    });
  }

  if (!unit.alive) return;

  // 2. Regeneration (CONTINUOUS_RECOVERY) uses acting unit's heal-up rate (PVP_SPEC Q3-4)
  const regens = unit.modifiers.filter((m) => m.opcode === 'CONTINUOUS_RECOVERY');
  for (const rg of regens) {
    const maxHp = getUnitMaxHp(state, unit);
    const heal = calcHealAmount(maxHp, rg.amount / 100, 0, getUnitHealRatePct(state, unit, unit), state.isPvp);
    if (heal > 0) {
      const before = unit.hp;
      const prevSpds = snapshotLivingSpds(state);
      unit.hp = Math.min(maxHp, unit.hp + heal);
      syncSpdAvChanges(state, prevSpds);
      unit.actionRecovered = true;
      emitEvent(state, { type: 'heal', actorUid: unit.uid, targetUid: unit.uid, value: unit.hp - before, label: 'regen' });
    }
  }
}

function decrementTurnModifiers(state: BattleState, unit: BattleUnit): void {
  const prevSpds = snapshotLivingSpds(state);

  // Decrement unit's timed buffs/debuffs (skipping 1T buffs applied to self on this same turn)
  unit.modifiers = unit.modifiers.filter((m) => {
    if (m.remainingTurns === null) return true;
    if (m.justAppliedOnOwnTurn) {
      m.justAppliedOnOwnTurn = false;
      return true;
    }
    m.remainingTurns -= 1;
    return m.remainingTurns > 0;
  });

  // Clean up Tsubame Links if caster's Tsubame Core expired
  cleanupExpiredTsubameLinks(state, unit);

  // Decrement barrier duration (skipping turn end when unit applied it to self this same turn)
  if (unit.barrier > 0 && unit.barrierTurns > 0) {
    if (unit.barrierJustAppliedOnOwnTurn) {
      unit.barrierJustAppliedOnOwnTurn = false;
    } else {
      unit.barrierTurns -= 1;
      if (unit.barrierTurns <= 0) {
        unit.barrier = 0;
        unit.barrierSourceUid = null;
      }
    }
  }

  // Decrement zones owned by this unit
  state.zones = state.zones.filter((z) => {
    if (z.ownerUid !== unit.uid) return true;
    if (z.justAppliedOnOwnTurn) {
      z.justAppliedOnOwnTurn = false;
      return true;
    }
    z.remainingTurns -= 1;
    return z.remainingTurns > 0;
  });

  // Decrement element drives owned by this unit
  for (const [key, drive] of state.elementDrives.entries()) {
    if (drive.ownerUid !== unit.uid) continue;
    if (drive.justAppliedOnOwnTurn) {
      drive.justAppliedOnOwnTurn = false;
      continue;
    }
    drive.remainingTurns -= 1;
    if (drive.remainingTurns <= 0) {
      state.elementDrives.delete(key);
    }
  }

  syncSpdAvChanges(state, prevSpds);
}

/**
 * Triggers CUTOUT (カットアウト / Cutaway) at the end of the afflicted unit's turn:
 * removes CUTOUT itself, cleanses up to `debuffsRemoved` (default 2) debuffs/ailments,
 * and advances the unit's AV by `amount`% (default 100%) for an AV-based second action.
 */
function triggerCutoutAtTurnEnd(state: BattleState, unit: BattleUnit): void {
  if (!unit.alive) return;
  const cutoutIdx = unit.modifiers.findIndex((m) => m.opcode === 'CUTOUT');
  if (cutoutIdx === -1) return;

  const cutout = unit.modifiers[cutoutIdx];
  const hastePct = cutout.amount || 100;
  const removeLimit = cutout.debuffsRemoved ?? 2;

  unit.modifiers.splice(cutoutIdx, 1);
  emitEvent(state, {
    type: 'status_remove',
    actorUid: unit.uid,
    targetUid: unit.uid,
    label: 'カットアウト',
  });

  if (removeLimit > 0) {
    const prevSpds = snapshotLivingSpds(state);
    let removedCount = 0;
    unit.modifiers = unit.modifiers.filter((m) => {
      if (removedCount < removeLimit && (m.category === 'debuff' || m.category === 'ailment')) {
        removedCount += 1;
        emitEvent(state, {
          type: 'status_remove',
          actorUid: unit.uid,
          targetUid: unit.uid,
          label: m.opcode,
        });
        return false;
      }
      return true;
    });
    if (removedCount > 0) {
      syncSpdAvChanges(state, prevSpds);
    }
  }

  applyHasteToUnits(state, [unit], hastePct, (u) => getUnitSpd(state, u));
  emitEvent(state, {
    type: 'haste',
    actorUid: unit.uid,
    targetUid: unit.uid,
    value: hastePct,
    label: 'カットアウト発動',
  });
}

const SHORT_CHAR_NAMES: Record<string, string> = {
  '巴マミ': 'マミ',
  '暁美ほむら': 'ほむら',
  '悪魔ほむら': '悪ほむ',
  '愛生まばゆ': 'まばゆ',
  '日暮ふうか': 'ふうか',
  '遊佐葉月': '葉月',
  '天音月咲': '月咲',
  '呉キリカ': 'キリカ',
  '美樹さやか': 'さやか',
  '二葉さな': 'さな',
  '鹿目まどか': 'まどか',
  'アルティメットまどか': 'アルまど',
  '佐倉杏子': '杏子',
  '八雲みたま': 'みたま',
  '八九寺真宵': '真宵',
  '水波レナ': 'レナ',
  '秋野かえで': 'かえで',
  '深月フェリシア': 'フェリシア',
  '五十鈴れん': 'れん',
  '環いろは': 'いろは',
  '環うい': 'うい',
  '綾野梨花': '梨花',
  '浅古小糸': '小糸',
  '美国織莉子': '織莉子',
  '木崎衣美里': '衣美里',
  'アリナ・グレイ': 'アリナ',
  '万年桜のウワサ': '万年桜',
  'リリー・キャンディー': 'リリー',
  'タルト': 'タルト',
  'コルボー': 'コルボー',
  'アキナ・アビオラ・アジューニカ': 'アキナ',
  '粟根こころ': 'こころ',
  '百江なぎさ': 'なぎさ',
};

function buildModifierShortSource(state: BattleState, mod: BattleModifier): string {
  const lbl = mod.sourceLabel ?? '';
  if (!lbl.includes('（') && !lbl.startsWith('EX ')) {
    return lbl.replace(/\++$/, '');
  }

  const srcUnit = state.units.find((u) => u.uid === mod.sourceUnitUid);
  const charName = srcUnit
    ? (srcUnit.kioku.characterJapaneseName ?? srcUnit.kioku.japaneseName)
    : '';
  const shortChar = SHORT_CHAR_NAMES[charName] ?? charName;

  if (lbl.startsWith('EX ')) return `${shortChar}EX`;

  let tag = '';
  if (lbl.includes('（Battle Skill）')) tag = 'S';
  else if (lbl.includes('（Special Attack）')) tag = '必';
  else if (lbl.includes('（Basic Attack）')) tag = '通';
  else if (lbl.includes('（追撃）')) tag = '追';
  else if (lbl.includes('（アビリティ）')) tag = 'アビ';
  else if (lbl.includes('（サポ）')) tag = 'サポ';
  else {
    const ascMatch = /（A([1-5])）/.exec(lbl);
    if (ascMatch) tag = `A${ascMatch[1]}`;
  }

  return `${shortChar}${tag}`;
}

function snapshotUnit(state: BattleState, u: BattleUnit): BattleUnitSnapshot {
  const activeModifiers: BattleModifierSnapshot[] = u.modifiers
    .filter(
      (m) =>
        m.remainingTurns !== null ||
        m.remainingHits !== null ||
        m.category === 'debuff' ||
        m.category === 'ailment' ||
        m.opcode === 'CUTOUT' ||
        m.opcode === 'TSUBAME_LINK' ||
        m.uniqueSkillId === 'TSUBAME_LINK' ||
        m.opcode.includes('_ACCUM_') ||
        m.opcode.startsWith('UNIQUE_'),
    )
    .map((m) => ({
      opcode: m.opcode,
      category: m.category,
      sourceUnitUid: m.sourceUnitUid,
      sourceLabel: m.sourceLabel,
      sourceShortName: buildModifierShortSource(state, m),
      amount: m.amount,
      stacks: m.stacks,
      remainingTurns: m.remainingTurns,
      remainingHits: m.remainingHits,
      uniqueStateName: m.uniqueStateName ?? null,
      element: m.element ?? null,
    }));

  return {
    uid: u.uid,
    side: u.side,
    position: u.position,
    sideSlotOrder: u.sideSlotOrder,
    kiokuId: u.kioku.id,
    japaneseName: u.kioku.japaneseName,
    characterJapaneseName: u.kioku.characterJapaneseName ?? u.kioku.character,
    role: u.kioku.role,
    element: u.kioku.element,
    specialAttackLevel: u.specialAttackLevel,
    alive: u.alive,
    hp: u.hp,
    maxHp: getUnitMaxHp(state, u),
    mp: u.mp,
    maxMp: u.maxMp,
    isBpUnit: u.isBpUnit,
    breakGauge: u.breakGauge,
    maxBreakGauge: u.maxBreakGauge,
    isBroken: u.isBroken,
    breakBonusPct: u.breakBonusPct,
    barrier: u.barrier,
    barrierTurns: u.barrierTurns,
    spd: getUnitSpd(state, u),
    av: u.av,
    lastHasteSeq: u.lastHasteSeq,
    magic: u.magic,
    magicMax: u.magicMax,
    countPoint: u.countPoint,
    countMax: u.countMax,
    activeModifiers,
  };
}

function buildStepActionSummary(
  kind: BattleStepKind,
  actor: BattleUnit | null,
  events: BattleEvent[],
): string {
  switch (kind) {
    case 'initial':
      return '初期状態（AV 0.0・バフ適用前）';
    case 'battle_start':
      return '開幕効果発動（パッシブ・デバフ・初期AV）';
    case 'timeout':
      return '時間切れ（15フェイズ経過）';
    case 'follow_up': {
      const fuEv = events.find((e) => e.type === 'follow_up');
      return fuEv?.label ? `追撃: ${fuEv.label}` : '追撃';
    }
    case 'dot': {
      const killed = actor && events.some((e) => e.type === 'ko' && e.targetUid === actor.uid);
      return killed ? '継続ダメージで戦闘不能' : '継続ダメージ発生';
    }
    case 'stun_skip':
      return '気絶（行動不能）';
    case 'ultimate': {
      const ultEv = events.find((e) => e.type === 'ultimate');
      return `必殺技「${ultEv?.label ?? ''}」`;
    }
    case 'extra_turn': {
      const actEv = events.find((e) => e.type === 'action' && e.actorUid === actor?.uid);
      const base =
        actEv?.skillType === 'Battle Skill'
          ? `戦闘スキル「${actEv.label ?? ''}」`
          : '通常攻撃';
      return `⚡追加行動: ${base}`;
    }
    case 'action': {
      const actEv = events.find((e) => e.type === 'action' && e.actorUid === actor?.uid);
      if (actEv) {
        return actEv.skillType === 'Battle Skill'
          ? `戦闘スキル「${actEv.label ?? ''}」`
          : '通常攻撃';
      }
      return '行動終了';
    }
  }
}

function captureStepSnapshot(
  state: BattleState,
  stepIndex: number,
  kind: BattleStepKind,
  actor: BattleUnit | null,
  deltaAV: number,
  events: BattleEvent[],
  pendingExtraTurns: PendingExtraTurn[],
): BattleStepSnapshot {
  const units = [...state.units]
    .sort((a, b) => {
      if (a.side !== b.side) return a.side === 'ally' ? -1 : 1;
      return a.position - b.position;
    })
    .map((u) => snapshotUnit(state, u));

  const timelineUids = state.units
    .filter((u) => u.alive)
    .sort(compareTimelineUnits)
    .map((u) => u.uid);

  const pendingExtraTurnUids = pendingExtraTurns
    .filter((entry) => entry.unit.alive)
    .map((entry) => entry.unit.uid);

  return {
    stepIndex,
    kind,
    phase: state.phase,
    totalAV: state.totalAV,
    deltaAV,
    sp: { ally: state.sp.ally, enemy: state.sp.enemy },
    actorUid: actor?.uid ?? null,
    actorSide: actor?.side ?? null,
    actorName: actor ? actor.kioku.japaneseName : null,
    actionSummary: buildStepActionSummary(kind, actor, events),
    events,
    units,
    timelineUids,
    pendingExtraTurnUids,
  };
}

function runExtraTurns(
  state: BattleState,
  meta: PendingActionMeta,
): void {
  let guard = 0;
  while (meta.pendingExtraTurns.length > 0 && guard < MAX_EXTRA_TURNS_PER_STEP) {
    if (checkWinner(state)) return;
    guard += 1;
    const entry = meta.pendingExtraTurns.shift()!;
    const extraActor = entry.unit;
    if (!extraActor.alive) continue;

    meta.triggeredFollowUpKeys.clear();

    // ADDITIONAL_TURN_UNIT_ACT (e.g. Attacker A4 BreakBonusMax extra turns) blocks ALL
    // pre- and post-extra-turn interrupt Ultimates for both sides (PVP_SPEC Q1-2 / TIP-10).
    // RE_ACTION_TURN_UNIT_ACT (e.g. Fuka Ult, Devil Homura A4) allows opponent pre-re-action
    // interrupt Ultimates (Q1-2 step 5) and post-re-action interrupt checks (per-side 1/turn cap).
    const allowsInterruptUlt = entry.kind === 're_action';

    if (allowsInterruptUlt) {
      const oppSide: BattleSide = extraActor.side === 'ally' ? 'enemy' : 'ally';
      fireInterruptUltimate(state, meta, oppSide);
      if (checkWinner(state)) return;
    }
    if (!extraActor.alive || isUnitIncapacitated(extraActor)) continue;

    // Re-acting side can fire unlimited ready Ultimates before the re-action itself
    // (provisional order: opponent interrupt -> re-acting side pre-action ults -> re-action; see TIP-10).
    if (allowsInterruptUlt) {
      firePreActionAllUltimates(state, extraActor.side, meta);
      if (checkWinner(state)) return;
      if (!extraActor.alive || isUnitIncapacitated(extraActor)) continue;
    }

    const prevTurnActorUid = meta.turnActorUid;
    meta.turnActorUid = extraActor.uid;
    try {
      emitEvent(state, { type: 'extra_turn', actorUid: extraActor.uid, label: extraActor.kioku.japaneseName });
      // Extra turn does NOT consume/reset AV and does NOT decrement buff/debuff turns (PVP_SPEC Q1-3)
      const actionType = chooseActionType(state, extraActor);
      executeSkillEffects(state, extraActor, actionType, meta, 'extra_turn');
      if (checkWinner(state)) return;
      firePassivesByTrigger(state, 'AFTER_PROCESS', meta, { actor: extraActor });
      resolvePendingFollowUps(state, meta);
      if (checkWinner(state)) return;
      if (allowsInterruptUlt) {
        fireInterruptUltimate(state, meta);
      }
    } finally {
      meta.turnActorUid = prevTurnActorUid;
    }
  }
}

export function simulateBattle(
  db: GameDatabase,
  allyPreset: PartyPreset,
  enemyPreset: PartyPreset,
  options: BattleOptions = {},
): BattleResult {
  const seed = options.seed ?? 1;
  const recordSteps = options.recordSteps ?? false;
  const state = createInitialBattleState(db, allyPreset, enemyPreset, {
    seed,
    isPvp: options.isPvp ?? true,
    maxPhases: options.maxPhases ?? 15,
    maxTurns: options.maxTurns ?? 400,
    recordLog: (options.recordLog ?? false) || recordSteps,
  });

  const steps: BattleStepSnapshot[] = [];
  let stepLogCursor = 0;
  let pendingTurnDeltaAV = 0;

  const recordStep = (
    kind: BattleStepKind,
    actor: BattleUnit | null,
    pendingExtraTurns: PendingExtraTurn[] = [],
  ) => {
    if (!recordSteps) return;
    const events = state.log.slice(stepLogCursor);
    stepLogCursor = state.log.length;
    const deltaAV = pendingTurnDeltaAV;
    pendingTurnDeltaAV = 0;
    steps.push(
      captureStepSnapshot(
        state,
        steps.length,
        kind,
        actor,
        deltaAV,
        events,
        pendingExtraTurns,
      ),
    );
  };

  // Step 0: pure initial state (AV = 0.0, no BATTLE_START buffs/debuffs yet)
  recordStep('initial', null);

  // Handle empty teams safely
  if (checkWinner(state)) {
    return finalizeResult(state, seed, null, null, recordSteps ? steps : undefined);
  }

  emitEvent(state, { type: 'battle_start', label: 'BATTLE_START' });

  // 1. BATTLE_START initialization (ally #1→#5 → enemy #1→#5)
  // Pre-register buff/debuff amplifiers & turn extenders so ability/A2 BATTLE_START buffs
  // receive self amplification (matching statCalculator.ts / Q6-3).
  const initMeta: PendingActionMeta = {
    pendingFollowUps: [],
    pendingExtraTurns: [],
    triggeredFollowUpKeys: new Set(),
    interruptUltUsedSides: new Set(),
    turnActorUid: '',
    recordStep: recordSteps ? recordStep : undefined,
  };
  firePassivesByTrigger(state, 'BATTLE_START', initMeta, undefined, (op) =>
    PRE_BATTLE_START_AMPLIFIER_OPCODES.has(op),
  );
  firePassivesByTrigger(state, 'BATTLE_START', initMeta, undefined, (op) =>
    !PRE_BATTLE_START_AMPLIFIER_OPCODES.has(op),
  );
  // Set initial HP to final maxHp after BATTLE_START UP_HP_* buffs
  for (const u of state.units) {
    u.hp = getUnitMaxHp(state, u);
  }
  recordStep('battle_start', null);
  resolvePendingFollowUps(state, initMeta);

  let firstActorUid: string | null = null;
  let firstActorSide: BattleSide | null = null;

  // 2. Main timeline loop
  while (state.winner === null) {
    if (checkWinner(state)) break;
    if (state.turnsExecuted >= state.maxTurns) {
      state.winner = 'enemy';
      state.endReason = 'turn_limit';
      recordStep('timeout', null);
      break;
    }

    const living = state.units.filter((u) => u.alive);
    living.sort(compareTimelineUnits);
    const actor = living[0];

    // Advance AV to next actor
    const deltaAV = Math.max(0, actor.av);
    pendingTurnDeltaAV = deltaAV;
    if (deltaAV > 0) {
      state.totalAV = f32Add(state.totalAV, deltaAV);
      const nextPhase = getPhaseForTotalAV(state.totalAV);
      if (nextPhase > state.maxPhases) {
        state.winner = 'enemy';
        state.endReason = 'timeout';
        recordStep('timeout', null);
        break;
      }
      state.phase = nextPhase;
      for (const u of living) {
        u.av = Math.max(0, f32Sub(u.av, deltaAV));
      }
    }

    state.turnsExecuted += 1;
    if (!firstActorUid) {
      firstActorUid = actor.uid;
      firstActorSide = actor.side;
    }

    const meta: PendingActionMeta = {
      pendingFollowUps: [],
      pendingExtraTurns: [],
      triggeredFollowUpKeys: new Set(),
      interruptUltUsedSides: new Set(),
      turnActorUid: actor.uid,
      recordStep: recordSteps ? recordStep : undefined,
    };

    emitEvent(state, { type: 'turn_start', actorUid: actor.uid, label: actor.kioku.japaneseName });

    // Break recovery (no turn skip, PVP_SPEC Q2-2)
    if (actor.isBroken) {
      actor.isBroken = false;
      actor.breakGauge = actor.maxBreakGauge;
      actor.breakBonusPct = 100;
      emitEvent(state, { type: 'break_recover', actorUid: actor.uid });
    }

    // TURN_START: DoT & Regen → TURN_START passives → Stun check → All ready ults on acting side
    clearActionFlags(state);
    processTurnStartDotsAndRegen(state, actor);
    if (recordSteps && (!actor.alive || state.log.slice(stepLogCursor).some((e) => e.type === 'dot'))) {
      recordStep('dot', actor);
    }
    if (checkWinner(state)) {
      break;
    }
    if (!actor.alive) {
      resolvePendingFollowUps(state, meta);
      continue;
    }

    firePassivesByTrigger(state, 'TURN_START', meta, { actor });
    resolvePendingFollowUps(state, meta);
    if (checkWinner(state)) {
      break;
    }

    const isStunned = actor.modifiers.some((m) => m.opcode === 'STUN');
    if (isStunned) {
      // Stun skips action and resets AV
      emitEvent(state, { type: 'stun_skip', actorUid: actor.uid, label: '気絶（行動不能）' });
      actor.av = calcBaseAV(getUnitSpd(state, actor));
      actor.lastHasteSeq = 0;
      decrementTurnModifiers(state, actor);
      triggerCutoutAtTurnEnd(state, actor);
      firePassivesByTrigger(state, 'AFTER_PROCESS', meta, { actor });
      recordStep('stun_skip', actor);
      resolvePendingFollowUps(state, meta);
      continue;
    }

    // Pre-action: acting side fires ALL ready ultimates
    firePreActionAllUltimates(state, actor.side, meta);
    if (checkWinner(state)) {
      break;
    }

    // Reset actor's AV BEFORE/AT action resolution so ults/extra-turns/breaks act on reset AV (PVP_SPEC Q1-3)
    actor.av = calcBaseAV(getUnitSpd(state, actor));
    actor.lastHasteSeq = 0;

    // Main action (Battle Skill or Basic Attack)
    let didRecordAction = false;
    if (actor.alive && !actor.isBroken) {
      const actionType = chooseActionType(state, actor);
      didRecordAction = executeSkillEffects(state, actor, actionType, meta);
    }
    if (checkWinner(state)) {
      if (!didRecordAction) recordStep('action', actor, meta.pendingExtraTurns);
      break;
    }

    // Decrement timed buffs/debuffs BEFORE post-action interrupt Ultimate (PVP_SPEC Q3-5)
    decrementTurnModifiers(state, actor);
    triggerCutoutAtTurnEnd(state, actor);

    // AFTER_PROCESS passives
    firePassivesByTrigger(state, 'AFTER_PROCESS', meta, { actor });
    if (!didRecordAction) {
      recordStep('action', actor, meta.pendingExtraTurns);
    }
    resolvePendingFollowUps(state, meta);
    if (checkWinner(state)) {
      break;
    }

    // Post-action interrupt Ultimate (at most 1 total, Ally priority, PVP_SPEC Q1-2)
    fireInterruptUltimate(state, meta);
    if (checkWinner(state)) {
      break;
    }

    // Extra turns (with special pre-extra-turn opponent interrupt hook)
    if (meta.pendingExtraTurns.length > 0) {
      runExtraTurns(state, meta);
    }
  }

  emitEvent(state, {
    type: 'battle_end',
    label: `${state.winner} (${state.endReason})`,
  });

  return finalizeResult(state, seed, firstActorUid, firstActorSide, recordSteps ? steps : undefined);
}

function finalizeResult(
  state: BattleState,
  seed: number,
  firstActorUid: string | null,
  firstActorSide: BattleSide | null,
  steps?: BattleStepSnapshot[],
): BattleResult {
  const winner = state.winner ?? 'enemy';
  const endReason = state.endReason ?? 'timeout';
  const allySurvivors = state.units.filter((u) => u.side === 'ally' && u.alive).length;
  const enemySurvivors = state.units.filter((u) => u.side === 'enemy' && u.alive).length;
  return {
    seed,
    winner,
    endReason,
    phase: state.phase,
    totalAV: state.totalAV,
    turnsExecuted: state.turnsExecuted,
    firstActorUid,
    firstActorSide,
    allySurvivors,
    enemySurvivors,
    units: state.units.map((u) => ({
      uid: u.uid,
      side: u.side,
      position: u.position,
      kiokuId: u.kioku.id,
      japaneseName: u.kioku.japaneseName,
      alive: u.alive,
      hp: u.hp,
      maxHp: getUnitMaxHp(state, u),
      mp: u.mp,
      maxMp: u.maxMp,
      barrier: u.barrier,
      isBroken: u.isBroken,
    })),
    log: state.log,
    steps,
  };
}

export function runMonteCarlo(
  db: GameDatabase,
  allyPreset: PartyPreset,
  enemyPreset: PartyPreset,
  options: MonteCarloOptions,
): MonteCarloSummary {
  const runs = Math.max(1, Math.floor(options.runs));
  const baseSeed = options.baseSeed ?? 1;
  let allyWins = 0;
  let enemyWins = 0;
  let timeouts = 0;
  let sumPhase = 0;
  let sumTotalAV = 0;
  let sumTurns = 0;
  let allyFirstCount = 0;
  let sumAllySurvivors = 0;
  let sumEnemySurvivors = 0;
  const firstActorCounts: Record<string, number> = {};

  for (let i = 0; i < runs; i++) {
    const res = simulateBattle(db, allyPreset, enemyPreset, {
      seed: baseSeed + i,
      isPvp: options.isPvp ?? true,
      maxPhases: options.maxPhases ?? 15,
      maxTurns: options.maxTurns ?? 400,
      recordLog: false,
    });
    if (res.winner === 'ally') allyWins += 1;
    else enemyWins += 1;
    if (res.endReason === 'timeout' || res.endReason === 'turn_limit') timeouts += 1;
    sumPhase += res.phase;
    sumTotalAV += res.totalAV;
    sumTurns += res.turnsExecuted;
    if (res.firstActorSide === 'ally') allyFirstCount += 1;
    if (res.firstActorUid) {
      firstActorCounts[res.firstActorUid] = (firstActorCounts[res.firstActorUid] ?? 0) + 1;
    }
    sumAllySurvivors += res.allySurvivors;
    sumEnemySurvivors += res.enemySurvivors;
  }

  return {
    runs,
    allyWins,
    enemyWins,
    allyWinRate: allyWins / runs,
    timeouts,
    avgPhase: sumPhase / runs,
    avgTotalAV: sumTotalAV / runs,
    avgTurns: sumTurns / runs,
    allyFirstRate: allyFirstCount / runs,
    avgAllySurvivors: sumAllySurvivors / runs,
    avgEnemySurvivors: sumEnemySurvivors / runs,
    firstActorCounts,
  };
}
