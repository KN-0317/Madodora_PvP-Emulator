import {
  inferSupportGrowthFromBlueDelta,
  normalizeHeartphialLevel,
  normalizeKiokuLevel,
  normalizeMagicLevel,
  verifyOrInferMainHeartphial,
} from './kiokuGrowth';
import type {
  AscensionLevel,
  EquippedCrystal,
  GameDatabase,
  GrowthStatTriple,
  Kioku,
  PartyPreset,
  PartySlot,
  PartySlotSupport,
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

export interface DetailScreenStats {
  white: GrowthStatTriple | null;
  blue: GrowthStatTriple | null;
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
  mainLevel?: number | null;
  mainAscension?: AscensionLevel | null;
  mainMagicLevel?: number | null;
  mainHeartphialLevel?: number | null;
  mainStatsVerified?: boolean | null;
  supportLevel?: number | null;
  supportAscension?: AscensionLevel | null;
  supportMagicLevel?: number | null;
  supportHeartphialLevel?: number | null;
  supportGrowthInferred?: boolean;
  supportGrowthNote?: string | null;
  detailStats?: DetailScreenStats | null;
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

function formatHeartphialRangeText(range: [number, number]): string {
  return range[0] === range[1] ? `心${range[1]}` : `心${range[0]}–${range[1]}`;
}

export function enrichDraftGrowthWithInference(
  draft: AnalyzedSlotDraft,
  db: GameDatabase,
): AnalyzedSlotDraft {
  const mainKioku = draft.mainKiokuId ? db.charactersById.get(draft.mainKiokuId) ?? null : null;
  const portrait = draft.portraitId ? db.portraitsById.get(draft.portraitId) ?? null : null;
  const supportKioku =
    draft.supportKiokuId ? db.charactersById.get(draft.supportKiokuId) ?? null : null;

  let next: AnalyzedSlotDraft = { ...draft };
  const warnings = (draft.warnings ?? []).filter(
    (w) =>
      !w.startsWith('メイン基礎値の検算が一致しません') &&
      !w.startsWith('サポート育成値の逆算に一致する候補がありません'),
  );

  // 1. Main growth self-verification & Heartphial inference
  if (
    mainKioku &&
    typeof draft.mainLevel === 'number' &&
    typeof draft.mainMagicLevel === 'number' &&
    draft.detailStats?.white
  ) {
    const asc = (
      typeof draft.mainAscension === 'number'
        ? Math.max(0, Math.min(5, Math.round(draft.mainAscension)))
        : 5
    ) as AscensionLevel;
    const check = verifyOrInferMainHeartphial(
      mainKioku,
      {
        level: draft.mainLevel,
        ascension: asc,
        magicLevel: draft.mainMagicLevel,
      },
      portrait?.statsMax ?? null,
      draft.detailStats.white,
      draft.detailStats.blue,
      db.growthTables,
    );
    next.mainAscension = asc;
    next.mainHeartphialLevel = check.heartphialLevel;
    next.mainStatsVerified = check.verified;
    if (!check.verified) {
      warnings.push(
        `メイン基礎値の検算が一致しません（OCR 値またはポトレ・凸数・心の器を確認してください）`,
      );
    }
  } else {
    next.mainStatsVerified = null;
  }

  // 2. Support growth inverse-solving from blue (+ΔHP, +ΔATK, +ΔDEF)
  if (
    supportKioku &&
    typeof draft.supportLevel === 'number' &&
    draft.detailStats?.blue
  ) {
    const inferred = inferSupportGrowthFromBlueDelta(
      supportKioku,
      draft.supportLevel,
      draft.detailStats.blue,
      db.growthTables,
    );
    if (inferred.matched) {
      next.supportAscension = inferred.ascension;
      next.supportMagicLevel = inferred.magicLevel;
      next.supportHeartphialLevel = inferred.heartphialLevel;
      next.supportGrowthInferred = true;
      const hfText = formatHeartphialRangeText(inferred.heartphialRange);
      const ambText = inferred.ambiguousCount > 1 && inferred.heartphialRange[0] === inferred.heartphialRange[1]
        ? `（候補${inferred.ambiguousCount}）`
        : '';
      next.supportGrowthNote = `A${inferred.ascension} 魔${inferred.magicLevel} ${hfText}${ambText}`;
    } else {
      next.supportGrowthInferred = false;
      next.supportGrowthNote = null;
      warnings.push(
        `サポート育成値の逆算に一致する候補がありません（サポLv: ${draft.supportLevel} / 青数字を確認してください）`,
      );
    }
  } else if (!supportKioku) {
    next.supportAscension = null;
    next.supportMagicLevel = null;
    next.supportHeartphialLevel = null;
    next.supportGrowthInferred = false;
    next.supportGrowthNote = null;
  }

  next.warnings = warnings;
  return next;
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

  let validSupport: PartySlotSupport | null = null;
  if (supportKioku && supportKioku.characterId !== kioku.characterId) {
    const supAsc = (
      typeof draft.supportAscension === 'number'
        ? Math.max(0, Math.min(5, Math.round(draft.supportAscension)))
        : 5
    ) as AscensionLevel;
    const supLv = normalizeKiokuLevel(draft.supportLevel ?? undefined);
    const supMl = normalizeMagicLevel(draft.supportMagicLevel ?? undefined);
    const supHf = normalizeHeartphialLevel(draft.supportHeartphialLevel ?? undefined);
    validSupport = {
      kiokuId: supportKioku.id,
      ascension: supAsc,
      ...(supLv !== undefined ? { level: supLv } : {}),
      ...(supMl !== undefined ? { magicLevel: supMl } : {}),
      ...(supHf !== undefined ? { heartphialLevel: supHf } : {}),
    };
  }

  const mainAsc = (
    typeof draft.mainAscension === 'number'
      ? Math.max(0, Math.min(5, Math.round(draft.mainAscension)))
      : 5
  ) as AscensionLevel;
  const mainLv = normalizeKiokuLevel(draft.mainLevel ?? undefined);
  const mainMl = normalizeMagicLevel(draft.mainMagicLevel ?? undefined);
  const mainHf = normalizeHeartphialLevel(draft.mainHeartphialLevel ?? undefined);

  return {
    position: draft.position,
    kiokuId: kioku.id,
    ascension: mainAsc,
    ...(mainLv !== undefined ? { level: mainLv } : {}),
    ...(mainMl !== undefined ? { magicLevel: mainMl } : {}),
    ...(mainHf !== undefined ? { heartphialLevel: mainHf } : {}),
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
  db?: GameDatabase,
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

      // Preserve growth/detailStats when a crystal frame arrives after a detail frame (and vice versa)
      const isDetailTab = result.activeTab === 'detail' || sl.detailStats != null || sl.mainLevel != null;
      const sameSupport =
        sameKioku && existing?.supportKiokuId === sl.supportKiokuId;

      const mergedWarnings = isDetailTab
        ? [...(sl.warnings ?? [])]
        : [
            ...((sameKioku ? existing?.warnings : []) ?? []).filter(
              (w) =>
                w.startsWith('メイン基礎値の検算が一致しません') ||
                w.startsWith('サポート育成値の逆算に一致する候補がありません'),
            ),
            ...(sl.warnings ?? []),
          ];

      let merged: AnalyzedSlotDraft = {
        ...sl,
        position: (idx + 1) as 1 | 2 | 3 | 4 | 5,
        parsedCrystals: mergedParsedCrystals,
        mainLevel:
          sl.mainLevel ?? (sameKioku ? existing?.mainLevel ?? null : null),
        mainAscension:
          sl.mainAscension ?? (sameKioku ? existing?.mainAscension ?? null : null),
        mainMagicLevel:
          sl.mainMagicLevel ?? (sameKioku ? existing?.mainMagicLevel ?? null : null),
        mainHeartphialLevel:
          isDetailTab
            ? sl.mainHeartphialLevel ?? null
            : sameKioku
              ? existing?.mainHeartphialLevel ?? null
              : null,
        mainStatsVerified:
          isDetailTab
            ? sl.mainStatsVerified ?? null
            : sameKioku
              ? existing?.mainStatsVerified ?? null
              : null,
        supportLevel:
          sl.supportLevel ?? (sameSupport ? existing?.supportLevel ?? null : null),
        supportAscension:
          sl.supportAscension ?? (sameSupport ? existing?.supportAscension ?? null : null),
        supportMagicLevel:
          sl.supportMagicLevel ?? (sameSupport ? existing?.supportMagicLevel ?? null : null),
        supportHeartphialLevel:
          sl.supportHeartphialLevel ??
          (sameSupport ? existing?.supportHeartphialLevel ?? null : null),
        supportGrowthInferred:
          isDetailTab
            ? Boolean(sl.supportGrowthInferred)
            : sameSupport
              ? Boolean(existing?.supportGrowthInferred)
              : false,
        supportGrowthNote:
          isDetailTab
            ? sl.supportGrowthNote ?? null
            : sameSupport
              ? existing?.supportGrowthNote ?? null
              : null,
        detailStats:
          sl.detailStats ?? (sameKioku ? existing?.detailStats ?? null : null),
        warnings: mergedWarnings,
      };

      if (db) {
        merged = enrichDraftGrowthWithInference(merged, db);
      }

      next[idx] = merged;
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
