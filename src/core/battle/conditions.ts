import type { ActionSkillType, BattleState, BattleUnit } from './types';

export interface ConditionEvalContext {
  state: BattleState;
  self: BattleUnit;
  actor?: BattleUnit | null;
  actorSkillType?: ActionSkillType | null;
  actorSkillRange?: string | null;
  mainTarget?: BattleUnit | null;
  eachTarget?: BattleUnit | null;
  allTargets?: BattleUnit[];
  getUnitMaxHp: (u: BattleUnit) => number;
}

function compareOp(actual: number, op: string, target: number): boolean {
  switch (op) {
    case '>=':
      return actual >= target;
    case '>':
      return actual > target;
    case '<=':
      return actual <= target;
    case '<':
      return actual < target;
    case '==':
      return actual === target;
    case '!=':
      return actual !== target;
    default:
      return false;
  }
}

function countUnitDebuffs(u: BattleUnit): number {
  let count = 0;
  for (const m of u.modifiers) {
    if (m.category === 'debuff' || m.category === 'ailment') {
      count += 1;
    }
  }
  return count;
}

function hasUniqueState(u: BattleUnit, name: string): boolean {
  const target = name.trim().toLowerCase();
  return u.modifiers.some(
    (m) => m.uniqueStateName && m.uniqueStateName.trim().toLowerCase() === target,
  );
}

function getUniqueStateStacks(u: BattleUnit, name: string): number {
  const target = name.trim().toLowerCase();
  let stacks = 0;
  for (const m of u.modifiers) {
    if (m.uniqueStateName && m.uniqueStateName.trim().toLowerCase() === target) {
      stacks += m.stacks;
    }
  }
  return stacks;
}

function hasAbilityEffect(u: BattleUnit, effectName: string): boolean {
  const upper = effectName.trim().toUpperCase();
  if (upper === 'BARRIER') return u.barrier > 0;
  if (upper === 'SHIELD') return u.modifiers.some((m) => m.opcode === 'SHIELD' && (m.remainingHits ?? 1) > 0);
  if (upper === 'TSUBAME') return u.modifiers.some((m) => m.opcode === 'TSUBAME_CORE');
  if (upper === 'UNIQUE_BUFF') return u.modifiers.some((m) => m.category === 'buff' && !!m.uniqueStateName);
  if (upper === 'CURSE') return u.modifiers.some((m) => m.opcode === 'CURSE_ATK');
  if (upper === 'BURN') return u.modifiers.some((m) => m.opcode === 'BURN_ATK');
  if (upper === 'STUN') return u.modifiers.some((m) => m.opcode === 'STUN');
  if (upper === 'WEAKNESS') return u.modifiers.some((m) => m.opcode === 'WEAKNESS');
  if (upper === 'COUNT') return u.countPoint > 0;
  return u.modifiers.some((m) => m.opcode === upper);
}

function isFieldUp(state: BattleState, fieldName: string): boolean {
  const target = fieldName.trim().toLowerCase();
  return state.zones.some((z) => z.remainingTurns > 0 && z.name.trim().toLowerCase() === target);
}

function resolveTargetUnit(ref: string, ctx: ConditionEvalContext): BattleUnit | null {
  switch (ref) {
    case 'Self':
      return ctx.self;
    case 'Actor':
      return ctx.actor ?? null;
    case 'MainTarget':
      return ctx.mainTarget ?? null;
    case 'EachTarget':
      return ctx.eachTarget ?? ctx.mainTarget ?? null;
    default:
      return null;
  }
}

