import type { Kioku, Portrait, PortraitCondition } from './types';

export type PortraitCategoryId = 'all' | 'spd' | 'mp' | 'offense' | 'defense' | 'break' | 'support';

export interface PortraitCategoryMeta {
  id: PortraitCategoryId;
  label: string;
}

export const PORTRAIT_CATEGORIES: PortraitCategoryMeta[] = [
  { id: 'all', label: 'すべて' },
  { id: 'spd', label: 'スピード' },
  { id: 'mp', label: 'MP効率' },
  { id: 'offense', label: '攻撃寄り' },
  { id: 'defense', label: '防御寄り' },
  { id: 'break', label: 'ブレイク' },
  { id: 'support', label: '回復・命中' },
];

const STAT_TO_CATEGORY: Record<string, Exclude<PortraitCategoryId, 'all'>> = {
  spd: 'spd',
  mp_recovery_rate: 'mp',
  atk: 'offense',
  crit_rate: 'offense',
  crit_dmg: 'offense',
  dmg_dealt: 'offense',
  element_dmg_dealt: 'offense',
  battle_skill_dmg_dealt: 'offense',
  special_attack_dmg_dealt: 'offense',
  weakness_dmg_dealt: 'offense',
  followup_counter_dmg_dealt: 'offense',
  ongoing_dmg_dealt: 'offense',
  max_hp: 'defense',
  def: 'defense',
  ailment_res: 'defense',
  break_effect: 'break',
  hp_recovery_amount: 'support',
  debuff_hit_rate: 'support',
  ailment_hit_rate: 'support',
};

const ELEMENT_JP: Record<string, string> = {
  Flame: '火',
  Aqua: '水',
  Forest: '木',
  Light: '光',
  Dark: '闇',
  Void: '無',
};

const STAT_SHORT_LABELS: Record<string, string> = {
  spd: 'SPD',
  mp_recovery_rate: 'MP回復効率',
  atk: 'ATK',
  def: 'DEF',
  max_hp: 'HP',
  crit_rate: 'Crit率',
  crit_dmg: 'Critダメ',
  dmg_dealt: '与ダメ',
  element_dmg_dealt: '属性与ダメ',
  battle_skill_dmg_dealt: '戦闘スキルダメ',
  special_attack_dmg_dealt: '必殺ダメ',
  weakness_dmg_dealt: '弱点与ダメ',
  followup_counter_dmg_dealt: '追撃/反撃ダメ',
  ongoing_dmg_dealt: '継続ダメ',
  ailment_res: '状態異常耐性',
  break_effect: 'ブレイク特効',
  hp_recovery_amount: 'HP回復量',
  debuff_hit_rate: 'デバフ命中',
  ailment_hit_rate: '異常命中',
};

export function getPortraitAbilityTextJa(portrait: Portrait): string {
  return portrait.ability.japaneseText || portrait.ability.text;
}

export function isPortraitEffectConditionMet(
  main: Kioku,
  condition: PortraitCondition | null | undefined,
): boolean {
  if (!condition) return true;
  if (condition.type === 'role') return main.role === condition.value;
  if (condition.type === 'element') return main.element === condition.value;
  if (condition.type === 'character') return main.character === condition.value;
  return true;
}

export function getPortraitCategories(portrait: Portrait): Exclude<PortraitCategoryId, 'all'>[] {
  const set = new Set<Exclude<PortraitCategoryId, 'all'>>();
  for (const eff of portrait.ability?.effects ?? []) {
    const cat = STAT_TO_CATEGORY[eff.stat];
    if (cat) set.add(cat);
  }
  return [...set];
}

export function matchesPortraitCategory(portrait: Portrait, category: PortraitCategoryId): boolean {
  if (category === 'all') return true;
  return getPortraitCategories(portrait).includes(category);
}

export interface PortraitCategoryBuffScore {
  hasMatchedEffect: boolean;
  percentScore: number;
  flatScore: number;
}

/**
 * Computes the effective buff magnitude for a portrait within the active category
 * relative to the main Kioku (effects whose condition fails do not count as matched).
 */
export function getPortraitCategoryBuffScore(
  portrait: Portrait,
  category: PortraitCategoryId,
  main: Kioku,
): PortraitCategoryBuffScore {
  let hasMatchedEffect = false;
  let percentScore = 0;
  let flatScore = 0;

  for (const eff of portrait.ability?.effects ?? []) {
    const effCat = STAT_TO_CATEGORY[eff.stat];
    if (category !== 'all' && effCat !== category) continue;
    if (!isPortraitEffectConditionMet(main, eff.condition)) continue;

    hasMatchedEffect = true;
    if (eff.unit === 'percent') {
      percentScore += eff.value;
    } else {
      flatScore += eff.value;
    }
  }

  return { hasMatchedEffect, percentScore, flatScore };
}

/**
 * Sorts portraits for the picker modal:
 * 1. Unused before already-equipped
 * 2. Matching effect condition in the active category before mismatched
 * 3. Buff ratio descending (percentScore desc, then flatScore desc)
 * 4. Base stat descending:
 *    - 'defense': HP/DEF (controlled by defenseTieBreak)
 *    - all others: ATK desc, then HP desc, then DEF desc
 * 5. Index ascending
 */
