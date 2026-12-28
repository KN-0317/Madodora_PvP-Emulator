import type {
  CrystalBoost,
  DslEffect,
  GameDatabase,
  Kioku,
  PartyPreset,
  PartySlot,
  PortraitEffect,
  SharedCrystalEffect,
} from '../types';
import { computeKiokuBaseStats } from '../kiokuGrowth';
import { computeMainBaseStats } from '../statCalculator';
import { getEffectiveSpecialAttackLevel } from '../specialAttackLevels';
import { isPortraitConditionMet, isSupportConditionMet } from '../validation';
import { isPortraitEffectConditionMet } from '../portraitCategories';
import { calcBaseAV } from '../float32';
import { SeededRng } from './rng';
import type {
  BattleSide,
  BattleState,
  BattleUnit,
  RegisteredPassive,
} from './types';

function makeBattleStartEffect(
  opcode: string,
  params: Record<string, string>,
  effectConditions: string[][] | null = null,
): DslEffect {
  return {
    triggers: ['BATTLE_START'],
    condition: null,
    opcode,
    params,
    effectConditions,
  };
}

function makeAttackEndEffect(
  opcode: string,
  params: Record<string, string>,
  condition: string[][] | null,
): DslEffect {
  return {
    triggers: ['ATTACK_END'],
    condition,
    opcode,
    params,
    effectConditions: null,
  };
}

function convertStatEffectToDsl(
  stat: string,
  value: number,
  unit: string,
  element?: string,
  trigger?: string,
  extra?: { target?: string; turns?: number; scaling?: { mode: string; step: number; max: number } },
): DslEffect[] {
  const pct = unit === 'percent';
  const amt = `${Math.abs(value)}${pct ? '%' : ''}`;
  const isNeg = value < 0;
  const range = extra?.target === 'all_allies' ? 'All' : 'Self';

  // Crystal enemy-count scaling (不屈・堅 / 攻勢・堅 / 不屈・耐 / 攻勢・耐)
  if (extra?.scaling) {
    const out: DslEffect[] = [];
    const { mode, step } = extra.scaling;
    for (let n = 1; n <= 5; n++) {
      const scaled = Math.abs(step * (mode === 'many_enemies' ? n : 6 - n));
      const cond = [[`OpponentTeam.AliveUnitCount == ${n}`]];
      if (stat === 'dmg_taken') {
        out.push(makeBattleStartEffect('DWN_RCV_DMG_RATIO', { Range: range, Amount: `${scaled}%` }, cond));
      } else if (stat === 'ailment_res') {
        out.push(makeBattleStartEffect('UP_ABNORMAL_RESIST_RATIO', { Range: range, Amount: `${scaled}%` }, cond));
      }
    }
    return out;
  }

  // Break-triggered crystals (天恵・勇 / 天恵・迅)
  if (trigger === 'on_enemy_break') {
    const cond = [['OpponentTeam.BreakUnitCount >= 1']];
    const turnStr = extra?.turns ? String(extra.turns) : undefined;
    const base: Record<string, string> = { Range: 'Self', Amount: amt };
    if (turnStr) base.Turn = turnStr;
    switch (stat) {
      case 'haste':
        return [makeAttackEndEffect('HASTE', { Range: 'Self', Amount: amt }, cond)];
      case 'atk':
        return [makeAttackEndEffect('UP_ATK_RATIO', base, cond)];
      case 'spd':
        return [makeAttackEndEffect('UP_SPD_RATIO', base, cond)];
      case 'break_bonus':
        return [makeAttackEndEffect('UP_BREAK_DAMAGE_RECEIVE_RATIO', base, cond)];
      default:
        return [];
    }
  }

  const base: Record<string, string> = { Range: range, Amount: amt };
  if (extra?.turns) base.Turn = String(extra.turns);

  switch (stat) {
    case 'max_hp':
      return [makeBattleStartEffect(pct ? 'UP_HP_RATIO' : 'UP_HP_FIXED', base)];
    case 'atk':
      return [makeBattleStartEffect(pct ? 'UP_ATK_RATIO' : 'UP_ATK_FIXED', base)];
    case 'def':
      return [makeBattleStartEffect(pct ? 'UP_DEF_RATIO' : 'UP_DEF_FIXED', base)];
    case 'spd':
      return [makeBattleStartEffect(pct ? 'UP_SPD_RATIO' : 'UP_SPD_FIXED', base)];
    case 'crit_rate':
      return [makeBattleStartEffect('UP_CTR_FIXED', base)];
    case 'crit_dmg':
      return [makeBattleStartEffect('UP_CTD_FIXED', base)];
    case 'mp_recovery_rate':
      return [makeBattleStartEffect('UP_EP_RECOVER_RATE_RATIO', base)];
    case 'hp_recovery_amount':
      return [makeBattleStartEffect('UP_HEAL_RATE_RATIO', base)];
    case 'dmg_dealt':
      return [makeBattleStartEffect('UP_GIV_DMG_RATIO', base)];
    case 'dmg_taken':
      return [makeBattleStartEffect(isNeg ? 'DWN_RCV_DMG_RATIO' : 'UP_RCV_DMG_RATIO', base)];
    case 'battle_skill_dmg_dealt':
      return [
        makeBattleStartEffect('UP_GIV_DMG_RATIO', base, [
          ['ActorSkillType == Battle Skill', 'Self.IsActor'],
        ]),
      ];
    case 'special_attack_dmg_dealt':
      return [
        makeBattleStartEffect('UP_GIV_DMG_RATIO', base, [
          ['ActorSkillType == Special Attack', 'Self.IsActor'],
        ]),
      ];
    case 'followup_counter_dmg_dealt':
      return [
        makeBattleStartEffect('UP_GIV_DMG_RATIO', base, [
          ['ActorSkillType == Follow-up', 'Self.IsActor'],
        ]),
      ];
    case 'element_dmg_dealt':
      if (element) {
        return [
          makeBattleStartEffect('UP_ELEMENT_DMG_RATE_RATIO', {
            Range: range,
            Element: element,
            Amount: amt,
          }),
        ];
      }
      return [];
    case 'weakness_dmg_dealt':
      return [makeBattleStartEffect('UP_WEAK_ELEMENT_DMG_RATIO', base)];
    case 'ongoing_dmg_dealt':
      return [makeBattleStartEffect('UP_GIV_SLIP_DMG_RATIO', base)];
    case 'break_effect':
      return [makeBattleStartEffect('UP_BREAK_EFFECT', base)];
    case 'ailment_hit_rate':
      return [makeBattleStartEffect('UP_ABNORMAL_HIT_RATE_RATIO', base)];
    case 'debuff_hit_rate':
      return [makeBattleStartEffect('UP_DEBUFF_HIT_RATE_RATIO', base)];
    case 'ailment_res':
      return [makeBattleStartEffect('UP_ABNORMAL_RESIST_RATIO', base)];
    case 'debuff_res':
      return [makeBattleStartEffect('UP_DEBUFF_RESIST_RATIO', base)];
    default:
      return [];
  }
}

