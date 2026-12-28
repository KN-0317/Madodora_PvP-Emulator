import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deserializeParty } from '../serialization';
import { validateParty } from '../validation';
import {
  buildCrystalsFromHints,
  buildPartySlotFromDraft,
  DEFAULT_SPEED_BOOST_ID,
  isDefaultPartyName,
  isPartyPresetEmpty,
  mergeAnalyzeResultIntoDrafts,
  mergeParsedCrystalSlots,
  type AnalyzedSlotDraft,
  type ParsedCrystalSlot,
  type ScreenshotAnalyzeResult,
} from '../screenshotImport';
import type {
  CrystalsData,
  GameDatabase,
  GrowthTablesData,
  Kioku,
  MasterData,
  PartyPreset,
  Portrait,
} from '../types';

function loadDbFromDisk(): GameDatabase {
  const root = path.resolve(process.cwd(), 'data');
  const charsRaw = JSON.parse(
    fs.readFileSync(path.join(root, 'characters', 'characters.json'), 'utf8'),
  ) as { characters: Kioku[] } | Kioku[];
  const characters = Array.isArray(charsRaw) ? charsRaw : charsRaw.characters;

  const portraitsRaw = JSON.parse(
    fs.readFileSync(path.join(root, 'portraits', 'portraits.json'), 'utf8'),
  ) as { portraits: Portrait[] } | Portrait[];
  const portraits = Array.isArray(portraitsRaw) ? portraitsRaw : portraitsRaw.portraits;

  const crystals = JSON.parse(
    fs.readFileSync(path.join(root, 'crystals', 'crystals.json'), 'utf8'),
  ) as CrystalsData;

  const master = JSON.parse(
    fs.readFileSync(path.join(root, 'master', 'master.json'), 'utf8'),
  ) as MasterData;

  const growthTables = JSON.parse(
    fs.readFileSync(path.join(root, 'master', 'growth_tables.json'), 'utf8'),
  ) as GrowthTablesData;

  const charactersById = new Map(characters.map((c) => [c.id, c]));
  const portraitsById = new Map(portraits.map((p) => [p.id, p]));
  const sharedCrystalsById = new Map(crystals.sharedAbilities.map((c) => [c.id, c]));
  const sharedCrystalsByFamily = new Map<string, typeof crystals.sharedAbilities>();
  for (const c of crystals.sharedAbilities) {
    const arr = sharedCrystalsByFamily.get(c.familyId) ?? [];
    arr.push(c);
    sharedCrystalsByFamily.set(c.familyId, arr);
  }
  const boostsById = new Map(crystals.boosts.map((b) => [b.id, b]));
  const boostsByStat = new Map<string, typeof crystals.boosts>();
  for (const b of crystals.boosts) {
    const arr = boostsByStat.get(b.stat) ?? [];
    arr.push(b);
    boostsByStat.set(b.stat, arr);
  }

  return {
    characters,
    charactersById,
    portraits,
    portraitsById,
    crystals,
    sharedCrystalsById,
    sharedCrystalsByFamily,
    boostsById,
    boostsByStat,
    master,
    growthTables,
  };
}

function makeDraft(overrides: Partial<AnalyzedSlotDraft> & { position: 1 | 2 | 3 | 4 | 5 }): AnalyzedSlotDraft {
  return {
    mainKiokuId: null,
    mainCandidates: [],
    mainConfidence: 1,
    mainNeedsReview: false,
    portraitId: null,
    portraitCandidates: [],
    portraitConfidence: 1,
    portraitNeedsReview: false,
    supportKiokuId: null,
    supportCandidates: [],
    supportConfidence: 1,
    supportNeedsReview: false,
    crystalSlots: ['generic', 'generic', 'generic'],
    warnings: [],
    ...overrides,
  };
}

