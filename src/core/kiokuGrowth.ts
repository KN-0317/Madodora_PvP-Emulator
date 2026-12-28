import type {
  AscensionLevel,
  FullStatBlock,
  GrowthStatTriple,
  GrowthTablesData,
  Kioku,
  KiokuGrowthConfig,
  MagicLevelStatEntry,
} from './types';

export const MIN_KIOKU_LEVEL = 1;
export const MAX_KIOKU_LEVEL = 160;
export const MIN_MAGIC_LEVEL = 0;
export const MAX_MAGIC_LEVEL = 140;
export const MIN_HEARTPHIAL_LEVEL = 1;
export const MAX_HEARTPHIAL_LEVEL = 50;

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function getEffectiveKiokuLevel(level?: number): number {
  return clampInt(level, MIN_KIOKU_LEVEL, MAX_KIOKU_LEVEL, MAX_KIOKU_LEVEL);
}

export function getEffectiveMagicLevel(magicLevel?: number): number {
  return clampInt(magicLevel, MIN_MAGIC_LEVEL, MAX_MAGIC_LEVEL, MAX_MAGIC_LEVEL);
}

export function getEffectiveHeartphialLevel(heartphialLevel?: number): number {
  return clampInt(heartphialLevel, MIN_HEARTPHIAL_LEVEL, MAX_HEARTPHIAL_LEVEL, MAX_HEARTPHIAL_LEVEL);
}

export function normalizeKiokuLevel(level?: number): number | undefined {
  if (typeof level !== 'number' || !Number.isFinite(level)) return undefined;
  const clamped = clampInt(level, MIN_KIOKU_LEVEL, MAX_KIOKU_LEVEL, MAX_KIOKU_LEVEL);
  return clamped < MAX_KIOKU_LEVEL ? clamped : undefined;
}

export function normalizeMagicLevel(magicLevel?: number): number | undefined {
  if (typeof magicLevel !== 'number' || !Number.isFinite(magicLevel)) return undefined;
  const clamped = clampInt(magicLevel, MIN_MAGIC_LEVEL, MAX_MAGIC_LEVEL, MAX_MAGIC_LEVEL);
  return clamped < MAX_MAGIC_LEVEL ? clamped : undefined;
}

export function normalizeHeartphialLevel(heartphialLevel?: number): number | undefined {
  if (typeof heartphialLevel !== 'number' || !Number.isFinite(heartphialLevel)) return undefined;
  const clamped = clampInt(heartphialLevel, MIN_HEARTPHIAL_LEVEL, MAX_HEARTPHIAL_LEVEL, MAX_HEARTPHIAL_LEVEL);
  return clamped < MAX_HEARTPHIAL_LEVEL ? clamped : undefined;
}

export function isMaxGrowth(
  config?: KiokuGrowthConfig & { ascension?: AscensionLevel },
  checkAscension = false,
): boolean {
  if (!config) return true;
  if (getEffectiveKiokuLevel(config.level) < MAX_KIOKU_LEVEL) return false;
  if (getEffectiveMagicLevel(config.magicLevel) < MAX_MAGIC_LEVEL) return false;
  if (getEffectiveHeartphialLevel(config.heartphialLevel) < MAX_HEARTPHIAL_LEVEL) return false;
  if (checkAscension && (config.ascension ?? 5) < 5) return false;
  return true;
}

export function interpolateKiokuLevelStats(
  kioku: Kioku,
  level: number,
  growthTables?: GrowthTablesData,
): GrowthStatTriple {
  const effLv = getEffectiveKiokuLevel(level);
  if (effLv >= MAX_KIOKU_LEVEL) {
    return {
      hp: kioku.stats.level.hp ?? 0,
      atk: kioku.stats.level.atk ?? 0,
      def: kioku.stats.level.def ?? 0,
    };
  }
  const bp = growthTables?.kiokuLevels?.[kioku.id];

  if (!bp) {
    const baseHp = kioku.stats.base.hp ?? 0;
    const baseAtk = kioku.stats.base.atk ?? 0;
    const baseDef = kioku.stats.base.def ?? 0;
    const maxHp = kioku.stats.level.hp ?? 0;
    const maxAtk = kioku.stats.level.atk ?? 0;
    const maxDef = kioku.stats.level.def ?? 0;
    if (effLv <= MIN_KIOKU_LEVEL) {
      return { hp: baseHp, atk: baseAtk, def: baseDef };
    }
    const lerp = (a: number, b: number) => Math.floor(a + ((b - a) * (effLv - 1)) / 159);
    return {
      hp: lerp(baseHp, maxHp),
      atk: lerp(baseAtk, maxAtk),
      def: lerp(baseDef, maxDef),
    };
  }

  const calc = (key: 'hp' | 'atk' | 'def'): number => {
    if (effLv <= 1) return bp.lv1[key];
    if (effLv < 120) {
      return Math.floor(bp.lv1[key] + ((bp.lv120[key] - bp.lv1[key]) * (effLv - 1)) / 119);
    }
    if (effLv === 120) return bp.lv120[key];
    if (effLv < 140) {
      return Math.floor(bp.lv120[key] + ((bp.lv140[key] - bp.lv120[key]) * (effLv - 120)) / 20);
    }
    if (effLv === 140) return bp.lv140[key];
    if (effLv < 160) {
      return Math.floor(bp.lv140[key] + ((bp.lv160[key] - bp.lv140[key]) * (effLv - 140)) / 20);
    }
    return bp.lv160[key];
  };

  return {
    hp: calc('hp'),
    atk: calc('atk'),
    def: calc('def'),
  };
}

