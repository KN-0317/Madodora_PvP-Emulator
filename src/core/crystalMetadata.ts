import type { ElementType, SharedCrystal, SharedCrystalEffect } from './types';

export type CrystalTone = 'ex' | 'offense' | 'defense' | 'utility';

/** Maps each character element to its matching element-damage shared crystal familyId. */
export const ELEMENT_TO_CRYSTAL_FAMILY: Record<ElementType, string> = {
  Flame: 'inferno', // 業火
  Aqua: 'torrent', // 激流
  Forest: 'verdure', // 聖樹
  Light: 'radiance', // 光輝
  Dark: 'chaos', // 混沌
  Void: 'nullity', // 虚空
};

const ALL_ELEMENT_CRYSTAL_FAMILIES = new Set<string>(Object.values(ELEMENT_TO_CRYSTAL_FAMILY));

export function isElementCrystalFamily(familyId: string): boolean {
  return ALL_ELEMENT_CRYSTAL_FAMILIES.has(familyId);
}

/**
 * Returns false if familyId is an element-damage crystal that does not match
 * the main Kioku's element. Non-element crystals always return true.
 */
export function isElementCrystalMatchingKioku(familyId: string, element: ElementType): boolean {
  if (!ALL_ELEMENT_CRYSTAL_FAMILIES.has(familyId)) return true;
  return ELEMENT_TO_CRYSTAL_FAMILY[element] === familyId;
}

/**
 * Priority order requested by user (12 frequently used crystal families):
 * 瞬速, 魔填, 天恵・勇, 武威・巧, (一致属性ダメージ), 極意・覇,
 * 不屈・堅, 攻勢・堅, 堅牢・巧, 忍耐, 天恵・迅, 治癒
 */
export function getPriorityCrystalFamilies(element: ElementType): string[] {
  return [
    'quickstep',
    'mana_infusion',
    'heroic_grace',
    'towering_offense',
    ELEMENT_TO_CRYSTAL_FAMILY[element],
    'mighty_hit',
    'indomitable_guard',
    'focused_guard',
    'towering_bulwark',
    'perseverance',
    'swift_grace',
    'healing',
  ];
}

export function getCrystalPriorityIndex(familyId: string, element: ElementType): number {
  return getPriorityCrystalFamilies(element).indexOf(familyId);
}

const OFFENSE_FAMILIES = new Set<string>([
  'towering_offense',
  'rigorous_offense',
  'inferno',
  'torrent',
  'verdure',
  'radiance',
  'chaos',
  'nullity',
  'mighty_hit',
  'direct_hit',
  'dominant_blow',
  'onslaught',
  'intensification',
  'crushing_blow',
  'precise_impairment',
  'precise_malady',
]);

const DEFENSE_FAMILIES = new Set<string>([
  'indomitable_guard',
  'focused_guard',
  'towering_bulwark',
  'rigorous_bulwark',
  'vitality',
  'perseverance',
  'indomitable_endurance',
  'focused_endurance',
  'healing',
]);

export function getCrystalTone(familyId: string): Exclude<CrystalTone, 'ex'> {
  if (OFFENSE_FAMILIES.has(familyId)) return 'offense';
  if (DEFENSE_FAMILIES.has(familyId)) return 'defense';
  return 'utility';
}

export function getCrystalToneLabel(tone: CrystalTone): string {
  switch (tone) {
    case 'ex':
      return '固有EX';
    case 'offense':
      return '攻撃寄り';
    case 'defense':
      return '防御寄り';
    case 'utility':
      return '速度/MP';
  }
}

const CRYSTAL_ELE_JP: Record<string, string> = {
  Flame: '火',
  Aqua: '水',
  Forest: '木',
  Light: '光',
  Dark: '闇',
  Void: '無',
};

const CRYSTAL_STAT_JP: Record<string, string> = {
  spd: 'SPD',
  atk: 'ATK',
  def: 'DEF',
  max_hp: '最大HP',
  crit_rate: 'Crit率',
  crit_dmg: 'Critダメ',
  mp_recovery_rate: 'MP効率',
  hp_recovery_amount: 'HP回復量',
  dmg_dealt: '与ダメ',
  dmg_taken: '被ダメ',
  weakness_dmg_dealt: '弱点与ダメ',
  followup_counter_dmg_dealt: '追撃与ダメ',
  ongoing_dmg_dealt: '継続与ダメ',
  break_effect: 'ブレイク特効',
  break_bonus: 'ブレボ加算',
  haste: '行動順',
  ailment_hit_rate: '異常命中',
  debuff_hit_rate: 'デバフ命中',
  ailment_res: '異常耐性',
  debuff_res: 'デバフ耐性',
};

type ExtendedSharedEffect = SharedCrystalEffect & {
  target?: string;
  turns?: number;
  scaling?: { mode: string; step: number; max: number };
};

export function formatSharedCrystalEffectJa(shared: SharedCrystal): string {
  const effects = (shared.effects ?? []) as ExtendedSharedEffect[];
  if (effects.length === 0) {
    return shared.description.replace(/\n/g, ' ');
  }

  const breakParts: string[] = [];
  const otherParts: string[] = [];

  for (const eff of effects) {
    const unit = eff.unit === 'percent' ? '%' : '';
    const sign = eff.value >= 0 ? '+' : '';
    const statLabel =
      eff.stat === 'element_dmg_dealt'
        ? `${CRYSTAL_ELE_JP[eff.element ?? ''] ?? eff.element ?? ''}与ダメ`
        : CRYSTAL_STAT_JP[eff.stat] ?? eff.stat;
    const targetPrefix = eff.target === 'all_allies' ? '味方全体 ' : '';
    const turnSuffix = eff.turns ? `(${eff.turns}T)` : '';

    let text: string;
    if (eff.scaling) {
      const modeLabel = eff.scaling.mode === 'many_enemies' ? '敵数比例' : '敵少比例';
      const maxVal = eff.scaling.max;
      const maxSign = maxVal >= 0 ? '+' : '';
      text = `${targetPrefix}${statLabel}${modeLabel} 最大${maxSign}${maxVal}${unit}`;
    } else if (eff.trigger === 'on_element_attack') {
      const eleLabel = CRYSTAL_ELE_JP[eff.element ?? ''] ?? eff.element ?? '';
      text = `${eleLabel}攻撃時 与ダメ${sign}${eff.value}${unit}${turnSuffix}`;
    } else {
      text = `${targetPrefix}${statLabel}${sign}${eff.value}${unit}${turnSuffix}`;
    }

    if (eff.trigger === 'on_enemy_break') {
      breakParts.push(text);
    } else {
      otherParts.push(text);
    }
  }

  const clauses: string[] = [];
  if (breakParts.length > 0) {
    clauses.push(`敵ブレイク時: ${breakParts.join(' / ')}`);
  }
  clauses.push(...otherParts);
  return clauses.join(' / ');
}
