export type ElementType = 'Flame' | 'Aqua' | 'Forest' | 'Light' | 'Dark' | 'Void';
export type RoleType = 'Attacker' | 'Breaker' | 'Buffer' | 'Debuffer' | 'Defender' | 'Healer';
export type AscensionLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type CrystalRarity = 'EX' | 'S' | 'A' | 'B';

export interface StatBlock {
  hp: number | null;
  atk: number | null;
  def: number | null;
  critRate: number | null;
  critDmg: number | null;
  spd: number | null;
}

export interface FullStatBlock {
  hp: number;
  atk: number;
  def: number;
  critRate: number;
  critDmg: number;
  spd: number;
}

export interface DslEffect {
  triggers: string[] | null;
  condition: string[][] | null;
  opcode: string;
  params: Record<string, string>;
  effectConditions: string[][] | null;
}

export interface ConditionalSkillBlock {
  skillId: string;
  label?: string;
  effects: DslEffect[];
}

export interface SkillLogic {
  effects: DslEffect[];
  conditionalSkills?: ConditionalSkillBlock[];
}

export interface SkillBlock {
  type: string;
  subtype: string | null;
  name: string | null;
  japaneseName: string | null;
  description: string;
  breakGaugeDepletion: {
    raw: string;
    mode: string;
    values: number[];
  } | null;
  mpGain: number | null;
  mpCost: number | null;
  supportCondition?: string | null;
  effectTags: string[];
  logic: SkillLogic | null;
}

export interface AscensionBlock {
  level: number;
  description: string;
  isSpecialCapIncrease: boolean;
  effectTags: string[];
  logic: SkillLogic | null;
}

export interface Kioku {
  key: string;
  id: string;
  characterId: string;
  rarity: number;
  name: string;
  japaneseName: string;
  character: string;
  characterJapaneseName?: string;
  characterReading?: string;
  element: ElementType;
  role: RoleType;
  releaseDate?: string;
  howToObtain?: string;
  breakGaugePvp: number;
  targetingWeight: number;
  image: {
    filename: string;
    localPath: string;
    webpFilename?: string;
    webpPath?: string;
  };
  stats: {
    base: StatBlock;
    level: StatBlock;
    ascension: StatBlock;
    heartphial: StatBlock;
    magicLevel: StatBlock;
    total: FullStatBlock;
  };
  skills: {
    specialAttack: SkillBlock | null;
    battleSkill: SkillBlock;
    basicAttack: SkillBlock;
    ability: SkillBlock;
    supportAbility: SkillBlock | null;
    uniqueCrystalis: SkillBlock | null;
  };
  ascensions: AscensionBlock[];
}

export interface PortraitCondition {
  type: 'role' | 'character' | string;
  value: string;
}

export interface PortraitEffect {
  stat: string;
  value: number;
  unit: string;
  condition: PortraitCondition | null;
  element?: string;
  trigger?: string;
}

export interface Portrait {
  index: number;
  id: string;
  name: string;
  japaneseName?: string;
  rarity: number;
  releaseDate?: string;
  stats: {
    hp: { min: number; max: number };
    atk: { min: number; max: number };
    def: { min: number; max: number };
  };
  statsMax: {
    hp: number;
    atk: number;
    def: number;
  };
  ability: {
    raw: string;
    text: string;
    japaneseText?: string;
    effects: PortraitEffect[];
  };
  image: {
    filename: string;
    localPath: string;
    webpFilename?: string;
    webpPath?: string;
  };
}

export interface SharedCrystalEffect {
  stat: string;
  value: number;
  unit: string;
  element?: string;
  trigger?: string;
}

export interface SharedCrystal {
  id: string;
  familyId: string;
  familyName: string;
  name: string;
  japaneseName: string;
  rarity: 'S' | 'A' | 'B';
  description: string;
  effectTags: string[];
  effects: SharedCrystalEffect[];
  iconUrl?: string;
}

export interface CrystalBoost {
  id: string;
  stat: string;
  rank: number;
  name: string;
  japaneseName: string;
  description: string;
  effectTags: string[];
  effect: {
    stat: string;
    value: number;
    unit: string;
  };
}

export interface CrystalsData {
  rules: {
    maxEquipSlots: number;
    mainKiokuOnly: boolean;
    affectedByBuffAmplifiers: boolean;
    affectedByDebuffAmplifiers: boolean;
    affectedByBuffTurnExtension: boolean;
    affectedByDebuffTurnExtension: boolean;
    rarities: Record<CrystalRarity, { boostSlots: number }>;
  };
  sharedAbilities: SharedCrystal[];
  boosts: CrystalBoost[];
}

export interface MasterUniqueState {
  id: string;
  name: string;
  conditionAlias: string | null;
  kind: string;
}

export interface MasterField {
  id: string;
  name: string;
  element?: ElementType;
  sourceKiokus?: string[];
}

