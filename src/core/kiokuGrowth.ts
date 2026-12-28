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