export function comparePortraitsForCategory(
  a: Portrait,
  b: Portrait,
  category: PortraitCategoryId,
  main: Kioku,
  usedIds: Set<string>,
  defenseTieBreak: 'hp' | 'def' = 'hp',
): number {
  const aUsed = usedIds.has(a.id);
  const bUsed = usedIds.has(b.id);
  if (aUsed !== bUsed) return aUsed ? 1 : -1;

  const aScore = getPortraitCategoryBuffScore(a, category, main);
  const bScore = getPortraitCategoryBuffScore(b, category, main);

  if (aScore.hasMatchedEffect !== bScore.hasMatchedEffect) {
    return aScore.hasMatchedEffect ? -1 : 1;
  }

  if (category === 'offense') {
    if (a.statsMax.atk !== b.statsMax.atk) return b.statsMax.atk - a.statsMax.atk;
    if (a.statsMax.hp !== b.statsMax.hp) return b.statsMax.hp - a.statsMax.hp;
    if (a.statsMax.def !== b.statsMax.def) return b.statsMax.def - a.statsMax.def;
    if (aScore.percentScore !== bScore.percentScore) {
      return bScore.percentScore - aScore.percentScore;
    }
    if (aScore.flatScore !== bScore.flatScore) {
      return bScore.flatScore - aScore.flatScore;
    }
    return a.index - b.index;
  }

  if (category === 'defense') {
    if (defenseTieBreak === 'def') {
      if (a.statsMax.def !== b.statsMax.def) return b.statsMax.def - a.statsMax.def;
      if (a.statsMax.hp !== b.statsMax.hp) return b.statsMax.hp - a.statsMax.hp;
    } else {
      if (a.statsMax.hp !== b.statsMax.hp) return b.statsMax.hp - a.statsMax.hp;
      if (a.statsMax.def !== b.statsMax.def) return b.statsMax.def - a.statsMax.def;
    }
    if (aScore.percentScore !== bScore.percentScore) {
      return bScore.percentScore - aScore.percentScore;
    }
    if (aScore.flatScore !== bScore.flatScore) {
      return bScore.flatScore - aScore.flatScore;
    }
    return a.index - b.index;
  }

  if (aScore.percentScore !== bScore.percentScore) {
    return bScore.percentScore - aScore.percentScore;
  }

  if (aScore.flatScore !== bScore.flatScore) {
    return bScore.flatScore - aScore.flatScore;
  }

  if (a.statsMax.atk !== b.statsMax.atk) return b.statsMax.atk - a.statsMax.atk;
  if (a.statsMax.hp !== b.statsMax.hp) return b.statsMax.hp - a.statsMax.hp;
  if (a.statsMax.def !== b.statsMax.def) return b.statsMax.def - a.statsMax.def;

  return a.index - b.index;
}

export function formatPortraitShortTags(portrait: Portrait): string[] {
  const tags: string[] = [];
  for (const eff of portrait.ability?.effects ?? []) {
    const unit = eff.unit === 'percent' ? '%' : '';
    if (eff.stat === 'element_dmg_dealt' && eff.element) {
      const el = ELEMENT_JP[eff.element] ?? eff.element;
      tags.push(`${el}属性与ダメ+${eff.value}${unit}`);
      continue;
    }
    const label = STAT_SHORT_LABELS[eff.stat] ?? eff.stat;
    const prefix = eff.element ? `${ELEMENT_JP[eff.element] ?? eff.element} ` : '';
    tags.push(`${prefix}${label}+${eff.value}${unit}`);
  }
  return tags;
}

export function formatConditionBadge(condition: { type: string; value: string } | null): string | null {
  if (!condition) return null;
  const ROLE_JP: Record<string, string> = {
    Attacker: 'アタッカー',
    Breaker: 'ブレイカー',
    Buffer: 'バッファー',
    Debuffer: 'デバッファー',
    Defender: 'ディフェンダー',
    Healer: 'ヒーラー',
  };
  if (condition.type === 'role') return ROLE_JP[condition.value] ?? condition.value;
  if (condition.type === 'element') return ELEMENT_JP[condition.value] ?? condition.value;
  if (condition.type === 'character') {
    if (condition.value === 'Ultimate Madoka') return 'アルティメットまどか';
    return condition.value;
  }
  return condition.value;
}

export type CuratedPortraitTier = 'favorite' | 'occasional';
export type CuratedEffectGroupId = 'spd' | 'mp' | 'offense' | 'max_hp' | 'def' | 'hp_recovery';

export interface CuratedEffectGroupMeta {
  id: CuratedEffectGroupId;
  label: string;
  category: PortraitCategoryId;
}

