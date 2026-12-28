import fs from 'node:fs';
import path from 'node:path';
import type {
  CrystalsData,
  GameDatabase,
  GrowthTablesData,
  Kioku,
  MasterData,
  Portrait,
} from '../types';

export function buildGameDatabase(
  characters: Kioku[],
  portraits: Portrait[],
  crystals: CrystalsData,
  master: MasterData,
  growthTables: GrowthTablesData,
): GameDatabase {
  const charactersById = new Map<string, Kioku>();
  for (const c of characters) {
    charactersById.set(c.id, c);
  }

  const portraitsById = new Map<string, Portrait>();
  for (const p of portraits) {
    portraitsById.set(p.id, p);
  }

  const sharedCrystalsById = new Map<string, (typeof crystals.sharedAbilities)[number]>();
  const sharedCrystalsByFamily = new Map<string, (typeof crystals.sharedAbilities)[number][]>();
  for (const sc of crystals.sharedAbilities) {
    sharedCrystalsById.set(sc.id, sc);
    const list = sharedCrystalsByFamily.get(sc.familyId) ?? [];
    list.push(sc);
    sharedCrystalsByFamily.set(sc.familyId, list);
  }
  const rarityOrder: Record<string, number> = { S: 0, A: 1, B: 2 };
  for (const list of sharedCrystalsByFamily.values()) {
    list.sort((a, b) => (rarityOrder[a.rarity] ?? 9) - (rarityOrder[b.rarity] ?? 9));
  }

  const boostsById = new Map<string, (typeof crystals.boosts)[number]>();
  const boostsByStat = new Map<string, (typeof crystals.boosts)[number][]>();
  for (const b of crystals.boosts) {
    boostsById.set(b.id, b);
    const list = boostsByStat.get(b.stat) ?? [];
    list.push(b);
    boostsByStat.set(b.stat, list);
  }
  for (const list of boostsByStat.values()) {
    list.sort((a, b) => b.rank - a.rank);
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

export function loadDatabaseFromDisk(): GameDatabase {
  const root = path.resolve(process.cwd(), 'data');
  const charsJson = JSON.parse(fs.readFileSync(path.join(root, 'characters/characters.json'), 'utf8')) as {
    characters: Kioku[];
  };
  const portraitsJson = JSON.parse(fs.readFileSync(path.join(root, 'portraits/portraits.json'), 'utf8')) as {
    portraits: Portrait[];
  };
  const crystalsJson = JSON.parse(
    fs.readFileSync(path.join(root, 'crystals/crystals.json'), 'utf8'),
  ) as CrystalsData;
  const masterJson = JSON.parse(
    fs.readFileSync(path.join(root, 'master/master.json'), 'utf8'),
  ) as MasterData;
  const growthTablesJson = JSON.parse(
    fs.readFileSync(path.join(root, 'master/growth_tables.json'), 'utf8'),
  ) as GrowthTablesData;

  return buildGameDatabase(
    charsJson.characters,
    portraitsJson.portraits,
    crystalsJson,
    masterJson,
    growthTablesJson,
  );
}
