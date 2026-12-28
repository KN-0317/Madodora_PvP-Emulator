import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateBattle } from '../battle';
import { detectAndParseImportJson } from '../serialization';
import type { PartyPreset } from '../types';
import { validateParty } from '../validation';
import { loadDatabaseFromDisk } from './testDb';

const db = loadDatabaseFromDisk();

function assertAllReferencesExist(party: PartyPreset): void {
  for (const slot of party.slots) {
    expect(slot).not.toBeNull();
    if (!slot) continue;
    expect(db.charactersById.has(slot.kiokuId)).toBe(true);
    if (slot.support) {
      expect(db.charactersById.has(slot.support.kiokuId)).toBe(true);
    }
    if (slot.portraitId) {
      expect(db.portraitsById.has(slot.portraitId)).toBe(true);
    }
    for (const c of slot.crystals) {
      if (c.type === 'shared') {
        expect(db.sharedCrystalsById.has(c.id)).toBe(true);
      }
      for (const boostId of c.boosts) {
        expect(db.boostsById.has(boostId)).toBe(true);
      }
    }
  }
}

describe('sample_pvp_matchup.json', () => {
  it('parses as matchup, validates cleanly, references existing IDs, and simulates', () => {
    const samplePath = path.resolve(
      process.cwd(),
      'data',
      'samples',
      'sample_pvp_matchup.json',
    );
    const raw = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
    const parsed = detectAndParseImportJson(raw);

    expect(parsed.kind).toBe('matchup');
    if (parsed.kind !== 'matchup') return;

    assertAllReferencesExist(parsed.ally);
    assertAllReferencesExist(parsed.enemy);

    const allyValidation = validateParty(parsed.ally, db);
    const enemyValidation = validateParty(parsed.enemy, db);
    expect(allyValidation.issues).toEqual([]);
    expect(enemyValidation.issues).toEqual([]);
    expect(allyValidation.valid).toBe(true);
    expect(enemyValidation.valid).toBe(true);

    const result = simulateBattle(db, parsed.ally, parsed.enemy, {
      seed: 1,
      recordLog: true,
    });
    expect(['ally', 'enemy']).toContain(result.winner);
    expect(result.turnsExecuted).toBeGreaterThan(0);
    expect(result.log.length).toBeGreaterThan(0);
  });
});
