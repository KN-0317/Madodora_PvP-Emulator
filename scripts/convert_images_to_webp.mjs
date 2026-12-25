#!/usr/bin/env node
/**
 * Reusable batch PNG -> WebP converter powered by ffmpeg (libwebp).
 * Non-destructive by default (keeps source PNGs unless --delete-source is passed).
 *
 * Usage:
 *   node scripts/convert_images_to_webp.mjs --all --quality 0.95 --dry-run
 *   node scripts/convert_images_to_webp.mjs --all --quality 0.95
 *   node scripts/convert_images_to_webp.mjs --dir data/characters/images --quality 95
 *   node scripts/convert_images_to_webp.mjs --all --quality 0.95 --delete-source
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DEFAULT_ALL_DIRS = ['data/characters/images', 'data/portraits/images'];

function parseQuality(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid quality value: "${raw}". Use 0–1 (e.g. 0.95) or 0–100 (e.g. 95).`);
  }
  if (num > 0 && num <= 1) {
    return Math.round(num * 100);
  }
  if (num <= 100) {
    return Math.round(num);
  }
  throw new Error(`Quality out of range: "${raw}". Must be in (0, 1] or [0, 100].`);
}

function parseArgs(argv) {
  const opts = {
    dirs: [],
    all: false,
    quality: 95,
    concurrency: 4,
    force: false,
    deleteSource: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option ${arg}`);
      }
      return argv[++i];
    };

    if (arg === '--dir') {
      opts.dirs.push(nextVal());
    } else if (arg === '--all') {
      opts.all = true;
    } else if (arg === '--quality' || arg === '-q') {
      opts.quality = parseQuality(nextVal());
    } else if (arg === '--concurrency') {
      const n = Number(nextVal());
      if (!Number.isInteger(n) || n < 1 || n > 16) {
        throw new Error('--concurrency must be an integer between 1 and 16.');
      }
      opts.concurrency = n;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--delete-source') {
      opts.deleteSource = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/convert_images_to_webp.mjs [options]',
          '  --dir <path>         Directory containing PNG files (repeatable)',
          '  --all                Convert data/characters/images and data/portraits/images',
          '  --quality <num>      WebP quality: 0–1 (e.g. 0.95) or 0–100 (default: 95)',
          '  --concurrency <N>    Parallel ffmpeg jobs (default: 4)',
          '  --force              Re-encode even if valid .webp already exists',
          '  --delete-source      Delete original .png after verifying .webp output',
          '  --dry-run            Plan without encoding or modifying files',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.all) {
    for (const d of DEFAULT_ALL_DIRS) {
      if (!opts.dirs.includes(d)) opts.dirs.push(d);
    }
  }

  if (opts.dirs.length === 0) {
    throw new Error('Specify at least one --dir <path> or use --all.');
  }

  return opts;
}

function isValidWebpFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= 12) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(12);
      const bytesRead = fs.readSync(fd, header, 0, 12, 0);
      return (
        bytesRead === 12 &&
        header.subarray(0, 4).toString('ascii') === 'RIFF' &&
        header.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function formatMB(bytes) {
  return (bytes / 1024 / 1024).toFixed(2);
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

async function convertOne(pngPath, webpPath, quality) {
  const dir = path.dirname(webpPath);
  const stem = path.basename(webpPath, '.webp');
  const tmpPath = path.join(dir, `.${stem}.tmp.webp`);

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        pngPath,
        '-c:v',
        'libwebp',
        '-quality',
        String(quality),
        '-compression_level',
        '6',
        '-f',
        'webp',
        tmpPath,
      ],
      { windowsHide: true },
    );

    if (!isValidWebpFile(tmpPath)) {
      throw new Error(`Encoded output failed RIFF/WEBP validation: ${tmpPath}`);
    }

    fs.renameSync(tmpPath, webpPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup failure
      }
    }
    throw err;
  }
}

async function processDirectory(relDir, opts) {
  const absDir = path.resolve(REPO_ROOT, relDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`Directory not found: ${relDir}`);
  }

  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  const pngFiles = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.png'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const toConvert = [];
  const skipped = [];

  for (const pngName of pngFiles) {
    const stem = pngName.slice(0, -4);
    const pngPath = path.join(absDir, pngName);
    const webpPath = path.join(absDir, `${stem}.webp`);

    if (!opts.force && isValidWebpFile(webpPath)) {
      skipped.push({ pngName, pngPath, webpPath });
    } else {
      toConvert.push({ pngName, pngPath, webpPath });
    }
  }

  console.log(`\n=== ${relDir} ===`);
  console.log(
    `PNG files: ${pngFiles.length} | To convert: ${toConvert.length} | Skipped (valid WebP exists): ${skipped.length}`,
  );

  if (opts.dryRun) {
    const pngTotalBytes = pngFiles.reduce(
      (sum, f) => sum + fs.statSync(path.join(absDir, f)).size,
      0,
    );
    console.log(
      `[DRY-RUN] PNG total: ${formatMB(pngTotalBytes)} MB | quality=${opts.quality} | deleteSource=${opts.deleteSource}`,
    );
    return { relDir, converted: 0, skipped: skipped.length, errors: 0, pngBytes: pngTotalBytes, webpBytes: 0, deleted: 0 };
  }

  let converted = 0;
  let deleted = 0;
  let errors = 0;
  const failed = [];

  await runPool(toConvert, opts.concurrency, async (item, idx) => {
    try {
      await convertOne(item.pngPath, item.webpPath, opts.quality);
      converted++;
      if (converted % 25 === 0 || converted === toConvert.length) {
        console.log(`  [${converted}/${toConvert.length}] ${path.basename(item.webpPath)}`);
      }
    } catch (err) {
      errors++;
      const msg = err instanceof Error ? err.message : String(err);
      failed.push({ file: item.pngName, error: msg });
      console.error(`  [ERR ${idx + 1}/${toConvert.length}] ${item.pngName}: ${msg}`);
    }
  });

  if (opts.deleteSource) {
    for (const item of pngFiles) {
      const stem = item.slice(0, -4);
      const pngPath = path.join(absDir, item);
      const webpPath = path.join(absDir, `${stem}.webp`);
      if (fs.existsSync(pngPath) && isValidWebpFile(webpPath)) {
        fs.unlinkSync(pngPath);
        deleted++;
      }
    }
  }

  let pngBytes = 0;
  let webpBytes = 0;
  for (const pngName of pngFiles) {
    const stem = pngName.slice(0, -4);
    const pngPath = path.join(absDir, pngName);
    const webpPath = path.join(absDir, `${stem}.webp`);
    if (fs.existsSync(pngPath)) pngBytes += fs.statSync(pngPath).size;
    if (isValidWebpFile(webpPath)) webpBytes += fs.statSync(webpPath).size;
  }

  const ratio =
    pngBytes > 0 ? `${(((pngBytes - webpBytes) / pngBytes) * 100).toFixed(1)}% smaller` : 'N/A';
  console.log(
    `Result: converted=${converted}, skipped=${skipped.length}, errors=${errors}` +
      (opts.deleteSource ? `, deletedPng=${deleted}` : ''),
  );
  console.log(
    `Size  : PNG=${formatMB(pngBytes)} MB -> WebP=${formatMB(webpBytes)} MB (${ratio})`,
  );

  if (failed.length > 0) {
    console.error('Failed files:');
    for (const f of failed) {
      console.error(`  - ${f.file}: ${f.error}`);
    }
  }

  return { relDir, converted, skipped: skipped.length, errors, pngBytes, webpBytes, deleted };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  console.log(
    `WebP converter (ffmpeg libwebp) | quality=${opts.quality} | concurrency=${opts.concurrency} | deleteSource=${opts.deleteSource} | force=${opts.force}`,
  );

  const results = [];
  for (const dir of opts.dirs) {
    results.push(await processDirectory(dir, opts));
  }

  const totalErrors = results.reduce((sum, r) => sum + r.errors, 0);
  const totalConverted = results.reduce((sum, r) => sum + r.converted, 0);
  const totalPng = results.reduce((sum, r) => sum + r.pngBytes, 0);
  const totalWebp = results.reduce((sum, r) => sum + r.webpBytes, 0);

  if (!opts.dryRun) {
    const overallRatio =
      totalPng > 0 ? `${(((totalPng - totalWebp) / totalPng) * 100).toFixed(1)}% smaller` : 'N/A';
    console.log(
      `\n=== TOTAL === converted=${totalConverted}, errors=${totalErrors}, PNG=${formatMB(totalPng)} MB -> WebP=${formatMB(totalWebp)} MB (${overallRatio})`,
    );
  }

  if (totalErrors > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
