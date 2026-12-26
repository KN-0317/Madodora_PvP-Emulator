#!/usr/bin/env node
/**
 * Compares data/list.md against Markdown files in data/raw_wiki/kioku/
 * strictly by Name (independent of filename prefix/order).
 *
 * Usage:
 *   node scripts/sync_kioku_list.mjs
 *   node scripts/sync_kioku_list.mjs --create-missing
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const LIST_REL = 'data/list.md';
const KIOKU_DIR_REL = 'data/raw_wiki/kioku';
const LIST_PATH = path.join(REPO_ROOT, LIST_REL);
const KIOKU_DIR = path.join(REPO_ROOT, KIOKU_DIR_REL);

const TABLE_HEADER =
  '|Image|Name|Character|Rarity|Element|Role|Release Date|Date Added to Permanent Fate Weave|';
const RARITY_ICON_RE =
  /!\[\]\(https:\/\/exedra\.wiki\/w\/images\/thumb\/e\/ef\/Rarity_Icon\.png\/20px-Rarity_Icon\.png\)/g;

function parseArgs(argv) {
  let createMissing = false;
  for (const arg of argv) {
    if (arg === '--create-missing') {
      createMissing = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/sync_kioku_list.mjs [--create-missing]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { createMissing };
}

function sanitizeName(name) {
  return name
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/[',]/g, '')
    .replace(/[ \u2606-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function parseListMd(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');

  const headerIdx = lines.findIndex((l) => l.trim() === TABLE_HEADER);
  if (headerIdx === -1) {
    throw new Error(`Could not find expected table header in ${LIST_REL}.`);
  }

  const records = [];
  for (let i = headerIdx + 2; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('|')) break;

    const cols = line
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    if (cols.length !== 8) {
      throw new Error(`${LIST_REL} line ${i + 1}: expected 8 columns, got ${cols.length}.`);
    }

    const nameMatch = cols[1].match(/^\[([^\]]+)\]\((https:\/\/[^ )]+)/);
    const charMatch = cols[2].match(/^\[([^\]]+)\]/);
    const rarityMatches = cols[3].match(RARITY_ICON_RE);
    const elemMatch = cols[4].match(/\[([A-Za-z]+)\]\(https:\/\/exedra\.wiki\/wiki\/[A-Za-z]+ /);
    const roleMatch = cols[5].match(/\[([A-Za-z]+)\]\(https:\/\/exedra\.wiki\/wiki\/[A-Za-z]+ /);

    if (!nameMatch || !charMatch || !rarityMatches || !elemMatch || !roleMatch) {
      throw new Error(`${LIST_REL} line ${i + 1}: failed to parse Kioku row "${line.slice(0, 120)}".`);
    }

    records.push({
      index: records.length + 1,
      name: nameMatch[1].trim(),
      wikiUrl: nameMatch[2].trim(),
      character: charMatch[1].trim(),
      rarity: rarityMatches.length,
      element: elemMatch[1].trim(),
      role: roleMatch[1].trim(),
      releaseDate: cols[6].trim(),
    });
  }

  const declaredMatch = raw.match(/There are \*\*(\d+)\*\* Kiokus:/i);
  if (declaredMatch) {
    const declared = Number(declaredMatch[1]);
    if (declared !== records.length) {
      throw new Error(
        `${LIST_REL}: declared ${declared} Kiokus, but parsed ${records.length} table rows.`,
      );
    }
  }

  return records;
}

function scanKiokuDir(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const mdFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const byName = new Map();
  const emptyFiles = [];

  for (const filename of mdFiles) {
    const fullPath = path.join(dirPath, filename);
    const content = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');

    if (!content.trim()) {
      emptyFiles.push(filename);
      continue;
    }

    const h1Match = content.match(/^# (.+?)$/m);
    if (!h1Match) {
      console.warn(`WARN: ${filename} has no H1 heading (# Name).`);
      continue;
    }
    const name = h1Match[1].trim();
    const id = (content.match(/^ID\n+(\d+)/m) || [])[1] || null;
    const rarityMatches = content.match(RARITY_ICON_RE);
    const rarity = rarityMatches ? rarityMatches.length : null;
    const charMatch = content.match(/^Character\n+\[([^\]]+)\]/m);
    const elemMatch = content.match(/^Element\n+[^\n]*\[([A-Za-z]+)\]\(/m);
    const roleMatch = content.match(/^Role\n+[^\n]*\[([A-Za-z]+)\]\(/m);

    if (byName.has(name)) {
      throw new Error(`Duplicate Kioku name "${name}" in ${byName.get(name).file} and ${filename}.`);
    }

    byName.set(name, {
      file: filename,
      name,
      id,
      rarity,
      character: charMatch ? charMatch[1].trim() : null,
      element: elemMatch ? elemMatch[1].trim() : null,
      role: roleMatch ? roleMatch[1].trim() : null,
    });
  }

  return { byName, emptyFiles, totalFiles: mdFiles.length };
}

function main() {
  const { createMissing } = parseArgs(process.argv.slice(2));

  const listRecords = parseListMd(LIST_PATH);
  const { byName, emptyFiles, totalFiles } = scanKiokuDir(KIOKU_DIR);

  const listNameSet = new Set(listRecords.map((r) => r.name));
  const missing = [];
  const mismatches = [];
  let matched = 0;

  for (const rec of listRecords) {
    const existing = byName.get(rec.name);
    if (!existing) {
      missing.push(rec);
      continue;
    }
    matched++;

    const diffs = [];
    if (existing.rarity !== rec.rarity) {
      diffs.push(`rarity(list=${rec.rarity}, file=${existing.rarity})`);
    }
    if (existing.character !== rec.character) {
      diffs.push(`character(list="${rec.character}", file="${existing.character}")`);
    }
    if (existing.element !== rec.element) {
      diffs.push(`element(list="${rec.element}", file="${existing.element}")`);
    }
    if (existing.role !== rec.role) {
      diffs.push(`role(list="${rec.role}", file="${existing.role}")`);
    }
    if (diffs.length > 0) {
      mismatches.push({ name: rec.name, file: existing.file, diffs });
    }
  }

  const extra = [];
  for (const [name, info] of byName.entries()) {
    if (!listNameSet.has(name)) {
      extra.push(info);
    }
  }

  const rarityCounts = listRecords.reduce((acc, r) => {
    acc[r.rarity] = (acc[r.rarity] || 0) + 1;
    return acc;
  }, {});

  console.log(
    `List records : ${listRecords.length} (5★:${rarityCounts[5] || 0}, 4★:${rarityCounts[4] || 0}, 3★:${rarityCounts[3] || 0})`,
  );
  console.log(`Kioku files  : ${totalFiles} (${emptyFiles.length} empty)`);
  console.log(`Matched      : ${matched}`);
  console.log(`Missing      : ${missing.length}`);
  console.log(`Extra        : ${extra.length}`);
  console.log(`Mismatches   : ${mismatches.length}`);

  if (emptyFiles.length > 0) {
    console.log('\nEmpty placeholder files:');
    for (const f of emptyFiles) {
      console.log(`  - ${f}`);
    }
  }

  if (missing.length > 0) {
    console.log(`\nMissing (in ${LIST_REL}, not populated in ${KIOKU_DIR_REL}/):`);
    for (const rec of missing) {
      console.log(
        `  - #${String(rec.index).padStart(3, '0')} [${rec.rarity}★ ${rec.element} ${rec.role}] ${rec.name} (${rec.character}, ${rec.releaseDate}) -> ${rec.wikiUrl}`,
      );
      if (createMissing) {
        const fname = `new_${String(rec.index).padStart(3, '0')}_${sanitizeName(rec.name)}.md`;
        const fullPath = path.join(KIOKU_DIR, fname);
        if (!fs.existsSync(fullPath)) {
          fs.writeFileSync(fullPath, '', 'utf8');
          console.log(`    Created placeholder: ${KIOKU_DIR_REL}/${fname}`);
        } else {
          console.log(`    Placeholder already exists: ${KIOKU_DIR_REL}/${fname}`);
        }
      }
    }
  }

  if (extra.length > 0) {
    console.log(`\nExtra (in ${KIOKU_DIR_REL}/, not in ${LIST_REL}):`);
    for (const info of extra) {
      console.log(`  - ${info.file} (${info.name}, ID=${info.id})`);
    }
  }

  if (mismatches.length > 0) {
    console.log('\nMetadata mismatches:');
    for (const m of mismatches) {
      console.log(`  - ${m.file} (${m.name}): ${m.diffs.join(', ')}`);
    }
  }

  if (
    missing.length === 0 &&
    extra.length === 0 &&
    mismatches.length === 0 &&
    emptyFiles.length === 0
  ) {
    console.log(`\nSync OK: ${LIST_REL} and ${KIOKU_DIR_REL}/ are completely in sync.`);
  }
}

main();
