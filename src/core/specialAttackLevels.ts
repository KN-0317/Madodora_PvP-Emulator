export interface SpecialAttackLevelEntry {
  level: number;
  damagePct: number;
  breakGaugeDepletion: number[];
  /** Optional per-opcode numeric overrides (e.g. UP_RCV_CTR_RATIO: 9 for Lv.9 Fuka). */
  effectOverrides?: Record<string, number>;
  exactBg?: boolean;
  exactDmg?: boolean;
}

/**
 * Universal AoE Breaker Special Attack base Break Gauge depletion curve (Lv.1–Lv.10).
 * Verified from live in-game screenshots (2026-12-26). All AoE Breakers share this curve
 * before ascension / support / ability / EX crystal flat bonuses are added.
 */
export const AOE_BREAKER_ULT_BG_CURVE = [45, 50, 55, 60, 68, 75, 90, 99, 108, 113] as const;

/**
 * Per-Kioku Special Attack scaling tables (Lv.1–Lv.10).
 * For 11460101 (ファイナル・フェイトブルーム / 日暮ふうか):
 * - All Lv.1–Lv.10 values are exact from live in-game screenshots (2026-12-26) & master data.
 */
const SPECIAL_ATTACK_LEVEL_TABLES: Record<string, SpecialAttackLevelEntry[]> = {
  '11460101': [
    {
      level: 10,
      damagePct: 280,
      breakGaugeDepletion: [113],
      effectOverrides: { UP_RCV_CTR_RATIO: 10 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 9,
      damagePct: 250,
      breakGaugeDepletion: [108],
      effectOverrides: { UP_RCV_CTR_RATIO: 9 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 8,
      damagePct: 226,
      breakGaugeDepletion: [99],
      effectOverrides: { UP_RCV_CTR_RATIO: 9 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 7,
      damagePct: 208,
      breakGaugeDepletion: [90],
      effectOverrides: { UP_RCV_CTR_RATIO: 8 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 6,
      damagePct: 196,
      breakGaugeDepletion: [75],
      effectOverrides: { UP_RCV_CTR_RATIO: 7 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 5,
      damagePct: 186,
      breakGaugeDepletion: [68],
      effectOverrides: { UP_RCV_CTR_RATIO: 7 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 4,
      damagePct: 177,
      breakGaugeDepletion: [60],
      effectOverrides: { UP_RCV_CTR_RATIO: 6 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 3,
      damagePct: 169,
      breakGaugeDepletion: [55],
      effectOverrides: { UP_RCV_CTR_RATIO: 6 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 2,
      damagePct: 164,
      breakGaugeDepletion: [50],
      effectOverrides: { UP_RCV_CTR_RATIO: 5 },
      exactBg: true,
      exactDmg: true,
    },
    {
      level: 1,
      damagePct: 160,
      breakGaugeDepletion: [45],
      effectOverrides: { UP_RCV_CTR_RATIO: 5 },
      exactBg: true,
      exactDmg: true,
    },
  ],
};

export const FUKA_KIOKU_ID = '11460101';

export function getDefaultSpecialAttackLevel(
  kiokuId?: string,
  side?: 'ally' | 'enemy',
): number {
  if (side === 'ally' && kiokuId === FUKA_KIOKU_ID) return 9;
  return 10;
}

export function getEffectiveSpecialAttackLevel(
  level?: number,
  kiokuId?: string,
  side?: 'ally' | 'enemy',
): number {
  if (typeof level !== 'number' || !Number.isFinite(level)) {
    return getDefaultSpecialAttackLevel(kiokuId, side);
  }
  return Math.max(1, Math.min(10, Math.round(level)));
}

export function hasSpecialAttackLevelConfig(kiokuId: string): boolean {
  return kiokuId in SPECIAL_ATTACK_LEVEL_TABLES;
}

export function getSpecialAttackLevelTable(kiokuId: string): SpecialAttackLevelEntry[] | null {
  return SPECIAL_ATTACK_LEVEL_TABLES[kiokuId] ?? null;
}

export function getSpecialAttackLevelEntry(
  kiokuId: string,
  level?: number,
  side?: 'ally' | 'enemy',
): SpecialAttackLevelEntry | null {
  const table = SPECIAL_ATTACK_LEVEL_TABLES[kiokuId];
  if (!table) return null;
  const eff = getEffectiveSpecialAttackLevel(level, kiokuId, side);
  return table.find((e) => e.level === eff) ?? null;
}
