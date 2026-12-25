import type { ElementType } from './types';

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