function registerConditionalSkills(unit: BattleUnit, kioku: Kioku): void {
  const blocks = [
    kioku.skills.ability?.logic,
    kioku.skills.battleSkill?.logic,
    kioku.skills.specialAttack?.logic,
    ...kioku.ascensions.map((a) => a.logic),
  ];
  for (const logic of blocks) {
    if (!logic?.conditionalSkills) continue;
    for (const cs of logic.conditionalSkills) {
      if (cs.skillId) {
        unit.conditionalSkillsById.set(cs.skillId, cs.effects ?? []);
        const lowerLabel = cs.label?.toLowerCase() ?? '';
        unit.conditionalSkillTypesById.set(
          cs.skillId,
          lowerLabel.includes('ether blow') ? 'Ether Blow' : 'Follow-up',
        );
      }
      if (cs.label) {
        unit.conditionalSkillsByName.set(cs.label.trim().toLowerCase(), cs.effects ?? []);
      }
    }
  }

  // Handle normalized data quirk (e.g., Akuma Homura 11380101 A4 800103):
  // untrigged follow-up effects placed directly in the block's `effects` array.
  const passiveBlocks = [
    kioku.skills.ability?.logic,
    ...kioku.ascensions.map((a) => a.logic),
  ];
  for (const logic of passiveBlocks) {
    if (!logic?.effects) continue;
    const untriggedEffects = logic.effects.filter((eff) => !eff.triggers || eff.triggers.length === 0);
    if (untriggedEffects.length === 0) continue;
    for (const eff of logic.effects) {
      if (eff.opcode !== 'ADDITIONAL_SKILL_ACT') continue;
      const skillId = eff.params?.['Skill ID'];
      if (!skillId || unit.conditionalSkillsById.has(skillId)) continue;
      unit.conditionalSkillsById.set(skillId, untriggedEffects);
      unit.conditionalSkillTypesById.set(
        skillId,
        kioku.id === '11380101' ? 'Ether Blow' : 'Follow-up',
      );
    }
  }
}

/**
 * Normalizes known conditional skill names from SWITCH_SKILL `Switches To` param
 * to the conditional skill ID stored in `characters.json`.
 */
