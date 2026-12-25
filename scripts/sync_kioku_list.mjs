#!/usr/bin/env node
/**
 * Compares data/list.txt against Markdown files in data/raw_wiki/kioku/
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

const LIST_REL = 'data/list.txt';
const KIOKU_DIR_REL = 'data/raw_wiki/kioku';
const LIST_PATH = path.join(REPO_ROOT, LIST_REL);
const KIOKU_DIR = path.join(REPO_ROOT, KIOKU_DIR_REL);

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

function buildWikiUrl(name) {
  return `https://exedra.wiki/wiki/${encodeURIComponent(name.replace(/ /g, '_'))}`;
}

function parseListTxt(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const records = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('\t')) continue;

    const p1 = line.split('\t');
    const name = (p1[1] || '').trim();
    const character = (p1[2] || '').trim();

    let blanks = 0;
    let j = i + 1;
    while (j < lines.length && lines[j] === '') {
      blanks++;
      j++;
    }
    if (j >= lines.length) {
      throw new Error(`Unexpected end of ${LIST_REL} after "${name}".`);
    }
    const p2 = lines[j].split('\t');
    const element = (p2[0] || '').trim();
    const role = (p2[1] || '').trim();
    const releaseDate = (p2[2] || '').trim();

    records.push({
      name,
      character,
      rarity: blanks,
      element,
      role,
      releaseDate,
      wikiUrl: buildWikiUrl(name),
    });

    i = j;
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

  const listRecords = parseListTxt(LIST_PATH);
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

  console.log(`List records : ${listRecords.length}`);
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
    console.log('\nMissing (in list.txt, not in data/raw_wiki/kioku/):');
    for (const rec of missing) {
      console.log(
        `  - [${rec.rarity}★ ${rec.element} ${rec.role}] ${rec.name} (${rec.character}, ${rec.releaseDate}) -> ${rec.wikiUrl}`,
      );
      if (createMissing) {
        const fname = `new_${sanitizeName(rec.name)}.md`;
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
    console.log('\nExtra (in data/raw_wiki/kioku/, not in list.txt):');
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

  if (missing.length === 0 && extra.length === 0 && mismatches.length === 0 && emptyFiles.length === 0) {
    console.log('\nSync OK: list.txt and data/raw_wiki/kioku/ are completely in sync.');
  }
}

main();
