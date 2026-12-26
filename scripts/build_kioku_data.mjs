#!/usr/bin/env node
/**
 * Offline parser for normalized Wiki Markdown files in data/raw_wiki/kioku/.
 * Generates:
 *   - data/characters/{key}.json      (103 individual JSON files)
 *   - data/characters/characters.json (combined index sorted by rarity desc, id asc)
 *   - docs/dsl_catalog.md             (DSL trigger/opcode/parameter/ID summary)
 *
 * Usage:
 *   node scripts/build_kioku_data.mjs
 *   node scripts/build_kioku_data.mjs --dry-run
 *   node scripts/build_kioku_data.mjs --skip-catalog
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const KIOKU_DIR_REL = 'data/raw_wiki/kioku';
const OUTPUT_DIR_REL = 'data/characters';
const INDEX_REL = 'data/characters/characters.json';
const IMAGES_DIR_REL = 'data/characters/images';
const CATALOG_REL = 'docs/dsl_catalog.md';

const KIOKU_DIR = path.join(REPO_ROOT, KIOKU_DIR_REL);
const OUTPUT_DIR = path.join(REPO_ROOT, OUTPUT_DIR_REL);
const INDEX_PATH = path.join(REPO_ROOT, INDEX_REL);
const CATALOG_PATH = path.join(REPO_ROOT, CATALOG_REL);
const CHAR_NAMES_JA_PATH = path.join(REPO_ROOT, 'data/master/character_names_ja.json');

const CHARACTER_NAMES_JA = fs.existsSync(CHAR_NAMES_JA_PATH)
  ? JSON.parse(fs.readFileSync(CHAR_NAMES_JA_PATH, 'utf8'))
  : {};

const RARITY_ICON_RE =
  /!\[\]\(https:\/\/exedra\.wiki\/w\/images\/thumb\/e\/ef\/Rarity_Icon\.png\/20px-Rarity_Icon\.png\)/g;
const COND_SKILL_HEADER_RE = /^(\d+)\s*\((.+)\):$/;

const MONTHS = {
  January: '01',
  February: '02',
  March: '03',
  April: '04',
  May: '05',
  June: '06',
  July: '07',
  August: '08',
  September: '09',
  October: '10',
  November: '11',
  December: '12',
};

const SKILL_KEY_MAP = {
  'Special Attack': 'specialAttack',
  'Battle Skill': 'battleSkill',
  'Basic Attack': 'basicAttack',
  Ability: 'ability',
  'Support Ability': 'supportAbility',
  'Unique Crystalis Ability': 'uniqueCrystalis',
};

function parseArgs(argv) {
  let dryRun = false;
  let skipCatalog = false;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--skip-catalog') {
      skipCatalog = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/build_kioku_data.mjs [--dry-run] [--skip-catalog]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dryRun, skipCatalog };
}

function parseReleaseDate(raw) {
  const m = raw.trim().match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  if (!m) {
    throw new Error(`Unable to parse release date: "${raw}"`);
  }
  const month = MONTHS[m[1]];
  if (!month) {
    throw new Error(`Unknown month name "${m[1]}" in release date "${raw}"`);
  }
  const day = m[2].padStart(2, '0');
  return `${m[3]}-${month}-${day}`;
}

function parseStatNumber(raw) {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'N/A' || trimmed === '—' || trimmed === '-') {
    return null;
  }
  const isPercent = trimmed.endsWith('%');
  const cleaned = trimmed.replace(/[,%]/g, '');
  const value = Number(cleaned);
  if (!Number.isFinite(value)) {
    throw new Error(`Unable to parse stat value: "${raw}"`);
  }
  return isPercent ? value : value;
}

function stripMarkdownLinks(text) {
  // Replace [label](url "title") and [label](url) with label, handling escaped parens in URLs and parens in titles
  return text.replace(/\[([^\]]+)\]\((?:\\.|[^\\)\s])*(?:\s+"[^"]*")?\)/g, '$1');
}

function parseConditionLines(lines, context) {
  const branches = [];
  let current = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === 'or') {
      if (current.length === 0) {
        throw new Error(`${context}: Unexpected standalone "or" in condition block.`);
      }
      branches.push(current);
      current = [];
      continue;
    }
    const stripped = line.startsWith('& ') ? line.slice(2).trim() : line;
    if (!stripped) {
      throw new Error(`${context}: Empty condition term after "&".`);
    }
    current.push(stripped);
  }

  if (current.length > 0) {
    branches.push(current);
  }
  return branches;
}

function parseEffectBlock(blockLines, context) {
  let i = 0;
  let triggers = null;
  let condition = null;

  if (blockLines[i] === 'On') {
    if (i + 1 >= blockLines.length) {
      throw new Error(`${context}: "On" without trigger line.`);
    }
    triggers = blockLines[i + 1]
      .split(/\s*&\s*/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (triggers.length === 0) {
      throw new Error(`${context}: Empty trigger list after "On".`);
    }
    i += 2;
  }

  if (blockLines[i] === 'If') {
    i++;
    const condLines = [];
    while (i < blockLines.length && blockLines[i] !== 'Do') {
      condLines.push(blockLines[i]);
      i++;
    }
    if (condLines.length === 0) {
      throw new Error(`${context}: "If" without condition lines.`);
    }
    condition = parseConditionLines(condLines, `${context} [If]`);
  }

  if (blockLines[i] !== 'Do') {
    throw new Error(
      `${context}: Expected "Do", got "${blockLines[i] ?? '<EOF>'}" in block: ${JSON.stringify(blockLines)}`,
    );
  }
  i++;

  if (i >= blockLines.length) {
    throw new Error(`${context}: "Do" without opcode.`);
  }
  const opcode = blockLines[i].trim();
  if (!/^[A-Z][A-Z0-9_]*$/.test(opcode)) {
    throw new Error(`${context}: Invalid opcode "${opcode}".`);
  }
  i++;

  const params = {};
  let effectConditions = null;

  while (i < blockLines.length) {
    const line = blockLines[i];
    if (line === 'Effect Conditions:') {
      i++;
      const ecLines = blockLines.slice(i);
      if (ecLines.length === 0) {
        throw new Error(`${context}: "Effect Conditions:" without condition lines.`);
      }
      effectConditions = parseConditionLines(ecLines, `${context} [Effect Conditions]`);
      i = blockLines.length;
      break;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) {
      throw new Error(`${context}: Unexpected DSL line "${line}" in opcode "${opcode}".`);
    }
    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1).trim();
    if (!key) {
      throw new Error(`${context}: Empty parameter key in line "${line}".`);
    }

    if (Object.prototype.hasOwnProperty.call(params, key)) {
      const existing = params[key];
      if (Array.isArray(existing)) {
        if (!existing.includes(val)) existing.push(val);
      } else if (existing !== val) {
        params[key] = [existing, val];
      }
      // Identical duplicate key-value lines (e.g. Unique Skill ID repeated twice) are deduped.
    } else {
      params[key] = val;
    }
    i++;
  }

  return {
    triggers,
    condition,
    opcode,
    params,
    effectConditions,
  };
}

