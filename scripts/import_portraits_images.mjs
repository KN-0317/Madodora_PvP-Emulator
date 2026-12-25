#!/usr/bin/env node
/**
 * Offline importer for locally saved Wiki portrait thumbnail PNGs.
 * Copies and renames images from the browser-saved "*_files" directory
 * into data/portraits/images/ to match data/portraits/portraits.json 1-to-1.
 *
 * Zero network access.
 *
 * Usage:
 *   node scripts/import_portraits_images.mjs
 *   node scripts/import_portraits_images.mjs --dry-run
 *   node scripts/import_portraits_images.mjs --force
 *   node scripts/import_portraits_images.mjs --source "path/to/saved_files"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DATA_REL = 'data/portraits/portraits.json';
const DEFAULT_SOURCE_REL = 'data/raw_wiki/portraits/Portraits - Magia Exedra Wiki_files';
const IMAGES_DIR_REL = 'data/portraits/images';

const DATA_PATH = path.join(REPO_ROOT, DATA_REL);
const IMAGES_DIR = path.join(REPO_ROOT, IMAGES_DIR_REL);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function parseArgs(argv) {
  const opts = {
    sourceDir: path.join(REPO_ROOT, DEFAULT_SOURCE_REL),
    dryRun: false,
    force: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--source') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --source');
      }
      opts.sourceDir = path.resolve(argv[++i]);
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/import_portraits_images.mjs [options]',
          `  --source <dir>  Source folder containing saved PNGs (default: ${DEFAULT_SOURCE_REL})`,
          '  --dry-run       Validate matches and PNG headers without copying files',
          '  --force         Recopy even if an identical valid PNG already exists',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function readPngInfo(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size < 24) {
    return null;
  }
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(24);
    const bytesRead = fs.readSync(fd, header, 0, 24, 0);
    if (bytesRead < 24 || !header.subarray(0, 8).equals(PNG_MAGIC)) {
      return null;
    }
    const width = header.readUInt32BE(16);
    const height = header.readUInt32BE(20);
    return { size: stat.size, width, height };
  } finally {
    fs.closeSync(fd);
  }
}

function assertSafeTargetPath(localRelPath) {
  const resolved = path.resolve(REPO_ROOT, localRelPath);
  const imagesRoot = path.resolve(IMAGES_DIR);
  const prefix = imagesRoot.endsWith(path.sep) ? imagesRoot : imagesRoot + path.sep;
  if (!resolved.startsWith(prefix)) {
    throw new Error(`Unsafe target path outside ${IMAGES_DIR_REL}: ${localRelPath}`);
  }
  return resolved;
}

function getCandidateFilenames(sourceUrl) {
  const urlBase = sourceUrl.split('/').pop();
  if (!urlBase) {
    throw new Error(`Could not extract filename from sourceUrl: ${sourceUrl}`);
  }
  const decBase = decodeURIComponent(urlBase);
  const winSafe = decBase.replace(/[<>:"/\\|?*]/g, '_');
  return [...new Set([urlBase, decBase, winSafe])];
}

function filesAreIdentical(srcPath, dstPath) {
  const srcStat = fs.statSync(srcPath);
  const dstStat = fs.statSync(dstPath);
  if (srcStat.size !== dstStat.size) return false;
  return fs.readFileSync(srcPath).equals(fs.readFileSync(dstPath));
}

function copyAtomic(srcPath, dstPath) {
  const tmpPath = `${dstPath}.tmp`;
  try {
    fs.copyFileSync(srcPath, tmpPath);
    fs.renameSync(tmpPath, dstPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(DATA_PATH)) {
    throw new Error(
      `Metadata file not found: ${DATA_REL}. Run scripts/build_portraits_data.mjs first.`,
    );
  }
  if (!fs.existsSync(opts.sourceDir) || !fs.statSync(opts.sourceDir).isDirectory()) {
    throw new Error(`Source directory not found: ${opts.sourceDir}`);
  }

  const metadata = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const portraits = metadata.portraits;
  if (!Array.isArray(portraits) || portraits.length === 0) {
    throw new Error(`${DATA_REL} contains no portraits.`);
  }

  const sourceEntries = new Set(fs.readdirSync(opts.sourceDir));
  const missing = [];
  const invalid = [];
  const matched = [];
  const dimensionCounts = new Map();

  let minBytes = Infinity;
  let maxBytes = 0;
  let totalBytes = 0;

  for (const p of portraits) {
    const candidates = getCandidateFilenames(p.image?.sourceUrl || '');
    const foundName = candidates.find((name) => sourceEntries.has(name));
    if (!foundName) {
      missing.push({ id: p.id, name: p.name, candidates });
      continue;
    }

    const srcPath = path.join(opts.sourceDir, foundName);
    const pngInfo = readPngInfo(srcPath);
    if (!pngInfo) {
      invalid.push({ id: p.id, name: p.name, foundName });
      continue;
    }

    const dstPath = assertSafeTargetPath(p.image.localPath);
    const dimKey = `${pngInfo.width}x${pngInfo.height}`;
    dimensionCounts.set(dimKey, (dimensionCounts.get(dimKey) || 0) + 1);
    minBytes = Math.min(minBytes, pngInfo.size);
    maxBytes = Math.max(maxBytes, pngInfo.size);
    totalBytes += pngInfo.size;

    matched.push({ portrait: p, srcPath, dstPath, foundName, pngInfo });
  }

  let copied = 0;
  let skipped = 0;

  if (!opts.dryRun && missing.length === 0 && invalid.length === 0) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
    for (const item of matched) {
      if (
        !opts.force &&
        fs.existsSync(item.dstPath) &&
        readPngInfo(item.dstPath) !== null &&
        filesAreIdentical(item.srcPath, item.dstPath)
      ) {
        skipped++;
        continue;
      }
      copyAtomic(item.srcPath, item.dstPath);
      copied++;
    }
  }

  console.log(`Source directory : ${opts.sourceDir}`);
  console.log(`Target directory : ${IMAGES_DIR_REL}`);
  console.log(`Total portraits  : ${portraits.length}`);
  console.log(`Matched valid PNG: ${matched.length}`);
  console.log(`Missing          : ${missing.length}`);
  console.log(`Invalid PNG      : ${invalid.length}`);
  if (!opts.dryRun) {
    console.log(`Copied           : ${copied}`);
    console.log(`Skipped (same)   : ${skipped}`);
  }
  if (matched.length > 0) {
    console.log(
      `File size range  : ${formatBytes(minBytes)} ~ ${formatBytes(maxBytes)} (total: ${formatBytes(totalBytes)})`,
    );
    const dims = [...dimensionCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([dim, cnt]) => `${dim} (${cnt})`)
      .join(', ');
    console.log(`Dimensions       : ${dims}`);
  }

  if (missing.length > 0) {
    console.error('\nERROR: Missing portrait image files:');
    for (const m of missing) {
      console.error(`  ${m.id} (${m.name}): tried ${JSON.stringify(m.candidates)}`);
    }
  }
  if (invalid.length > 0) {
    console.error('\nERROR: Invalid PNG files:');
    for (const inv of invalid) {
      console.error(`  ${inv.id} (${inv.name}): ${inv.foundName}`);
    }
  }
  if (missing.length > 0 || invalid.length > 0) {
    process.exit(1);
  }

  if (opts.dryRun) {
    console.log('\n[DRY-RUN] Validation passed. No files were copied.');
  } else {
    console.log(`\nDone. All ${matched.length} portraits imported to ${IMAGES_DIR_REL}/.`);
  }
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
