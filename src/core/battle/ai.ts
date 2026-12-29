import type { ActionSkillType, BattleSide, BattleState, BattleUnit } from './types';

function getLivingUnits(state: BattleState, side: BattleSide): BattleUnit[] {
  const living = state.units.filter((u) => u.side === side && u.alive);
  // Deterministic ordering: ally #1→#5, enemy #5→#1
  living.sort((a, b) => a.sideSlotOrder - b.sideSlotOrder);
  return living;
}

function getUnitHate(u: BattleUnit): number {
  let hate = 0;
  for (const m of u.modifiers) {
    if (m.opcode === 'UP_HATE') {
      hate += m.amount * m.stacks;
    }
  }
  return hate;
}

function isDamageDealerRole(u: BattleUnit): boolean {
  return u.kioku.role === 'Attacker' || u.kioku.role === 'Breaker';
}

/**
 * Chooses Battle Skill vs Basic Attack (PVP_SPEC Q4-3 / Q4-4).
 *  - SP <= 0 → Basic Attack.
 *  - `螺旋帰道` (11500101) & `天翔ける語り部` (11330101): Basic Attack if ALL living allies already have a barrier.
 *  - `沈黙のドッペル` (10080102): always Battle Skill when SP >= 1 (even if full HP / regen active).
 *  - All other units: always Battle Skill when SP >= 1.
 */
export function chooseActionType(state: BattleState, actor: BattleUnit): ActionSkillType {
  const id = actor.kioku.id;
  // 新春だるま落としによる祝砲 (10020901): at 15 Magic, Battle Skill costs 0 SP
  if (id === '10020901' && actor.magic >= 15) {
    return 'Battle Skill';
  }
  if (state.sp[actor.side] <= 0) {
    return 'Basic Attack';
  }
  if (id === '11500101' || id === '11330101') {
    const allies = getLivingUnits(state, actor.side);
    const allHaveBarrier = allies.length > 0 && allies.every((u) => u.barrier > 0);
    if (allHaveBarrier) {
      return 'Basic Attack';
    }
  }
  return 'Battle Skill';
}

/**
 * Chooses an enemy target using PVP_SPEC Q4-1 rules:
 *  - If >= 1 living enemy is broken, weighted random among BROKEN enemies only.
 *  - Otherwise weighted random among all living enemies.
 *  - No low-HP bias.
 */
export function chooseEnemyTarget(state: BattleState, actor: BattleUnit): BattleUnit | null {
  const oppSide: BattleSide = actor.side === 'ally' ? 'enemy' : 'ally';
  const enemies = getLivingUnits(state, oppSide);
  if (enemies.length === 0) return null;

  const broken = enemies.filter((u) => u.isBroken);
  const pool = broken.length > 0 ? broken : enemies;
  return state.rng.pickWeighted(pool, (u) => Math.max(0, u.targetingWeight + getUnitHate(u)));
}

/**
 * Chooses an ally target for ally-targeting Battle Skills (PVP_SPEC Q4-2).
 */
