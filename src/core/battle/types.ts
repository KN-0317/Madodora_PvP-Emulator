import type {
  AscensionLevel,
  DslEffect,
  ElementType,
  EquippedCrystal,
  Kioku,
  Portrait,
  RoleType,
} from '../types';
import type { SeededRng } from './rng';

export type BattleSide = 'ally' | 'enemy';

export type ActionSkillType =
  | 'Basic Attack'
  | 'Battle Skill'
  | 'Special Attack'
  | 'Follow-up'
  | 'Ether Blow';

export type ModifierCategory = 'buff' | 'debuff' | 'ailment' | 'passive';

export interface BattleModifier {
  id: string;
  sourceUnitUid: string;
  sourceLabel: string;
  opcode: string;
  category: ModifierCategory;
  amount: number;
  stacks: number;
  maxStacks: number;
  /** null means permanent/passive (never decremented). */
  remainingTurns: number | null;
  /** Hit-count limit (e.g. SHIELD). null means not hit-limited. */
  remainingHits: number | null;
  /** Number of debuffs removed on activation (e.g. CUTOUT). */
  debuffsRemoved?: number;
  element?: ElementType | null;
  uniqueStateName?: string | null;
  uniqueSkillId?: string | null;
  roleFilter?: RoleType | null;
  attackTypeFilter?: ActionSkillType | null;
  driveLevelReq?: number | null;
  /** Snapshotted caster base ATK for ADDITIONAL_DAMAGE / CURSE_ATK / BURN_ATK. */
  casterBaseAtk?: number;
  effectConditions?: string[][] | null;
  /** Prevents decrementing a 1-turn self-applied buff at the end of the turn that applied it. */
  justAppliedOnOwnTurn?: boolean;
  /** For debuffs/buffs that use a custom key to overwrite vs stack. */
  dedupeKey?: string;
}

export type PassiveSourceKind =
  | 'ability'
  | 'ascension'
  | 'portrait'
  | 'support'
  | 'uniqueCrystal'
  | 'sharedCrystal'
  | 'boost';

export interface RegisteredPassive {
  sourceLabel: string;
  sourceKind: PassiveSourceKind;
  effect: DslEffect;
  /** UP_BUFF_EFFECT_VALUE only amplifies caster's own ability & ascension stat buffs. */
  allowBuffAmp: boolean;
  allowDebuffAmp: boolean;
}

export interface BattleUnit {
  uid: string;
  side: BattleSide;
  position: 1 | 2 | 3 | 4 | 5;
  /** Ally: position - 1 (left→right 1..5). Enemy: 5 - position (right→left 5..1). */
  sideSlotOrder: number;
  kioku: Kioku;
  ascension: AscensionLevel;
  specialAttackLevel: number;
  support: Kioku | null;
  portrait: Portrait | null;
  crystals: EquippedCrystal[];

  // Base stats (main + floor(support*0.16) + portraitMax)
  baseHp: number;
  baseAtk: number;
  baseDef: number;
  baseSpd: number;
  baseCritRate: number;
  baseCritDmg: number;
  targetingWeight: number;
  maxBreakGauge: number;
  maxMp: number;
  isBpUnit: boolean;

  // Dynamic combat state
  alive: boolean;
  hp: number;
  mp: number;
  breakGauge: number;
  isBroken: boolean;
  /** 100 when broken (default cap 200 in PvP, can be raised by Over Break Drive). */
  breakBonusPct: number;
  barrier: number;
  barrierTurns: number;
  barrierSourceUid: string | null;
  barrierJustAppliedOnOwnTurn: boolean;

  magic: number;
  magicMax: number;
  countPoint: number;
  countMax: number;

  /** 32-bit float action value. */
  av: number;
  /** Monotonic sequence counter of the last HASTE applied since last normal turn reset. */
  lastHasteSeq: number;

  modifiers: BattleModifier[];
  passives: RegisteredPassive[];
  conditionalSkillsById: Map<string, DslEffect[]>;
  conditionalSkillsByName: Map<string, DslEffect[]>;
  conditionalSkillTypesById: Map<string, ActionSkillType>;
  stepUpLevel: number;

  // Action-scoped flags (cleared before each action resolution)
  actionDamageTaken: number;
  actionAttacked: boolean;
  actionBarrierAttacked: boolean;
  actionBarrierDestroyed: boolean;
  actionRecovered: boolean;
  actionConsumedHp: boolean;
  actionRemovableBuffsReceived: number;
  actionCritHit: boolean;
  actionBroke: boolean;
  actionBreakBonusApplied: boolean;
  actionBreakBonusMaxed: boolean;
  actionKilled: boolean;
  actionOngoingDamaged: boolean;
  actionHitWithCurse: boolean;
  actionHitWithWeakness: boolean;
  actionHitWithCount: boolean;
}

export interface BattleZone {
  name: string;
  ownerSide: BattleSide;
  ownerUid: string;
  stacks: number;
  maxStacks: number;
  remainingTurns: number;
  justAppliedOnOwnTurn?: boolean;
}

export interface ElementDriveState {
  element: ElementType;
  role: RoleType | null;
  ownerSide: BattleSide;
  ownerUid: string;
  level: number;
  maxLevel: number;
  levelsPerMatchingUlt: number;
  remainingTurns: number;
  justAppliedOnOwnTurn?: boolean;
}

