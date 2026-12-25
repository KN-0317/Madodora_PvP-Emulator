import type {
  CrystalRarity,
  EquippedCrystal,
  GameDatabase,
  Kioku,
  PartyPreset,
  PartySlot,
  PartyValidationIssue,
  PartyValidationResult,
  Portrait,
} from './types';

export const MAX_CRYSTAL_SLOTS = 3;

export function getBoostSlotsForRarity(rarity: CrystalRarity): number {
  switch (rarity) {
    case 'EX':
    case 'S':
      return 3;
    case 'A':
      return 2;
    case 'B':
      return 1;
  }
}

export function getCrystalRarity(crystal: EquippedCrystal, db: GameDatabase): CrystalRarity {
  if (crystal.type === 'unique') return 'EX';
  return db.sharedCrystalsById.get(crystal.id)?.rarity ?? 'S';
}

export function isSupportConditionMet(main: Kioku, support: Kioku): boolean {
  const cond = support.skills.supportAbility?.supportCondition ?? null;
  if (!cond) return true;
  return main.element === cond || main.role === cond;
}

export function isPortraitConditionMet(main: Kioku, portrait: Portrait): boolean {
  const effects = portrait.ability?.effects ?? [];
  if (effects.length === 0) return true;
  for (const eff of effects) {
    const cond = eff.condition;
    if (!cond) continue;
    if (cond.type === 'role' && main.role !== cond.value) return false;
    if (cond.type === 'element' && main.element !== cond.value) return false;
    if (cond.type === 'character' && main.character !== cond.value) return false;
  }
  return true;
}

export function getUsedKiokuIds(
  party: PartyPreset,
  exclude?: { position: number; role: 'main' | 'support' },
): Set<string> {
  const used = new Set<string>();
  for (const slot of party.slots) {
    if (!slot) continue;
    if (!(exclude && exclude.position === slot.position && exclude.role === 'main')) {
      used.add(slot.kiokuId);
    }
    if (
      slot.support?.kiokuId &&
      !(exclude && exclude.position === slot.position && exclude.role === 'support')
    ) {
      used.add(slot.support.kiokuId);
    }
  }
  return used;
}

export function getUsedPortraitIds(party: PartyPreset, excludePosition?: number): Set<string> {
  const used = new Set<string>();
  for (const slot of party.slots) {
    if (!slot || !slot.portraitId) continue;
    if (excludePosition !== undefined && slot.position === excludePosition) continue;
    used.add(slot.portraitId);
  }
  return used;
}

export function canEquipCrystal(
  slot: PartySlot,
  candidate: { type: 'unique' | 'shared'; id: string },
  db: GameDatabase,
  replacingIndex?: number,
): { ok: boolean; reason?: string } {
  const others = slot.crystals.filter((_, idx) => idx !== replacingIndex);

  if (replacingIndex === undefined && slot.crystals.length >= MAX_CRYSTAL_SLOTS) {
    return { ok: false, reason: '晶花は最大 3 つまで装備できます' };
  }

  if (candidate.type === 'unique') {
    const expectedId = `unique:${slot.kiokuId}`;
    if (candidate.id !== expectedId) {
      return { ok: false, reason: '固有晶花（EX）は装備中キオク本人のもののみ装備できます' };
    }
    if (others.some((c) => c.type === 'unique')) {
      return { ok: false, reason: '固有晶花（EX）は 1 つまでしか装備できません' };
    }
    return { ok: true };
  }

  const shared = db.sharedCrystalsById.get(candidate.id);
  if (!shared) {
    return { ok: false, reason: '指定された汎用晶花が見つかりません' };
  }

  for (const existing of others) {
    if (existing.type !== 'shared') continue;
    const existingShared = db.sharedCrystalsById.get(existing.id);
    if (existingShared && existingShared.familyId === shared.familyId) {
      return { ok: false, reason: `同系統の晶花「${shared.familyName}」は重複装備できません` };
    }
  }
  return { ok: true };
}

export function canEquipBoost(
  crystal: EquippedCrystal,
  boostId: string,
  db: GameDatabase,
  replacingBoostIndex?: number,
): { ok: boolean; reason?: string } {
  const rarity = getCrystalRarity(crystal, db);
  const maxSlots = getBoostSlotsForRarity(rarity);
  const boost = db.boostsById.get(boostId);
  if (!boost) {
    return { ok: false, reason: '指定されたブーストが見つかりません' };
  }

  const others = crystal.boosts.filter((_, idx) => idx !== replacingBoostIndex);
  if (replacingBoostIndex === undefined && crystal.boosts.length >= maxSlots) {
    return { ok: false, reason: `この晶花（${rarity}）のブースト枠は最大 ${maxSlots} つです` };
  }

  for (const existingId of others) {
    const existing = db.boostsById.get(existingId);
    if (existing && existing.stat === boost.stat) {
      return { ok: false, reason: '1 つの晶花内に同種のサブ効果は重複装備できません' };
    }
  }
  return { ok: true };
}

