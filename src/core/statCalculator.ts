import type {
  DslEffect,
  GameDatabase,
  GrowthTablesData,
  Kioku,
  KiokuGrowthConfig,
  MpGainDetail,
  PartyPreset,
  PartySlot,
  SlotComputedStats,
  SpeedDebuffSource,
  StatBreakdown,
  StatSourceDetail,
} from './types';
import { applyHasteSequential, calcBaseAV, f32Add, f32Div, f32Mul, f32Sub } from './float32';
import { computeKiokuBaseStats } from './kiokuGrowth';
import { isPortraitEffectConditionMet } from './portraitCategories';
import { isPortraitConditionMet, isSupportConditionMet } from './validation';

interface BattleStartContext {
  hpPct: number;
  magic: number;
  hasBarrier: boolean;
  hasShield: boolean;
  selfUniqueStates: Set<string>;
  opponentUniqueStates: Set<string>;
  opponentAliveCount: number;
  opponentTotalDebuffs: number;
}

interface StatAccumulator {
  ratioPct: number;
  flatBonus: number;
}

interface SlotAccumulator {
  hp: StatAccumulator;
  atk: StatAccumulator;
  def: StatAccumulator;
  spd: StatAccumulator;
  critRate: number;
  critDmg: number;
  hastePct: number;
  hasteEntries: number[];
  buffAmpPct: number;
  debuffAmpPct: number;
  details: StatSourceDetail[];
}

function createSlotAccumulator(): SlotAccumulator {
  return {
    hp: { ratioPct: 0, flatBonus: 0 },
    atk: { ratioPct: 0, flatBonus: 0 },
    def: { ratioPct: 0, flatBonus: 0 },
    spd: { ratioPct: 0, flatBonus: 0 },
    critRate: 0,
    critDmg: 0,
    hastePct: 0,
    hasteEntries: [],
    buffAmpPct: 0,
    debuffAmpPct: 0,
    details: [],
  };
}

function parseNumericAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.trim().replace(/%$/, '');
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function isBattleStartEffect(effect: DslEffect): boolean {
  return Array.isArray(effect.triggers) && effect.triggers.includes('BATTLE_START');
}