export function getHeartphialBonus(
  kioku: Kioku,
  heartphialLevel: number,
  growthTables?: GrowthTablesData,
): GrowthStatTriple {
  const effHf = getEffectiveHeartphialLevel(heartphialLevel);
  if (effHf >= MAX_HEARTPHIAL_LEVEL || !growthTables?.heartphial) {
    return {
      hp: kioku.stats.heartphial.hp ?? 0,
      atk: kioku.stats.heartphial.atk ?? 0,
      def: kioku.stats.heartphial.def ?? 0,
    };
  }
  const table =
    (kioku.stats.heartphial.hp ?? 270) >= 450
      ? growthTables.heartphial.noPortrait
      : growthTables.heartphial.standard;
  const entry = table[effHf] ?? table[MAX_HEARTPHIAL_LEVEL];
  return { hp: entry.hp, atk: entry.atk, def: entry.def };
}

export function getMagicLevelBonus(
  kioku: Kioku,
  magicLevel: number,
  growthTables?: GrowthTablesData,
): MagicLevelStatEntry {
  const effMl = getEffectiveMagicLevel(magicLevel);
  if (effMl >= MAX_MAGIC_LEVEL || !growthTables?.magicLevel) {
    return {
      hp: kioku.stats.magicLevel.hp ?? 0,
      atk: kioku.stats.magicLevel.atk ?? 0,
      def: kioku.stats.magicLevel.def ?? 0,
      critRate: kioku.stats.magicLevel.critRate ?? 0,
      critDmg: kioku.stats.magicLevel.critDmg ?? 0,
    };
  }
  const table = kioku.rarity >= 5 ? growthTables.magicLevel.rarity5 : growthTables.magicLevel.rarity34;
  const entry = table[effMl] ?? table[MAX_MAGIC_LEVEL];
  return {
    hp: entry.hp,
    atk: entry.atk,
    def: entry.def,
    critRate: entry.critRate,
    critDmg: entry.critDmg,
  };
}

export function computeKiokuBaseStats(
  kioku: Kioku,
  config: { ascension?: number } & KiokuGrowthConfig,
  growthTables?: GrowthTablesData,
): FullStatBlock {
  const asc = Math.max(0, Math.min(5, Math.floor(config.ascension ?? 5)));
  const lvl = interpolateKiokuLevelStats(kioku, getEffectiveKiokuLevel(config.level), growthTables);
  const hf = getHeartphialBonus(kioku, getEffectiveHeartphialLevel(config.heartphialLevel), growthTables);
  const ml = getMagicLevelBonus(kioku, getEffectiveMagicLevel(config.magicLevel), growthTables);

  const calc = (key: 'hp' | 'atk' | 'def'): number => {
    const baseLvl = lvl[key];
    // Exact integer equivalent of ROUNDDOWN(baseLvl * (1 + 0.02 * asc), 0) - baseLvl
    const ascBonus = Math.floor((baseLvl * asc * 2) / 100);
    return baseLvl + ascBonus + hf[key] + ml[key];
  };

  return {
    hp: calc('hp'),
    atk: calc('atk'),
    def: calc('def'),
    critRate: (kioku.stats.base.critRate ?? 5) + ml.critRate,
    critDmg: (kioku.stats.base.critDmg ?? 10) + ml.critDmg,
    spd: kioku.stats.total.spd,
  };
}

export interface HeartphialMilestone {
  minLevel: number;
  maxLevel: number;
  hp: number;
  atk: number;
  def: number;
}

/**
 * Deduplicates Heartphial Lv.1..50 bonuses into ~15 unique stat states ordered descending
 * (e.g. Lv.49..50 grouped into one milestone) for fast inverse solving.
 */
