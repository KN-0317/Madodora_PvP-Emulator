import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCrystalsFromHints,
  buildPartySlotFromDraft,
  DEFAULT_SPEED_BOOST_ID,
  isDefaultPartyName,
  isPartyPresetEmpty,
  mergeAnalyzeResultIntoDrafts,
  type AnalyzedSlotDraft,
  type ScreenshotAnalyzeResult,
} from '../screenshotImport';
import type {
  CrystalsData,
  GameDatabase,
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
      id: tsukasa.id,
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
      { type: 'unique', id: tsukasa.id, boosts: [DEFAULT_SPEED_BOOST_ID] },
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
});