function compareNumeric(actual: number, op: string, target: number): boolean {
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

/**
 * Evaluates a single DSL effectConditions clause at BATTLE_START.
 * In single-party preview mode, opponent counts/states are 0/empty so opponent-dependent
 * clauses evaluate to false. In matchup mode, opening follow-up states & debuffs are supplied.
 */
function evaluateClauseAtBattleStart(clause: string, ctx: BattleStartContext): boolean {
  const trimmed = clause.trim();

  if (trimmed === 'BARRIER in Self.AbilityEffect') {
    return ctx.hasBarrier;
  }

  if (trimmed === 'SHIELD in Self.AbilityEffect') {
    return ctx.hasShield;
  }

  const hpMatch = /^Self\.HP%\s*(>=|<=|==|!=|>|<)\s*([0-9.]+)%?$/.exec(trimmed);
  if (hpMatch) {
    return compareNumeric(ctx.hpPct, hpMatch[1], Number.parseFloat(hpMatch[2]));
  }

  const magicMatch = /^Self\.Magic\s*(>=|<=|==|!=|>|<)\s*([0-9.]+)$/.exec(trimmed);
  if (magicMatch) {
    return compareNumeric(ctx.magic, magicMatch[1], Number.parseFloat(magicMatch[2]));
  }

  const selfStateMatch = /^(.+?)\s+in\s+Self\.UniqueState$/.exec(trimmed);
  if (selfStateMatch) {
    return ctx.selfUniqueStates.has(selfStateMatch[1].trim());
  }

  const oppStateCountMatch =
    /^OpponentTeam\.UnitCountWithUniqueState\((.+?)\)\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(
      trimmed,
    );
  if (oppStateCountMatch) {
    const stateName = oppStateCountMatch[1].trim();
    const count = ctx.opponentUniqueStates.has(stateName) ? ctx.opponentAliveCount : 0;
    return compareNumeric(count, oppStateCountMatch[2], Number.parseInt(oppStateCountMatch[3], 10));
  }

  const oppTotalDebuffsMatch = /^OpponentTeam\.TotalDebuffs\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(
    trimmed,
  );
  if (oppTotalDebuffsMatch) {
    return compareNumeric(
      ctx.opponentTotalDebuffs,
      oppTotalDebuffsMatch[1],
      Number.parseInt(oppTotalDebuffsMatch[2], 10),
    );
  }

  const oppAliveMatch = /^OpponentTeam\.AliveUnitCount\s*(>=|<=|==|!=|>|<)\s*([0-9]+)$/.exec(
    trimmed,
  );
  if (oppAliveMatch) {
    return compareNumeric(
      ctx.opponentAliveCount,
      oppAliveMatch[1],
      Number.parseInt(oppAliveMatch[2], 10),
    );
  }

  return false;
}

function evaluateBattleStartCondition(
  effectConditions: string[][] | null | undefined,
  ctx: BattleStartContext,
): boolean {
  if (!effectConditions || effectConditions.length === 0) return true;
  // OR of AND groups
  return effectConditions.some(
    (andGroup) =>
      andGroup.length > 0 && andGroup.every((clause) => evaluateClauseAtBattleStart(clause, ctx)),
  );
}

/**
 * Computes main Kioku base stats for ascension level A0..A5 and optional growth settings.
 * Formula (Q6-2 / TIP-15): Lvl.(1–160) + floor(Lvl. * 0.02 * ascension) + Heartphial(1–50) + Magic Lvl.(0–140).
 * At MAX (Lv.160 / Magic 140 / Heartphial 50 / A5) this matches data/characters/*.json stats.total with 0 error across all 125 Kioku.
 */
export function computeMainBaseStats(
  kioku: Kioku,
  ascension: number,
  growth?: KiokuGrowthConfig,
  growthTables?: GrowthTablesData,
): {
  hp: number;
  atk: number;
  def: number;
  spd: number;
  critRate: number;
  critDmg: number;
} {
  return computeKiokuBaseStats(
    kioku,
    {
      ascension,
      level: growth?.level,
      magicLevel: growth?.magicLevel,
      heartphialLevel: growth?.heartphialLevel,
    },
    growthTables,
  );
}

interface ActiveSlotInfo {
  slotIndex: number;
  slot: PartySlot;
  main: Kioku;
  support: Kioku | null;
  supportConditionMet: boolean | null;
  portraitConditionMet: boolean | null;
  hasUniqueCrystal: boolean;
}

interface SourcedEffect {
  sourceLabel: string;
  effect: DslEffect;
  /** UP_BUFF_EFFECT_VALUE only amplifies the caster's own ability & ascension stat buffs (Q6-3). */
  allowBuffAmp: boolean;
}

interface SourcedBlock {
  sourceLabel: string;
  effects: DslEffect[];
  conditionalSkills: NonNullable<Kioku['skills']['ability']['logic']>['conditionalSkills'];
  allowBuffAmp: boolean;
}

function collectCharacterSourceBlocks(info: ActiveSlotInfo): SourcedBlock[] {
  const blocks: SourcedBlock[] = [];

  if (info.main.skills.ability?.logic) {
    blocks.push({
      sourceLabel: `${info.main.japaneseName}（アビリティ）`,
      effects: info.main.skills.ability.logic.effects ?? [],
      conditionalSkills: info.main.skills.ability.logic.conditionalSkills,
      allowBuffAmp: true,
    });
  }

  for (const asc of info.main.ascensions ?? []) {
    if (asc.level > info.slot.ascension) continue;
    if (!asc.logic) continue;
    blocks.push({
      sourceLabel: `${info.main.japaneseName}（A${asc.level}）`,
      effects: asc.logic.effects ?? [],
      conditionalSkills: asc.logic.conditionalSkills,
      allowBuffAmp: true,
    });
  }

  if (info.support && info.supportConditionMet && info.support.skills.supportAbility?.logic) {
    blocks.push({
      sourceLabel: `${info.support.japaneseName}（サポート）`,
      effects: info.support.skills.supportAbility.logic.effects ?? [],
      conditionalSkills: info.support.skills.supportAbility.logic.conditionalSkills,
      allowBuffAmp: false,
    });
  }

  if (info.hasUniqueCrystal && info.main.skills.uniqueCrystalis?.logic) {
    blocks.push({
      sourceLabel: `${info.main.japaneseName}（固有EX）`,
      effects: info.main.skills.uniqueCrystalis.logic.effects ?? [],
      conditionalSkills: info.main.skills.uniqueCrystalis.logic.conditionalSkills,
      allowBuffAmp: false,
    });
  }

  return blocks;
}

function collectCharacterBattleStartEffects(info: ActiveSlotInfo): SourcedEffect[] {
  const list: SourcedEffect[] = [];
  for (const block of collectCharacterSourceBlocks(info)) {
    for (const e of block.effects) {
      if (isBattleStartEffect(e)) {
        list.push({
          sourceLabel: block.sourceLabel,
          effect: e,
          allowBuffAmp: block.allowBuffAmp,
        });
      }
    }
  }
  return list;
}

function buildActiveInfos(party: PartyPreset, db: GameDatabase): ActiveSlotInfo[] {
  const activeInfos: ActiveSlotInfo[] = [];
  for (let i = 0; i < party.slots.length; i++) {
    const slot = party.slots[i];
    if (!slot) continue;
    const main = db.charactersById.get(slot.kiokuId);
    if (!main) continue;

    const support = slot.support ? db.charactersById.get(slot.support.kiokuId) ?? null : null;
    const supportConditionMet = support ? isSupportConditionMet(main, support) : null;
    const portrait = slot.portraitId ? db.portraitsById.get(slot.portraitId) ?? null : null;
    const portraitConditionMet = portrait ? isPortraitConditionMet(main, portrait) : null;
    const hasUniqueCrystal = slot.crystals.some(
      (c) => c.type === 'unique' && c.id === `unique:${slot.kiokuId}`,
    );

    activeInfos.push({
      slotIndex: i,
      slot,
      main,
      support,
      supportConditionMet,
      portraitConditionMet,
      hasUniqueCrystal,
    });
  }
  return activeInfos;
}

function applyStatOpcode(
  acc: SlotAccumulator,
  opcode: string,
  amount: number,
  sourceLabel: string,
  buffAmpMultiplier: number,
  allowBuffAmp: boolean,
): void {
  const amplified = allowBuffAmp && buffAmpMultiplier !== 1;
  const eff = amplified ? amount * buffAmpMultiplier : amount;

  switch (opcode) {
    case 'UP_HP_RATIO':
      acc.hp.ratioPct += eff;
      acc.details.push({ sourceLabel, stat: 'hp', kind: 'ratio', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_HP_FIXED':
      acc.hp.flatBonus += eff;
      acc.details.push({ sourceLabel, stat: 'hp', kind: 'flat', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_ATK_RATIO':
      acc.atk.ratioPct += eff;
      acc.details.push({ sourceLabel, stat: 'atk', kind: 'ratio', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_ATK_FIXED':
      acc.atk.flatBonus += eff;
      acc.details.push({ sourceLabel, stat: 'atk', kind: 'flat', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_DEF_RATIO':
      acc.def.ratioPct += eff;
      acc.details.push({ sourceLabel, stat: 'def', kind: 'ratio', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_DEF_FIXED':
      acc.def.flatBonus += eff;
      acc.details.push({ sourceLabel, stat: 'def', kind: 'flat', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_SPD_RATIO':
    case 'UP_SPD_ACCUM_RATIO':
      acc.spd.ratioPct += eff;
      acc.details.push({ sourceLabel, stat: 'spd', kind: 'ratio', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_SPD_FIXED':
      acc.spd.flatBonus += eff;
      acc.details.push({ sourceLabel, stat: 'spd', kind: 'flat', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_CTR_FIXED':
    case 'UP_CTR_RATIO':
      acc.critRate += eff;
      acc.details.push({ sourceLabel, stat: 'critRate', kind: 'flat', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'UP_CTD_FIXED':
    case 'UP_CTD_RATIO':
      acc.critDmg += eff;
      acc.details.push({ sourceLabel, stat: 'critDmg', kind: 'flat', rawValue: amount, effectiveValue: eff, amplified });
      break;
    case 'HASTE':
      // HASTE is explicitly excluded from UP_BUFF_EFFECT_VALUE amplification (Q6-3 / in-game text)
      acc.hastePct += amount;
      acc.hasteEntries.push(amount);
      acc.details.push({ sourceLabel, stat: 'haste', kind: 'flat', rawValue: amount, effectiveValue: amount, amplified: false });
      break;
  }
}

function applyFlatOrRatioFromEquipment(
  acc: SlotAccumulator,
  stat: string,
  unit: string,
  value: number,
  sourceLabel: string,
): void {
  const isPct = unit === 'percent';
  switch (stat) {
    case 'max_hp':
    case 'hp':
      if (isPct) {
        acc.hp.ratioPct += value;
        acc.details.push({ sourceLabel, stat: 'hp', kind: 'ratio', rawValue: value, effectiveValue: value, amplified: false });
      } else {
        acc.hp.flatBonus += value;
        acc.details.push({ sourceLabel, stat: 'hp', kind: 'flat', rawValue: value, effectiveValue: value, amplified: false });
      }
      break;
    case 'atk':
      if (isPct) {
        acc.atk.ratioPct += value;
        acc.details.push({ sourceLabel, stat: 'atk', kind: 'ratio', rawValue: value, effectiveValue: value, amplified: false });
      } else {
        acc.atk.flatBonus += value;
        acc.details.push({ sourceLabel, stat: 'atk', kind: 'flat', rawValue: value, effectiveValue: value, amplified: false });
      }
      break;
    case 'def':
      if (isPct) {
        acc.def.ratioPct += value;
        acc.details.push({ sourceLabel, stat: 'def', kind: 'ratio', rawValue: value, effectiveValue: value, amplified: false });
      } else {
        acc.def.flatBonus += value;
        acc.details.push({ sourceLabel, stat: 'def', kind: 'flat', rawValue: value, effectiveValue: value, amplified: false });
      }
      break;
    case 'spd':
      if (isPct) {
        acc.spd.ratioPct += value;
        acc.details.push({ sourceLabel, stat: 'spd', kind: 'ratio', rawValue: value, effectiveValue: value, amplified: false });
      } else {
        acc.spd.flatBonus += value;
        acc.details.push({ sourceLabel, stat: 'spd', kind: 'flat', rawValue: value, effectiveValue: value, amplified: false });
      }
      break;
    case 'crit_rate':
      acc.critRate += value;
      acc.details.push({ sourceLabel, stat: 'critRate', kind: 'flat', rawValue: value, effectiveValue: value, amplified: false });
      break;
    case 'crit_dmg':
      acc.critDmg += value;
      acc.details.push({ sourceLabel, stat: 'critDmg', kind: 'flat', rawValue: value, effectiveValue: value, amplified: false });
      break;
  }
}

interface MpRecoveryAura {
  sourceLabel: string;
  amountPct: number;
  effectConditions: string[][] | null;
}

interface TeamOpeningSummary {
  activeInfos: ActiveSlotInfo[];
  blocksBySlotIndex: Map<number, SourcedBlock[]>;
  sourcedBySlotIndex: Map<number, SourcedEffect[]>;
  magicBySlotIndex: Map<number, number>;
  barrierBySlotIndex: Map<number, boolean>;
  shieldBySlotIndex: Map<number, boolean>;
  initialMpRawBySlotIndex: Map<number, number>;
  mpGainDetailsBySlotIndex: Map<number, MpGainDetail[]>;
  mpRecoveryRatePctBySlotIndex: Map<number, number>;
  selfUniqueStatesBySlotIndex: Map<number, Set<string>>;
  debuffAmpPctBySlotIndex: Map<number, number>;
  openingFollowUpSelfEffectsBySlotIndex: Map<number, SourcedEffect[]>;
  /** Unique state debuffs inflicted on the opposing team at battle start (e.g. "Kyubey Blast"). */
  inflictedUniqueStatesOnOpponent: Set<string>;
  /** Total debuff count inflicted on the opposing team at battle start (guaranteed hit assumption). */
  inflictedDebuffCountOnOpponent: number;
  /** Speed debuffs inflicted on the opposing team at battle start (already amplified by caster's debuffAmp). */
  inflictedSpdDebuffsOnOpponent: SpeedDebuffSource[];
}

function collectTeamOpeningSummary(
  party: PartyPreset,
  db: GameDatabase,
  opponentUnitCount: number,
): TeamOpeningSummary {
  const activeInfos = buildActiveInfos(party, db);
  const blocksBySlotIndex = new Map<number, SourcedBlock[]>();
  const sourcedBySlotIndex = new Map<number, SourcedEffect[]>();
  const magicBySlotIndex = new Map<number, number>();
  const barrierBySlotIndex = new Map<number, boolean>();
  const shieldBySlotIndex = new Map<number, boolean>();
  const mpRecoveryAurasBySlotIndex = new Map<number, MpRecoveryAura[]>();
  const initialMpRawBySlotIndex = new Map<number, number>();
  const mpGainDetailsBySlotIndex = new Map<number, MpGainDetail[]>();
  const mpRecoveryRatePctBySlotIndex = new Map<number, number>();
  const selfUniqueStatesBySlotIndex = new Map<number, Set<string>>();
  const debuffAmpPctBySlotIndex = new Map<number, number>();
  const openingFollowUpSelfEffectsBySlotIndex = new Map<number, SourcedEffect[]>();
  const inflictedUniqueStatesOnOpponent = new Set<string>();
  let inflictedDebuffCountOnOpponent = 0;
  const inflictedSpdDebuffsOnOpponent: SpeedDebuffSource[] = [];

  for (const info of activeInfos) {
    const blocks = collectCharacterSourceBlocks(info);
    blocksBySlotIndex.set(info.slotIndex, blocks);
    const sourced: SourcedEffect[] = [];
    for (const b of blocks) {
      for (const e of b.effects) {
        if (isBattleStartEffect(e)) {
          sourced.push({ sourceLabel: b.sourceLabel, effect: e, allowBuffAmp: b.allowBuffAmp });
        }
      }
    }
    sourcedBySlotIndex.set(info.slotIndex, sourced);
    magicBySlotIndex.set(info.slotIndex, 0);
    barrierBySlotIndex.set(info.slotIndex, false);
    shieldBySlotIndex.set(info.slotIndex, false);
    mpRecoveryAurasBySlotIndex.set(info.slotIndex, []);
    initialMpRawBySlotIndex.set(info.slotIndex, 0);
    mpGainDetailsBySlotIndex.set(info.slotIndex, []);
    mpRecoveryRatePctBySlotIndex.set(info.slotIndex, 0);
    selfUniqueStatesBySlotIndex.set(info.slotIndex, new Set<string>());
    debuffAmpPctBySlotIndex.set(info.slotIndex, 0);
    openingFollowUpSelfEffectsBySlotIndex.set(info.slotIndex, []);
  }

  // Pre-aggregate UP_DEBUFF_EFFECT_VALUE so opening follow-up debuffs see full debuff amp
  for (const info of activeInfos) {
    const sourced = sourcedBySlotIndex.get(info.slotIndex) ?? [];
    for (const s of sourced) {
      if (s.effect.opcode !== 'UP_DEBUFF_EFFECT_VALUE') continue;
      const amt = parseNumericAmount(s.effect.params.Amount);
      if (s.effect.params.Range === 'All') {
        for (const target of activeInfos) {
          debuffAmpPctBySlotIndex.set(
            target.slotIndex,
            (debuffAmpPctBySlotIndex.get(target.slotIndex) ?? 0) + amt,
          );
        }
      } else {
        debuffAmpPctBySlotIndex.set(
          info.slotIndex,
          (debuffAmpPctBySlotIndex.get(info.slotIndex) ?? 0) + amt,
        );
      }
    }
  }

  const makeCurrentCtx = (slotIndex: number): BattleStartContext => ({
    hpPct: 100,
    magic: magicBySlotIndex.get(slotIndex) ?? 0,
    hasBarrier: barrierBySlotIndex.get(slotIndex) ?? false,
    hasShield: shieldBySlotIndex.get(slotIndex) ?? false,
    selfUniqueStates: selfUniqueStatesBySlotIndex.get(slotIndex) ?? new Set<string>(),
    opponentUniqueStates: inflictedUniqueStatesOnOpponent,
    opponentAliveCount: opponentUnitCount,
    opponentTotalDebuffs: inflictedDebuffCountOnOpponent,
  });

  const evaluateActiveMpRate = (
    slotIndex: number,
  ): { totalPct: number; activeSources: string[] } => {
    const auras = mpRecoveryAurasBySlotIndex.get(slotIndex) ?? [];
    const ctx = makeCurrentCtx(slotIndex);
    let totalPct = 0;
    const activeSources: string[] = [];
    for (const aura of auras) {
      if (!evaluateBattleStartCondition(aura.effectConditions, ctx)) continue;
      totalPct += aura.amountPct;
      activeSources.push(`${aura.sourceLabel} +${aura.amountPct}%`);
    }
    return { totalPct, activeSources };
  };

  const applyOrderedDslEffects = (
    ownerInfo: ActiveSlotInfo,
    sourceLabel: string,
    effects: DslEffect[],
    conditionalSkills: NonNullable<Kioku['skills']['ability']['logic']>['conditionalSkills'],
    allowBuffAmp: boolean,
  ): void => {
    for (const e of effects) {
      if (!isBattleStartEffect(e)) continue;

      if (e.opcode === 'CHARGE' || e.opcode === 'GAIN_CHARGE_POINT') {
        const amt = parseNumericAmount(e.params.Amount);
        if (amt > 0) {
          if (e.params.Range === 'All') {
            for (const target of activeInfos) {
              magicBySlotIndex.set(
                target.slotIndex,
                (magicBySlotIndex.get(target.slotIndex) ?? 0) + amt,
              );
            }
          } else {
            magicBySlotIndex.set(
              ownerInfo.slotIndex,
              (magicBySlotIndex.get(ownerInfo.slotIndex) ?? 0) + amt,
            );
          }
        }
      } else if (e.opcode === 'BARRIER') {
        if (e.params.Range === 'All') {
          for (const target of activeInfos) {
            barrierBySlotIndex.set(target.slotIndex, true);
          }
        } else {
          barrierBySlotIndex.set(ownerInfo.slotIndex, true);
        }
      } else if (e.opcode === 'SHIELD') {
        if (e.params.Range === 'All') {
          for (const target of activeInfos) {
            shieldBySlotIndex.set(target.slotIndex, true);
          }
        } else {
          shieldBySlotIndex.set(ownerInfo.slotIndex, true);
        }
      } else if (e.opcode === 'UP_EP_RECOVER_RATE_RATIO') {
        const amt = parseNumericAmount(e.params.Amount);
        const aura: MpRecoveryAura = {
          sourceLabel,
          amountPct: amt,
          effectConditions: e.effectConditions,
        };
        if (e.params.Range === 'All') {
          for (const target of activeInfos) {
            mpRecoveryAurasBySlotIndex.get(target.slotIndex)?.push(aura);
          }
        } else {
          mpRecoveryAurasBySlotIndex.get(ownerInfo.slotIndex)?.push(aura);
        }
      } else if (e.opcode === 'GAIN_EP_FIXED') {
        const ownerCtx = makeCurrentCtx(ownerInfo.slotIndex);
        if (!evaluateBattleStartCondition(e.effectConditions, ownerCtx)) continue;
        const rawAmount = parseNumericAmount(e.params.Amount);
        const targets = e.params.Range === 'All' ? activeInfos : [ownerInfo];
        for (const target of targets) {
          const { totalPct, activeSources } = evaluateActiveMpRate(target.slotIndex);
          const effectiveAmount = (rawAmount * (100 + totalPct)) / 100;
          initialMpRawBySlotIndex.set(
            target.slotIndex,
            (initialMpRawBySlotIndex.get(target.slotIndex) ?? 0) + effectiveAmount,
          );
          mpGainDetailsBySlotIndex.get(target.slotIndex)?.push({
            sourceLabel,
            rawAmount,
            ratePctAtGain: totalPct,
            effectiveAmount,
            activeRateSources: activeSources,
          });
        }
      } else if (e.opcode === 'ADDITIONAL_SKILL_ACT' && opponentUnitCount > 0) {
        const skillId = e.params['Skill ID'];
        if (!skillId) continue;
        const matchedSkill = (conditionalSkills ?? []).find((cs) => cs.skillId === skillId);
        if (!matchedSkill) continue;

        for (const fe of matchedSkill.effects) {
          if (fe.opcode === 'UNIQUE_DEBUFF' && fe.params.Range === 'All') {
            const uid = fe.params['Unique Skill ID'];
            const stateName = uid ? db.master.uniqueStates?.[uid]?.name : undefined;
            if (stateName) {
              inflictedUniqueStatesOnOpponent.add(stateName);
            }
            inflictedDebuffCountOnOpponent++;
          } else if (
            (fe.opcode === 'DWN_SPD_RATIO' || fe.opcode === 'DWN_SPD_FIXED') &&
            fe.params.Range === 'All'
          ) {
            const debuffAmpPct = debuffAmpPctBySlotIndex.get(ownerInfo.slotIndex) ?? 0;
            const debuffAmpMult = 1 + debuffAmpPct / 100;
            const amt = parseNumericAmount(fe.params.Amount);
            if (fe.opcode === 'DWN_SPD_RATIO') {
              inflictedSpdDebuffsOnOpponent.push({
                sourceLabel: `${ownerInfo.main.japaneseName}（開幕追撃）`,
                rawPct: amt,
                effectivePct: amt * debuffAmpMult,
                debuffAmpPct,
                flat: 0,
              });
            } else {
              inflictedSpdDebuffsOnOpponent.push({
                sourceLabel: `${ownerInfo.main.japaneseName}（開幕追撃）`,
                rawPct: 0,
                effectivePct: 0,
                debuffAmpPct,
                flat: amt * debuffAmpMult,
              });
            }
            inflictedDebuffCountOnOpponent++;
          } else if (fe.opcode === 'DWN_DEF_RATIO' && fe.params.Range === 'All') {
            inflictedDebuffCountOnOpponent++;
          } else if (fe.opcode === 'UNIQUE_BUFF_ACCUM' && fe.params.Range === 'Self') {
            const uid = fe.params['Unique Skill ID'];
            const stateName = uid ? db.master.uniqueStates?.[uid]?.name : undefined;
            if (stateName) {
              selfUniqueStatesBySlotIndex.get(ownerInfo.slotIndex)?.add(stateName);
            }
          } else if (fe.opcode === 'BARRIER') {
            if (fe.params.Range === 'All') {
              for (const target of activeInfos) {
                barrierBySlotIndex.set(target.slotIndex, true);
              }
            } else {
              barrierBySlotIndex.set(ownerInfo.slotIndex, true);
            }
          } else if (
            fe.opcode === 'UP_SPD_RATIO' ||
            fe.opcode === 'UP_SPD_ACCUM_RATIO' ||
            fe.opcode === 'UP_SPD_FIXED'
          ) {
            if (fe.params.Range === 'Self') {
              openingFollowUpSelfEffectsBySlotIndex.get(ownerInfo.slotIndex)?.push({
                sourceLabel: `${ownerInfo.main.japaneseName}（開幕追撃）`,
                effect: fe,
                allowBuffAmp,
              });
            }
          }
        }
      }
    }
  };

  // Strict left-to-right (#1 -> #5), stage-by-stage activation order:
  // 無凸アビリティ -> A1 -> A2 -> A3 -> A4 -> A5 -> ポートレイト -> サポートアビリティ -> 晶花（上→下）
  for (const info of activeInfos) {
    // 1. 無凸アビリティ
    if (info.main.skills.ability?.logic) {
      applyOrderedDslEffects(
        info,
        `${info.main.japaneseName}（アビリティ）`,
        info.main.skills.ability.logic.effects ?? [],
        info.main.skills.ability.logic.conditionalSkills,
        true,
      );
    }

    // 2. 凸効果 A1 -> A5
    const sortedAscensions = [...(info.main.ascensions ?? [])]
      .filter((asc) => asc.level <= info.slot.ascension)
      .sort((a, b) => a.level - b.level);
    for (const asc of sortedAscensions) {
      if (!asc.logic) continue;
      applyOrderedDslEffects(
        info,
        `${info.main.japaneseName}（A${asc.level}）`,
        asc.logic.effects ?? [],
        asc.logic.conditionalSkills,
        true,
      );
    }

    // 3. ポートレイト
    const portrait = info.slot.portraitId ? db.portraitsById.get(info.slot.portraitId) ?? null : null;
    if (portrait) {
      for (const eff of portrait.ability?.effects ?? []) {
        if (eff.stat !== 'mp_recovery_rate') continue;
        if (!isPortraitEffectConditionMet(info.main, eff.condition)) continue;
        mpRecoveryAurasBySlotIndex.get(info.slotIndex)?.push({
          sourceLabel: `${portrait.japaneseName ?? portrait.name}（ポートレイト）`,
          amountPct: eff.value,
          effectConditions: null,
        });
      }
    }

    // 4. サポートアビリティ
    if (info.support && info.supportConditionMet && info.support.skills.supportAbility?.logic) {
      applyOrderedDslEffects(
        info,
        `${info.support.japaneseName}（サポート）`,
        info.support.skills.supportAbility.logic.effects ?? [],
        info.support.skills.supportAbility.logic.conditionalSkills,
        false,
      );
    }

    // 5. 晶花（装備スロット上→下）
    for (const c of info.slot.crystals) {
      if (c.type === 'unique' && c.id === `unique:${info.slot.kiokuId}`) {
        if (info.main.skills.uniqueCrystalis?.logic) {
          applyOrderedDslEffects(
            info,
            `${info.main.japaneseName}（固有EX）`,
            info.main.skills.uniqueCrystalis.logic.effects ?? [],
            info.main.skills.uniqueCrystalis.logic.conditionalSkills,
            false,
          );
        }
      } else if (c.type === 'shared') {
        const shared = db.sharedCrystalsById.get(c.id);
        if (!shared) continue;
        for (const eff of shared.effects ?? []) {
          if (eff.trigger || eff.stat !== 'mp_recovery_rate') continue;
          mpRecoveryAurasBySlotIndex.get(info.slotIndex)?.push({
            sourceLabel: `${shared.japaneseName}（晶花）`,
            amountPct: eff.value,
            effectConditions: null,
          });
        }
      }
    }
  }

  // Finalize post-battle-start MP recovery rate for each slot (for display)
  for (const info of activeInfos) {
    mpRecoveryRatePctBySlotIndex.set(info.slotIndex, evaluateActiveMpRate(info.slotIndex).totalPct);
  }

  // Collect opening SPD debuffs (direct BATTLE_START DWN_SPD_* or unique-state-gated aura like Kyubey Blast)
  if (opponentUnitCount > 0) {
    for (const info of activeInfos) {
      const debuffAmpPct = debuffAmpPctBySlotIndex.get(info.slotIndex) ?? 0;
      const debuffAmpMult = 1 + debuffAmpPct / 100;
      const sourced = sourcedBySlotIndex.get(info.slotIndex) ?? [];

      for (const s of sourced) {
        const op = s.effect.opcode;
        if (op !== 'DWN_SPD_RATIO' && op !== 'DWN_SPD_FIXED') continue;
        if (s.effect.params.Range !== 'All') continue;

        // Aura debuff conditions reference "Self.UniqueState" meaning the debuffed enemy unit
        const debuffTargetCtx: BattleStartContext = {
          hpPct: 100,
          magic: 0,
          hasBarrier: false,
          hasShield: false,
          selfUniqueStates: inflictedUniqueStatesOnOpponent,
          opponentUniqueStates: new Set(),
          opponentAliveCount: activeInfos.length,
          opponentTotalDebuffs: 0,
        };
        if (!evaluateBattleStartCondition(s.effect.effectConditions, debuffTargetCtx)) continue;

        const amt = parseNumericAmount(s.effect.params.Amount);
        if (op === 'DWN_SPD_RATIO') {
          inflictedSpdDebuffsOnOpponent.push({
            sourceLabel: info.main.japaneseName,
            rawPct: amt,
            effectivePct: amt * debuffAmpMult,
            debuffAmpPct,
            flat: 0,
          });
          inflictedDebuffCountOnOpponent++;
        } else {
          inflictedSpdDebuffsOnOpponent.push({
            sourceLabel: info.main.japaneseName,
            rawPct: 0,
            effectivePct: 0,
            debuffAmpPct,
            flat: amt * debuffAmpMult,
          });
          inflictedDebuffCountOnOpponent++;
        }
      }
    }
  }

  return {
    activeInfos,
    blocksBySlotIndex,
    sourcedBySlotIndex,
    magicBySlotIndex,
    barrierBySlotIndex,
    shieldBySlotIndex,
    initialMpRawBySlotIndex,
    mpGainDetailsBySlotIndex,
    mpRecoveryRatePctBySlotIndex,
    selfUniqueStatesBySlotIndex,
    debuffAmpPctBySlotIndex,
    openingFollowUpSelfEffectsBySlotIndex,
    inflictedUniqueStatesOnOpponent,
    inflictedDebuffCountOnOpponent,
    inflictedSpdDebuffsOnOpponent,
  };
}

function finalizeTeamStats(
  summary: TeamOpeningSummary,
  db: GameDatabase,
  opponentSummary: TeamOpeningSummary | null,
): Array<SlotComputedStats | null> {
  const results: Array<SlotComputedStats | null> = Array.from({ length: 5 }, () => null);
  const { activeInfos } = summary;
  const accumulators = new Map<number, SlotAccumulator>();
  for (const info of activeInfos) {
    const acc = createSlotAccumulator();
    acc.debuffAmpPct = summary.debuffAmpPctBySlotIndex.get(info.slotIndex) ?? 0;
    accumulators.set(info.slotIndex, acc);
  }

  const makeCtx = (info: ActiveSlotInfo): BattleStartContext => ({
    hpPct: 100,
    magic: summary.magicBySlotIndex.get(info.slotIndex) ?? 0,
    hasBarrier: summary.barrierBySlotIndex.get(info.slotIndex) ?? false,
    hasShield: summary.shieldBySlotIndex.get(info.slotIndex) ?? false,
    selfUniqueStates: summary.selfUniqueStatesBySlotIndex.get(info.slotIndex) ?? new Set<string>(),
    opponentUniqueStates: summary.inflictedUniqueStatesOnOpponent,
    opponentAliveCount: opponentSummary ? opponentSummary.activeInfos.length : 0,
    opponentTotalDebuffs: summary.inflictedDebuffCountOnOpponent,
  });

  // Pass 2: Pre-aggregate UP_BUFF_EFFECT_VALUE for each slot (retroactive amplification)
  for (const info of activeInfos) {
    const ctx = makeCtx(info);
    const sourced = summary.sourcedBySlotIndex.get(info.slotIndex) ?? [];
    for (const s of sourced) {
      if (s.effect.opcode !== 'UP_BUFF_EFFECT_VALUE') continue;
      if (!evaluateBattleStartCondition(s.effect.effectConditions, ctx)) continue;
      const amt = parseNumericAmount(s.effect.params.Amount);
      if (s.effect.params.Range === 'All') {
        for (const target of activeInfos) {
          const tAcc = accumulators.get(target.slotIndex)!;
          tAcc.buffAmpPct += amt;
          tAcc.details.push({
            sourceLabel: s.sourceLabel,
            stat: 'buffAmp',
            kind: 'amp',
            rawValue: amt,
            effectiveValue: amt,
            amplified: false,
          });
        }
      } else {
        const selfAcc = accumulators.get(info.slotIndex)!;
        selfAcc.buffAmpPct += amt;
        selfAcc.details.push({
          sourceLabel: s.sourceLabel,
          stat: 'buffAmp',
          kind: 'amp',
          rawValue: amt,
          effectiveValue: amt,
          amplified: false,
        });
      }
    }
  }

  // Pass 3: Apply party-wide and self BATTLE_START stat/haste effects (+ opening follow-up self buffs)
  for (const info of activeInfos) {
    const casterAcc = accumulators.get(info.slotIndex)!;
    const buffAmpMultiplier = 1 + casterAcc.buffAmpPct / 100;
    const ctx = makeCtx(info);
    const sourced = [
      ...(summary.sourcedBySlotIndex.get(info.slotIndex) ?? []),
      ...(summary.openingFollowUpSelfEffectsBySlotIndex.get(info.slotIndex) ?? []),
    ];

    for (const s of sourced) {
      const op = s.effect.opcode;
      if (
        op === 'UP_BUFF_EFFECT_VALUE' ||
        op === 'UP_DEBUFF_EFFECT_VALUE' ||
        op === 'GAIN_CHARGE_POINT' ||
        op === 'BARRIER'
      ) {
        continue;
      }
      if (
        op !== 'UP_HP_RATIO' &&
        op !== 'UP_HP_FIXED' &&
        op !== 'UP_ATK_RATIO' &&
        op !== 'UP_ATK_FIXED' &&
        op !== 'UP_DEF_RATIO' &&
        op !== 'UP_DEF_FIXED' &&
        op !== 'UP_SPD_RATIO' &&
        op !== 'UP_SPD_ACCUM_RATIO' &&
        op !== 'UP_SPD_FIXED' &&
        op !== 'UP_CTR_FIXED' &&
        op !== 'UP_CTR_RATIO' &&
        op !== 'UP_CTD_FIXED' &&
        op !== 'UP_CTD_RATIO' &&
        op !== 'HASTE'
      ) {
        continue;
      }
      if (!evaluateBattleStartCondition(s.effect.effectConditions, ctx)) continue;

      const amt = parseNumericAmount(s.effect.params.Amount);
      const isAll = s.effect.params.Range === 'All';

      if (isAll) {
        const elemFilter = s.effect.params.Element;
        const roleFilter = s.effect.params.role;
        for (const target of activeInfos) {
          if (elemFilter && target.main.element !== elemFilter) continue;
          if (roleFilter && target.main.role !== roleFilter) continue;
          applyStatOpcode(
            accumulators.get(target.slotIndex)!,
            op,
            amt,
            s.sourceLabel,
            buffAmpMultiplier,
            s.allowBuffAmp,
          );
        }
      } else {
        applyStatOpcode(casterAcc, op, amt, s.sourceLabel, buffAmpMultiplier, s.allowBuffAmp);
      }
    }
  }

  // Pass 4: Apply Portrait ability, Shared Crystals (unconditional), and Crystal Boosts (no buffAmp)
  for (const info of activeInfos) {
    const acc = accumulators.get(info.slotIndex)!;
    const portrait = info.slot.portraitId ? db.portraitsById.get(info.slot.portraitId) ?? null : null;

    if (portrait) {
      for (const eff of portrait.ability?.effects ?? []) {
        if (!isPortraitEffectConditionMet(info.main, eff.condition)) continue;
        applyFlatOrRatioFromEquipment(
          acc,
          eff.stat,
          eff.unit,
          eff.value,
          `${portrait.japaneseName ?? portrait.name}（ポートレイト）`,
        );
      }
    }

    for (const c of info.slot.crystals) {
      if (c.type === 'shared') {
        const shared = db.sharedCrystalsById.get(c.id);
        if (shared) {
          for (const eff of shared.effects ?? []) {
            if (eff.trigger) continue; // Only always-on effects at battle start
            applyFlatOrRatioFromEquipment(
              acc,
              eff.stat,
              eff.unit,
              eff.value,
              `${shared.japaneseName}（晶花）`,
            );
          }
        }
      }
      for (const bid of c.boosts) {
        const boost = db.boostsById.get(bid);
        if (!boost) continue;
        applyFlatOrRatioFromEquipment(
          acc,
          boost.effect.stat,
          boost.effect.unit,
          boost.effect.value,
          `${boost.japaneseName}（ブースト）`,
        );
      }
    }
  }

  const incomingSpdDebuffs = opponentSummary?.inflictedSpdDebuffsOnOpponent ?? [];
  const spdDebuffRatioPct = incomingSpdDebuffs.reduce((sum, d) => sum + d.effectivePct, 0);
  const spdDebuffFlat = incomingSpdDebuffs.reduce((sum, d) => sum + d.flat, 0);

  const partyTargetingWeightTotal = activeInfos.reduce(
    (sum, item) => sum + item.main.targetingWeight,
    0,
  );

  // Pass 5: Finalize base + ratio + flat stats, debuffed SPD, and initial AV
  for (const info of activeInfos) {
    const acc = accumulators.get(info.slotIndex)!;
    const mainBase = computeMainBaseStats(
      info.main,
      info.slot.ascension,
      info.slot,
      db.growthTables,
    );
    const portrait = info.slot.portraitId ? db.portraitsById.get(info.slot.portraitId) ?? null : null;

    const supportStats =
      info.support && info.slot.support
        ? computeKiokuBaseStats(info.support, info.slot.support, db.growthTables)
        : null;
    const supportBase = {
      hp: supportStats ? Math.floor(supportStats.hp * 0.16) : 0,
      atk: supportStats ? Math.floor(supportStats.atk * 0.16) : 0,
      def: supportStats ? Math.floor(supportStats.def * 0.16) : 0,
    };
    const portraitBase = {
      hp: portrait ? portrait.statsMax.hp : 0,
      atk: portrait ? portrait.statsMax.atk : 0,
      def: portrait ? portrait.statsMax.def : 0,
    };

    const buildBreakdown = (
      key: 'hp' | 'atk' | 'def' | 'spd',
      mBase: number,
      sBase: number,
      pBase: number,
    ): StatBreakdown => {
      const baseTotal = mBase + sBase + pBase;
      const { ratioPct, flatBonus } = acc[key];
      const finalValue = baseTotal * (1 + ratioPct / 100) + flatBonus;
      return {
        mainBase: mBase,
        supportBase16: sBase,
        portraitBase: pBase,
        baseTotal,
        ratioPct,
        flatBonus,
        finalValue,
      };
    };

    const hp = buildBreakdown('hp', mainBase.hp, supportBase.hp, portraitBase.hp);
    const atk = buildBreakdown('atk', mainBase.atk, supportBase.atk, portraitBase.atk);
    const def = buildBreakdown('def', mainBase.def, supportBase.def, portraitBase.def);
    const spdRaw = buildBreakdown('spd', mainBase.spd, 0, 0);
    const spdFinal32 = f32Add(
      f32Mul(spdRaw.baseTotal, f32Add(1, f32Div(spdRaw.ratioPct, 100))),
      spdRaw.flatBonus,
    );
    const spd: StatBreakdown = { ...spdRaw, finalValue: spdFinal32 };

    const critRate = mainBase.critRate + acc.critRate;
    const critDmg = mainBase.critDmg + acc.critDmg;
    const buffAmpMultiplier = 1 + acc.buffAmpPct / 100;
    const buffedSpd = spd.finalValue;
    const finalSpdAfterDebuff =
      spdDebuffRatioPct > 0 || spdDebuffFlat > 0
        ? Math.max(
            1,
            f32Sub(
              f32Mul(buffedSpd, f32Sub(1, f32Div(spdDebuffRatioPct, 100))),
              spdDebuffFlat,
            ),
          )
        : buffedSpd;
    const baseAV = calcBaseAV(finalSpdAfterDebuff);
    const initialAV = Number.isFinite(baseAV)
      ? applyHasteSequential(baseAV, baseAV, acc.hasteEntries, true)
      : Infinity;

    const effectTags: string[] = [];
    if (acc.buffAmpPct > 0) effectTags.push(`バフ効果+${acc.buffAmpPct}%`);
    if (acc.debuffAmpPct > 0) effectTags.push(`デバフ効果+${acc.debuffAmpPct}%`);
    if (acc.hastePct > 0) effectTags.push(`開幕行動順+${acc.hastePct}%`);
    if (summary.barrierBySlotIndex.get(info.slotIndex)) effectTags.push('開幕バリア');

    const warnings: string[] = [];
    if (info.support && info.supportConditionMet === false) {
      warnings.push('サポート条件不一致（アビリティ無効）');
    }
    if (portrait && info.portraitConditionMet === false) {
      warnings.push('ポートレイト条件不一致（アビリティ無効）');
    }

    const maxMp = info.main.skills.specialAttack?.mpCost ?? 0;
    const isBpUnit = maxMp <= 0;
    const rawMp = summary.initialMpRawBySlotIndex.get(info.slotIndex) ?? 0;
    const initialMpRaw = isBpUnit ? 0 : Math.min(maxMp, rawMp);
    const initialMp = isBpUnit ? 0 : Math.floor(initialMpRaw);
    const mpGainDetails = isBpUnit
      ? []
      : summary.mpGainDetailsBySlotIndex.get(info.slotIndex) ?? [];
    const mpRecoveryRatePct = summary.mpRecoveryRatePctBySlotIndex.get(info.slotIndex) ?? 0;

    results[info.slotIndex] = {
      position: info.slot.position,
      kiokuId: info.slot.kiokuId,
      hp,
      atk,
      def,
      spd,
      critRate,
      critDmg,
      baseCritRate: mainBase.critRate,
      baseCritDmg: mainBase.critDmg,
      breakGaugePvp: info.main.breakGaugePvp,
      targetingWeight: info.main.targetingWeight,
      partyTargetingWeightTotal,
      targetingProbabilityPct:
        partyTargetingWeightTotal > 0
          ? (info.main.targetingWeight / partyTargetingWeightTotal) * 100
          : 0,
      buffAmpPct: acc.buffAmpPct,
      buffAmpMultiplier,
      debuffAmpPct: acc.debuffAmpPct,
      buffedSpd,
      spdDebuffRatioPct,
      spdDebuffFlat,
      spdDebuffSources: incomingSpdDebuffs,
      finalSpdAfterDebuff,
      hastePct: acc.hastePct,
      baseAV,
      initialAV,
      initialMagic: summary.magicBySlotIndex.get(info.slotIndex) ?? 0,
      hasInitialBarrier: summary.barrierBySlotIndex.get(info.slotIndex) ?? false,
      maxMp,
      isBpUnit,
      initialMp,
      initialMpRaw,
      mpRecoveryRatePct,
      mpGainDetails,
      supportConditionMet: info.supportConditionMet,
      portraitConditionMet: info.portraitConditionMet,
      effectTags,
      sourceDetails: acc.details,
      warnings,
    };
  }

  return results;
}

export function calculatePartyStats(
  party: PartyPreset,
  db: GameDatabase,
): Array<SlotComputedStats | null> {
  const summary = collectTeamOpeningSummary(party, db, 0);
  return finalizeTeamStats(summary, db, null);
}

export interface MatchupStatsResult {
  ally: Array<SlotComputedStats | null>;
  enemy: Array<SlotComputedStats | null>;
  allyIncomingSpdDebuffs: SpeedDebuffSource[];
  enemyIncomingSpdDebuffs: SpeedDebuffSource[];
}

export interface OpeningSpeedDebuffInfo {
  kiokuId: string;
  japaneseName: string;
  characterJapaneseName: string;
  viaFollowUp: boolean;
  rawPct: number;
  rawFlat: number;
}

/**
 * Dynamically scans db.characters to list Kioku capable of inflicting opening
 * enemy-team speed debuffs (direct BATTLE_START DWN_SPD_*, follow-up direct
 * DWN_SPD_*, or follow-up UNIQUE_DEBUFF enabling a DWN_SPD_* aura).
 */
export function getOpeningSpeedDebuffKiokus(db: GameDatabase): OpeningSpeedDebuffInfo[] {
  const results: OpeningSpeedDebuffInfo[] = [];

  for (const kioku of db.characters) {
    const blocks: Array<{
      effects: DslEffect[];
      conditionalSkills: NonNullable<Kioku['skills']['ability']['logic']>['conditionalSkills'];
    }> = [];

    if (kioku.skills.ability?.logic) {
      blocks.push({
        effects: kioku.skills.ability.logic.effects ?? [],
        conditionalSkills: kioku.skills.ability.logic.conditionalSkills,
      });
    }
    for (const asc of kioku.ascensions ?? []) {
      if (!asc.logic) continue;
      blocks.push({
        effects: asc.logic.effects ?? [],
        conditionalSkills: asc.logic.conditionalSkills,
      });
    }
    if (kioku.skills.uniqueCrystalis?.logic) {
      blocks.push({
        effects: kioku.skills.uniqueCrystalis.logic.effects ?? [],
        conditionalSkills: kioku.skills.uniqueCrystalis.logic.conditionalSkills,
      });
    }

    const followUpUniqueStates = new Set<string>();
    let rawPct = 0;
    let rawFlat = 0;
    let viaFollowUp = false;

    for (const b of blocks) {
      for (const e of b.effects) {
        if (!isBattleStartEffect(e) || e.opcode !== 'ADDITIONAL_SKILL_ACT') continue;
        const skillId = e.params['Skill ID'];
        if (!skillId) continue;
        const matchedSkill = (b.conditionalSkills ?? []).find((cs) => cs.skillId === skillId);
        if (!matchedSkill) continue;

        for (const fe of matchedSkill.effects) {
          if (fe.opcode === 'UNIQUE_DEBUFF' && fe.params.Range === 'All') {
            const uid = fe.params['Unique Skill ID'];
            const stateName = uid ? db.master.uniqueStates?.[uid]?.name : undefined;
            if (stateName) followUpUniqueStates.add(stateName);
          } else if (fe.opcode === 'DWN_SPD_RATIO' && fe.params.Range === 'All') {
            rawPct += parseNumericAmount(fe.params.Amount);
            viaFollowUp = true;
          } else if (fe.opcode === 'DWN_SPD_FIXED' && fe.params.Range === 'All') {
            rawFlat += parseNumericAmount(fe.params.Amount);
            viaFollowUp = true;
          }
        }
      }
    }

    for (const b of blocks) {
      for (const e of b.effects) {
        if (!isBattleStartEffect(e)) continue;
        if (e.opcode !== 'DWN_SPD_RATIO' && e.opcode !== 'DWN_SPD_FIXED') continue;
        if (e.params.Range !== 'All') continue;

        const hasConditions =
          e.effectConditions != null && e.effectConditions.length > 0;
        if (!hasConditions) {
          const amt = parseNumericAmount(e.params.Amount);
          if (e.opcode === 'DWN_SPD_RATIO') rawPct += amt;
          else rawFlat += amt;
        } else if (followUpUniqueStates.size > 0) {
          const ctx: BattleStartContext = {
            hpPct: 100,
            magic: 0,
            hasBarrier: false,
            hasShield: false,
            selfUniqueStates: followUpUniqueStates,
            opponentUniqueStates: new Set(),
            opponentAliveCount: 5,
            opponentTotalDebuffs: 0,
          };
          if (evaluateBattleStartCondition(e.effectConditions, ctx)) {
            const amt = parseNumericAmount(e.params.Amount);
            if (e.opcode === 'DWN_SPD_RATIO') rawPct += amt;
            else rawFlat += amt;
            viaFollowUp = true;
          }
        }
      }
    }

    if (rawPct > 0 || rawFlat > 0) {
      results.push({
        kiokuId: kioku.id,
        japaneseName: kioku.japaneseName,
        characterJapaneseName: kioku.characterJapaneseName ?? kioku.character,
        viaFollowUp,
        rawPct,
        rawFlat,
      });
    }
  }

  results.sort((a, b) => {
    if (a.viaFollowUp !== b.viaFollowUp) return a.viaFollowUp ? 1 : -1;
    if (a.rawPct !== b.rawPct) return b.rawPct - a.rawPct;
    if (a.rawFlat !== b.rawFlat) return b.rawFlat - a.rawFlat;
    return a.kiokuId.localeCompare(b.kiokuId);
  });

  return results;
}

/**
 * Calculates opening battle stats for both sides simultaneously, accounting for:
 * - Opening speed debuffs (e.g. La Danse Macabre DWN_SPD_RATIO 10%)
 * - Opening follow-up attacks via BATTLE_START ADDITIONAL_SKILL_ACT (e.g. Kyubey Bomb -> Kyubey Blast -5% SPD)
 * - Debuff effect amplification (UP_DEBUFF_EFFECT_VALUE from ascensions, matching supports, unique crystalis)
 * - Opponent-debuff-gated opening SPD buffs (e.g. Vinctio☆Magica, Kyubey Bomb unique crystalis)
 * Debuffs are treated as guaranteed hits (resistance ignored) per specification.
 */
export function calculateMatchupStats(
  allyParty: PartyPreset,
  enemyParty: PartyPreset,
  db: GameDatabase,
): MatchupStatsResult {
  const allyCount = allyParty.slots.filter(Boolean).length;
  const enemyCount = enemyParty.slots.filter(Boolean).length;

  const allySummary = collectTeamOpeningSummary(allyParty, db, enemyCount);
  const enemySummary = collectTeamOpeningSummary(enemyParty, db, allyCount);

  return {
    ally: finalizeTeamStats(allySummary, db, enemySummary),
    enemy: finalizeTeamStats(enemySummary, db, allySummary),
    allyIncomingSpdDebuffs: enemySummary.inflictedSpdDebuffsOnOpponent,
    enemyIncomingSpdDebuffs: allySummary.inflictedSpdDebuffsOnOpponent,
  };
}

/**
 * Returns the party-wide UP_SPD_RATIO sum from BATTLE_START effects (Range: All).
 * Useful for verifying/displaying team speed aura (e.g. +89% for A5 Homura+Tsuruno + A5 Mami+Swimsuit Kyoko).
 */
export function getPartyWideSpeedAuraPct(
  party: PartyPreset,
  db: GameDatabase,
): number {
  const computed = calculatePartyStats(party, db);
  const firstSlot = computed.find((s): s is SlotComputedStats => s !== null);
  if (!firstSlot) return 0;

  let total = 0;
  const activeInfos = buildActiveInfos(party, db);
  for (const info of activeInfos) {
    const slotStats = computed[info.slotIndex];
    const amp = slotStats ? slotStats.buffAmpMultiplier : 1;
    const ctx: BattleStartContext = {
      hpPct: 100,
      magic: slotStats ? slotStats.initialMagic : 0,
      hasBarrier: slotStats ? slotStats.hasInitialBarrier : false,
      hasShield: false,
      selfUniqueStates: new Set(),
      opponentUniqueStates: new Set(),
      opponentAliveCount: 0,
      opponentTotalDebuffs: 0,
    };
    const sourced = collectCharacterBattleStartEffects(info);
    for (const s of sourced) {
      if (s.effect.opcode !== 'UP_SPD_RATIO') continue;
      if (s.effect.params.Range !== 'All') continue;
      if (!evaluateBattleStartCondition(s.effect.effectConditions, ctx)) continue;
      const amt = parseNumericAmount(s.effect.params.Amount);
      total += s.allowBuffAmp ? amt * amp : amt;
    }
  }
  return total;
}
