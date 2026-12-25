#!/usr/bin/env node
/**
 * Offline parser for data/raw_wiki/crystals/Crystals-Abilities.md.
 * Generates structured data at data/crystals/crystals.json using the same
 * canonical stat/element/unit vocabulary as portraits.json and characters.json.
 *
 * Usage:
 *   node scripts/build_crystals_data.mjs
 *   node scripts/build_crystals_data.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const INPUT_REL = 'data/raw_wiki/crystals/Crystals-Abilities.md';
const CHARS_REL = 'data/characters/characters.json';
const OUTPUT_REL = 'data/crystals/crystals.json';

const INPUT_PATH = path.join(REPO_ROOT, INPUT_REL);
const CHARS_PATH = path.join(REPO_ROOT, CHARS_REL);
const OUTPUT_PATH = path.join(REPO_ROOT, OUTPUT_REL);

function parseArgs(argv) {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/build_crystals_data.mjs [--dry-run]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dryRun };
}

function stripMarkdownLinks(text) {
  return text.replace(/\[([^\]]+)\]\((?:\\.|[^\\)\s])*(?:\s+"[^"]*")?\)/g, '$1');
}

function toTitleCase(word) {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function slugify(name) {
  return name
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function splitTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) {
    throw new Error(`Invalid table row: "${line}"`);
  }
  return trimmed
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim());
}

function parseEffectTags(raw) {
  const plain = stripMarkdownLinks(raw).trim();
  if (!plain) return [];
  return plain
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseSharedEffects(desc, context) {
  const d = desc.trim();
  let m;

  if ((m = d.match(/^On (dark|flame|void|light|aqua|forest) attack, increases DMG dealt by ([\d.]+)%$/i)) ||
      (m = d.match(/^On (dark|flame|void|light|aqua|forest) attack, increases DMG dealt by ([\d.]+)%\.$/i))) {
    return [
      {
        stat: 'element_dmg_dealt',
        element: toTitleCase(m[1]),
        value: Number(m[2]),
        unit: 'percent',
        trigger: 'on_element_attack',
      },
    ];
  }
  if ((m = d.match(/^Increases break effect by ([\d.]+)%\.$/i))) {
    return [{ stat: 'break_effect', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases critical rate by ([\d.]+)%\.$/i))) {
    return [{ stat: 'crit_rate', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases critical DMG by ([\d.]+)%\.$/i))) {
    return [{ stat: 'crit_dmg', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases DMG dealt when targeting elemental weakness by ([\d.]+)%\.$/i))) {
    return [{ stat: 'weakness_dmg_dealt', value: Number(m[1]), unit: 'percent' }];
  }
  if (
    (m = d.match(
      /^Increases ailment RES by ([\d.]+)% \(Effect scales based on how (few|many) enemies there are; max ([\d.]+)%\)\.$/i,
    ))
  ) {
    return [
      {
        stat: 'ailment_res',
        value: Number(m[1]),
        unit: 'percent',
        scaling: {
          mode: m[2].toLowerCase() === 'few' ? 'few_enemies' : 'many_enemies',
          step: Number(m[1]),
          max: Number(m[3]),
        },
      },
    ];
  }
  if (
    (m = d.match(
      /^Decreases all allies' DMG taken by ([\d.]+)% \(Effect scales based on how (few|many) enemies there are; max -([\d.]+)%\)\.$/i,
    ))
  ) {
    return [
      {
        stat: 'dmg_taken',
        value: -Number(m[1]),
        unit: 'percent',
        target: 'all_allies',
        scaling: {
          mode: m[2].toLowerCase() === 'few' ? 'few_enemies' : 'many_enemies',
          step: -Number(m[1]),
          max: -Number(m[3]),
        },
      },
    ];
  }
  if ((m = d.match(/^Increases HP recovery amount by ([\d.]+)%\.$/i))) {
    return [{ stat: 'hp_recovery_amount', value: Number(m[1]), unit: 'percent' }];
  }
  if (
    (m = d.match(
      /^On enemy break, advances action order by ([\d.]+)%, and increases ATK by ([\d.]+)% \(1 turn\)\.$/i,
    ))
  ) {
    return [
      { stat: 'haste', value: Number(m[1]), unit: 'percent', trigger: 'on_enemy_break' },
      {
        stat: 'atk',
        value: Number(m[2]),
        unit: 'percent',
        trigger: 'on_enemy_break',
        turns: 1,
      },
    ];
  }
  if (
    (m = d.match(
      /^On enemy break, increases break bonus by ([\d.]+)% \(2 turns\) and SPD by ([\d.]+)% \(1 turn\)\.$/i,
    ))
  ) {
    return [
      {
        stat: 'break_bonus',
        value: Number(m[1]),
        unit: 'percent',
        trigger: 'on_enemy_break',
        turns: 2,
      },
      {
        stat: 'spd',
        value: Number(m[2]),
        unit: 'percent',
        trigger: 'on_enemy_break',
        turns: 1,
      },
    ];
  }
  if ((m = d.match(/^Increases ongoing DMG dealt by ([\d.]+)%\.$/i))) {
    return [{ stat: 'ongoing_dmg_dealt', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases MP recovery rate by ([\d.]+)%\.$/i))) {
    return [{ stat: 'mp_recovery_rate', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases follow-up attack and counterattack DMG dealt by ([\d.]+)%\.$/i))) {
    return [{ stat: 'followup_counter_dmg_dealt', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases debuff RES by ([\d.]+)%\.$/i))) {
    return [{ stat: 'debuff_res', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases debuff hit rate by ([\d.]+)%\.$/i))) {
    return [{ stat: 'debuff_hit_rate', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases ailment hit rate by ([\d.]+)%\.$/i))) {
    return [{ stat: 'ailment_hit_rate', value: Number(m[1]), unit: 'percent' }];
  }
  if ((m = d.match(/^Increases SPD by ([\d.]+)(%?)\.$/i))) {
    return [{ stat: 'spd', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' }];
  }
  if ((m = d.match(/^Increases DEF by ([\d.]+)(%?)\.$/i))) {
    return [{ stat: 'def', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' }];
  }
  if ((m = d.match(/^Increases ATK by ([\d.]+)(%?)\.$/i))) {
    return [{ stat: 'atk', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' }];
  }
  if ((m = d.match(/^Increases max HP by ([\d.]+)(%?)\.$/i))) {
    return [{ stat: 'max_hp', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' }];
  }

  throw new Error(`${context}: Unparsed shared crystalis description "${desc}".`);
}

function parseBoostEffect(desc, context) {
  const d = desc.trim();
  let m;

  if ((m = d.match(/^(?:Increases )?ATK (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'atk', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' };
  }
  if ((m = d.match(/^(?:Increases )?DEF (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'def', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' };
  }
  if ((m = d.match(/^(?:Increases )?Max HP (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'max_hp', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' };
  }
  if ((m = d.match(/^(?:Increases )?SPD (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'spd', value: Number(m[1]), unit: m[2] === '%' ? 'percent' : 'flat' };
  }
  if ((m = d.match(/^(?:Increases )?HP recovery amount (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'hp_recovery_amount', value: Number(m[1]), unit: 'percent' };
  }
  if ((m = d.match(/^(?:Increases )?break effect (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'break_effect', value: Number(m[1]), unit: 'percent' };
  }
  if ((m = d.match(/^(?:Increases )?critical DMG (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'crit_dmg', value: Number(m[1]), unit: 'percent' };
  }
  if ((m = d.match(/^(?:Increases )?critical rate (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'crit_rate', value: Number(m[1]), unit: 'percent' };
  }
  if ((m = d.match(/^(?:Increases )?debuff RES (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'debuff_res', value: Number(m[1]), unit: 'percent' };
  }
  if ((m = d.match(/^(?:Increases )?debuff hit rate (?:by |\+)([\d.]+)(%?)\.?$/i))) {
    return { stat: 'debuff_hit_rate', value: Number(m[1]), unit: 'percent' };
  }

  throw new Error(`${context}: Unparsed boost description "${desc}".`);
}

function parseSharedAbilities(sectionText) {
  const rows = sectionText
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .filter((l) => !/^\|(?:\s*\|)+$/.test(l.trim()))
    .filter((l) => !/^\|(?:---\|)+$/.test(l.trim()))
    .filter((l) => !l.startsWith('|Name|Rarity|'));

  const abilities = [];
  const seenIds = new Set();

  for (let i = 0; i < rows.length; i++) {
    const cols = splitTableRow(rows[i]);
    if (cols.length !== 4) {
      throw new Error(`Shared ability row #${i + 1}: expected 4 columns, got ${cols.length}: "${rows[i]}"`);
    }
    const [nameCol, iconCol, descCol, effCol] = cols;

    const nameParts = nameCol.split(' / ').map((s) => s.trim());
    if (nameParts.length !== 2) {
      throw new Error(`Shared ability row #${i + 1}: unexpected Name format "${nameCol}"`);
    }
    const [name, japaneseName] = nameParts;

    const iconMatch = iconCol.match(/!\[\]\((https:\/\/exedra\.wiki\/w\/images\/thumb\/[^)]+)\)/);
    if (!iconMatch) {
      throw new Error(`Shared ability "${name}": missing icon URL.`);
    }
    const iconUrl = iconMatch[1];
    const rarityMatch = iconUrl.match(/_([SAB])\.png\//);
    if (!rarityMatch) {
      throw new Error(`Shared ability "${name}": could not determine rarity from icon URL "${iconUrl}".`);
    }
    const rarity = rarityMatch[1];

    const expectedRarity = name.endsWith('++') ? 'S' : name.endsWith('+') ? 'A' : 'B';
    if (rarity !== expectedRarity) {
      throw new Error(
        `Shared ability "${name}": rarity mismatch (icon=${rarity}, suffix=${expectedRarity}).`,
      );
    }

    const familyName = name.replace(/\+{1,2}$/, '').trim();
    const familyId = slugify(familyName);
    const id = `${familyId}_${rarity.toLowerCase()}`;
    if (seenIds.has(id)) {
      throw new Error(`Duplicate shared ability id "${id}".`);
    }
    seenIds.add(id);

    const description = stripMarkdownLinks(descCol).trim();
    const effectTags = parseEffectTags(effCol);
    const effects = parseSharedEffects(description, `Shared "${name}"`);

    abilities.push({
      id,
      familyId,
      familyName,
      name,
      japaneseName,
      rarity,
      description,
      effectTags,
      effects,
      iconUrl,
    });
  }

  return abilities;
}

function parseBoosts(sectionText) {
  const rows = sectionText
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .filter((l) => !/^\|(?:\s*\|)+$/.test(l.trim()))
    .filter((l) => !/^\|(?:---\|)+$/.test(l.trim()))
    .filter((l) => !l.startsWith('|Name|Rank|'));

  const boosts = [];
  const seenIds = new Set();

  for (let i = 0; i < rows.length; i++) {
    const cols = splitTableRow(rows[i]);
    if (cols.length !== 4) {
      throw new Error(`Boost row #${i + 1}: expected 4 columns, got ${cols.length}: "${rows[i]}"`);
    }
    const [nameCol, rankCol, descCol, effCol] = cols;

    const nameParts = nameCol.split(' / ').map((s) => s.trim());
    if (nameParts.length !== 2) {
      throw new Error(`Boost row #${i + 1}: unexpected Name format "${nameCol}"`);
    }
    const [name, japaneseName] = nameParts;

    const rank = Number(rankCol);
    if (!Number.isInteger(rank) || rank < 1 || rank > 10) {
      throw new Error(`Boost "${name}": invalid rank "${rankCol}".`);
    }

    const description = stripMarkdownLinks(descCol).trim();
    const effectTags = parseEffectTags(effCol);
    const effect = parseBoostEffect(description, `Boost "${name}" (rank ${rank})`);
    const id = `boost_${effect.stat}_${effect.unit}_r${rank}`;
    if (seenIds.has(id)) {
      throw new Error(`Duplicate boost id "${id}".`);
    }
    seenIds.add(id);

    boosts.push({
      id,
      stat: effect.stat,
      rank,
      name,
      japaneseName,
      description,
      effectTags,
      effect,
    });
  }

  return boosts;
}

function parseUniqueCrossCheck(sectionText) {
  const rows = sectionText
    .split('\n')
    .filter((l) => l.startsWith('|[![](https://exedra.wiki/'));

  const wikiUniques = new Map(); // kiokuName -> { abilityName, effect }
  for (const row of rows) {
    const cols = splitTableRow(row);
    if (cols.length !== 4) continue;
    const kiokuName = stripMarkdownLinks(cols[1]).trim();
    const abilityName = stripMarkdownLinks(cols[2]).trim();
    const effect = stripMarkdownLinks(cols[3].replace(/<br>/g, '\n')).trim();
    wikiUniques.set(kiokuName, { abilityName, effect });
  }

  let matchedCount = 0;
  let missingInWiki = [];
  if (fs.existsSync(CHARS_PATH)) {
    const chars = JSON.parse(fs.readFileSync(CHARS_PATH, 'utf8')).characters;
    for (const c of chars) {
      const hit = wikiUniques.get(c.name);
      if (hit) {
        matchedCount++;
      } else {
        missingInWiki.push(c.name);
      }
    }
  }

  return {
    wikiRowCount: wikiUniques.size,
    matchedAgainstCharactersJson: matchedCount,
    missingInWiki,
    note: 'Authoritative Unique Crystalis Ability DSL is embedded inside data/characters/*.json (skills.uniqueCrystalis).',
  };
}

function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));
  const raw = fs.readFileSync(INPUT_PATH, 'utf8').replace(/\r\n/g, '\n');

  const oldid = (raw.match(/oldid=(\d+)/) || [])[1] || null;
  const lastModified = (raw.match(/このページの最終更新日時は (.+?) です。/) || [])[1] || null;

  const sharedMatch = raw.match(/## Shared Crystalis Abilities\n([\s\S]*?)\n## Possible Crystalis Boosts/);
  const boostsMatch = raw.match(/## Possible Crystalis Boosts\n([\s\S]*?)\n## Unique Crystalis Abilities/);
  const uniqueMatch = raw.match(/## Unique Crystalis Abilities\n([\s\S]*?)\n## Help/);

  if (!sharedMatch || !boostsMatch || !uniqueMatch) {
    throw new Error('Failed to split Crystalis-Abilities.md into expected H2 sections.');
  }

  const sharedAbilities = parseSharedAbilities(sharedMatch[1]);
  const boosts = parseBoosts(boostsMatch[1]);
  const uniqueAbilitiesSummary = parseUniqueCrossCheck(uniqueMatch[1]);

  if (uniqueAbilitiesSummary.missingInWiki.length > 0) {
    throw new Error(
      `Unique Crystalis cross-check missing Kiokus in wiki table: ${uniqueAbilitiesSummary.missingInWiki.join(', ')}`,
    );
  }

  const familyCount = new Set(sharedAbilities.map((a) => a.familyId)).size;
  const boostFamilyCount = new Set(boosts.map((b) => b.stat)).size;

  const output = {
    generatedAt: new Date().toISOString(),
    source: {
      rawFile: INPUT_REL,
      wikiUrl: 'https://exedra.wiki/wiki/Kiokus/Crystalis_Abilities',
      oldid,
      lastModified,
    },
    rules: {
      maxEquipSlots: 3,
      mainKiokuOnly: true,
      affectedByBuffAmplifiers: false,
      affectedByDebuffAmplifiers: false,
      affectedByBuffTurnExtension: false,
      affectedByDebuffTurnExtension: false,
      rarities: {
        B: { boostSlots: 1 },
        A: { boostSlots: 2 },
        S: { boostSlots: 3 },
        EX: { boostSlots: 3 },
      },
    },
    counts: {
      sharedFamilies: familyCount,
      sharedAbilities: sharedAbilities.length,
      boostFamilies: boostFamilyCount,
      boosts: boosts.length,
      uniqueAbilitiesWikiRows: uniqueAbilitiesSummary.wikiRowCount,
    },
    sharedAbilities,
    boosts,
    uniqueAbilitiesSummary,
  };

  console.log(`Shared families : ${familyCount} (${sharedAbilities.length} abilities)`);
  console.log(`Boost families  : ${boostFamilyCount} (${boosts.length} boost tiers)`);
  console.log(
    `Unique check    : ${uniqueAbilitiesSummary.matchedAgainstCharactersJson} / ${uniqueAbilitiesSummary.matchedAgainstCharactersJson + uniqueAbilitiesSummary.missingInWiki.length} Kiokus matched (${uniqueAbilitiesSummary.wikiRowCount} wiki rows incl. 3-star)`,
  );

  if (dryRun) {
    console.log('\n[DRY-RUN] Validation passed. No file was written.');
    return;
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${OUTPUT_REL}.`);
}

main();