export const CURATED_EFFECT_GROUPS: CuratedEffectGroupMeta[] = [
  { id: 'spd', label: 'スピード', category: 'spd' },
  { id: 'mp', label: 'MP回復効率', category: 'mp' },
  { id: 'offense', label: '攻撃寄り（ATK / 与ダメ / Crit）', category: 'offense' },
  { id: 'max_hp', label: '防御寄り：最大HP', category: 'defense' },
  { id: 'def', label: '防御寄り：防御力', category: 'defense' },
  { id: 'hp_recovery', label: '防御・回復：HP回復量', category: 'defense' },
];

export interface CuratedPortraitMeta {
  id: string;
  tier: CuratedPortraitTier;
  group: CuratedEffectGroupId;
  note?: string;
}

export const CURATED_PORTRAITS: CuratedPortraitMeta[] = [
  // スピード（7件）
  { id: '129_proof_of_friends_again', tier: 'favorite', group: 'spd' },
  { id: '014_orbit_of_sora', tier: 'favorite', group: 'spd', note: '未実装候補' },
  { id: '118_for_hope_that_lies_ahead', tier: 'favorite', group: 'spd' },
  { id: '151_uwasa_of_the_commoner_s_horse', tier: 'occasional', group: 'spd' },
  { id: '066_suspicious_seventeen', tier: 'occasional', group: 'spd' },
  { id: '055_a_time_that_will_never_return', tier: 'occasional', group: 'spd' },
  { id: '105_miniature_creator', tier: 'occasional', group: 'spd' },
  // MP回復効率（3件）
  { id: '126_new_specs_to_a_new_perspective', tier: 'favorite', group: 'mp' },
  { id: '130_under_a_cherry_blossom_tree', tier: 'favorite', group: 'mp' },
  { id: '114_it_s_cake_party_time', tier: 'favorite', group: 'mp' },
  // 攻撃寄り（8件）
  { id: '096_farewell_to_a_future_unseen', tier: 'favorite', group: 'offense' },
  { id: '193_because_i_m_not_alone_anymore', tier: 'favorite', group: 'offense' },
  { id: '124_a_dream_of_a_little_mermaid', tier: 'favorite', group: 'offense' },
  { id: '116_the_savior_s_apostle', tier: 'favorite', group: 'offense' },
  { id: '088_unfamiliar_kindness', tier: 'favorite', group: 'offense' },
  { id: '171_we_keep_going_together', tier: 'favorite', group: 'offense' },
  { id: '165_my_friend', tier: 'occasional', group: 'offense' },
  { id: '156_that_confusing_girl', tier: 'occasional', group: 'offense' },
  // 防御寄り：最大HP（1件）
  { id: '115_surely_again_someday', tier: 'occasional', group: 'max_hp' },
  // 防御寄り：防御力（3件）
  { id: '196_kyoko_s_everyday_life', tier: 'occasional', group: 'def' },
  { id: '117_home_sweet_homebound', tier: 'occasional', group: 'def' },
  { id: '108_best_friend_required', tier: 'occasional', group: 'def' },
  // 防御・回復：HP回復量（3件）
  { id: '004_even_this_will_someday_fade', tier: 'occasional', group: 'hp_recovery' },
  { id: '035_crossing_the_line', tier: 'occasional', group: 'hp_recovery' },
  { id: '113_each_hope_in_our_hearts', tier: 'occasional', group: 'hp_recovery' },
];

const CURATED_PORTRAIT_MAP = new Map<string, CuratedPortraitMeta>(
  CURATED_PORTRAITS.map((m) => [m.id, m]),
);

const CURATED_GROUP_CATEGORY_MAP = new Map<CuratedEffectGroupId, PortraitCategoryId>(
  CURATED_EFFECT_GROUPS.map((g) => [g.id, g.category]),
);

export function getCuratedPortraitMeta(portraitId: string): CuratedPortraitMeta | null {
  return CURATED_PORTRAIT_MAP.get(portraitId) ?? null;
}

export function isCuratedPortrait(portraitId: string): boolean {
  return CURATED_PORTRAIT_MAP.has(portraitId);
}

export function matchesCuratedCategory(portrait: Portrait, category: PortraitCategoryId): boolean {
  const meta = CURATED_PORTRAIT_MAP.get(portrait.id);
  if (!meta) return false;
  if (category === 'all') return true;
  return CURATED_GROUP_CATEGORY_MAP.get(meta.group) === category;
}

export function compareCuratedPortraits(
  a: Portrait,
  b: Portrait,
  category: PortraitCategoryId,
  main: Kioku,
  usedIds: Set<string>,
  defenseTieBreak: 'hp' | 'def' = 'hp',
): number {
  const aUsed = usedIds.has(a.id);
  const bUsed = usedIds.has(b.id);
  if (aUsed !== bUsed) return aUsed ? 1 : -1;

  const aMeta = CURATED_PORTRAIT_MAP.get(a.id);
  const bMeta = CURATED_PORTRAIT_MAP.get(b.id);
  const aRank = aMeta?.tier === 'favorite' ? 0 : 1;
  const bRank = bMeta?.tier === 'favorite' ? 0 : 1;
  if (aRank !== bRank) return aRank - bRank;

  return comparePortraitsForCategory(a, b, category, main, usedIds, defenseTieBreak);
}