export interface MasterData {
  elements: Array<{ id: ElementType; japaneseName: string; kiokuCount: number }>;
  roles: Array<{ id: RoleType; kiokuCount: number; targetingWeights: Record<string, number> }>;
  supportConditions: Array<{ value: string; type: 'element' | 'role' }>;
  triggers: string[];
  statToOpcodeMap: Record<string, { opcodes: string[]; units: string[] }>;
  fields?: Record<string, MasterField>;
  uniqueStates?: Record<string, MasterUniqueState>;
}

export interface GameDatabase {
  characters: Kioku[];
  charactersById: Map<string, Kioku>;
  portraits: Portrait[];
  portraitsById: Map<string, Portrait>;
  crystals: CrystalsData;
  sharedCrystalsById: Map<string, SharedCrystal>;
  sharedCrystalsByFamily: Map<string, SharedCrystal[]>;
  boostsById: Map<string, CrystalBoost>;
  boostsByStat: Map<string, CrystalBoost[]>;
  master: MasterData;
}

// --- Party Builder JSON Schema (PARTY_BUILDER_SPEC.md Q3-3 / Q6-4) ---

export interface EquippedCrystal {
  type: 'unique' | 'shared';
  id: string;
  boosts: string[];
}

export interface PartySlotSupport {
  kiokuId: string;
  ascension: 5;
}

export interface PartySlot {
  position: 1 | 2 | 3 | 4 | 5;
  kiokuId: string;
  ascension: AscensionLevel;
  /** Optional Special Attack level override (1–10). Undefined means MAX (10). */
  specialAttackLevel?: number;
  support: PartySlotSupport | null;
  portraitId: string | null;
  crystals: EquippedCrystal[];
}

/** Internal UI state: fixed length 5 tuple-like array where empty slots are null. */
export interface PartyPreset {
  schemaVersion: 1;
  name: string;
  updatedAt: string;
  slots: Array<PartySlot | null>;
}

/** Serialized single-party JSON following Q3-3 (empty slots omitted; position preserved). */
export interface SerializedPartyPreset {
  schemaVersion: 1;
  name: string;
  updatedAt: string;
  slots: PartySlot[];
}

export interface MatchupExport {
  schemaVersion: 1;
  kind: 'matchup';
  name: string;
  updatedAt: string;
  ally: SerializedPartyPreset;
  enemy: SerializedPartyPreset;
}

export interface AllPresetsBundle {
  schemaVersion: 1;
  kind: 'all_presets';
  name: string;
  updatedAt: string;
  activeAllyIndex: number;
  activeEnemyIndex: number;
  allies: SerializedPartyPreset[];
  enemies: SerializedPartyPreset[];
}

export interface PresetsWorkspaceState {
  activeAllyIndex: number;
  activeEnemyIndex: number;
  allies: PartyPreset[];
  enemies: PartyPreset[];
}

export interface StatBreakdown {
  mainBase: number;
  supportBase16: number;
  portraitBase: number;
  baseTotal: number;
  ratioPct: number;
  flatBonus: number;
  finalValue: number;
}

export interface StatSourceDetail {
  sourceLabel: string;
  stat: 'hp' | 'atk' | 'def' | 'spd' | 'critRate' | 'critDmg' | 'haste' | 'buffAmp';
  kind: 'ratio' | 'flat' | 'amp';
  rawValue: number;
  effectiveValue: number;
  amplified: boolean;
}

export interface SpeedDebuffSource {
  sourceLabel: string;
  rawPct: number;
  effectivePct: number;
  debuffAmpPct: number;
  flat: number;
}

export interface MpGainDetail {
  sourceLabel: string;
  rawAmount: number;
  ratePctAtGain: number;
  effectiveAmount: number;
  activeRateSources: string[];
}

export interface SlotComputedStats {
  position: 1 | 2 | 3 | 4 | 5;
  kiokuId: string;
  hp: StatBreakdown;
  atk: StatBreakdown;
  def: StatBreakdown;
  spd: StatBreakdown;
  critRate: number;
  critDmg: number;
  breakGaugePvp: number;
  targetingWeight: number;
  partyTargetingWeightTotal: number;
  targetingProbabilityPct: number;
  buffAmpPct: number;
  buffAmpMultiplier: number;
  debuffAmpPct: number;
  buffedSpd: number;
  spdDebuffRatioPct: number;
  spdDebuffFlat: number;
  spdDebuffSources: SpeedDebuffSource[];
  finalSpdAfterDebuff: number;
  hastePct: number;
  baseAV: number;
  initialAV: number;
  initialMagic: number;
  hasInitialBarrier: boolean;
  maxMp: number;
  isBpUnit: boolean;
  initialMp: number;
  initialMpRaw: number;
  mpRecoveryRatePct: number;
  mpGainDetails: MpGainDetail[];
  supportConditionMet: boolean | null;
  portraitConditionMet: boolean | null;
  effectTags: string[];
  sourceDetails: StatSourceDetail[];
  warnings: string[];
}

export interface PartyValidationIssue {
  position: number | null;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface PartyValidationResult {
  valid: boolean;
  issues: PartyValidationIssue[];
}

export interface SavedPartyFileSummary {
  filename: string;
  kind: 'party' | 'matchup' | 'all_presets' | 'unknown';
  name: string;
  updatedAt: string;
  size: number;
}
