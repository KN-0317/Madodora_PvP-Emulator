import type {
  EquippedCrystal,
  GameDatabase,
  Kioku,
  PartyPreset,
  PartySlot,
} from './types';

export type CrystalSlotHint = 'ex' | 'generic' | 'empty';

export interface ImportCandidate {
  id: string;
  label: string;
  score: number;
}

export interface AnalyzedSlotDraft {
  position: 1 | 2 | 3 | 4 | 5;
  mainKiokuId: string | null;
  mainCandidates: ImportCandidate[];
  mainConfidence: number;
  mainNeedsReview: boolean;
  portraitId: string | null;
  portraitCandidates: ImportCandidate[];
  portraitConfidence: number;
  portraitNeedsReview: boolean;
  supportKiokuId: string | null;
  supportCandidates: ImportCandidate[];
  supportConfidence: number;
  supportNeedsReview: boolean;
  crystalSlots: CrystalSlotHint[];
  sourceFilename?: string;
  warnings: string[];
}

export interface ScreenshotAnalyzeResult {
  screenType: 'party_overview' | 'party_detail' | 'unknown';
  suggestedSide: 'ally' | 'enemy';
  activeTab?: 'detail' | 'skill' | 'crystal' | null;
  partyName?: string | null;
  slots: Array<AnalyzedSlotDraft | null>;
  warnings: string[];
  error?: string;
  sourceFilename?: string;
}

export type DefaultCrystalPresetId = 'enemy_worst' | 'standard' | 'none';

export const DEFAULT_SPEED_BOOST_ID = 'boost_spd_flat_r4';

export const DEFAULT_CRYSTAL_PRESETS: Record<
  DefaultCrystalPresetId,
  { label: string; shortLabel: string; crystalIds: string[] }
> = {
  enemy_worst: {
    label: '相手定番（瞬速・不屈・堅牢）',
    shortLabel: '瞬速 / 不屈・堅 / 堅牢・巧',
    crystalIds: ['quickstep_s', 'indomitable_guard_s', 'towering_bulwark_s'],
  },
  standard: {
    label: '味方定番（瞬速・不屈・天恵勇[末尾]）',
    shortLabel: '瞬速 / 不屈・堅 / 天恵・勇',
    crystalIds: ['quickstep_s', 'indomitable_guard_s', 'heroic_grace_s'],
  },
  none: {
    label: '汎用なし（EXのみ）',
    shortLabel: 'EX検知枠のみ装備',
    crystalIds: [],
  },
};

export function buildCrystalsFromHints(
  kioku: Kioku,
  crystalSlots: CrystalSlotHint[],
  presetId: DefaultCrystalPresetId,
  db: GameDatabase,
): EquippedCrystal[] {
  const maxSlots = db.crystals.rules.maxEquipSlots || 3;
  const hasUnique = Boolean(kioku.skills.uniqueCrystalis);
  const presetIds = DEFAULT_CRYSTAL_PRESETS[presetId]?.crystalIds ?? [];
  const hasSpeedBoost = db.boostsById.has(DEFAULT_SPEED_BOOST_ID);
  const defaultBoosts = hasSpeedBoost ? [DEFAULT_SPEED_BOOST_ID] : [];

  const result: EquippedCrystal[] = [];
  let hasEquippedUnique = false;
  const usedSharedIds = new Set<string>();
  const usedFamilies = new Set<string>();

  for (const hint of crystalSlots.slice(0, maxSlots)) {
    if (result.length >= maxSlots) break;
    if (hint === 'empty') continue;

    if (hint === 'ex' && hasUnique && !hasEquippedUnique) {
      result.push({
        type: 'unique',
        id: kioku.id,
        boosts: [...defaultBoosts],
      });
      hasEquippedUnique = true;
      continue;
    }

    // generic (or fallback when EX is unavailable/duplicated)
    const nextSharedId = presetIds.find((cid) => {
      if (usedSharedIds.has(cid)) return false;
      const shared = db.sharedCrystalsById.get(cid);
      if (!shared) return false;
      if (usedFamilies.has(shared.familyId)) return false;
      return true;
    });
    if (nextSharedId) {
      const shared = db.sharedCrystalsById.get(nextSharedId)!;
      result.push({
        type: 'shared',
        id: nextSharedId,
        boosts: [...defaultBoosts],
      });
      usedSharedIds.add(nextSharedId);
      usedFamilies.add(shared.familyId);
    }
  }

  return result;
}

export function buildPartySlotFromDraft(
  draft: AnalyzedSlotDraft,
  db: GameDatabase,
  presetId: DefaultCrystalPresetId,
): PartySlot | null {
  if (!draft.mainKiokuId) return null;
  const kioku = db.charactersById.get(draft.mainKiokuId);
  if (!kioku) return null;

  const validPortraitId =
    draft.portraitId && db.portraitsById.has(draft.portraitId) ? draft.portraitId : null;

  const supportKioku =
    draft.supportKiokuId ? db.charactersById.get(draft.supportKiokuId) ?? null : null;
  const validSupport =
    supportKioku && supportKioku.characterId !== kioku.characterId
      ? { kiokuId: supportKioku.id, ascension: 5 as const }
      : null;

  return {
    position: draft.position,
    kiokuId: kioku.id,
    ascension: 5,
    support: validSupport,
    portraitId: validPortraitId,
    crystals: buildCrystalsFromHints(kioku, draft.crystalSlots, presetId, db),
  };
}

export function mergeAnalyzeResultIntoDrafts(
  prevDrafts: Array<AnalyzedSlotDraft | null>,
  result: ScreenshotAnalyzeResult,
): Array<AnalyzedSlotDraft | null> {
  if (result.screenType === 'party_overview') {
    const next: Array<AnalyzedSlotDraft | null> = [null, null, null, null, null];
    for (let i = 0; i < 5; i++) {
      const sl = result.slots[i];
      if (sl) {
        next[i] = { ...sl, position: (i + 1) as 1 | 2 | 3 | 4 | 5 };
      }
    }
    return next;
  }

  if (result.screenType === 'party_detail') {
    const next = [...prevDrafts];
    while (next.length < 5) next.push(null);
    for (const sl of result.slots) {
      if (!sl) continue;
      const idx = Math.max(0, Math.min(4, sl.position - 1));
      next[idx] = { ...sl, position: (idx + 1) as 1 | 2 | 3 | 4 | 5 };
    }
    return next.slice(0, 5);
  }

  return prevDrafts;
}

export function isPartyPresetEmpty(party: PartyPreset): boolean {
  return party.slots.every((s) => s === null);
}

export function isDefaultPartyName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  return /^(味方|相手)編成\s*\d+$/.test(trimmed);
}