function evaluateSingleClause(rawClause: string, ctx: ConditionEvalContext): boolean {
  // Normalize NBSP (\u00a0) present in Wiki DSL (e.g. `ActorSkillType\u00a0!= Follow-up`)
  const clause = rawClause.replace(/\u00a0/g, ' ').trim();
  if (!clause) return true;

  if (clause.startsWith('Not ')) {
    return !evaluateSingleClause(clause.slice(4), ctx);
  }

  const { state, self, actor } = ctx;
  const friends = state.units.filter((u) => u.side === self.side && u.alive);
  const opponents = state.units.filter((u) => u.side !== self.side && u.alive);
  const allTargets = ctx.allTargets ?? (ctx.mainTarget ? [ctx.mainTarget] : []);

  // Boolean unit/action predicates
  if (clause === 'Self.IsActor') return actor != null && actor.uid === self.uid;
  if (clause === 'Self.IsAttacked') return self.actionAttacked;
  if (clause === 'Self.IsBarrierAttacked') return self.actionBarrierAttacked;
  if (clause === 'Self.IsRecovery') return self.actionRecovered;
  if (clause === 'Self.ConsumedHp') return self.actionConsumedHp;
  if (clause === 'Self.IsBreak') return self.isBroken;
  if (clause === 'Self.CanNotAction') return self.modifiers.some((m) => m.opcode === 'STUN');

  if (clause === 'Actor.IsFriend') return actor != null && actor.side === self.side;
  if (clause === 'Actor.IsOpponent') return actor != null && actor.side !== self.side;

  if (clause === 'EachTarget.IsActor') return ctx.eachTarget != null && actor != null && ctx.eachTarget.uid === actor.uid;
  if (clause === 'EachTarget.IsAttacked') return ctx.eachTarget != null && ctx.eachTarget.actionAttacked;
  if (clause === 'EachTarget.IsBarrierDestroyed') return ctx.eachTarget != null && ctx.eachTarget.actionBarrierDestroyed;
  if (clause === 'EachTarget.IsBreak') return ctx.eachTarget != null && ctx.eachTarget.isBroken;
  if (clause === 'EachTarget.IsOpponent') return ctx.eachTarget != null && ctx.eachTarget.side !== self.side;
  if (clause === 'EachTarget.IsRecovery') return ctx.eachTarget != null && ctx.eachTarget.actionRecovered;
  if (clause === 'EachTarget.IsMainTarget') return ctx.eachTarget != null && ctx.mainTarget != null && ctx.eachTarget.uid === ctx.mainTarget.uid;

  if (clause === 'MainTarget.IsActor') return ctx.mainTarget != null && actor != null && ctx.mainTarget.uid === actor.uid;
  if (clause === 'MainTarget.IsAttacked') return ctx.mainTarget != null && ctx.mainTarget.actionAttacked;
  if (clause === 'MainTarget.IsBreakBonusMax') return ctx.mainTarget != null && ctx.mainTarget.actionBreakBonusMaxed;

  // Actor skill type / range
  const skillTypeMatch = /^ActorSkillType\s*(==|!=)\s*(.+)$/.exec(clause);
  if (skillTypeMatch) {
    const actual = ctx.actorSkillType ?? '';
    const target = skillTypeMatch[2].trim();
    return skillTypeMatch[1] === '==' ? actual === target : actual !== target;
  }

  const skillRangeMatch = /^ActorSkillRange\s*(==|!=)\s*(.+)$/.exec(clause);
  if (skillRangeMatch) {
    const actual = ctx.actorSkillRange ?? '';
    const target = skillRangeMatch[2].trim();
    return skillRangeMatch[1] === '==' ? actual === target : actual !== target;
  }

  // Element / Role checks
  const eleMatch = /^(Actor|EachTarget|MainTarget|Self)\.Element\s*(==|!=)\s*(.+)$/.exec(clause);
  if (eleMatch) {
    const u = resolveTargetUnit(eleMatch[1], ctx);
    if (!u) return false;
    return eleMatch[2] === '==' ? u.kioku.element === eleMatch[3].trim() : u.kioku.element !== eleMatch[3].trim();
  }

  const roleMatch = /^(Actor|EachTarget|MainTarget|Self)\.Role\s*(==|!=)\s*(.+)$/.exec(clause);
  if (roleMatch) {
    const u = resolveTargetUnit(roleMatch[1], ctx);
    if (!u) return false;
    return roleMatch[2] === '==' ? u.kioku.role === roleMatch[3].trim() : u.kioku.role !== roleMatch[3].trim();
  }

  // Field checks
  const fieldMatch = /^Self\.FieldIsUp\((.+?)\)$/.exec(clause);
  if (fieldMatch) {
    return isFieldUp(state, fieldMatch[1]);
  }

  // ElementCount(Element, Team)
  const elemCountMatch = /^ElementCount\((.+?),\s*(FriendTeam|OpponentTeam)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (elemCountMatch) {
    const ele = elemCountMatch[1].trim();
    const pool = elemCountMatch[2] === 'FriendTeam' ? friends : opponents;
    const count = pool.filter((u) => u.kioku.element === ele).length;
    return compareOp(count, elemCountMatch[3], Number.parseInt(elemCountMatch[4], 10));
  }

  // UniqueState presence
  const inUniqueMatch = /^(.+?)\s+in\s+(Self|Actor|EachTarget|MainTarget)\.UniqueState$/.exec(clause);
  if (inUniqueMatch) {
    const u = resolveTargetUnit(inUniqueMatch[2], ctx);
    return u != null && hasUniqueState(u, inUniqueMatch[1]);
  }

  // AbilityEffect presence
  const inEffMatch = /^(.+?)\s+in\s+(Self|Actor|EachTarget|MainTarget)\.AbilityEffect$/.exec(clause);
  if (inEffMatch) {
    const u = resolveTargetUnit(inEffMatch[2], ctx);
    return u != null && hasAbilityEffect(u, inEffMatch[1]);
  }

  // UniqueStateStacks
  const uniqueStacksMatch = /^(Self|Actor|EachTarget|MainTarget)\.UniqueStateStacks\((.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (uniqueStacksMatch) {
    const u = resolveTargetUnit(uniqueStacksMatch[1], ctx);
    if (!u) return false;
    return compareOp(getUniqueStateStacks(u, uniqueStacksMatch[2]), uniqueStacksMatch[3], Number.parseInt(uniqueStacksMatch[4], 10));
  }

  // Self HP% / Magic / damage taken / buffs
  const hpMatch = /^(Self|EachTarget|MainTarget)\.HP%\s*(>=|<=|==|!=|>|<)\s*([0-9.]+)%?$/.exec(clause);
  if (hpMatch) {
    const u = resolveTargetUnit(hpMatch[1], ctx);
    if (!u) return false;
    const maxHp = ctx.getUnitMaxHp(u);
    const pct = maxHp > 0 ? (u.hp / maxHp) * 100 : 0;
    return compareOp(pct, hpMatch[2], Number.parseFloat(hpMatch[3]));
  }

  const breakBonusMatch = /^(Self|EachTarget|MainTarget)\.BreakBonus\s*(>=|<=|==|!=|>|<)\s*([0-9.]+)%?$/.exec(clause);
  if (breakBonusMatch) {
    const u = resolveTargetUnit(breakBonusMatch[1], ctx);
    if (!u) return false;
    const bonus = u.isBroken ? u.breakBonusPct : 100;
    return compareOp(bonus, breakBonusMatch[2], Number.parseFloat(breakBonusMatch[3]));
  }

  const magicMatch = /^Self\.Magic\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (magicMatch) {
    return compareOp(self.magic, magicMatch[1], Number.parseInt(magicMatch[2], 10));
  }

  const dmgTakenMatch = /^(Self|MainTarget|EachTarget)\.DMGTaken\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (dmgTakenMatch) {
    const u = resolveTargetUnit(dmgTakenMatch[1], ctx);
    if (!u) return false;
    return compareOp(u.actionDamageTaken, dmgTakenMatch[2], Number.parseInt(dmgTakenMatch[3], 10));
  }

  const dmgPctMaxMatch = /^Self\.DMGTakenPercentOfMaxHP\s*(>=|<=|==|!=|>|<)\s*([0-9.]+)%?$/.exec(clause);
  if (dmgPctMaxMatch) {
    const maxHp = ctx.getUnitMaxHp(self);
    const pct = maxHp > 0 ? (self.actionDamageTaken / maxHp) * 100 : 0;
    return compareOp(pct, dmgPctMaxMatch[1], Number.parseFloat(dmgPctMaxMatch[2]));
  }

  const remBuffMatch = /^Self\.RemovableBuffsReceived\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (remBuffMatch) {
    return compareOp(self.actionRemovableBuffsReceived, remBuffMatch[1], Number.parseInt(remBuffMatch[2], 10));
  }

  const unitDebuffMatch = /^(Actor|MainTarget|EachTarget|Self)\.DebuffCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (unitDebuffMatch) {
    const u = resolveTargetUnit(unitDebuffMatch[1], ctx);
    if (!u) return false;
    return compareOp(countUnitDebuffs(u), unitDebuffMatch[2], Number.parseInt(unitDebuffMatch[3], 10));
  }

  // FriendTeam checks
  if (clause.startsWith('FriendTeam.AttacksTargetWith(')) {
    if (clause.includes('BARRIER')) {
      return allTargets.some((t) => t.actionBarrierAttacked || t.barrier > 0);
    }
    if (clause.includes('UNIQUE_BUFF')) {
      return allTargets.some((t) => hasAbilityEffect(t, 'UNIQUE_BUFF'));
    }
    return false;
  }

  const ftSpMatch = /^FriendTeam\.SP\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (ftSpMatch) {
    return compareOp(state.sp[self.side], ftSpMatch[1], Number.parseInt(ftSpMatch[2], 10));
  }

  const ftHitMatch = /^FriendTeam\.HitUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (ftHitMatch) {
    const count = friends.filter((u) => u.actionAttacked).length;
    return compareOp(count, ftHitMatch[1], Number.parseInt(ftHitMatch[2], 10));
  }

  const ftTotalDmgMatch = /^FriendTeam\.TotalDamage\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (ftTotalDmgMatch) {
    const total = friends.reduce((s, u) => s + u.actionDamageTaken, 0);
    return compareOp(total, ftTotalDmgMatch[1], Number.parseInt(ftTotalDmgMatch[2], 10));
  }

  // OpponentTeam checks
  const otAliveMatch = /^OpponentTeam\.AliveUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otAliveMatch) {
    return compareOp(opponents.length, otAliveMatch[1], Number.parseInt(otAliveMatch[2], 10));
  }

  const otBreakMatch = /^OpponentTeam\.BreakUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otBreakMatch) {
    const count = state.units.filter((u) => u.side !== self.side && u.actionBroke).length;
    return compareOp(count, otBreakMatch[1], Number.parseInt(otBreakMatch[2], 10));
  }

  const otBreakMaxMatch = /^OpponentTeam\.BreakBonusBecameMaxUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otBreakMaxMatch) {
    const count = state.units.filter((u) => u.side !== self.side && u.actionBreakBonusMaxed).length;
    return compareOp(count, otBreakMaxMatch[1], Number.parseInt(otBreakMaxMatch[2], 10));
  }

  const otBrokenMatch = /^OpponentTeam\.BrokenUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otBrokenMatch) {
    const count = opponents.filter((u) => u.isBroken).length;
    return compareOp(count, otBrokenMatch[1], Number.parseInt(otBrokenMatch[2], 10));
  }

  const otBrokenAtkMatch = /^OpponentTeam\.BrokenUnitsAttacked\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otBrokenAtkMatch) {
    const count = state.units.filter((u) => u.side !== self.side && u.actionAttacked && u.isBroken).length;
    return compareOp(count, otBrokenAtkMatch[1], Number.parseInt(otBrokenAtkMatch[2], 10));
  }

  const otCritMatch = /^OpponentTeam\.CritHitUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otCritMatch) {
    const count = state.units.filter((u) => u.side !== self.side && u.actionCritHit).length;
    return compareOp(count, otCritMatch[1], Number.parseInt(otCritMatch[2], 10));
  }

  const otKilledMatch = /^OpponentTeam\.KilledUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otKilledMatch) {
    const count = state.units.filter((u) => u.side !== self.side && u.actionKilled).length;
    return compareOp(count, otKilledMatch[1], Number.parseInt(otKilledMatch[2], 10));
  }

  const otOngoingMatch = /^OpponentTeam\.OngoingDamageUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otOngoingMatch) {
    const count = state.units.filter((u) => u.side !== self.side && u.actionOngoingDamaged).length;
    return compareOp(count, otOngoingMatch[1], Number.parseInt(otOngoingMatch[2], 10));
  }

  const otTotalDmgMatch = /^OpponentTeam\.TotalDamage\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otTotalDmgMatch) {
    const total = state.units
      .filter((u) => u.side !== self.side)
      .reduce((s, u) => s + u.actionDamageTaken, 0);
    return compareOp(total, otTotalDmgMatch[1], Number.parseInt(otTotalDmgMatch[2], 10));
  }

  const otTotalDebuffsMatch = /^OpponentTeam\.TotalDebuffs\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otTotalDebuffsMatch) {
    const total = opponents.reduce((s, u) => s + countUnitDebuffs(u), 0);
    return compareOp(total, otTotalDebuffsMatch[1], Number.parseInt(otTotalDebuffsMatch[2], 10));
  }

  const otTotalSigilsMatch = /^OpponentTeam\.TotalSigils\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otTotalSigilsMatch) {
    const total = opponents.reduce((s, u) => s + getUniqueStateStacks(u, 'Devil Sigil'), 0);
    return compareOp(total, otTotalSigilsMatch[1], Number.parseInt(otTotalSigilsMatch[2], 10));
  }

  const otStateStacksMatch = /^(OpponentTeam|FriendTeam)\.TotalStacksOfUniqueState\((.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otStateStacksMatch) {
    const pool = otStateStacksMatch[1] === 'FriendTeam' ? friends : opponents;
    const total = pool.reduce((s, u) => s + getUniqueStateStacks(u, otStateStacksMatch[2]), 0);
    return compareOp(total, otStateStacksMatch[3], Number.parseInt(otStateStacksMatch[4], 10));
  }

  const stateCountMatch = /^(OpponentTeam|FriendTeam)\.UnitCountWithUniqueState\((.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (stateCountMatch) {
    const pool = stateCountMatch[1] === 'FriendTeam' ? friends : opponents;
    const count = pool.filter((u) => hasUniqueState(u, stateCountMatch[2])).length;
    return compareOp(count, stateCountMatch[3], Number.parseInt(stateCountMatch[4], 10));
  }

  const otEffCountMatch = /^OpponentTeam\.AbilityEffectUnitCount\(effect=(.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otEffCountMatch) {
    const count = opponents.filter((u) => hasAbilityEffect(u, otEffCountMatch[1])).length;
    return compareOp(count, otEffCountMatch[2], Number.parseInt(otEffCountMatch[3], 10));
  }

  const otEffAndDmgMatch = /^OpponentTeam\.AbilityEffectAndDamage\(effect=(.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (otEffAndDmgMatch) {
    const eff = otEffAndDmgMatch[1].trim().toUpperCase();
    const count = state.units.filter((u) => {
      if (u.side === self.side || u.actionDamageTaken <= 0) return false;
      if (eff === 'CURSE') return u.actionHitWithCurse || hasAbilityEffect(u, 'CURSE');
      return hasAbilityEffect(u, eff);
    }).length;
    return compareOp(count, otEffAndDmgMatch[2], Number.parseInt(otEffAndDmgMatch[3], 10));
  }

  const allTargetsEffDmgMatch = /^AllTargets\.AbilityEffectAndDamage\(effect=(.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(clause);
  if (allTargetsEffDmgMatch) {
    const eff = allTargetsEffDmgMatch[1].trim().toUpperCase();
    const count = allTargets.filter((u) => {
      if (u.actionDamageTaken <= 0) return false;
      if (eff === 'WEAKNESS') return u.actionHitWithWeakness || hasAbilityEffect(u, 'WEAKNESS');
      if (eff === 'COUNT') return u.actionHitWithCount || hasAbilityEffect(u, 'COUNT');
      return hasAbilityEffect(u, eff);
    }).length;
    return compareOp(count, allTargetsEffDmgMatch[2], Number.parseInt(allTargetsEffDmgMatch[3], 10));
  }

  // Fallback for unknown clauses: false (safe conservative default)
  return false;
}

/**
 * Evaluates DSL condition/effectConditions (OR of AND groups).
 * Returns true if null/empty.
 */
export function evaluateConditions(
  groups: string[][] | null | undefined,
  ctx: ConditionEvalContext,
): boolean {
  if (!groups || groups.length === 0) return true;
  return groups.some(
    (andGroup) => andGroup.length > 0 && andGroup.every((clause) => evaluateSingleClause(clause, ctx)),
  );
}