describe('screenshotImport helpers', () => {
  const db = loadDbFromDisk();

  it('builds crystals with EX priority, no duplicates, and default SPD+4 boost', () => {
    const tsukasa = db.characters.find((c) => c.japaneseName === '桜語り')!;
    expect(tsukasa.skills.uniqueCrystalis).not.toBeNull();

    const res = buildCrystalsFromHints(tsukasa, ['generic', 'ex', 'generic'], 'enemy_worst', db);
    expect(res).toHaveLength(3);
    expect(res[0]).toEqual({
      type: 'shared',
      id: 'quickstep_s',
      boosts: [DEFAULT_SPEED_BOOST_ID],
    });
    expect(res[1]).toEqual({
      type: 'unique',
      id: `unique:${tsukasa.id}`,
      boosts: [DEFAULT_SPEED_BOOST_ID],
    });
    expect(res[2]).toEqual({
      type: 'shared',
      id: 'indomitable_guard_s',
      boosts: [DEFAULT_SPEED_BOOST_ID],
    });

    // Duplicate 'ex' falls back to next unused shared crystal instead of duplicating EX
    const dupEx = buildCrystalsFromHints(tsukasa, ['ex', 'ex', 'generic'], 'standard', db);
    expect(dupEx.filter((c) => c.type === 'unique')).toHaveLength(1);
    expect(dupEx[1]).toEqual({
      type: 'shared',
      id: 'quickstep_s',
      boosts: [DEFAULT_SPEED_BOOST_ID],
    });
    expect(dupEx[2]).toEqual({
      type: 'shared',
      id: 'indomitable_guard_s',
      boosts: [DEFAULT_SPEED_BOOST_ID],
    });

    // 'none' preset keeps only EX when detected
    const nonePreset = buildCrystalsFromHints(tsukasa, ['generic', 'ex', 'empty'], 'none', db);
    expect(nonePreset).toEqual([
      { type: 'unique', id: `unique:${tsukasa.id}`, boosts: [DEFAULT_SPEED_BOOST_ID] },
    ]);
  });

  it('builds PartySlot and filters invalid same-character support', () => {
    const mami = db.characters.find((c) => c.japaneseName === 'ティロ・フィナーレ')!;
    const portrait = db.portraits.find((p) => p.japaneseName === '慣れない甘さ')!;

    const slot = buildPartySlotFromDraft(
      makeDraft({
        position: 1,
        mainKiokuId: mami.id,
        portraitId: portrait.id,
        supportKiokuId: mami.id, // same character should be rejected
        crystalSlots: ['generic', 'empty', 'generic'],
      }),
      db,
      'enemy_worst',
    );
    expect(slot).not.toBeNull();
    expect(slot?.ascension).toBe(5);
    expect(slot?.portraitId).toBe(portrait.id);
    expect(slot?.support).toBeNull();
    expect(slot?.crystals.map((c) => c.id)).toEqual(['quickstep_s', 'indomitable_guard_s']);
  });

  it('merges party_overview (full replace) and party_detail (out-of-order single slot)', () => {
    const d1 = makeDraft({ position: 1, mainKiokuId: '10010101' });
    const d3 = makeDraft({ position: 3, mainKiokuId: '10020101' });
    const d1Updated = makeDraft({ position: 1, mainKiokuId: '10100101' });

    const detail1: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      slots: [d1],
      warnings: [],
    };
    const detail3: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      slots: [d3],
      warnings: [],
    };
    const detail1Re: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      slots: [d1Updated],
      warnings: [],
    };

    let drafts: Array<AnalyzedSlotDraft | null> = [null, null, null, null, null];
    drafts = mergeAnalyzeResultIntoDrafts(drafts, detail3);
    expect(drafts[2]?.mainKiokuId).toBe('10020101');
    expect(drafts[0]).toBeNull();

    drafts = mergeAnalyzeResultIntoDrafts(drafts, detail1);
    expect(drafts[0]?.mainKiokuId).toBe('10010101');
    expect(drafts[2]?.mainKiokuId).toBe('10020101');

    drafts = mergeAnalyzeResultIntoDrafts(drafts, detail1Re);
    expect(drafts[0]?.mainKiokuId).toBe('10100101');
    expect(drafts[2]?.mainKiokuId).toBe('10020101');

    const overview: ScreenshotAnalyzeResult = {
      screenType: 'party_overview',
      suggestedSide: 'ally',
      partyName: '葉月ふう月咲',
      slots: [makeDraft({ position: 1, mainKiokuId: '10050201' }), null, null, null, null],
      warnings: [],
    };
    drafts = mergeAnalyzeResultIntoDrafts(drafts, overview);
    expect(drafts[0]?.mainKiokuId).toBe('10050201');
    expect(drafts[2]).toBeNull();
  });

  it('detects empty presets and default party names', () => {
    const empty: PartyPreset = {
      schemaVersion: 1,
      name: '味方編成 1',
      updatedAt: '2026-01-01T00:00:00.000Z',
      slots: [null, null, null, null, null],
    };
    expect(isPartyPresetEmpty(empty)).toBe(true);
    expect(isDefaultPartyName('味方編成 1')).toBe(true);
    expect(isDefaultPartyName('相手編成 10')).toBe(true);
    expect(isDefaultPartyName('葉月ふう月咲')).toBe(false);
    expect(isDefaultPartyName('いつもの')).toBe(false);

    const nonEmpty: PartyPreset = {
      ...empty,
      slots: [
        { position: 1, kiokuId: '10020101', ascension: 5, support: null, portraitId: null, crystals: [] },
        null,
        null,
        null,
        null,
      ],
    };
    expect(isPartyPresetEmpty(nonEmpty)).toBe(false);
  });

  it('merges top/bottom crystal tab captures for the same Kioku and restores all 3 crystals & 9 boosts', () => {
    const hazuki = db.characters.find((c) => c.japaneseName === 'サンダー・トレント')!;

    const topCrystals: Array<ParsedCrystalSlot | null> = [
      {
        slotIndex: 1,
        type: 'shared',
        id: 'quickstep_s',
        rarity: 'S',
        label: '瞬速++',
        boosts: ['boost_max_hp_flat_r1', 'boost_spd_flat_r4', 'boost_hp_recovery_amount_percent_r2'],
        confidence: 1,
        isClippedTop: false,
        isClippedBottom: false,
      },
      {
        slotIndex: 2,
        type: 'shared',
        id: 'mana_infusion_s',
        rarity: 'S',
        label: '魔填++',
        boosts: ['boost_atk_flat_r9', 'boost_spd_flat_r4'],
        confidence: 1,
        isClippedTop: false,
        isClippedBottom: true,
      },
      null,
    ];
    const botCrystals: Array<ParsedCrystalSlot | null> = [
      null,
      {
        slotIndex: 2,
        type: 'shared',
        id: 'mana_infusion_s',
        rarity: 'S',
        label: '魔填++',
        boosts: ['boost_atk_flat_r9', 'boost_spd_flat_r4', 'boost_debuff_hit_rate_percent_r5'],
        confidence: 1,
        isClippedTop: true,
        isClippedBottom: false,
      },
      {
        slotIndex: 3,
        type: 'shared',
        id: 'swift_grace_s',
        rarity: 'S',
        label: '天恵・迅++',
        boosts: ['boost_spd_flat_r4', 'boost_atk_flat_r1', 'boost_hp_recovery_amount_percent_r5'],
        confidence: 1,
        isClippedTop: false,
        isClippedBottom: false,
      },
    ];

    const resTop: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      activeTab: 'crystal',
      slots: [makeDraft({ position: 2, mainKiokuId: hazuki.id, parsedCrystals: topCrystals })],
      warnings: [],
    };
    const resBot: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      activeTab: 'crystal',
      slots: [makeDraft({ position: 2, mainKiokuId: hazuki.id, parsedCrystals: botCrystals })],
      warnings: [],
    };

    let drafts: Array<AnalyzedSlotDraft | null> = [null, null, null, null, null];
    drafts = mergeAnalyzeResultIntoDrafts(drafts, resTop);
    drafts = mergeAnalyzeResultIntoDrafts(drafts, resBot);

    const slot = buildPartySlotFromDraft(drafts[1]!, db, 'enemy_worst')!;
    expect(slot.crystals).toHaveLength(3);
    expect(slot.crystals[0].id).toBe('quickstep_s');
    expect(slot.crystals[0].boosts).toEqual([
      'boost_max_hp_flat_r1',
      'boost_spd_flat_r4',
      'boost_hp_recovery_amount_percent_r2',
    ]);
    expect(slot.crystals[1].id).toBe('mana_infusion_s');
    expect(slot.crystals[1].boosts).toEqual([
      'boost_atk_flat_r9',
      'boost_spd_flat_r4',
      'boost_debuff_hit_rate_percent_r5',
    ]);
    expect(slot.crystals[2].id).toBe('swift_grace_s');
    expect(slot.crystals[2].boosts).toEqual([
      'boost_spd_flat_r4',
      'boost_atk_flat_r1',
      'boost_hp_recovery_amount_percent_r5',
    ]);
  });

  it('preserves 0-boost parsed crystals, discards old crystals on Kioku switch, and fills only missing slots without duplicates', () => {
    const tsukasa = db.characters.find((c) => c.japaneseName === '桜語り')!;
    const homura = db.characters.find((c) => c.japaneseName === '時間停止攻撃')!;

    const tsukasaParsed: Array<ParsedCrystalSlot | null> = [
      null,
      {
        slotIndex: 2,
        type: 'shared',
        id: 'focused_guard_s',
        rarity: 'S',
        label: '攻勢・堅++',
        boosts: [],
        confidence: 1,
      },
      {
        slotIndex: 3,
        type: 'unique',
        id: tsukasa.id,
        rarity: 'EX',
        label: tsukasa.skills.uniqueCrystalis!.japaneseName!,
        boosts: ['boost_def_flat_r5', 'boost_spd_flat_r4', 'boost_break_effect_percent_r3'],
        confidence: 1,
      },
    ];

    const built = buildCrystalsFromHints(
      tsukasa,
      ['generic', 'generic', 'generic'],
      'enemy_worst',
      db,
      tsukasaParsed,
    );
    expect(built).toHaveLength(3);
    // Missing slot 1 filled from preset (quickstep_s + SPD+4)
    expect(built[0]).toEqual({
      type: 'shared',
      id: 'quickstep_s',
      boosts: [DEFAULT_SPEED_BOOST_ID],
    });
    // Slot 2 keeps 0 boosts (NOT overwritten with SPD+4)
    expect(built[1]).toEqual({
      type: 'shared',
      id: 'focused_guard_s',
      boosts: [],
    });
    // Slot 3 keeps EX + exact 3 boosts
    expect(built[2]).toEqual({
      type: 'unique',
      id: `unique:${tsukasa.id}`,
      boosts: ['boost_def_flat_r5', 'boost_spd_flat_r4', 'boost_break_effect_percent_r3'],
    });

    // Different Kioku on same position discards previous parsedCrystals
    let drafts = mergeAnalyzeResultIntoDrafts([null, null, null, null, null], {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      activeTab: 'crystal',
      slots: [makeDraft({ position: 1, mainKiokuId: tsukasa.id, parsedCrystals: tsukasaParsed })],
      warnings: [],
    });
    drafts = mergeAnalyzeResultIntoDrafts(drafts, {
      screenType: 'party_detail',
      suggestedSide: 'enemy',
      activeTab: 'detail',
      slots: [makeDraft({ position: 1, mainKiokuId: homura.id, parsedCrystals: null })],
      warnings: [],
    });
    expect(drafts[0]?.mainKiokuId).toBe(homura.id);
    expect(drafts[0]?.parsedCrystals).toBeNull();

    // mergeParsedCrystalSlots prefers clean non-clipped entry when boost counts tie
    const merged = mergeParsedCrystalSlots(
      [
        {
          slotIndex: 1,
          type: 'shared',
          id: 'quickstep_s',
          rarity: 'S',
          label: '瞬速++',
          boosts: ['boost_spd_flat_r4'],
          confidence: 1,
          isClippedTop: false,
          isClippedBottom: false,
        },
        null,
        null,
      ],
      [
        {
          slotIndex: 1,
          type: 'shared',
          id: 'quickstep_s',
          rarity: 'S',
          label: '瞬速++',
          boosts: ['boost_atk_flat_r9'],
          confidence: 1,
          isClippedTop: true,
          isClippedBottom: false,
        },
        null,
        null,
      ],
    );
    expect(merged?.[0]?.boosts).toEqual(['boost_spd_flat_r4']);
  });

  it('produces valid unique EX crystal IDs and auto-repairs legacy saved unique IDs on deserialize', () => {
    const tsukasa = db.characters.find((c) => c.japaneseName === '桜語り')!;
    const homura = db.characters.find((c) => c.japaneseName === '時間停止攻撃')!;

    const slot = buildPartySlotFromDraft(
      makeDraft({
        position: 1,
        mainKiokuId: tsukasa.id,
        crystalSlots: ['ex', 'empty', 'empty'],
        parsedCrystals: [
          {
            slotIndex: 1,
            type: 'unique',
            id: tsukasa.id,
            rarity: 'EX',
            label: tsukasa.skills.uniqueCrystalis!.japaneseName!,
            boosts: ['boost_spd_flat_r4'],
            confidence: 1,
          },
          null,
          null,
        ],
      }),
      db,
      'none',
    )!;
    const party: PartyPreset = {
      schemaVersion: 1,
      name: 'テスト',
      updatedAt: '2026-01-01T00:00:00.000Z',
      slots: [slot, null, null, null, null],
    };
    const validation = validateParty(party, db);
    expect(validation.valid).toBe(true);
    expect(validation.issues).toEqual([]);

    // Legacy self unique ID (missing "unique:" prefix) is auto-repaired
    const repaired = deserializeParty({
      schemaVersion: 1,
      name: '旧保存',
      updatedAt: '2026-01-01T00:00:00.000Z',
      slots: [
        {
          position: 1,
          kiokuId: tsukasa.id,
          ascension: 5,
          support: null,
          portraitId: null,
          crystals: [{ type: 'unique', id: tsukasa.id, boosts: ['boost_spd_flat_r4'] }],
        },
        {
          position: 2,
          kiokuId: homura.id,
          ascension: 5,
          support: null,
          portraitId: null,
          crystals: [{ type: 'unique', id: tsukasa.id, boosts: [] }],
        },
      ],
    });
    expect(repaired.slots[0]?.crystals[0].id).toBe(`unique:${tsukasa.id}`);
    // Other Kioku's unique ID is NOT rewritten so validation still catches it
    expect(repaired.slots[1]?.crystals[0].id).toBe(tsukasa.id);
    const repairedValidation = validateParty(repaired, db);
    expect(repairedValidation.valid).toBe(false);
    expect(repairedValidation.issues.map((i) => i.code)).toEqual(['INVALID_UNIQUE_CRYSTAL']);
  });

  it('merges detail growth + crystal frames in either order and infers support growth (TIP-16)', () => {
    const db = loadDbFromDisk();
    const detailRes: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'ally',
      activeTab: 'detail',
      slots: [
        makeDraft({
          position: 1,
          mainKiokuId: '11250101', // ヴァンパイアファング
          portraitId: '117_home_sweet_homebound', // 帰ろう、わたしたちの家へ
          supportKiokuId: '10720101', // ディスクリート・レーザー ★4
          mainLevel: 150,
          mainAscension: 5,
          mainMagicLevel: 140,
          supportLevel: 147,
          detailStats: {
            white: { hp: 12057, atk: 3519, def: 5304 },
            blue: { hp: 1358, atk: 361, def: 571 },
          },
        }),
      ],
      warnings: [],
    };
    const crystalRes: ScreenshotAnalyzeResult = {
      screenType: 'party_detail',
      suggestedSide: 'ally',
      activeTab: 'crystal',
      slots: [
        makeDraft({
          position: 1,
          mainKiokuId: '11250101',
          portraitId: '117_home_sweet_homebound',
          supportKiokuId: '10720101',
          parsedCrystals: [
            {
              slotIndex: 1,
              type: 'shared',
              id: 'indomitable_guard_s',
              rarity: 'S',
              label: '不屈・堅++',
              boosts: ['boost_def_flat_r10'],
              confidence: 1,
            },
            null,
            null,
          ],
        }),
      ],
      warnings: [],
    };

    // Order 1: detail -> crystal
    let d1 = mergeAnalyzeResultIntoDrafts([null, null, null, null, null], detailRes, db);
    d1 = mergeAnalyzeResultIntoDrafts(d1, crystalRes, db);
    expect(d1[0]?.mainStatsVerified).toBe(true);
    expect(d1[0]?.supportGrowthInferred).toBe(true);
    expect(d1[0]?.supportMagicLevel).toBe(122);
    expect(d1[0]?.supportHeartphialLevel).toBe(8);
    expect(d1[0]?.parsedCrystals?.[0]?.id).toBe('indomitable_guard_s');

    // Order 2: crystal -> detail
    let d2 = mergeAnalyzeResultIntoDrafts([null, null, null, null, null], crystalRes, db);
    d2 = mergeAnalyzeResultIntoDrafts(d2, detailRes, db);
    expect(d2[0]?.mainStatsVerified).toBe(true);
    expect(d2[0]?.supportMagicLevel).toBe(122);
    expect(d2[0]?.supportHeartphialLevel).toBe(8);
    expect(d2[0]?.parsedCrystals?.[0]?.id).toBe('indomitable_guard_s');

    // Build PartySlot carries main & support growth fields cleanly
    const built = buildPartySlotFromDraft(d1[0]!, db, 'none')!;
    expect(built.level).toBe(150);
    expect(built.ascension).toBe(5);
    expect(built.magicLevel).toBeUndefined(); // 140 MAX omitted
    expect(built.heartphialLevel).toBeUndefined(); // 50 MAX omitted
    expect(built.support).toEqual({
      kiokuId: '10720101',
      ascension: 5,
      level: 147,
      magicLevel: 122,
      heartphialLevel: 8,
    });
  });
});
