#!/usr/bin/env node
/**
 * Normalizes raw Wiki Markdown files in data/raw_wiki/kioku/:
 *   1. Strips Wiki header/menu/footer chrome, keeping only the body plus a
 *      single metadata comment line (Source / OldID / Last Modified).
 *   2. Renames files to {rarity}_{id}_{SanitizedName}.md.
 *
 * Only processes .md files directly inside data/raw_wiki/kioku/ (subdirectories
 * such as img/ are never touched). Safe to re-run (idempotent).
 *
 * Usage:
 *   node scripts/normalize_raw_kioku.mjs --dry-run
 *   node scripts/normalize_raw_kioku.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const KIOKU_DIR_REL = 'data/raw_wiki/kioku';
const KIOKU_DIR = path.join(REPO_ROOT, KIOKU_DIR_REL);

const RARITY_ICON_RE =
  /!\[\]\(https:\/\/exedra\.wiki\/w\/images\/thumb\/e\/ef\/Rarity_Icon\.png\/20px-Rarity_Icon\.png\)/g;
const KIOKU_TAB_RE = /^\[Kioku\]\(https:\/\/exedra\.wiki\/wiki\/Special:MyLanguage\/[^\r\n]*$/m;
const TOOLS_END_RE = /^- \[\]\(https:\/\/exedra\.wiki\/wiki\/[^\r\n]*折り畳み可能な要素をすべて[^\r\n]*\)$/m;
const CATEGORY_FOOTER_RE = /^\[カテゴリ\]\(https:\/\/exedra\.wiki\/wiki\/Special:Categories[^\r\n]*$/m;
const TARGET_FILENAME_RE = /^[345]_\d{8}_[A-Za-z0-9_]+\.md$/;

const REQUIRED_MARKERS = [
  'Japanese Name',
  'ID',
  'Break Gauge (PvP)',
  'Targeting weight',
  '### Stats',
  '|Total|',
  '### Skills',
  '### Ascensions',
  'Unique Crystalis Ability',
  'Kioku_Artwork.png',
];

const FORBIDDEN_MARKERS = [
  'メインメニュー',
  'Powered by MediaWiki',
  'プライバシー・ポリシー',
];

function parseArgs(argv) {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/normalize_raw_kioku.mjs [--dry-run]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dryRun };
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

function countRarity(content) {
  const matches = content.match(RARITY_ICON_RE);
  return matches ? matches.length : 0;
}

function normalizeContent(filename, rawContent) {
  const content = rawContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const h1Match = content.match(/^# (.+?)$/m);
  if (!h1Match) {
    throw new Error(`${filename}: Missing H1 heading (# Name).`);
  }
  const h1Name = h1Match[1].trim();

  const idMatch = content.match(/^ID\n+(\d+)/m);
  if (!idMatch) {
    throw new Error(`${filename}: Missing numeric ID field.`);
  }
  const id = idMatch[1];

  const rarity = countRarity(content);
  if (rarity !== 3 && rarity !== 4 && rarity !== 5) {
    throw new Error(`${filename}: Unexpected rarity icon count ${rarity} (expected 3, 4, or 5).`);
  }

  const sanitized = sanitizeName(h1Name);
  const targetName = `${rarity}_${id}_${sanitized}.md`;
  if (!TARGET_FILENAME_RE.test(targetName)) {
    throw new Error(`${filename}: Invalid target filename "${targetName}" for "${h1Name}".`);
  }

  const tabMatch = KIOKU_TAB_RE.exec(content) || TOOLS_END_RE.exec(content);
  const catMatch = CATEGORY_FOOTER_RE.exec(content);

  let normalized;
  let mode;

  if (tabMatch && catMatch) {
    const bodyStart = tabMatch.index + tabMatch[0].length;
    if (catMatch.index <= bodyStart) {
      throw new Error(`${filename}: Category footer appears before [Kioku] tab marker.`);
    }

    const wikiUrlMatch = content.match(/^- \[ページ\]\((https:\/\/exedra\.wiki\/wiki\/[^ )]+)/m);
    const oldidMatch = content.match(/oldid=(\d+)/);
    const lastModMatch = content.match(/このページの最終更新日時は (.+?) です。/);

    const wikiUrl = wikiUrlMatch ? wikiUrlMatch[1] : 'unknown';
    const oldid = oldidMatch ? oldidMatch[1] : 'unknown';
    const lastModified = lastModMatch ? lastModMatch[1] : 'unknown';

    const body = content.slice(bodyStart, catMatch.index).trim();
    normalized = `# ${h1Name}\n\n<!-- Source: ${wikiUrl} | OldID: ${oldid} | Last Modified: ${lastModified} -->\n\n${body}\n`;
    mode = 'stripped';
  } else if (
    content.startsWith(`# ${h1Name}\n`) &&
    /^<!-- Source:/m.test(content) &&
    !content.includes('メインメニュー') &&
    !content.includes('[カテゴリ]')
  ) {
    normalized = content.endsWith('\n') ? content : `${content}\n`;
    mode = 'already-clean';
  } else {
    throw new Error(
      `${filename}: Unrecognized format (tab=${Boolean(tabMatch)}, footer=${Boolean(catMatch)}).`,
    );
  }

  for (const marker of REQUIRED_MARKERS) {
    if (!normalized.includes(marker)) {
      throw new Error(`${filename}: Normalized output missing required marker "${marker}".`);
    }
  }
  for (const marker of FORBIDDEN_MARKERS) {
    if (normalized.includes(marker)) {
      throw new Error(`${filename}: Normalized output still contains forbidden marker "${marker}".`);
    }
  }

  return {
    oldName: filename,
    newName: targetName,
    h1Name,
    id,
    rarity,
    mode,
    normalized,
    changedContent: normalized !== rawContent,
    changedName: filename !== targetName,
  };
}

function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));

  const entries = fs.readdirSync(KIOKU_DIR, { withFileTypes: true });
  const mdFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (mdFiles.length === 0) {
    throw new Error(`No .md files found in ${KIOKU_DIR_REL}.`);
  }

  const plans = [];
  const targetMap = new Map();
  const idMap = new Map();

  for (const filename of mdFiles) {
    const fullPath = path.join(KIOKU_DIR, filename);
    const rawContent = fs.readFileSync(fullPath, 'utf8');
    const plan = normalizeContent(filename, rawContent);

    if (targetMap.has(plan.newName)) {
      throw new Error(
        `Target filename collision: "${plan.newName}" from "${targetMap.get(plan.newName)}" and "${filename}".`,
      );
    }
    targetMap.set(plan.newName, filename);

    if (idMap.has(plan.id)) {
      throw new Error(`Duplicate ID ${plan.id} in "${idMap.get(plan.id)}" and "${filename}".`);
    }
    idMap.set(plan.id, filename);

    plans.push(plan);
  }

  const toRename = plans.filter((p) => p.changedName).length;
  const toRewrite = plans.filter((p) => p.changedContent).length;
  const stripped = plans.filter((p) => p.mode === 'stripped').length;
  const alreadyClean = plans.filter((p) => p.mode === 'already-clean').length;
  const star5 = plans.filter((p) => p.rarity === 5).length;
  const star4 = plans.filter((p) => p.rarity === 4).length;
  const star3 = plans.filter((p) => p.rarity === 3).length;

  console.log(
    `Pre-flight passed for ${plans.length} files (5-star: ${star5}, 4-star: ${star4}, 3-star: ${star3}).`,
  );
  console.log(
    `Mode: ${stripped} stripped, ${alreadyClean} already-clean | Updates: ${toRename} rename, ${toRewrite} rewrite.`,
  );

  if (dryRun) {
    console.log('--- DRY RUN (no files modified) ---');
    console.log('First 5:');
    for (const p of plans.slice(0, 5)) {
      console.log(`  ${p.oldName} -> ${p.newName} [${p.mode}]`);
    }
    console.log('Last 5:');
    for (const p of plans.slice(-5)) {
      console.log(`  ${p.oldName} -> ${p.newName} [${p.mode}]`);
    }
    return;
  }

  let written = 0;
  let unlinked = 0;

  for (const p of plans) {
    if (!p.changedName && !p.changedContent) {
      continue;
    }
    const oldPath = path.join(KIOKU_DIR, p.oldName);
    const newPath = path.join(KIOKU_DIR, p.newName);

    fs.writeFileSync(newPath, p.normalized, 'utf8');
    written++;

    if (p.changedName && oldPath.toLowerCase() !== newPath.toLowerCase()) {
      fs.unlinkSync(oldPath);
      unlinked++;
    } else if (p.changedName && oldPath !== newPath) {
      // Case-only rename safety on Windows
      const tempPath = path.join(KIOKU_DIR, `${p.newName}.tmp_rename`);
      fs.renameSync(oldPath, tempPath);
      fs.renameSync(tempPath, newPath);
      unlinked++;
    }
  }

  console.log(`Completed: ${written} files written, ${unlinked} old files removed.`);
}

main();
