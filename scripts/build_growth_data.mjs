#!/usr/bin/env node
/**
 * Offline builder for Kioku growth tables (Level, Magic Level, Heartphial).
 *
 * Reads:
 *   - data/raw_wiki/growth/Heartphial.md
 *   - data/raw_wiki/growth/Magic Level.md
 *   - data/raw_wiki/growth/kusodora_data.csv
 *   - data/characters/characters.json (Lv.1 / Lv.160 source of truth & strict cross-validation)
 *
 * Outputs:
 *   - data/master/kioku_level_breakpoints.csv
 *   - data/master/growth_tables.json
 *
 * Usage:
 *   node scripts/build_growth_data.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const HEARTPHIAL_PATH = path.join(REPO_ROOT, 'data/raw_wiki/growth/Heartphial.md');
const MAGIC_LEVEL_PATH = path.join(REPO_ROOT, 'data/raw_wiki/growth/Magic Level.md');
const KUSODORA_CSV_PATH = path.join(REPO_ROOT, 'data/raw_wiki/growth/kusodora_data.csv');
const CHARACTERS_PATH = path.join(REPO_ROOT, 'data/characters/characters.json');
const BREAKPOINTS_CSV_OUT = path.join(REPO_ROOT, 'data/master/kioku_level_breakpoints.csv');
const OUTPUT_PATH = path.join(REPO_ROOT, 'data/master/growth_tables.json');

const KUSODORA_NAME_ALIASES = {
  撹拌のドッペル: '攪拌のドッペル',
  'エボルツィオーネ・プレゼンテ': 'エヴォルツィオーネ・プレゼンテ',
};

function parseHeartphialMarkdown(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  let current = null;

  for (const line of lines) {
    if (line.startsWith('|Level|Reward|')) {
      if (current) tables.push(current);
      current = [];
      continue;
    }
    if (current !== null) {
      if (!line.startsWith('|')) {
        tables.push(current);
        current = null;
        continue;
      }
      if (line.startsWith('|---')) continue;
      const cols = line.slice(1, -1).split('|').map((s) => s.trim());
      if (cols.length >= 2) {
        current.push({ level: Number(cols[0]), reward: cols[1] });
      }
    }
  }
  if (current) tables.push(current);

  if (tables.length !== 2) {
    throw new Error(`Expected 2 Heartphial tables in Heartphial.md, found ${tables.length}`);
  }

  const buildCumulative = (rows, label) => {
    if (rows.length !== 50) {
      throw new Error(`Heartphial "${label}" table expected 50 rows, got ${rows.length}`);
    }
    const cumulative = [{ hp: 0, atk: 0, def: 0 }];
    let hp = 0;
    let atk = 0;
    let def = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.level !== i + 1) {
        throw new Error(`Heartphial "${label}" row ${i} expected level ${i + 1}, got ${row.level}`);
      }
      const mHp = row.reward.match(/Increases HP by (\d+)/);
      const mAtk = row.reward.match(/ATK \+(\d+)/);
      const mDef = row.reward.match(/DEF \+(\d+)/);
      if (mHp) hp += Number(mHp[1]);
      if (mAtk) atk += Number(mAtk[1]);
      if (mDef) def += Number(mDef[1]);
      cumulative.push({ hp, atk, def });
    }
    return cumulative;
  };

  const standard = buildCumulative(tables[0], 'standard');
  const noPortrait = buildCumulative(tables[1], 'noPortrait');

  if (standard[50].hp !== 270 || standard[50].atk !== 120 || standard[50].def !== 120) {
    throw new Error(`Unexpected Heartphial standard Lv.50 totals: ${JSON.stringify(standard[50])}`);
  }
  if (noPortrait[50].hp !== 450 || noPortrait[50].atk !== 120 || noPortrait[50].def !== 120) {
    throw new Error(`Unexpected Heartphial noPortrait Lv.50 totals: ${JSON.stringify(noPortrait[50])}`);
  }

  return { standard, noPortrait };
}

function parseMagicLevelMarkdown(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const rows = [];

  for (const line of lines) {
    if (!/^\|\d+\|/.test(line)) continue;
    const cols = line.slice(1, -1).split('|').map((s) => s.trim());
    if (cols.length < 3) continue;
    rows.push({
      level: Number(cols[0]),
      r34: cols[1],
      r5: cols[2],
    });
  }

  if (rows.length !== 140) {
    throw new Error(`Expected 140 Magic Level rows in Magic Level.md, got ${rows.length}`);
  }

  const buildCumulative = (field, label) => {
    const cumulative = [{ hp: 0, atk: 0, def: 0, critRate: 0, critDmg: 0 }];
    let hp = 0;
    let atk = 0;
    let def = 0;
    let critRateTenths = 0;
    let critDmgTenths = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.level !== i + 1) {
        throw new Error(`Magic Level "${label}" row ${i} expected level ${i + 1}, got ${row.level}`);
      }
      const txt = row[field];
      let m;
      if ((m = txt.match(/^HP \+(\d+)$/))) {
        hp += Number(m[1]);
      } else if ((m = txt.match(/^ATK \+(\d+)$/))) {
        atk += Number(m[1]);
      } else if ((m = txt.match(/^DEF \+(\d+)$/))) {
        def += Number(m[1]);
      } else if ((m = txt.match(/^CRT \+([0-9.]+)%$/))) {
        critRateTenths += Math.round(Number(m[1]) * 10);
      } else if ((m = txt.match(/^Increases critical DMG by ([0-9.]+)%\.?$/))) {
        critDmgTenths += Math.round(Number(m[1]) * 10);
      }
      // Skill level up entries do not alter base stats.
      cumulative.push({
        hp,
        atk,
        def,
        critRate: critRateTenths / 10,
        critDmg: critDmgTenths / 10,
      });
    }
    return cumulative;
  };

  return {
    rarity34: buildCumulative('r34', 'rarity34'),
    rarity5: buildCumulative('r5', 'rarity5'),
  };
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function parseOptionalInt(raw) {
  const s = (raw ?? '').trim().replace(/,/g, '');
  if (!s || s === '-') return null;
  const v = Number(s);
  if (!Number.isFinite(v)) {
    throw new Error(`Invalid integer value in kusodora_data.csv: "${raw}"`);
  }
  return Math.round(v);
}

function parseKusodoraCsv(csvText) {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    throw new Error('kusodora_data.csv has no data rows');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const idx = Object.fromEntries(headers.map((h, i) => [h, i]));
  const required = [
    'キオク名',
    'HP_120', '攻撃力_120', '防御力_120',
    'HP_140', '攻撃力_140', '防御力_140',
  ];
  for (const col of required) {
    if (idx[col] === undefined) {
      throw new Error(`Missing required column in kusodora_data.csv: ${col}`);
    }
  }

  const byJapaneseName = new Map();
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]);
    const rawName = (cols[idx['キオク名']] ?? '').trim();
    if (!rawName) continue;
    const normalizedName = KUSODORA_NAME_ALIASES[rawName] ?? rawName;
    if (byJapaneseName.has(normalizedName)) {
      throw new Error(`Duplicate Kioku name in kusodora_data.csv: "${normalizedName}" (row ${r + 1})`);
    }
    byJapaneseName.set(normalizedName, {
      rowNum: r + 1,
      rawName,
      lv120: {
        hp: parseOptionalInt(cols[idx['HP_120']]),
        atk: parseOptionalInt(cols[idx['攻撃力_120']]),
        def: parseOptionalInt(cols[idx['防御力_120']]),
      },
      lv140: {
        hp: parseOptionalInt(cols[idx['HP_140']]),
        atk: parseOptionalInt(cols[idx['攻撃力_140']]),
        def: parseOptionalInt(cols[idx['防御力_140']]),
      },
    });
  }
  return byJapaneseName;
}

function buildKiokuLevelsAndBreakpointsRows(characters, kusodoraMap) {
  const sortedChars = [...characters].sort((a, b) => {
    if (b.rarity !== a.rarity) return b.rarity - a.rarity;
    return a.id.localeCompare(b.id);
  });

  const kiokuLevels = {};
  const csvRows = [];
  const sourceCounts = {
    source120: {},
    source140: {},
  };

  for (const c of sortedChars) {
    const lv1 = {
      hp: c.stats.base.hp,
      atk: c.stats.base.atk,
      def: c.stats.base.def,
    };
    const lv160 = {
      hp: c.stats.level.hp,
      atk: c.stats.level.atk,
      def: c.stats.level.def,
    };

    const row = kusodoraMap.get(c.japaneseName);

    let lv140;
    let source140;
    if (
      row &&
      row.lv140.hp !== null &&
      row.lv140.atk !== null &&
      row.lv140.def !== null
    ) {
      lv140 = { hp: row.lv140.hp, atk: row.lv140.atk, def: row.lv140.def };
      source140 = 'kusodora_data';
    } else {
      lv140 = {
        hp: Math.round((lv160.hp * 29) / 31),
        atk: Math.round((lv160.atk * 10) / 11),
        def: Math.round((lv160.def * 10) / 11),
      };
      source140 = 'estimated_from_160';
    }

    let lv120;
    let source120;
    if (
      row &&
      row.lv120.hp !== null &&
      row.lv120.atk !== null &&
      row.lv120.def !== null
    ) {
      lv120 = { hp: row.lv120.hp, atk: row.lv120.atk, def: row.lv120.def };
      source120 = 'kusodora_data';
    } else {
      lv120 = {
        hp: Math.round((lv140.hp * 27) / 29),
        atk: Math.round((lv140.atk * 9) / 10),
        def: Math.round((lv140.def * 9) / 10),
      };
      source120 = 'estimated_from_160';
    }

    sourceCounts.source120[source120] = (sourceCounts.source120[source120] ?? 0) + 1;
    sourceCounts.source140[source140] = (sourceCounts.source140[source140] ?? 0) + 1;

    kiokuLevels[c.id] = {
      lv1,
      lv120,
      lv140,
      lv160,
      source120,
      source140,
    };

    csvRows.push([
      c.id,
      c.rarity,
      c.japaneseName,
      lv1.hp, lv1.atk, lv1.def,
      lv120.hp, lv120.atk, lv120.def,
      lv140.hp, lv140.atk, lv140.def,
      lv160.hp, lv160.atk, lv160.def,
      source120,
      source140,
    ]);
  }

  // Flag any unmatched rows in kusodora_data.csv
  const knownNames = new Set(characters.map((c) => c.japaneseName));
  const unmatched = [];
  for (const [name, entry] of kusodoraMap.entries()) {
    if (!knownNames.has(name)) {
      unmatched.push(`row ${entry.rowNum}: "${entry.rawName}"`);
    }
  }
  if (unmatched.length > 0) {
    throw new Error(`Unmatched Kioku name(s) in kusodora_data.csv:\n  - ${unmatched.join('\n  - ')}`);
  }

  return { kiokuLevels, csvRows, sourceCounts };
}

function escapeCsvCell(val) {
  const s = String(val);
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function writeBreakpointsCsv(csvRows) {
  const header = [
    'id', 'rarity', 'japaneseName',
    'hp1', 'atk1', 'def1',
    'hp120', 'atk120', 'def120',
    'hp140', 'atk140', 'def140',
    'hp160', 'atk160', 'def160',
    'source120', 'source140',
  ];
  const lines = [header.join(','), ...csvRows.map((row) => row.map(escapeCsvCell).join(','))];
  fs.mkdirSync(path.dirname(BREAKPOINTS_CSV_OUT), { recursive: true });
  fs.writeFileSync(BREAKPOINTS_CSV_OUT, `${lines.join('\n')}\n`, 'utf8');
}

function validateAgainstCharacters(heartphial, magicLevel, kiokuLevels, characters) {
  const errors = [];

  for (const c of characters) {
    const bp = kiokuLevels[c.id];
    if (!bp) {
      errors.push(`Missing breakpoints for ${c.id} (${c.japaneseName})`);
      continue;
    }

    for (const stat of ['hp', 'atk', 'def']) {
      if (bp.lv1[stat] !== c.stats.base[stat]) {
        errors.push(`${c.id} lv1.${stat} mismatch: csv=${bp.lv1[stat]} vs json=${c.stats.base[stat]}`);
      }
      if (bp.lv160[stat] !== c.stats.level[stat]) {
        errors.push(`${c.id} lv160.${stat} mismatch: csv=${bp.lv160[stat]} vs json=${c.stats.level[stat]}`);
      }
      if (!(bp.lv1[stat] <= bp.lv120[stat] && bp.lv120[stat] <= bp.lv140[stat] && bp.lv140[stat] <= bp.lv160[stat])) {
        errors.push(
          `${c.id} (${c.japaneseName}) non-monotonic ${stat}: ` +
          `${bp.lv1[stat]} -> ${bp.lv120[stat]} -> ${bp.lv140[stat]} -> ${bp.lv160[stat]}`,
        );
      }
    }

    const hfTable = (c.stats.heartphial.hp ?? 270) === 450 ? heartphial.noPortrait : heartphial.standard;
    const hf50 = hfTable[50];
    for (const stat of ['hp', 'atk', 'def']) {
      if (hf50[stat] !== c.stats.heartphial[stat]) {
        errors.push(`${c.id} heartphial[50].${stat} mismatch: ${hf50[stat]} vs json=${c.stats.heartphial[stat]}`);
      }
    }

    const mlTable = c.rarity >= 5 ? magicLevel.rarity5 : magicLevel.rarity34;
    const ml140 = mlTable[140];
    for (const stat of ['hp', 'atk', 'def', 'critRate', 'critDmg']) {
      if (ml140[stat] !== c.stats.magicLevel[stat]) {
        errors.push(`${c.id} magicLevel[140].${stat} mismatch: ${ml140[stat]} vs json=${c.stats.magicLevel[stat]}`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`Validation failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}

function main() {
  const heartphialMd = fs.readFileSync(HEARTPHIAL_PATH, 'utf8');
  const magicLevelMd = fs.readFileSync(MAGIC_LEVEL_PATH, 'utf8');
  const kusodoraCsv = fs.readFileSync(KUSODORA_CSV_PATH, 'utf8');
  const charactersJson = JSON.parse(fs.readFileSync(CHARACTERS_PATH, 'utf8'));
  const characters = charactersJson.characters;

  const heartphial = parseHeartphialMarkdown(heartphialMd);
  const magicLevel = parseMagicLevelMarkdown(magicLevelMd);
  const kusodoraMap = parseKusodoraCsv(kusodoraCsv);
  const { kiokuLevels, csvRows, sourceCounts } = buildKiokuLevelsAndBreakpointsRows(
    characters,
    kusodoraMap,
  );

  validateAgainstCharacters(heartphial, magicLevel, kiokuLevels, characters);
  writeBreakpointsCsv(csvRows);

  const output = {
    generatedAt: new Date().toISOString(),
    heartphial,
    magicLevel,
    kiokuLevels,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  const count = Object.keys(kiokuLevels).length;
  console.log(`Generated ${path.relative(REPO_ROOT, BREAKPOINTS_CSV_OUT)}`);
  console.log(`Generated ${path.relative(REPO_ROOT, OUTPUT_PATH)}`);
  console.log(`  Heartphial standard[50]: ${JSON.stringify(heartphial.standard[50])}`);
  console.log(`  Heartphial noPortrait[50]: ${JSON.stringify(heartphial.noPortrait[50])}`);
  console.log(`  MagicLevel rarity34[140]: ${JSON.stringify(magicLevel.rarity34[140])}`);
  console.log(`  MagicLevel rarity5[140]: ${JSON.stringify(magicLevel.rarity5[140])}`);
  console.log(`  source120: ${JSON.stringify(sourceCounts.source120)}`);
  console.log(`  source140: ${JSON.stringify(sourceCounts.source140)}`);
  console.log(`  Kioku levels validated: ${count} / ${characters.length} (0 errors)`);
}

main();