export function validateParty(party: PartyPreset, db: GameDatabase): PartyValidationResult {
  const issues: PartyValidationIssue[] = [];
  const seenKioku = new Map<string, string>();
  const seenPortrait = new Map<string, number>();

  for (const slot of party.slots) {
    if (!slot) continue;
    const main = db.charactersById.get(slot.kiokuId);
    if (!main) {
      issues.push({
        position: slot.position,
        severity: 'error',
        code: 'UNKNOWN_KIOKU',
        message: `枠#${slot.position}: 未知のキオクID (${slot.kiokuId})`,
      });
      continue;
    }

    const prevMain = seenKioku.get(slot.kiokuId);
    if (prevMain) {
      issues.push({
        position: slot.position,
        severity: 'error',
        code: 'DUPLICATE_KIOKU',
        message: `枠#${slot.position}: 「${main.japaneseName}」が${prevMain}と重複しています`,
      });
    } else {
      seenKioku.set(slot.kiokuId, `枠#${slot.position}（メイン）`);
    }

    if (slot.support) {
      const support = db.charactersById.get(slot.support.kiokuId);
      if (!support) {
        issues.push({
          position: slot.position,
          severity: 'error',
          code: 'UNKNOWN_SUPPORT',
          message: `枠#${slot.position}: 未知のサポートキオクID (${slot.support.kiokuId})`,
        });
      } else {
        const prevSup = seenKioku.get(support.id);
        if (prevSup) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'DUPLICATE_KIOKU',
            message: `枠#${slot.position}: サポート「${support.japaneseName}」が${prevSup}と重複しています`,
          });
        } else {
          seenKioku.set(support.id, `枠#${slot.position}（サポート）`);
        }

        if (!isSupportConditionMet(main, support)) {
          issues.push({
            position: slot.position,
            severity: 'warning',
            code: 'SUPPORT_CONDITION_MISMATCH',
            message: `枠#${slot.position}: サポート「${support.japaneseName}」は条件不一致（アビリティ無効・ステータス16%のみ加算）`,
          });
        }
      }
    }

    if (slot.portraitId) {
      const portrait = db.portraitsById.get(slot.portraitId);
      if (!portrait) {
        issues.push({
          position: slot.position,
          severity: 'error',
          code: 'UNKNOWN_PORTRAIT',
          message: `枠#${slot.position}: 未知のポートレイトID (${slot.portraitId})`,
        });
      } else {
        const prevPos = seenPortrait.get(portrait.id);
        if (prevPos !== undefined) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'DUPLICATE_PORTRAIT',
            message: `枠#${slot.position}: ポートレイト「${portrait.japaneseName ?? portrait.name}」が枠#${prevPos}と重複しています`,
          });
        } else {
          seenPortrait.set(portrait.id, slot.position);
        }

        if (!isPortraitConditionMet(main, portrait)) {
          issues.push({
            position: slot.position,
            severity: 'warning',
            code: 'PORTRAIT_CONDITION_MISMATCH',
            message: `枠#${slot.position}: ポートレイト「${portrait.japaneseName ?? portrait.name}」は条件不一致（アビリティ無効・ステータスのみ加算）`,
          });
        }
      }
    }

    if (slot.crystals.length > MAX_CRYSTAL_SLOTS) {
      issues.push({
        position: slot.position,
        severity: 'error',
        code: 'TOO_MANY_CRYSTALS',
        message: `枠#${slot.position}: 晶花が上限（3つ）を超えています`,
      });
    }

    let uniqueCount = 0;
    const seenFamilies = new Set<string>();
    for (const c of slot.crystals) {
      if (c.type === 'unique') {
        uniqueCount++;
        if (c.id !== `unique:${slot.kiokuId}`) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'INVALID_UNIQUE_CRYSTAL',
            message: `枠#${slot.position}: 他キオクの固有晶花は装備できません`,
          });
        }
      } else {
        const shared = db.sharedCrystalsById.get(c.id);
        if (!shared) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'UNKNOWN_CRYSTAL',
            message: `枠#${slot.position}: 未知の晶花ID (${c.id})`,
          });
        } else if (seenFamilies.has(shared.familyId)) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'DUPLICATE_CRYSTAL_FAMILY',
            message: `枠#${slot.position}: 同系統の晶花「${shared.japaneseName}」が重複しています`,
          });
        } else {
          seenFamilies.add(shared.familyId);
        }
      }

      const rarity = getCrystalRarity(c, db);
      const maxBoosts = getBoostSlotsForRarity(rarity);
      if (c.boosts.length > maxBoosts) {
        issues.push({
          position: slot.position,
          severity: 'error',
          code: 'TOO_MANY_BOOSTS',
          message: `枠#${slot.position}: 晶花（${rarity}）のブースト枠が上限（${maxBoosts}）を超えています`,
        });
      }
      const seenBoostStats = new Set<string>();
      for (const bid of c.boosts) {
        const boost = db.boostsById.get(bid);
        if (!boost) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'UNKNOWN_BOOST',
            message: `枠#${slot.position}: 未知のブーストID (${bid})`,
          });
        } else if (seenBoostStats.has(boost.stat)) {
          issues.push({
            position: slot.position,
            severity: 'error',
            code: 'DUPLICATE_BOOST_STAT',
            message: `枠#${slot.position}: 同一晶花内でブースト「${boost.stat}」が重複しています`,
          });
        } else {
          seenBoostStats.add(boost.stat);
        }
      }
    }

    if (uniqueCount > 1) {
      issues.push({
        position: slot.position,
        severity: 'error',
        code: 'MULTIPLE_UNIQUE_CRYSTALS',
        message: `枠#${slot.position}: 固有晶花（EX）は 1 つまでしか装備できません`,
      });
    }
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}