export function getHeartphialMilestones(
  kioku: Kioku,
  growthTables: GrowthTablesData,
): HeartphialMilestone[] {
  const table =
    (kioku.stats.heartphial.hp ?? 270) >= 450
      ? growthTables.heartphial.noPortrait
      : growthTables.heartphial.standard;

  const milestones: HeartphialMilestone[] = [];
  for (let lv = 1; lv <= MAX_HEARTPHIAL_LEVEL; lv++) {
    const entry = table[lv];
    if (!entry) continue;
    const prev = milestones[milestones.length - 1];
    if (prev && prev.hp === entry.hp && prev.atk === entry.atk && prev.def === entry.def) {
      prev.maxLevel = lv;
    } else {
      milestones.push({
        minLevel: lv,
        maxLevel: lv,
        hp: entry.hp,
        atk: entry.atk,
        def: entry.def,
      });
    }
  }
  return milestones.reverse();
}

export interface SupportGrowthInferenceResult {
  matched: boolean;
  ascension: AscensionLevel;
  magicLevel: number;
  heartphialLevel: number;
  heartphialRange: [number, number];
  ambiguousCount: number;
  pass: 1 | 2 | 3 | 4 | null;
}

function getInverse16Bounds(delta: number): [number, number] {
  const minTotal = Math.ceil((delta * 100) / 16);
  const maxTotal = Math.ceil(((delta + 1) * 100) / 16) - 1;
  return [minTotal, maxTotal];
}

/**
 * Fast tiered inverse-solver for Support Kioku (Ascension, Magic Level, Heartphial)
 * from the game's blue (+ΔHP, +ΔATK, +ΔDEF) support 16% bonus display.
 *
 * Exact predicate: Math.floor((total * 16) / 100) === delta for HP, ATK, and DEF.
 * Search order (stops at first pass with a match):
 *   Pass 1: A5, top Heartphial milestone (49–50), Magic 140..120 (21 checks)
 *   Pass 2: A4..A0, top Heartphial milestone, Magic 140..120
 *   Pass 3: A5..A0, top Heartphial milestone, Magic 119..0
 *   Pass 4: remaining Heartphial milestones descending × A5..A0 × Magic 140..0
 */
export function inferSupportGrowthFromBlueDelta(
  supportKioku: Kioku,
  supportLevel: number,
  blueDelta: GrowthStatTriple,
  growthTables: GrowthTablesData,
): SupportGrowthInferenceResult {
  const effLv = getEffectiveKiokuLevel(supportLevel);
  const baseLvl = interpolateKiokuLevelStats(supportKioku, effLv, growthTables);
  const mlTable =
    supportKioku.rarity >= 5
      ? growthTables.magicLevel.rarity5
      : growthTables.magicLevel.rarity34;
  const milestones = getHeartphialMilestones(supportKioku, growthTables);
  const topMilestone = milestones[0] ?? {
    minLevel: MAX_HEARTPHIAL_LEVEL,
    maxLevel: MAX_HEARTPHIAL_LEVEL,
    hp: supportKioku.stats.heartphial.hp ?? 270,
    atk: supportKioku.stats.heartphial.atk ?? 120,
    def: supportKioku.stats.heartphial.def ?? 120,
  };
  const restMilestones = milestones.slice(1);

  const [hpLo, hpHi] = getInverse16Bounds(blueDelta.hp);
  const [atkLo, atkHi] = getInverse16Bounds(blueDelta.atk);
  const [defLo, defHi] = getInverse16Bounds(blueDelta.def);

  const ascLvlStats = [0, 1, 2, 3, 4, 5].map((asc) => ({
    hp: baseLvl.hp + Math.floor((baseLvl.hp * asc * 2) / 100),
    atk: baseLvl.atk + Math.floor((baseLvl.atk * asc * 2) / 100),
    def: baseLvl.def + Math.floor((baseLvl.def * asc * 2) / 100),
  }));

  const searchPass = (
    ascList: AscensionLevel[],
    milestoneList: HeartphialMilestone[],
    mlMax: number,
    mlMin: number,
    passNum: 1 | 2 | 3 | 4,
  ): SupportGrowthInferenceResult | null => {
    const mlMaxEntry = mlTable[mlMax];
    const mlMinEntry = mlTable[mlMin];
    const matches: Array<{ asc: AscensionLevel; ml: number; ms: HeartphialMilestone }> = [];

    for (const ms of milestoneList) {
      for (const asc of ascList) {
        const aStats = ascLvlStats[asc];
        const baseHp = aStats.hp + ms.hp;
        const baseAtk = aStats.atk + ms.atk;
        const baseDef = aStats.def + ms.def;

        // O(1) range pruning against monotonic Magic Level min/max bounds
        if (baseHp + mlMaxEntry.hp < hpLo || baseHp + mlMinEntry.hp > hpHi) continue;
        if (baseAtk + mlMaxEntry.atk < atkLo || baseAtk + mlMinEntry.atk > atkHi) continue;
        if (baseDef + mlMaxEntry.def < defLo || baseDef + mlMinEntry.def > defHi) continue;

        for (let ml = mlMax; ml >= mlMin; ml--) {
          const mlEntry = mlTable[ml];
          const totHp = baseHp + mlEntry.hp;
          if (Math.floor((totHp * 16) / 100) !== blueDelta.hp) continue;
          const totAtk = baseAtk + mlEntry.atk;
          if (Math.floor((totAtk * 16) / 100) !== blueDelta.atk) continue;
          const totDef = baseDef + mlEntry.def;
          if (Math.floor((totDef * 16) / 100) !== blueDelta.def) continue;
          matches.push({ asc, ml, ms });
        }
      }
    }

    if (matches.length === 0) return null;
    // Matches are already ordered: highest Heartphial -> highest Ascension -> highest Magic Level
    const best = matches[0];
    return {
      matched: true,
      ascension: best.asc,
      magicLevel: best.ml,
      heartphialLevel: best.ms.maxLevel,
      heartphialRange: [best.ms.minLevel, best.ms.maxLevel],
      ambiguousCount: matches.length,
      pass: passNum,
    };
  };

  return (
    searchPass([5], [topMilestone], 140, 120, 1) ??
    searchPass([4, 3, 2, 1, 0], [topMilestone], 140, 120, 2) ??
    searchPass([5, 4, 3, 2, 1, 0], [topMilestone], 119, 0, 3) ??
    searchPass([5, 4, 3, 2, 1, 0], restMilestones, 140, 0, 4) ?? {
      matched: false,
      ascension: 5,
      magicLevel: MAX_MAGIC_LEVEL,
      heartphialLevel: MAX_HEARTPHIAL_LEVEL,
      heartphialRange: [topMilestone.minLevel, topMilestone.maxLevel],
      ambiguousCount: 0,
      pass: null,
    }
  );
}