function parseEffectSequence(lines, context) {
  const blocks = [];
  let current = [];

  for (const line of lines) {
    if (line === '---') {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) {
    blocks.push(current);
  }

  return blocks.map((b, idx) => parseEffectBlock(b, `${context} [block #${idx + 1}]`));
}

function parseLogicCell(cellText, context) {
  const lines = cellText
    .split('<br>')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error(`${context}: Empty logic cell.`);
  }

  const condIdx = lines.indexOf('Conditional Skills:');
  const mainLines = condIdx === -1 ? lines : lines.slice(0, condIdx);
  const condLines = condIdx === -1 ? [] : lines.slice(condIdx + 1);

  const effects = mainLines.length > 0 ? parseEffectSequence(mainLines, `${context} [main]`) : [];

  const conditionalSkills = [];
  if (condLines.length > 0) {
    let curSkill = null;
    for (const line of condLines) {
      const headerMatch = line.match(COND_SKILL_HEADER_RE);
      if (headerMatch) {
        if (curSkill) {
          conditionalSkills.push(curSkill);
        }
        curSkill = {
          skillId: headerMatch[1],
          label: headerMatch[2].trim(),
          lines: [],
        };
        continue;
      }
      if (!curSkill) {
        throw new Error(`${context}: Line before conditional skill header: "${line}".`);
      }
      curSkill.lines.push(line);
    }
    if (curSkill) {
      conditionalSkills.push(curSkill);
    }
  }

  const parsedConditionalSkills = conditionalSkills.map((cs) => ({
    skillId: cs.skillId,
    label: cs.label,
    effects: parseEffectSequence(cs.lines, `${context} [condSkill ${cs.skillId}]`),
  }));

  return {
    effects,
    conditionalSkills: parsedConditionalSkills,
  };
}

function splitTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) {
    throw new Error(`Invalid markdown table row: "${line}"`);
  }
  return trimmed.slice(1, -1).split('|');
}

function parseFieldValue(content, label, filename) {
  const re = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n+([^\\n]+)`, 'm');
  const m = content.match(re);
  if (!m) {
    throw new Error(`${filename}: Missing field "${label}".`);
  }
  return m[1].trim();
}

function parseEffectTags(rawEffectsLine) {
  const cleaned = stripMarkdownLinks(rawEffectsLine.replace(/^Effects:\s*/, '')).trim();
  if (!cleaned) return [];
  return cleaned
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseBreakGaugeDepletion(raw) {
  const cleaned = raw.trim();
  const values = cleaned.split(/[\/,]/).map((part) => {
    const p = part.trim();
    const multMatch = p.match(/^(\d+(?:\.\d+)?)\s*\*\s*(\d+)$/);
    if (multMatch) {
      return { perHit: Number(multMatch[1]), hits: Number(multMatch[2]) };
    }
    const n = Number(p);
    if (!Number.isFinite(n)) {
      throw new Error(`Unable to parse Break Gauge Depletion value: "${raw}"`);
    }
    return n;
  });
  return {
    raw: cleaned,
    mode: cleaned.includes('/') ? 'proximity' : values.length > 1 ? 'sequence' : 'single',
    values,
  };
}

function parseStats(content, filename, warnings) {
  const match = content.match(/### Stats\n+([\s\S]*?)\n### Skills/);
  if (!match) {
    throw new Error(`${filename}: Missing ### Stats section.`);
  }
  const rows = match[1]
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .slice(2);

  const rowKeyMap = {
    Base: 'base',
    'Lvl.': 'level',
    Ascension: 'ascension',
    'Heartphial Lvl.': 'heartphial',
    'Magic Lvl.': 'magicLevel',
    Total: 'total',
  };

  const stats = {};
  for (const row of rows) {
    const cols = splitTableRow(row);
    if (cols.length !== 7) {
      throw new Error(`${filename}: Expected 7 stat columns, got ${cols.length}: "${row}"`);
    }
    const label = stripMarkdownLinks(cols[0]).trim();
    const key = rowKeyMap[label];
    if (!key) {
      throw new Error(`${filename}: Unknown stat row label "${label}".`);
    }
    stats[key] = {
      hp: parseStatNumber(cols[1]),
      atk: parseStatNumber(cols[2]),
      def: parseStatNumber(cols[3]),
      critRate: parseStatNumber(cols[4]),
      critDmg: parseStatNumber(cols[5]),
      spd: parseStatNumber(cols[6]),
    };
  }

  for (const required of Object.values(rowKeyMap)) {
    if (!stats[required]) {
      throw new Error(`${filename}: Missing stat row "${required}".`);
    }
  }

  // Sanity check: Total vs Level + Ascension + Heartphial + Magic Level
  for (const field of ['hp', 'atk', 'def']) {
    const sum =
      (stats.level[field] ?? 0) +
      (stats.ascension[field] ?? 0) +
      (stats.heartphial[field] ?? 0) +
      (stats.magicLevel[field] ?? 0);
    const total = stats.total[field] ?? 0;
    if (Math.abs(total - sum) > 1) {
      warnings.push(
        `${filename}: Stat "${field}" mismatch: total=${total}, sum(lvl+asc+hp+magic)=${sum}`,
      );
    }
  }

  return stats;
}