export function chooseAllyTarget(state: BattleState, actor: BattleUnit): BattleUnit | null {
  const allies = getLivingUnits(state, actor.side);
  if (allies.length === 0) return null;

  const id = actor.kioku.id;

  // サンダー・トレント (葉月): exclude self when other allies exist;
  // AV > 0 Attacker/Breaker with max AV → else max AV other ally
  if (id === '10820101') {
    const others = allies.filter((u) => u.uid !== actor.uid);
    const candidates = others.length > 0 ? others : allies;
    const nonZeroDps = candidates.filter((u) => isDamageDealerRole(u) && u.av > 0);
    const pool = nonZeroDps.length > 0 ? nonZeroDps : candidates;
    const maxAv = Math.max(...pool.map((u) => u.av));
    const tied = pool.filter((u) => u.av === maxAv);
    return state.rng.pickOne(tied);
  }

  // ホロウ・ウーマン (まばゆ): exclude self when other allies exist;
  // Attacker without CUTOUT with max baseAtk → else max baseAtk other ally
  if (id === '10070101') {
    const others = allies.filter((u) => u.uid !== actor.uid);
    const candidates = others.length > 0 ? others : allies;
    const unbuffedAttackers = candidates.filter(
      (u) => u.kioku.role === 'Attacker' && !u.modifiers.some((m) => m.opcode === 'CUTOUT'),
    );
    const pool = unbuffedAttackers.length > 0 ? unbuffedAttackers : candidates;
    const maxAtk = Math.max(...pool.map((u) => u.baseAtk));
    const tied = pool.filter((u) => u.baseAtk === maxAtk);
    return state.rng.pickOne(tied);
  }

  // 新春だるま落としによる祝砲 (新春ほむら・未実装): exclude self when other allies exist;
  // Attacker with Kyubey Daruma stacks < 5 with max baseAtk → else max baseAtk other ally
  if (id === '10020901') {
    const others = allies.filter((u) => u.uid !== actor.uid);
    const candidates = others.length > 0 ? others : allies;
    const attackersNeedingDaruma = candidates.filter((u) => {
      if (u.kioku.role !== 'Attacker') return false;
      const stacks = u.modifiers
        .filter((m) => m.uniqueStateName === 'Kyubey Daruma')
        .reduce((sum, m) => sum + m.stacks, 0);
      return stacks < 5;
    });
    const pool = attackersNeedingDaruma.length > 0 ? attackersNeedingDaruma : candidates;
    const maxAtk = Math.max(...pool.map((u) => u.baseAtk));
    const tied = pool.filter((u) => u.baseAtk === maxAtk);
    return state.rng.pickOne(tied);
  }

  // 天翔ける語り部 (浅古小糸): Attacker/Breaker > others, lowest baseDef
  if (id === '11330101') {
    const dps = allies.filter(isDamageDealerRole);
    const pool = dps.length > 0 ? dps : allies;
    const minDef = Math.min(...pool.map((u) => u.baseDef));
    const tied = pool.filter((u) => u.baseDef === minDef);
    return state.rng.pickOne(tied);
  }

  // キラ盛りビーム (綾野梨花): Attacker/Breaker > others, lowest MP%
  if (id === '10860101') {
    const dps = allies.filter(isDamageDealerRole);
    const pool = dps.length > 0 ? dps : allies;
    const ratio = (u: BattleUnit) => (u.maxMp > 0 ? u.mp / u.maxMp : 1);
    const minRatio = Math.min(...pool.map(ratio));
    const tied = pool.filter((u) => Math.abs(ratio(u) - minRatio) < 1e-9);
    return state.rng.pickOne(tied);
  }

  // Generic fallback: Attacker/Breaker > others, highest baseAtk
  const dps = allies.filter(isDamageDealerRole);
  const pool = dps.length > 0 ? dps : allies;
  const maxAtk = Math.max(...pool.map((u) => u.baseAtk));
  const tied = pool.filter((u) => u.baseAtk === maxAtk);
  return state.rng.pickOne(tied);
}

/**
 * Checks whether a skill's primary effect targets allies rather than enemies.
 */
export function isAllyTargetingSingleSkill(kiokuId: string): boolean {
  return (
    kiokuId === '10820101' || // サンダー・トレント
    kiokuId === '10070101' || // ホロウ・ウーマン
    kiokuId === '10020901' || // 新春だるま落としによる祝砲
    kiokuId === '11330101' || // 天翔ける語り部
    kiokuId === '10860101'    // キラ盛りビーム
  );
}

/**
 * Expands a Range param to living target units.
 * For `Proximity`: edge slots (#1 or #5) hit only 2 units (never shifted inward, PVP_SPEC Q4-1).
 */
export function expandTargets(
  state: BattleState,
  targetSide: BattleSide,
  mainTarget: BattleUnit | null,
  range: string | undefined,
): BattleUnit[] {
  const living = getLivingUnits(state, targetSide);
  if (living.length === 0) return [];

  const r = (range ?? 'Target').trim();
  if (r === 'All') {
    // Verified live PvP (Oriko Ult): AoE resolves sequentially left→right (position #1→#5),
    // independent of timeline tie-break sideSlotOrder.
    return living.slice().sort((a, b) => a.position - b.position);
  }
  if (r === 'Self') {
    return mainTarget && mainTarget.alive ? [mainTarget] : [];
  }
  if (r === 'Random') {
    return [state.rng.pickOne(living)];
  }
  if (r === 'Proximity') {
    if (!mainTarget) return [];
    // Adjacent based on formation position (|pos - mainPos| <= 1)
    const adj = living.filter((u) => Math.abs(u.position - mainTarget.position) <= 1);
    // Keep main target first for break gauge sequencing (values[0] = main, values[1] = adjacent)
    adj.sort((a, b) => {
      if (a.uid === mainTarget.uid) return -1;
      if (b.uid === mainTarget.uid) return 1;
      return a.position - b.position;
    });
    return adj;
  }
  // 'Target': if an explicit mainTarget was KO'd by an earlier sibling effect (e.g. Corbeau Skill
  // DMG_ATK -> DWN_DEF_RATIO / UP_AIM_RCV_DMG_RATIO), do NOT leak follow-up effects onto another unit.
  if (mainTarget) {
    return mainTarget.alive ? [mainTarget] : [];
  }
  return [living[0]];
}