export function resolveSwitchSkillEffects(
  unit: BattleUnit,
  switchToName: string,
): DslEffect[] | null {
  const lower = switchToName.trim().toLowerCase();
  const byName = unit.conditionalSkillsByName.get(lower);
  if (byName) return byName;

  // Known mappings from the 40 priority Kioku
  const nameToId: Record<string, string> = {
    'radiant arrow': '7001',
    'doll assault': '7005',
    'rose smite': '7008',
    "steam 'n crush": '7014',
  };
  const id = nameToId[lower];
  if (id) {
    return unit.conditionalSkillsById.get(id) ?? null;
  }
  return null;
}

function buildUnitPassives(
  db: GameDatabase,
  unit: BattleUnit,
  slot: PartySlot,
): RegisteredPassive[] {
  const passives: RegisteredPassive[] = [];
  const main = unit.kioku;

  // 1. Main base ability (allowBuffAmp = true, allowDebuffAmp = true)
  if (main.skills.ability?.logic?.effects) {
    for (const eff of main.skills.ability.logic.effects) {
      passives.push({
        sourceLabel: `${main.japaneseName}（アビリティ）`,
        sourceKind: 'ability',
        effect: eff,
        allowBuffAmp: true,
        allowDebuffAmp: true,
      });
    }
  }

  // 2. Ascensions A1..A5 (allowBuffAmp = true, allowDebuffAmp = true)
  for (const asc of main.ascensions) {
    if (asc.level > slot.ascension || !asc.logic?.effects) continue;
    for (const eff of asc.logic.effects) {
      passives.push({
        sourceLabel: `${main.japaneseName}（A${asc.level}）`,
        sourceKind: 'ascension',
        effect: eff,
        allowBuffAmp: true,
        allowDebuffAmp: true,
      });
    }
  }

  // 3. Portrait (allowBuffAmp = false)
  if (unit.portrait && isPortraitConditionMet(main, unit.portrait)) {
    for (const pe of unit.portrait.ability.effects as PortraitEffect[]) {
      if (!isPortraitEffectConditionMet(main, pe.condition)) continue;
      const dslList = convertStatEffectToDsl(pe.stat, pe.value, pe.unit, pe.element, pe.trigger);
      for (const eff of dslList) {
        passives.push({
          sourceLabel: unit.portrait.japaneseName ?? unit.portrait.name,
          sourceKind: 'portrait',
          effect: eff,
          allowBuffAmp: false,
          allowDebuffAmp: false,
        });
      }
    }
  }

  // 4. Support ability (only if condition matches; allowBuffAmp = false)
  if (unit.support && isSupportConditionMet(main, unit.support) && unit.support.skills.supportAbility?.logic?.effects) {
    for (const eff of unit.support.skills.supportAbility.logic.effects) {
      passives.push({
        sourceLabel: `${unit.support.japaneseName}（サポ）`,
        sourceKind: 'support',
        effect: eff,
        allowBuffAmp: false,
        allowDebuffAmp: false,
      });
    }
  }

  // 5. Crystals in slot order [0..2] (unique or shared + boosts; allowBuffAmp = false)
  for (const crystal of slot.crystals ?? []) {
    if (crystal.type === 'unique') {
      const isOwn = crystal.id === `unique:${main.id}` || crystal.id === main.id;
      if (isOwn && main.skills.uniqueCrystalis?.logic?.effects) {
        for (const eff of main.skills.uniqueCrystalis.logic.effects) {
          passives.push({
            sourceLabel: `EX ${main.skills.uniqueCrystalis.japaneseName ?? main.skills.uniqueCrystalis.name ?? ''}`,
            sourceKind: 'uniqueCrystal',
            effect: eff,
            allowBuffAmp: false,
            allowDebuffAmp: false,
          });
        }
      }
    } else {
      const shared = db.sharedCrystalsById.get(crystal.id);
      if (shared) {
        for (const se of shared.effects as Array<SharedCrystalEffect & { target?: string; turns?: number; scaling?: { mode: string; step: number; max: number } }>) {
          const dslList = convertStatEffectToDsl(
            se.stat,
            se.value,
            se.unit,
            se.element,
            se.trigger,
            { target: se.target, turns: se.turns, scaling: se.scaling },
          );
          for (const eff of dslList) {
            passives.push({
              sourceLabel: shared.japaneseName,
              sourceKind: 'sharedCrystal',
              effect: eff,
              allowBuffAmp: false,
              allowDebuffAmp: false,
            });
          }
        }
      }
    }

    for (const boostId of crystal.boosts ?? []) {
      const boost: CrystalBoost | undefined = db.boostsById.get(boostId);
      if (!boost) continue;
      const dslList = convertStatEffectToDsl(
        boost.effect.stat,
        boost.effect.value,
        boost.effect.unit,
      );
      for (const eff of dslList) {
        passives.push({
          sourceLabel: boost.japaneseName,
          sourceKind: 'boost',
          effect: eff,
          allowBuffAmp: false,
          allowDebuffAmp: false,
        });
      }
    }
  }

  return passives;
}