function parseSkills(content, filename, rarity) {
  const match = content.match(/### Skills([\s\S]*?)### Ascensions/);
  if (!match) {
    throw new Error(`${filename}: Missing ### Skills section.`);
  }
  const rows = match[1]
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .slice(2);

  const expectedRows = rarity === 3 ? 10 : 12;
  if (rows.length !== expectedRows) {
    throw new Error(
      `${filename}: Expected ${expectedRows} skill table rows for ${rarity}-star Kioku, got ${rows.length}.`,
    );
  }

  const parsed = {};

  for (let i = 0; i < rows.length; i += 2) {
    const skillCols = splitTableRow(rows[i]);
    const logicCols = splitTableRow(rows[i + 1]);
    if (skillCols.length !== 4 || logicCols.length !== 4) {
      throw new Error(`${filename}: Unexpected column count in Skills row pair #${i / 2 + 1}.`);
    }

    const typeParts = skillCols[1].split('<br>').map((s) => s.trim()).filter(Boolean);
    const rawType = stripMarkdownLinks(typeParts[0].replace(/\*\*/g, '')).trim();
    const subtype = typeParts.length > 1 ? stripMarkdownLinks(typeParts.slice(1).join(' / ')).trim() : null;
    const skillKey = SKILL_KEY_MAP[rawType];
    if (!skillKey) {
      throw new Error(`${filename}: Unknown skill type "${rawType}".`);
    }

    const nameParts = skillCols[2]
      .split('<br>')
      .map((s) => s.trim())
      .filter(Boolean);
    const skillName = nameParts[0] === '—' ? null : nameParts[0] || null;
    const skillJapaneseName = nameParts[1] || null;

    const effLines = skillCols[3].split('<br>').map((s) => s.trim());
    const descLines = [];
    let breakGaugeDepletion = null;
    let mpGain = null;
    let mpCost = null;
    let supportCondition = null;
    let effectTags = [];

    for (const line of effLines) {
      const plain = stripMarkdownLinks(line).trim();
      if (/^Break Gauge Depletion:\s*/.test(plain)) {
        breakGaugeDepletion = parseBreakGaugeDepletion(plain.replace(/^Break Gauge Depletion:\s*/, ''));
      } else if (/^MP Gain:\s*/.test(plain)) {
        const n = Number(plain.replace(/^MP Gain:\s*/, '').trim());
        if (!Number.isFinite(n)) {
          throw new Error(`${filename}: Invalid MP Gain "${plain}".`);
        }
        mpGain = n;
      } else if (/^Cost:\s*\d+\s*MP$/.test(plain)) {
        mpCost = Number(plain.match(/(\d+)/)[1]);
      } else if (/^Effects:\s*/.test(plain)) {
        effectTags = parseEffectTags(line);
      } else {
        if (skillKey === 'supportAbility' && !supportCondition && /^Equipped to .+:$/.test(plain)) {
          supportCondition = plain.slice('Equipped to '.length, -1).trim();
        }
        descLines.push(plain);
      }
    }

    const description = descLines.join('\n').trim();
    const logic = parseLogicCell(logicCols[0], `${filename} [${rawType}]`);

    parsed[skillKey] = {
      type: rawType,
      subtype,
      name: skillName,
      japaneseName: skillJapaneseName,
      description,
      breakGaugeDepletion,
      mpGain,
      mpCost,
      ...(skillKey === 'supportAbility' ? { supportCondition } : {}),
      effectTags,
      logic,
    };
  }

  return {
    specialAttack: parsed.specialAttack ?? null,
    battleSkill: parsed.battleSkill ?? null,
    basicAttack: parsed.basicAttack ?? null,
    ability: parsed.ability ?? null,
    supportAbility: parsed.supportAbility ?? null,
    uniqueCrystalis: parsed.uniqueCrystalis ?? null,
  };
}

function parseAscensions(content, filename) {
  const match = content.match(/### Ascensions([\s\S]*?)(?:\n## |$)/);
  if (!match) {
    throw new Error(`${filename}: Missing ### Ascensions section.`);
  }
  const rows = match[1]
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .slice(2);

  const ascensions = [];
  let r = 0;

  while (r < rows.length) {
    const cols = splitTableRow(rows[r]);
    if (cols.length !== 2) {
      throw new Error(`${filename}: Unexpected column count in Ascensions row ${r}: "${rows[r]}"`);
    }
    const level = (cols[0].match(/\/30px-On_Ascension_Icon\.png/g) || []).length;
    if (level < 1 || level > 5) {
      throw new Error(`${filename}: Invalid ascension level icon count ${level}.`);
    }

    const effLines = cols[1].split('<br>').map((s) => s.trim());
    const descLines = [];
    let effectTags = [];
    for (const line of effLines) {
      const plain = stripMarkdownLinks(line).trim();
      if (/^Effects:\s*/.test(plain)) {
        effectTags = parseEffectTags(line);
      } else {
        descLines.push(plain);
      }
    }
    const description = descLines.join('\n').trim();
    const isSpecialCapIncrease = /Increases Special Attack Lvl\. Cap by 3\./.test(description);

    let logic = null;
    if (r + 1 < rows.length && /^\|(?:Do|On|If)<br>/.test(rows[r + 1])) {
      const logicCols = splitTableRow(rows[r + 1]);
      logic = parseLogicCell(logicCols[0], `${filename} [Ascension A${level}]`);
      r += 2;
    } else {
      if (!isSpecialCapIncrease) {
        throw new Error(`${filename}: Ascension A${level} is missing its logic row.`);
      }
      r += 1;
    }

    ascensions.push({
      level,
      description,
      isSpecialCapIncrease,
      effectTags,
      logic,
    });
  }

  if (ascensions.length !== 5) {
    throw new Error(`${filename}: Expected 5 ascension entries, got ${ascensions.length}.`);
  }

  return ascensions;
}

function parseKiokuFile(filename, warnings) {
  const fullPath = path.join(KIOKU_DIR, filename);
  const content = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');

  const key = filename.replace(/\.md$/, '');
  const h1Match = content.match(/^# (.+?)$/m);
  if (!h1Match) {
    throw new Error(`${filename}: Missing H1 heading.`);
  }
  const name = h1Match[1].trim();

  const srcComment = content.match(
    /^<!-- Source: (.+?) \| OldID: (.+?) \| Last Modified: (.+?) -->$/m,
  );
  const wikiUrl = srcComment ? srcComment[1].trim() : null;
  const oldid = srcComment ? srcComment[2].trim() : null;
  const lastModified = srcComment ? srcComment[3].trim() : null;

  const japaneseName = parseFieldValue(content, 'Japanese Name', filename);
  const charLine = parseFieldValue(content, 'Character', filename);
  const character = stripMarkdownLinks(charLine).trim();

  const rarityMatches = content.match(RARITY_ICON_RE);
  const rarity = rarityMatches ? rarityMatches.length : 0;
  if (rarity !== 3 && rarity !== 4 && rarity !== 5) {
    throw new Error(`${filename}: Unexpected rarity ${rarity}.`);
  }

  const elemLine = parseFieldValue(content, 'Element', filename);
  const elemMatch = elemLine.match(/\[([A-Za-z]+)\]\(/);
  if (!elemMatch) {
    throw new Error(`${filename}: Could not parse Element from "${elemLine}".`);
  }
  const element = elemMatch[1].trim();

  const roleLine = parseFieldValue(content, 'Role', filename);
  const roleMatch = roleLine.match(/\[([A-Za-z]+)\]\(/);
  if (!roleMatch) {
    throw new Error(`${filename}: Could not parse Role from "${roleLine}".`);
  }
  const role = roleMatch[1].trim();

  const id = parseFieldValue(content, 'ID', filename);
  if (!/^\d{8}$/.test(id)) {
    throw new Error(`${filename}: Invalid 8-digit ID "${id}".`);
  }

  const releaseDateRaw = parseFieldValue(content, 'Release Date', filename);
  const releaseDate = parseReleaseDate(releaseDateRaw);
  const howToObtain = parseFieldValue(content, 'How to Obtain', filename);

  const pvpBreakMatch = content.match(/^\[Break Gauge \(PvP\)\][^\n]*\n+(\d+)/m);
  if (!pvpBreakMatch) {
    throw new Error(`${filename}: Missing Break Gauge (PvP).`);
  }
  const breakGaugePvp = Number(pvpBreakMatch[1]);

  const targetWeightMatch = content.match(/^\[Targeting weight\][^\n]*\n+(\d+)/m);
  if (!targetWeightMatch) {
    throw new Error(`${filename}: Missing Targeting weight.`);
  }
  const targetingWeight = Number(targetWeightMatch[1]);

  const artMatch = content.match(
    /\[!\[[^\]]*Kioku Artwork\.png\]\((https:\/\/exedra\.wiki\/w\/images\/thumb\/[^)]+)\)/,
  );
  if (!artMatch) {
    throw new Error(`${filename}: Missing Kioku Artwork thumbnail URL.`);
  }
  const thumb299Url = artMatch[1];
  const sourceUrl = thumb299Url.replace('/299px-', '/600px-');
  const rawManualFilename = decodeURIComponent(path.posix.basename(new URL(sourceUrl).pathname));

  const stats = parseStats(content, filename, warnings);
  const skills = parseSkills(content, filename, rarity);
  const ascensions = parseAscensions(content, filename);

  const jaMeta = CHARACTER_NAMES_JA[character];
  if (!jaMeta) {
    warnings.push(`${filename}: Missing Japanese character name mapping for "${character}".`);
  }
  const characterJapaneseName = jaMeta?.japaneseName || character;
  const characterReading = jaMeta?.reading || '';

  return {
    key,
    id,
    characterId: id.slice(0, 4),
    rarity,
    name,
    japaneseName,
    character,
    characterJapaneseName,
    characterReading,
    element,
    role,
    releaseDate,
    howToObtain,
    breakGaugePvp,
    targetingWeight,
    source: {
      rawFile: `${KIOKU_DIR_REL}/${filename}`,
      wikiUrl,
      oldid,
      lastModified,
    },
    image: {
      filename: `${key}.png`,
      localPath: `${IMAGES_DIR_REL}/${key}.png`,
      webpFilename: `${key}.webp`,
      webpPath: `${IMAGES_DIR_REL}/${key}.webp`,
      thumb299Url,
      sourceUrl,
      rawManualFilename,
    },
    stats,
    skills,
    ascensions,
  };
}

function collectDslStats(characters) {
  const triggerCounts = new Map();
  const opcodeInfo = new Map(); // opcode -> { count, samples: Set }
  const paramKeys = new Map();
  const uniqueSkillIds = new Map(); // id -> Set(names)
  const fieldIds = new Map(); // id -> Set(names)
  const conditionalSkills = [];
  const conditionTerms = new Set();
  let totalBlocks = 0;

  function recordEffect(effect, char, origin) {
    totalBlocks++;
    if (effect.triggers) {
      for (const t of effect.triggers) {
        triggerCounts.set(t, (triggerCounts.get(t) || 0) + 1);
      }
    }
    if (!opcodeInfo.has(effect.opcode)) {
      opcodeInfo.set(effect.opcode, { count: 0, samples: new Set() });
    }
    const info = opcodeInfo.get(effect.opcode);
    info.count++;
    if (info.samples.size < 3) {
      info.samples.add(`${char.name} (${origin})`);
    }
    for (const [k, v] of Object.entries(effect.params)) {
      paramKeys.set(k, (paramKeys.get(k) || 0) + 1);
      const vals = Array.isArray(v) ? v : [v];
      if (k === 'Unique Skill ID') {
        for (const id of vals) {
          if (!uniqueSkillIds.has(id)) uniqueSkillIds.set(id, new Set());
          uniqueSkillIds.get(id).add(char.name);
        }
      }
      if (k === 'Field ID') {
        for (const id of vals) {
          if (!fieldIds.has(id)) fieldIds.set(id, new Set());
          fieldIds.get(id).add(char.name);
        }
      }
    }
    for (const condGroup of [effect.condition, effect.effectConditions]) {
      if (!condGroup) continue;
      for (const branch of condGroup) {
        for (const term of branch) {
          conditionTerms.add(term);
        }
      }
    }
  }

  for (const char of characters) {
    for (const [skillKey, skill] of Object.entries(char.skills)) {
      if (!skill) continue;
      for (const eff of skill.logic.effects) {
        recordEffect(eff, char, skillKey);
      }
      for (const cs of skill.logic.conditionalSkills) {
        conditionalSkills.push({
          skillId: cs.skillId,
          label: cs.label,
          character: char.name,
          id: char.id,
          origin: skillKey,
          effectCount: cs.effects.length,
        });
        for (const eff of cs.effects) {
          recordEffect(eff, char, `${skillKey}:${cs.skillId}`);
        }
      }
    }
    for (const asc of char.ascensions) {
      if (!asc.logic) continue;
      for (const eff of asc.logic.effects) {
        recordEffect(eff, char, `A${asc.level}`);
      }
      for (const cs of asc.logic.conditionalSkills) {
        conditionalSkills.push({
          skillId: cs.skillId,
          label: cs.label,
          character: char.name,
          id: char.id,
          origin: `A${asc.level}`,
          effectCount: cs.effects.length,
        });
        for (const eff of cs.effects) {
          recordEffect(eff, char, `A${asc.level}:${cs.skillId}`);
        }
      }
    }
  }

  return {
    totalBlocks,
    triggerCounts,
    opcodeInfo,
    paramKeys,
    uniqueSkillIds,
    fieldIds,
    conditionalSkills,
    conditionTermCount: conditionTerms.size,
  };
}

function buildDslCatalogMarkdown(characters, stats) {
  const lines = [];
  lines.push('# まどドラ キオク DSL 仕様カタログ');
  lines.push('');
  lines.push(
    `> 自動生成ファイル（\`scripts/build_kioku_data.mjs\` 出力）。対象: 全 **${characters.length}** キオク / 合計 **${stats.totalBlocks}** 効果ブロック。`,
  );
  lines.push('');
  lines.push('## 概要');
  lines.push('');
  lines.push('| 項目 | 件数 |');
  lines.push('|---|---|');
  lines.push(`| 対象キオク数 | ${characters.length} |`);
  lines.push(`| 効果ブロック総数（` + '`Do`' + `） | ${stats.totalBlocks} |`);
  lines.push(`| トリガー種別（` + '`On`' + `） | ${stats.triggerCounts.size} |`);
  lines.push(`| オペコード種別（` + '`Do`' + `） | ${stats.opcodeInfo.size} |`);
  lines.push(`| パラメータキー種別 | ${stats.paramKeys.size} |`);
  lines.push(`| 条件式ユニーク数（` + '`If` / `Effect Conditions`' + `） | ${stats.conditionTermCount} |`);
  lines.push(`| ` + '`Unique Skill ID`' + ` 種別 | ${stats.uniqueSkillIds.size} |`);
  lines.push(`| ` + '`Field ID`' + ` 種別 | ${stats.fieldIds.size} |`);
  lines.push(`| 派生スキル（` + '`Conditional Skills`' + `） | ${stats.conditionalSkills.length} |`);
  lines.push('');

  lines.push('## トリガー（`On`）');
  lines.push('');
  lines.push('| トリガー | 出現回数 |');
  lines.push('|---|---|');
  for (const [trigger, count] of [...stats.triggerCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`| \`${trigger}\` | ${count} |`);
  }
  lines.push('');

  lines.push('## オペコード（`Do`）');
  lines.push('');
  lines.push('| オペコード | 出現回数 | 使用例（最大3件） |');
  lines.push('|---|---|---|');
  for (const [opcode, info] of [...stats.opcodeInfo.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))) {
    const samples = [...info.samples].join(', ');
    lines.push(`| \`${opcode}\` | ${info.count} | ${samples} |`);
  }
  lines.push('');

  lines.push('## パラメータキー');
  lines.push('');
  lines.push('| キー | 出現回数 |');
  lines.push('|---|---|');
  for (const [k, count] of [...stats.paramKeys.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`| \`${k}\` | ${count} |`);
  }
  lines.push('');

  lines.push('## Unique Skill ID 一覧');
  lines.push('');
  lines.push('| Unique Skill ID | 使用キオク |');
  lines.push('|---|---|');
  for (const [id, names] of [...stats.uniqueSkillIds.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    lines.push(`| \`${id}\` | ${[...names].join(', ')} |`);
  }
  lines.push('');

  lines.push('## Field ID 一覧');
  lines.push('');
  lines.push('| Field ID | 使用キオク |');
  lines.push('|---|---|');
  for (const [id, names] of [...stats.fieldIds.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    lines.push(`| \`${id}\` | ${[...names].join(', ')} |`);
  }
  lines.push('');

  lines.push('## 派生スキル（Conditional Skills）一覧');
  lines.push('');
  lines.push('| Skill ID | 種別・ラベル | キオク（ID） | 定義元 | 効果数 |');
  lines.push('|---|---|---|---|---|');
  for (const cs of [...stats.conditionalSkills].sort((a, b) => Number(a.skillId) - Number(b.skillId) || a.id.localeCompare(b.id))) {
    lines.push(`| \`${cs.skillId}\` | ${cs.label} | ${cs.character} (\`${cs.id}\`) | \`${cs.origin}\` | ${cs.effectCount} |`);
  }
  lines.push('');

  return lines.join('\n');
}

function main() {
  const { dryRun, skipCatalog } = parseArgs(process.argv.slice(2));

  const entries = fs.readdirSync(KIOKU_DIR, { withFileTypes: true });
  const mdFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (mdFiles.length === 0) {
    throw new Error(`No .md files found in ${KIOKU_DIR_REL}.`);
  }

  const warnings = [];
  const characters = mdFiles.map((f) => parseKiokuFile(f, warnings));

  // Verify unique IDs and sort: rarity desc, then numeric ID asc
  const idSet = new Set();
  for (const c of characters) {
    if (idSet.has(c.id)) {
      throw new Error(`Duplicate Kioku ID ${c.id}: ${c.key}`);
    }
    idSet.add(c.id);
  }

  characters.sort((a, b) => {
    if (b.rarity !== a.rarity) return b.rarity - a.rarity;
    return Number(a.id) - Number(b.id);
  });

  const dslStats = collectDslStats(characters);

  console.log(
    `Parsed ${characters.length} Kiokus successfully (5-star: ${characters.filter((c) => c.rarity === 5).length}, 4-star: ${characters.filter((c) => c.rarity === 4).length}, 3-star: ${characters.filter((c) => c.rarity === 3).length}).`,
  );
  console.log(
    `DSL: ${dslStats.totalBlocks} effect blocks | ${dslStats.triggerCounts.size} triggers | ${dslStats.opcodeInfo.size} opcodes | ${dslStats.conditionalSkills.length} conditional skills.`,
  );
  if (warnings.length > 0) {
    console.log(`Warnings (${warnings.length}):`);
    for (const w of warnings) {
      console.log(`  WARN: ${w}`);
    }
  } else {
    console.log('Warnings: 0');
  }

  if (dryRun) {
    console.log('--- DRY RUN (no files written) ---');
    return;
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const char of characters) {
    const outPath = path.join(OUTPUT_DIR, `${char.key}.json`);
    fs.writeFileSync(outPath, JSON.stringify(char, null, 2) + '\n', 'utf8');
  }

  const indexPayload = {
    generatedAt: new Date().toISOString(),
    sourceDir: KIOKU_DIR_REL,
    count: characters.length,
    characters,
  };
  fs.writeFileSync(INDEX_PATH, JSON.stringify(indexPayload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${characters.length} individual JSON files and ${INDEX_REL}.`);

  if (!skipCatalog) {
    fs.mkdirSync(path.dirname(CATALOG_PATH), { recursive: true });
    const catalogMd = buildDslCatalogMarkdown(characters, dslStats);
    fs.writeFileSync(CATALOG_PATH, catalogMd, 'utf8');
    console.log(`Wrote ${CATALOG_REL}.`);
  }
}

main();
