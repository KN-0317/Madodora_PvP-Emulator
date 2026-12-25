#!/usr/bin/env node
/**
 * Offline parser for data/raw_wiki/portraits/portraits_5star.md
 * Generates structured data at data/portraits/portraits.json.
 *
 * Usage:
 *   node scripts/build_portraits_data.mjs
 *   node scripts/build_portraits_data.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const INPUT_REL = 'data/raw_wiki/portraits/portraits_5star.md';
const OUTPUT_REL = 'data/portraits/portraits.json';
const IMAGES_DIR_REL = 'data/portraits/images';

const INPUT_PATH = path.join(REPO_ROOT, INPUT_REL);
const OUTPUT_PATH = path.join(REPO_ROOT, OUTPUT_REL);
const PORTRAIT_NAMES_JA_PATH = path.join(REPO_ROOT, 'data/master/portrait_names_ja.json');
const PORTRAIT_NAMES_JA = fs.existsSync(PORTRAIT_NAMES_JA_PATH)
  ? JSON.parse(fs.readFileSync(PORTRAIT_NAMES_JA_PATH, 'utf8'))
  : {};
const CHARACTER_NAMES_JA_PATH = path.join(REPO_ROOT, 'data/master/character_names_ja.json');
const CHARACTER_NAMES_JA = fs.existsSync(CHARACTER_NAMES_JA_PATH)
  ? JSON.parse(fs.readFileSync(CHARACTER_NAMES_JA_PATH, 'utf8'))
  : {};

const ROLE_JP = {
  Attacker: 'アタッカー',
  Breaker: 'ブレイカー',
  Buffer: 'バッファー',
  Debuffer: 'デバッファー',
  Defender: 'ディフェンダー',
  Healer: 'ヒーラー',
};

const ELEMENT_JP = {
  Flame: '火',
  Aqua: '水',
  Forest: '木',
  Light: '光',
  Dark: '闇',
  Void: '無',
};

const EXPECTED_ROW_COUNT = 216;
const TABLE_HEADER = '|Image|Name|Rarity|HP|ATK|DEF|Ability|Release Date|';
const ALLOWED_IMAGE_PREFIX = 'https://exedra.wiki/w/images/thumb/';

const KNOWN_ROLES = new Set([
  'Attacker',
  'Breaker',
  'Buffer',
  'Debuffer',
  'Defender',
  'Healer',
]);

const EFFECT_PATTERNS = [
  { regex: /^(?:Increases )?max HP by ([\d.]+)(%?)$/i, stat: 'max_hp' },
  { regex: /^(?:Increases )?ATK by ([\d.]+)(%?)$/i, stat: 'atk' },
  { regex: /^(?:Increases )?DEF by ([\d.]+)(%?)$/i, stat: 'def' },
  { regex: /^(?:Increases )?SPD by ([\d.]+)(%?)$/i, stat: 'spd' },
  { regex: /^(?:Increases )?critical rate by ([\d.]+)(%?)$/i, stat: 'crit_rate' },
  { regex: /^(?:Increases )?critical DMG by ([\d.]+)(%?)$/i, stat: 'crit_dmg' },
  { regex: /^(?:Increases )?DMG dealt by ([\d.]+)(%?)$/i, stat: 'dmg_dealt' },
  {
    regex: /^(?:Increases )?DMG dealt when targeting elemental weakness by ([\d.]+)(%?)$/i,
    stat: 'weakness_dmg_dealt',
  },
  {
    regex: /^(?:Increases )?battle skill DMG dealt by ([\d.]+)(%?)$/i,
    stat: 'battle_skill_dmg_dealt',
  },
  {
    regex: /^(?:Increases )?special attack DMG dealt by ([\d.]+)(%?)$/i,
    stat: 'special_attack_dmg_dealt',
  },
  {
    regex: /^(?:Increases )?follow-up attack and counterattack DMG dealt by ([\d.]+)(%?)$/i,
    stat: 'followup_counter_dmg_dealt',
  },
  {
    regex: /^(?:Increases )?ongoing DMG dealt by ([\d.]+)(%?)$/i,
    stat: 'ongoing_dmg_dealt',
  },
  {
    regex: /^(?:Increases )?(flame|aqua|forest|light|dark|void) DMG dealt by ([\d.]+)(%?)$/i,
    stat: 'element_dmg_dealt',
    hasElement: true,
  },
  {
    regex: /^On (flame|aqua|forest|light|dark|void) attack, increases DMG dealt by ([\d.]+)(%?)$/i,
    stat: 'element_dmg_dealt',
    hasElement: true,
    trigger: 'on_element_attack',
  },
  {
    regex: /^(?:Increases )?HP recovery amount by ([\d.]+)(%?)$/i,
    stat: 'hp_recovery_amount',
  },
  {
    regex: /^(?:Increases )?MP recovery rate by ([\d.]+)(%?)$/i,
    stat: 'mp_recovery_rate',
  },
  {
    regex: /^(?:Increases )?break effect by ([\d.]+)(%?)$/i,
    stat: 'break_effect',
  },
  {
    regex: /^(?:Increases )?ailment hit rate by ([\d.]+)(%?)$/i,
    stat: 'ailment_hit_rate',
  },
  {
    regex: /^(?:Increases )?ailment RES by ([\d.]+)(%?)$/i,
    stat: 'ailment_res',
  },
  {
    regex: /^(?:Increases )?debuff hit rate by ([\d.]+)(%?)$/i,
    stat: 'debuff_hit_rate',
  },
];

function parseArgs(argv) {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/build_portraits_data.mjs [--dry-run]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dryRun };
}

function slugifyName(name) {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug) {
    throw new Error(`Generated empty slug for portrait name: "${name}"`);
  }
  return slug;
}

function parseStatRange(cell, label, rowNum) {
  const match = cell.match(/^([\d,]+)\s*~\s*([\d,]+)$/);
  if (!match) {
    throw new Error(`Row ${rowNum}: invalid ${label} stat cell "${cell}"`);
  }
  const min = Number(match[1].replace(/,/g, ''));
  const max = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new Error(`Row ${rowNum}: non-numeric ${label} stat cell "${cell}"`);
  }
  return { min, max };
}

function stripMarkdownLinks(text) {
  return text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1');
}

function matchEffectClause(clause, condition) {
  for (const pattern of EFFECT_PATTERNS) {
    const match = clause.match(pattern.regex);
    if (!match) continue;

    let element;
    let rawValue;
    let pct;
    if (pattern.hasElement) {
      element = match[1].charAt(0).toUpperCase() + match[1].slice(1).toLowerCase();
      rawValue = match[2];
      pct = match[3];
    } else {
      rawValue = match[1];
      pct = match[2];
    }

    const value = Number(rawValue);
    if (!Number.isFinite(value)) {
      return null;
    }

    const effect = {
      stat: pattern.stat,
      value,
      unit: pct === '%' ? 'percent' : 'flat',
      condition: condition ? { ...condition } : null,
    };
    if (element) effect.element = element;
    if (pattern.trigger) effect.trigger = pattern.trigger;
    return effect;
  }
  return null;
}

function parseAbility(rawAbility) {
  const raw = rawAbility.trim();
  const normalized = raw.replace(
    /follow-up attack<br>and counterattack/gi,
    'follow-up attack and counterattack',
  );

  const text = stripMarkdownLinks(normalized)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/(\d%?)\.([A-Z])/g, '$1. $2')
    .trim();

  const lines = normalized
    .split(/<br\s*\/?>/i)
    .map((line) => line.trim())
    .filter(Boolean);

  const effects = [];
  const unparsed = [];
  let currentCondition = null;

  for (const line of lines) {
    const condMatch = line.match(/^Equipped to \[([^\]]+)\]\([^)]+\):$/);
    if (condMatch) {
      const label = condMatch[1].trim();
      currentCondition = {
        type: KNOWN_ROLES.has(label) ? 'role' : 'character',
        value: label,
      };
      continue;
    }

    const sentences = line
      .split(/(?<=[\d%])\.\s*(?=[A-Z])/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const cleaned = sentence.replace(/\.$/, '').replace(/^Also\s+/i, '').trim();
      const clauses = cleaned
        .split(/(?<=%)\s*(?:,\s*and\s+increases\s+|\s+and\s+)/i)
        .map((c) => c.trim())
        .filter(Boolean);

      for (const clause of clauses) {
        const effect = matchEffectClause(clause, currentCondition);
        if (effect) {
          effects.push(effect);
        } else {
          unparsed.push(clause);
        }
      }
    }
  }

  return { raw, text, effects, unparsed };
}

function formatPortraitConditionJa(condition) {
  if (!condition) return '';
  if (condition.type === 'role') {
    return ROLE_JP[condition.value] ?? condition.value;
  }
  if (condition.type === 'element') {
    return `${ELEMENT_JP[condition.value] ?? condition.value}属性`;
  }
  if (condition.type === 'character') {
    return CHARACTER_NAMES_JA[condition.value]?.japaneseName ?? condition.value;
  }
  return condition.value;
}

function formatPortraitEffectJa(effect) {
  const v = effect.value;
  const u = effect.unit === 'percent' ? '%' : '';
  const el = effect.element ? ELEMENT_JP[effect.element] ?? effect.element : '';

  switch (effect.stat) {
    case 'max_hp':
      return `最大HP+${v}${u}`;
    case 'atk':
      return `攻撃力+${v}${u}`;
    case 'def':
      return `防御力+${v}${u}`;
    case 'spd':
      return `スピード+${v}${u}`;
    case 'crit_rate':
      return `クリティカル率+${v}${u}`;
    case 'crit_dmg':
      return `クリティカルダメージ+${v}${u}`;
    case 'dmg_dealt':
      return `与えるダメージ+${v}${u}`;
    case 'weakness_dmg_dealt':
      return `弱点属性に対して与えるダメージ+${v}${u}`;
    case 'battle_skill_dmg_dealt':
      return `戦闘スキルで与えるダメージ+${v}${u}`;
    case 'special_attack_dmg_dealt':
      return `必殺技で与えるダメージ+${v}${u}`;
    case 'followup_counter_dmg_dealt':
      return `追撃・反撃で与えるダメージ+${v}${u}`;
    case 'ongoing_dmg_dealt':
      return `与える継続ダメージ+${v}${u}`;
    case 'element_dmg_dealt':
      if (effect.trigger === 'on_element_attack') {
        return `${el}属性で攻撃時、与えるダメージ+${v}${u}`;
      }
      return `${el}属性の与えるダメージ+${v}${u}`;
    case 'hp_recovery_amount':
      return `HP回復量+${v}${u}`;
    case 'mp_recovery_rate':
      return `MP回復効率+${v}${u}`;
    case 'break_effect':
      return `ブレイク特効+${v}${u}`;
    case 'ailment_hit_rate':
      return `状態異常命中率+${v}${u}`;
    case 'ailment_res':
      return `状態異常耐性+${v}${u}`;
    case 'debuff_hit_rate':
      return `デバフ命中率+${v}${u}`;
    default:
      throw new Error(`Unknown portrait effect stat: "${effect.stat}"`);
  }
}

function formatPortraitAbilityJa(effects) {
  const groups = [];
  const groupByKey = new Map();

  for (const eff of effects) {
    const key = eff.condition ? `${eff.condition.type}:${eff.condition.value}` : '__none__';
    let group = groupByKey.get(key);
    if (!group) {
      group = { condition: eff.condition ?? null, texts: [] };
      groupByKey.set(key, group);
      groups.push(group);
    }
    group.texts.push(formatPortraitEffectJa(eff));
  }

  return groups
    .map((g) => {
      const body = g.texts.join('、');
      return g.condition ? `[${formatPortraitConditionJa(g.condition)}装備時] ${body}` : body;
    })
    .join('\n');
}

function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(INPUT_PATH)) {
    throw new Error(`Input file not found: ${INPUT_PATH}`);
  }

  const content = fs.readFileSync(INPUT_PATH, 'utf8');
  const lines = content.split(/\r?\n/);

  let headerDeclaredCount = null;
  const headerCountMatch = content.match(/There are \*\*(\d+)\/(\d+)\*\* Portraits/i);
  if (headerCountMatch) {
    headerDeclaredCount = Number(headerCountMatch[1]);
  }

  let inTable = false;
  let foundHeader = false;
  const rawRows = [];

  for (const line of lines) {
    if (!foundHeader) {
      if (line.trim() === TABLE_HEADER) {
        foundHeader = true;
        inTable = true;
      }
      continue;
    }
    if (inTable) {
      const trimmed = line.trim();
      if (trimmed.startsWith('|---')) continue;
      if (!trimmed.startsWith('|')) {
        inTable = false;
        break;
      }
      rawRows.push(trimmed);
    }
  }

  if (!foundHeader) {
    throw new Error(`Portrait table header not found in ${INPUT_REL}`);
  }

  if (headerDeclaredCount !== null && headerDeclaredCount !== rawRows.length) {
    console.warn(
      `WARN: Header declares ${headerDeclaredCount} portraits, but parsed ${rawRows.length} rows.`,
    );
  }

  if (rawRows.length !== EXPECTED_ROW_COUNT) {
    throw new Error(
      `Expected ${EXPECTED_ROW_COUNT} portrait rows, but found ${rawRows.length}.`,
    );
  }

  const seenIds = new Set();
  const seenFilenames = new Set();
  const seenUrls = new Set();
  const portraits = [];
  const unparsedReport = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNum = i + 1;
    const cols = rawRows[i]
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

    if (cols.length !== 8) {
      throw new Error(`Row ${rowNum}: expected 8 columns, got ${cols.length}.`);
    }

    const [imgCol, nameCol, rarityCol, hpCol, atkCol, defCol, abilityCol, dateCol] = cols;

    const imgMatch = imgCol.match(/!\[\]\((https?:\/\/[^\s)]+)\)/);
    if (!imgMatch) {
      throw new Error(`Row ${rowNum}: missing image URL in "${imgCol}"`);
    }
    const sourceUrl = imgMatch[1];
    if (!sourceUrl.startsWith(ALLOWED_IMAGE_PREFIX)) {
      throw new Error(
        `Row ${rowNum}: unexpected image URL (must start with ${ALLOWED_IMAGE_PREFIX}): ${sourceUrl}`,
      );
    }
    if (seenUrls.has(sourceUrl)) {
      throw new Error(`Row ${rowNum}: duplicate image URL: ${sourceUrl}`);
    }
    seenUrls.add(sourceUrl);

    const nameMatch = nameCol.match(/^\[([^\]]+)\]/);
    if (!nameMatch) {
      throw new Error(`Row ${rowNum}: could not extract portrait name from "${nameCol}"`);
    }
    const name = nameMatch[1].trim();

    const wikiMatch = nameCol.match(/^\[[^\]]+\]\((https?:\/\/[^\s)]+)/);
    const wikiPageUrl = wikiMatch ? wikiMatch[1] : null;

    const rarityMatches = rarityCol.match(/!\[\]\([^)]*Rarity_Icon\.png[^)]*\)/g);
    const rarity = rarityMatches ? rarityMatches.length : 0;

    const hp = parseStatRange(hpCol, 'HP', rowNum);
    const atk = parseStatRange(atkCol, 'ATK', rowNum);
    const def = parseStatRange(defCol, 'DEF', rowNum);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateCol)) {
      throw new Error(`Row ${rowNum}: unexpected release date format "${dateCol}"`);
    }

    const slug = slugifyName(name);
    const id = `${String(rowNum).padStart(3, '0')}_${slug}`;
    const filename = `${id}.png`;
    const localPath = `${IMAGES_DIR_REL}/${filename}`;

    if (seenIds.has(id)) {
      throw new Error(`Row ${rowNum}: duplicate id "${id}"`);
    }
    if (seenFilenames.has(filename)) {
      throw new Error(`Row ${rowNum}: duplicate filename "${filename}"`);
    }
    seenIds.add(id);
    seenFilenames.add(filename);

    const ability = parseAbility(abilityCol);
    if (ability.unparsed.length > 0) {
      unparsedReport.push({ rowNum, name, clauses: ability.unparsed, raw: ability.raw });
    }

    const jpName = PORTRAIT_NAMES_JA[id];
    if (!jpName) {
      console.warn(`WARN: Row ${rowNum} (${id} / ${name}) missing Japanese name mapping.`);
    }

    portraits.push({
      index: rowNum,
      id,
      name,
      japaneseName: jpName || name,
      rarity,
      releaseDate: dateCol,
      stats: { hp, atk, def },
      statsMax: { hp: hp.max, atk: atk.max, def: def.max },
      ability: {
        raw: ability.raw,
        text: ability.text,
        japaneseText: formatPortraitAbilityJa(ability.effects),
        effects: ability.effects,
      },
      image: {
        filename,
        localPath,
        webpFilename: `${id}.webp`,
        webpPath: `${IMAGES_DIR_REL}/${id}.webp`,
        sourceUrl,
      },
      wikiPageUrl,
    });
  }

  const totalEffects = portraits.reduce((sum, p) => sum + p.ability.effects.length, 0);
  const roleConditionalCount = portraits.filter((p) =>
    p.ability.effects.some((e) => e.condition?.type === 'role'),
  ).length;
  const charConditionalCount = portraits.filter((p) =>
    p.ability.effects.some((e) => e.condition?.type === 'character'),
  ).length;
  const flatStatCount = portraits.filter((p) =>
    p.ability.effects.some((e) => e.unit === 'flat'),
  ).length;

  console.log(`Parsed portraits : ${portraits.length}`);
  console.log(`Total effects    : ${totalEffects}`);
  console.log(`Role-conditional : ${roleConditionalCount}`);
  console.log(`Char-conditional : ${charConditionalCount}`);
  console.log(`Flat-unit effects: ${flatStatCount}`);
  console.log(`Unparsed clauses : ${unparsedReport.length}`);

  if (unparsedReport.length > 0) {
    console.error('\nERROR: Unparsed ability clauses detected:');
    for (const item of unparsedReport) {
      console.error(`  Row ${item.rowNum} (${item.name}): ${JSON.stringify(item.clauses)}`);
      console.error(`    raw: ${item.raw}`);
    }
    process.exit(1);
  }

  if (dryRun) {
    console.log('\n[DRY-RUN] Validation passed. No file was written.');
    return;
  }

  const output = {
    generatedAt: new Date().toISOString(),
    sourceFile: INPUT_REL,
    count: portraits.length,
    portraits,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`\nWrote ${OUTPUT_REL} (${portraits.length} portraits).`);
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
