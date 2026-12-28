import type {
  CrystalsData,
  GameDatabase,
  GrowthTablesData,
  Kioku,
  MasterData,
  Portrait,
} from '../core/types';

export function buildGameDatabase(
  characters: Kioku[],
  portraits: Portrait[],
  crystals: CrystalsData,
  master: MasterData,
  growthTables: GrowthTablesData,
): GameDatabase {
  const charactersById = new Map<string, Kioku>();
  for (const c of characters) charactersById.set(c.id, c);

  const portraitsById = new Map<string, Portrait>();
  for (const p of portraits) portraitsById.set(p.id, p);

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

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`データ読込に失敗しました: ${url} (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export async function loadGameDatabase(): Promise<GameDatabase> {
  const [charsData, portraitsData, crystalsData, masterData, growthTablesData] = await Promise.all([
    fetchJson<{ characters: Kioku[] }>('/data/characters/characters.json'),
    fetchJson<{ portraits: Portrait[] }>('/data/portraits/portraits.json'),
    fetchJson<CrystalsData>('/data/crystals/crystals.json'),
    fetchJson<MasterData>('/data/master/master.json'),
    fetchJson<GrowthTablesData>('/data/master/growth_tables.json'),
  ]);

  return buildGameDatabase(
    charsData.characters,
    portraitsData.portraits,
    crystalsData,
    masterData,
    growthTablesData,
  );
}

export function getImageUrl(webpPath?: string, fallbackPath?: string): string {
  const p = webpPath || fallbackPath || '';
  if (!p) return '';
  return p.startsWith('/') ? p : `/${p}`;
}