export interface MainGrowthVerificationResult {
  verified: boolean;
  heartphialLevel: number;
  heartphialRange: [number, number];
}

/**
 * Verifies main Kioku OCR readings (and infers Heartphial level if < 50) by comparing
 * (whiteTotal - blueDelta - portraitStatsMax) against computeKiokuBaseStats across
 * Heartphial milestones descending (50 first).
 */
export function verifyOrInferMainHeartphial(
  mainKioku: Kioku,
  config: { level: number; ascension: AscensionLevel; magicLevel: number },
  portraitStatsMax: GrowthStatTriple | null,
  whiteTotal: GrowthStatTriple,
  blueDelta: GrowthStatTriple | null,
  growthTables: GrowthTablesData,
): MainGrowthVerificationResult {
  const obsHp = whiteTotal.hp - (blueDelta?.hp ?? 0) - (portraitStatsMax?.hp ?? 0);
  const obsAtk = whiteTotal.atk - (blueDelta?.atk ?? 0) - (portraitStatsMax?.atk ?? 0);
  const obsDef = whiteTotal.def - (blueDelta?.def ?? 0) - (portraitStatsMax?.def ?? 0);

  const milestones = getHeartphialMilestones(mainKioku, growthTables);
  const baseLvl = interpolateKiokuLevelStats(
    mainKioku,
    getEffectiveKiokuLevel(config.level),
    growthTables,
  );
  const ml = getMagicLevelBonus(
    mainKioku,
    getEffectiveMagicLevel(config.magicLevel),
    growthTables,
  );
  const asc = Math.max(0, Math.min(5, Math.floor(config.ascension)));

  const baseHp = baseLvl.hp + Math.floor((baseLvl.hp * asc * 2) / 100) + ml.hp;
  const baseAtk = baseLvl.atk + Math.floor((baseLvl.atk * asc * 2) / 100) + ml.atk;
  const baseDef = baseLvl.def + Math.floor((baseLvl.def * asc * 2) / 100) + ml.def;

  for (const ms of milestones) {
    if (
      baseHp + ms.hp === obsHp &&
      baseAtk + ms.atk === obsAtk &&
      baseDef + ms.def === obsDef
    ) {
      return {
        verified: true,
        heartphialLevel: ms.maxLevel,
        heartphialRange: [ms.minLevel, ms.maxLevel],
      };
    }
  }

  return {
    verified: false,
    heartphialLevel: MAX_HEARTPHIAL_LEVEL,
    heartphialRange: [49, MAX_HEARTPHIAL_LEVEL],
  };
}