export type BattleEventType =
  | 'battle_start'
  | 'turn_start'
  | 'action'
  | 'ultimate'
  | 'follow_up'
  | 'extra_turn'
  | 'damage'
  | 'additional_damage'
  | 'dot'
  | 'heal'
  | 'barrier'
  | 'break'
  | 'break_recover'
  | 'haste'
  | 'slow'
  | 'mp'
  | 'sp'
  | 'ko'
  | 'status_apply'
  | 'status_resist'
  | 'status_remove'
  | 'stun_skip'
  | 'battle_end';

export interface BattleEvent {
  phase: number;
  totalAV: number;
  type: BattleEventType;
  actorUid?: string;
  targetUid?: string;
  skillType?: ActionSkillType;
  value?: number;
  barrierAbsorbed?: number;
  isCrit?: boolean;
  /** Total damage (before barrier absorption) if this hit had NOT been a critical hit (crit-capable hits only). */
  nonCritDamage?: number;
  /** Total damage (before barrier absorption) if this hit HAD been a critical hit (crit-capable hits only). */
  critDamage?: number;
  label?: string;
  detail?: string;
}

export interface BattleOptions {
  seed?: number;
  isPvp?: boolean;
  maxPhases?: number;
  maxTurns?: number;
  recordLog?: boolean;
  recordSteps?: boolean;
}

export interface BattleState {
  units: BattleUnit[];
  sp: Record<BattleSide, number>;
  totalAV: number;
  phase: number;
  turnsExecuted: number;
  hasteSeqCounter: number;
  modifierSeqCounter: number;
  zones: BattleZone[];
  elementDrives: Map<string, ElementDriveState>;
  rng: SeededRng;
  isPvp: boolean;
  maxPhases: number;
  maxTurns: number;
  recordLog: boolean;
  log: BattleEvent[];
  uniqueStateNamesById: Map<string, string>;
  fieldNamesById: Map<string, string>;
  winner: BattleSide | null;
  endReason: 'elimination' | 'timeout' | 'turn_limit' | null;
}

export interface BattleUnitSummary {
  uid: string;
  side: BattleSide;
  position: 1 | 2 | 3 | 4 | 5;
  kiokuId: string;
  japaneseName: string;
  alive: boolean;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  barrier: number;
  isBroken: boolean;
}

export interface BattleModifierSnapshot {
  opcode: string;
  category: ModifierCategory;
  sourceUnitUid: string;
  sourceLabel: string;
  sourceShortName: string;
  amount: number;
  stacks: number;
  remainingTurns: number | null;
  remainingHits: number | null;
  uniqueStateName?: string | null;
  element?: ElementType | null;
}

export interface BattleUnitSnapshot {
  uid: string;
  side: BattleSide;
  position: 1 | 2 | 3 | 4 | 5;
  sideSlotOrder: number;
  kiokuId: string;
  japaneseName: string;
  characterJapaneseName: string;
  role: RoleType;
  element: ElementType;
  specialAttackLevel: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  isBpUnit: boolean;
  breakGauge: number;
  maxBreakGauge: number;
  isBroken: boolean;
  breakBonusPct: number;
  barrier: number;
  barrierTurns: number;
  spd: number;
  av: number;
  lastHasteSeq: number;
  magic: number;
  magicMax: number;
  countPoint: number;
  countMax: number;
  activeModifiers: BattleModifierSnapshot[];
}

export type BattleStepKind =
  | 'initial'
  | 'battle_start'
  | 'follow_up'
  | 'dot'
  | 'stun_skip'
  | 'ultimate'
  | 'action'
  | 'extra_turn'
  | 'timeout';

export interface BattleStepSnapshot {
  stepIndex: number;
  kind: BattleStepKind;
  phase: number;
  totalAV: number;
  deltaAV: number;
  sp: Record<BattleSide, number>;
  actorUid: string | null;
  actorSide: BattleSide | null;
  actorName: string | null;
  actionSummary: string;
  events: BattleEvent[];
  units: BattleUnitSnapshot[];
  timelineUids: string[];
  pendingExtraTurnUids: string[];
}

export interface BattleResult {
  seed: number;
  winner: BattleSide;
  endReason: 'elimination' | 'timeout' | 'turn_limit';
  phase: number;
  totalAV: number;
  turnsExecuted: number;
  firstActorUid: string | null;
  firstActorSide: BattleSide | null;
  allySurvivors: number;
  enemySurvivors: number;
  units: BattleUnitSummary[];
  log: BattleEvent[];
  steps?: BattleStepSnapshot[];
}

export interface MonteCarloOptions {
  runs: number;
  baseSeed?: number;
  isPvp?: boolean;
  maxPhases?: number;
  maxTurns?: number;
}

export interface MonteCarloSummary {
  runs: number;
  allyWins: number;
  enemyWins: number;
  allyWinRate: number;
  timeouts: number;
  avgPhase: number;
  avgTotalAV: number;
  avgTurns: number;
  allyFirstRate: number;
  avgAllySurvivors: number;
  avgEnemySurvivors: number;
  firstActorCounts: Record<string, number>;
}