function createBattleUnit(
  db: GameDatabase,
  side: BattleSide,
  slot: PartySlot,
): BattleUnit | null {
  const main = db.charactersById.get(slot.kiokuId);
  if (!main) return null;

  const support = slot.support ? db.charactersById.get(slot.support.kiokuId) ?? null : null;
  const portrait = slot.portraitId ? db.portraitsById.get(slot.portraitId) ?? null : null;

  const mainBase = computeMainBaseStats(main, slot.ascension, slot, db.growthTables);
  const supStats =
    support && slot.support
      ? computeKiokuBaseStats(support, slot.support, db.growthTables)
      : null;
  const supHp = supStats ? Math.floor(supStats.hp * 0.16) : 0;
  const supAtk = supStats ? Math.floor(supStats.atk * 0.16) : 0;
  const supDef = supStats ? Math.floor(supStats.def * 0.16) : 0;
  const potHp = portrait ? portrait.statsMax.hp : 0;
  const potAtk = portrait ? portrait.statsMax.atk : 0;
  const potDef = portrait ? portrait.statsMax.def : 0;

  const baseHp = mainBase.hp + supHp + potHp;
  const baseAtk = mainBase.atk + supAtk + potAtk;
  const baseDef = mainBase.def + supDef + potDef;
  const baseSpd = mainBase.spd;
  const baseCritRate = mainBase.critRate;
  const baseCritDmg = mainBase.critDmg;

  const special = main.skills.specialAttack;
  const maxMp = special?.mpCost ?? 100;
  const isBpUnit = special?.description?.includes('BP') ?? false;

  const unit: BattleUnit = {
    uid: `${side}-${slot.position}`,
    side,
    position: slot.position,
    sideSlotOrder: side === 'ally' ? slot.position - 1 : 5 - slot.position,
    kioku: main,
    ascension: slot.ascension,
    specialAttackLevel: getEffectiveSpecialAttackLevel(slot.specialAttackLevel, main.id, side),
    support,
    portrait,
    crystals: slot.crystals ?? [],

    baseHp,
    baseAtk,
    baseDef,
    baseSpd,
    baseCritRate,
    baseCritDmg,
    targetingWeight: main.targetingWeight ?? 10,
    maxBreakGauge: main.breakGaugePvp ?? 165,
    maxMp,
    isBpUnit,

    alive: true,
    hp: baseHp,
    mp: 0,
    breakGauge: main.breakGaugePvp ?? 165,
    isBroken: false,
    breakBonusPct: 100,
    barrier: 0,
    barrierTurns: 0,
    barrierSourceUid: null,
    barrierJustAppliedOnOwnTurn: false,

    magic: 0,
    magicMax: 0,
    countPoint: 0,
    countMax: 0,

    av: calcBaseAV(baseSpd),
    lastHasteSeq: 0,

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

  registerConditionalSkills(unit, main);
  unit.passives = buildUnitPassives(db, unit, slot);
  return unit;
}

export function createInitialBattleState(
  db: GameDatabase,
  allyPreset: PartyPreset,
  enemyPreset: PartyPreset,
  options: {
    seed?: number;
    isPvp?: boolean;
    maxPhases?: number;
    maxTurns?: number;
    recordLog?: boolean;
  } = {},
): BattleState {
  const uniqueStateNamesById = new Map<string, string>();
  for (const [id, info] of Object.entries(db.master.uniqueStates ?? {})) {
    uniqueStateNamesById.set(id, info.name);
  }
  const fieldNamesById = new Map<string, string>();
  for (const [id, info] of Object.entries(db.master.fields ?? {})) {
    fieldNamesById.set(id, info.name);
  }

  const units: BattleUnit[] = [];

  // Ally slots in left→right order (#1 → #5)
  for (const slot of allyPreset.slots) {
    if (!slot) continue;
    const u = createBattleUnit(db, 'ally', slot);
    if (u) units.push(u);
  }

  // Enemy slots in right→left order (#5 → #1)
  const enemySlots = enemyPreset.slots
    .filter((s): s is PartySlot => s != null)
    .slice()
    .sort((a, b) => b.position - a.position);
  for (const slot of enemySlots) {
    const u = createBattleUnit(db, 'enemy', slot);
    if (u) units.push(u);
  }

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
    rng: new SeededRng(options.seed ?? 1),
    isPvp: options.isPvp ?? true,
    maxPhases: options.maxPhases ?? 15,
    maxTurns: options.maxTurns ?? 400,
    recordLog: options.recordLog ?? false,
    log: [],
    uniqueStateNamesById,
    fieldNamesById,
    winner: null,
    endReason: null,
  };
}
