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

export interface ParsedCrystalSlot {
  slotIndex: 1 | 2 | 3;
  type: 'unique' | 'shared';
  id: string;
  rarity: 'EX' | 'S' | 'A' | 'B';
  label: string;
  boosts: string[];
  confidence: number;
  isClippedTop?: boolean;
  isClippedBottom?: boolean;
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
  parsedCrystals?: Array<ParsedCrystalSlot | null> | null;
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

export function mergeParsedCrystalSlots(
  prev?: Array<ParsedCrystalSlot | null> | null,
  incoming?: Array<ParsedCrystalSlot | null> | null,
): Array<ParsedCrystalSlot | null> | null {
  if (!prev && !incoming) return null;
  const out: Array<ParsedCrystalSlot | null> = [null, null, null];
  for (let i = 0; i < 3; i++) {
    const a = prev?.[i] ?? null;
    const b = incoming?.[i] ?? null;
    if (!a && !b) {
      out[i] = null;
      continue;
    }
    if (a && !b) {
      out[i] = a;
      continue;
    }
    if (!a && b) {
      out[i] = b;
      continue;
    }
    // Both present
    const prevSlot = a!;
    const nextSlot = b!;
    if (prevSlot.type === nextSlot.type && prevSlot.id === nextSlot.id) {
      if (nextSlot.boosts.length > prevSlot.boosts.length) {
        out[i] = nextSlot;
      } else if (prevSlot.boosts.length > nextSlot.boosts.length) {
        out[i] = prevSlot;
      } else {
        const prevClean = !prevSlot.isClippedTop && !prevSlot.isClippedBottom;
        const nextClean = !nextSlot.isClippedTop && !nextSlot.isClippedBottom;
        out[i] = prevClean && !nextClean ? prevSlot : nextSlot;
      }
    } else {
      const prevClean = !prevSlot.isClippedTop && !prevSlot.isClippedBottom;
      if (nextSlot.isClippedTop && prevClean) {
        out[i] = prevSlot;
      } else {
        out[i] = nextSlot;
      }
    }
  }
  return out;
}

export interface CrystalBuildSlotInfo {
  equipped: EquippedCrystal;
  source: 'parsed' | 'preset';
  slotIndex: 1 | 2 | 3;
}

export function buildCrystalSlotInfos(
  kioku: Kioku,
  crystalSlots: CrystalSlotHint[],
  presetId: DefaultCrystalPresetId,
  db: GameDatabase,
  parsedCrystals?: Array<ParsedCrystalSlot | null> | null,
): CrystalBuildSlotInfo[] {
  const maxSlots = db.crystals.rules.maxEquipSlots || 3;
  const hasUnique = Boolean(kioku.skills.uniqueCrystalis);
  const presetIds = DEFAULT_CRYSTAL_PRESETS[presetId]?.crystalIds ?? [];
  const hasSpeedBoost = db.boostsById.has(DEFAULT_SPEED_BOOST_ID);
  const defaultBoosts = hasSpeedBoost ? [DEFAULT_SPEED_BOOST_ID] : [];

  const slotsOut: Array<CrystalBuildSlotInfo | null> = [null, null, null];
  let hasEquippedUnique = false;
  const usedSharedIds = new Set<string>();
  const usedFamilies = new Set<string>();

  // First pass: apply actually parsed crystals (preserving 0-boosts!)
  if (parsedCrystals) {
    for (let i = 0; i < maxSlots; i++) {
      const pc = parsedCrystals[i];
      if (!pc) continue;
      if (pc.type === 'unique' && hasUnique && !hasEquippedUnique) {
        const validBoosts = pc.boosts.filter((bid) => db.boostsById.has(bid)).slice(0, 3);
        slotsOut[i] = {
          equipped: {
            type: 'unique',
            id: `unique:${kioku.id}`,
            boosts: validBoosts,
          },
          source: 'parsed',
          slotIndex: (i + 1) as 1 | 2 | 3,
        };
        hasEquippedUnique = true;
      } else if (pc.type === 'shared') {
        const shared = db.sharedCrystalsById.get(pc.id);
        if (!shared || usedFamilies.has(shared.familyId)) continue;
        const maxB = shared.rarity === 'S' ? 3 : shared.rarity === 'A' ? 2 : 1;
        const validBoosts = pc.boosts.filter((bid) => db.boostsById.has(bid)).slice(0, maxB);
        slotsOut[i] = {
          equipped: {
            type: 'shared',
            id: shared.id,
            boosts: validBoosts,
          },
          source: 'parsed',
          slotIndex: (i + 1) as 1 | 2 | 3,
        };
        usedSharedIds.add(shared.id);
        usedFamilies.add(shared.familyId);
      }
    }
  }

  // Second pass: fill remaining empty slots from hints + preset
  for (let i = 0; i < Math.min(maxSlots, crystalSlots.length); i++) {
    if (slotsOut[i] !== null) continue;
    const hint = crystalSlots[i];
    if (hint === 'empty') continue;

    if (hint === 'ex' && hasUnique && !hasEquippedUnique) {
      slotsOut[i] = {
        equipped: {
          type: 'unique',
          id: `unique:${kioku.id}`,
          boosts: [...defaultBoosts],
        },
        source: 'preset',
        slotIndex: (i + 1) as 1 | 2 | 3,
      };
      hasEquippedUnique = true;
      continue;
    }

    const nextSharedId = presetIds.find((cid) => {
      if (usedSharedIds.has(cid)) return false;
      const shared = db.sharedCrystalsById.get(cid);
      if (!shared) return false;
      if (usedFamilies.has(shared.familyId)) return false;
      return true;
    });
    if (nextSharedId) {
      const shared = db.sharedCrystalsById.get(nextSharedId)!;
      slotsOut[i] = {
        equipped: {
          type: 'shared',
          id: nextSharedId,
          boosts: [...defaultBoosts],
        },
        source: 'preset',
        slotIndex: (i + 1) as 1 | 2 | 3,
      };
      usedSharedIds.add(nextSharedId);
      usedFamilies.add(shared.familyId);
    }
  }

  return slotsOut.filter((item): item is CrystalBuildSlotInfo => item !== null);
}

export function buildCrystalsFromHints(
  kioku: Kioku,
  crystalSlots: CrystalSlotHint[],
  presetId: DefaultCrystalPresetId,
  db: GameDatabase,
  parsedCrystals?: Array<ParsedCrystalSlot | null> | null,
): EquippedCrystal[] {
  return buildCrystalSlotInfos(kioku, crystalSlots, presetId, db, parsedCrystals).map(
    (item) => item.equipped,
  );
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
    crystals: buildCrystalsFromHints(
      kioku,
      draft.crystalSlots,
      presetId,
      db,
      draft.parsedCrystals,
    ),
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
      const existing = next[idx];
      const sameKioku = Boolean(
        existing && existing.mainKiokuId && existing.mainKiokuId === sl.mainKiokuId,
      );
      const mergedParsedCrystals = sameKioku
        ? mergeParsedCrystalSlots(existing?.parsedCrystals, sl.parsedCrystals)
        : sl.parsedCrystals ?? null;
      next[idx] = {
        ...sl,
        position: (idx + 1) as 1 | 2 | 3 | 4 | 5,
        parsedCrystals: mergedParsedCrystals,
      };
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
