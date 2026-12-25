import { describe, expect, it } from 'vitest';
import {
  canEquipBoost,
  canEquipCrystal,
  isPortraitConditionMet,
  validateParty,
} from '../validation';
import {
  createDefaultPresetsState,
  createEmptyParty,
  deserializeParty,
  detectAndParseImportJson,
  sanitizeFilename,
  serializeAllPresets,
  serializeMatchup,
  serializeParty,
} from '../serialization';
import { loadDatabaseFromDisk } from './testDb';

const db = loadDatabaseFromDisk();

describe('validation rules (Q1-1 .. Q1-4)', () => {
  it('allows same characterId different Kioku, forbids duplicate same kiokuId across main/support', () => {
    const party = createEmptyParty('重複テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: '10010101', // ルクス☆マギカ (Madoka)
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    party.slots[1] = {
      position: 2,
      kiokuId: '10010301', // プルウィア☆ノイヤー (Madoka - different Kioku OK)
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    expect(validateParty(party, db).valid).toBe(true);

    // Same kiokuId as support should fail
    party.slots[1].support = { kiokuId: '10010101', ascension: 5 };
    const res = validateParty(party, db);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'DUPLICATE_KIOKU')).toBe(true);
  });

  it('forbids duplicate portraitId within the same party', () => {
    const party = createEmptyParty('ポートレイト重複テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: '10010101',
      ascension: 5,
      support: null,
      portraitId: '001_dance_magica',
      crystals: [],
    };
    party.slots[1] = {
      position: 2,
      kiokuId: '10020101',
      ascension: 5,
      support: null,
      portraitId: '001_dance_magica',
      crystals: [],
    };
    const res = validateParty(party, db);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'DUPLICATE_PORTRAIT')).toBe(true);
  });

  it('checks portrait character condition (Ultimate Madoka)', () => {
    const ultPortrait = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.condition?.type === 'character'),
    );
    expect(ultPortrait).toBeDefined();
    const ultMadoka = db.charactersById.get('11370101')!;
    const normalMadoka = db.charactersById.get('10010101')!;
    expect(isPortraitConditionMet(ultMadoka, ultPortrait!)).toBe(true);
    expect(isPortraitConditionMet(normalMadoka, ultPortrait!)).toBe(false);
  });

  it('enforces crystal slot cap, unique EX rules, and shared family uniqueness', () => {
    const slot = {
      position: 1 as const,
      kiokuId: '10020101',
      ascension: 5 as const,
      support: null,
      portraitId: null,
      crystals: [
        { type: 'unique' as const, id: 'unique:10020101', boosts: [] },
        { type: 'shared' as const, id: 'quickstep_s', boosts: [] },
      ],
    };

    // Other character's unique EX forbidden
    expect(canEquipCrystal(slot, { type: 'unique', id: 'unique:10010101' }, db).ok).toBe(false);
    // Second unique EX forbidden
    expect(canEquipCrystal(slot, { type: 'unique', id: 'unique:10020101' }, db).ok).toBe(false);
    // Same family different rarity forbidden
    expect(canEquipCrystal(slot, { type: 'shared', id: 'quickstep_a' }, db).ok).toBe(false);
    // Different family OK for 3rd slot
    expect(canEquipCrystal(slot, { type: 'shared', id: 'direct_hit_s' }, db).ok).toBe(true);
    // Replacing quickstep_s with quickstep_a OK
    expect(canEquipCrystal(slot, { type: 'shared', id: 'quickstep_a' }, db, 1).ok).toBe(true);

    // 4th crystal forbidden
    slot.crystals.push({ type: 'shared', id: 'direct_hit_s', boosts: [] });
    expect(canEquipCrystal(slot, { type: 'shared', id: 'chaos_s' }, db).ok).toBe(false);
  });

  it('enforces boost slot counts (B=1, A=2, S/EX=3) and no duplicate stat per crystal', () => {
    const bCrystal = { type: 'shared' as const, id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] };
    expect(canEquipBoost(bCrystal, 'boost_atk_flat_r10', db).ok).toBe(false); // B allows 1

    const aCrystal = { type: 'shared' as const, id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] };
    expect(canEquipBoost(aCrystal, 'boost_spd_flat_r3', db).ok).toBe(false); // duplicate stat
    expect(canEquipBoost(aCrystal, 'boost_atk_flat_r10', db).ok).toBe(true); // A allows 2

    const sCrystal = {
      type: 'shared' as const,
      id: 'quickstep_s',
      boosts: ['boost_spd_flat_r4', 'boost_atk_flat_r10'],
    };
    expect(canEquipBoost(sCrystal, 'boost_def_flat_r10', db).ok).toBe(true); // S allows 3
  });
});

describe('serialization round-trip (Q3-3 / Q6-4)', () => {
  it('round-trips single party with sparse positions, matchup, and all 20 presets', () => {
    const party = createEmptyParty('光速/ブレイク:編成?');
    party.slots[0] = {
      position: 1,
      kiokuId: '10020101',
      ascension: 5,
      support: { kiokuId: '10100101', ascension: 5 },
      portraitId: '014_orbit_of_sora',
      crystals: [
        { type: 'unique', id: 'unique:10020101', boosts: ['boost_spd_flat_r4'] },
      ],
    };
    party.slots[3] = {
      position: 4,
      kiokuId: '10030101',
      ascension: 2,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const serialized = serializeParty(party);
    expect(serialized.slots).toHaveLength(2);
    expect(serialized.slots[1].position).toBe(4);

    const restored = deserializeParty(serialized);
    expect(restored.slots).toHaveLength(5);
    expect(restored.slots[0]?.kiokuId).toBe('10020101');
    expect(restored.slots[1]).toBeNull();
    expect(restored.slots[3]?.kiokuId).toBe('10030101');
    expect(restored.slots[3]?.ascension).toBe(2);

    const enemy = createEmptyParty('防衛テスト');
    const matchup = serializeMatchup(party, enemy);
    const parsedMatchup = detectAndParseImportJson(matchup);
    expect(parsedMatchup.kind).toBe('matchup');

    const workspace = createDefaultPresetsState();
    workspace.allies[2] = party;
    const bundle = serializeAllPresets(workspace);
    const parsedBundle = detectAndParseImportJson(bundle);
    expect(parsedBundle.kind).toBe('all_presets');
    if (parsedBundle.kind === 'all_presets') {
      expect(parsedBundle.state.allies).toHaveLength(10);
      expect(parsedBundle.state.enemies).toHaveLength(10);
      expect(parsedBundle.state.allies[2].slots[3]?.kiokuId).toBe('10030101');
    }

    expect(sanitizeFilename('光速/ブレイク:編成?')).toBe('光速_ブレイク_編成_.json');
  });
});
