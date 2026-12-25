#!/usr/bin/env node
/**
 * Backs up / restores git-excluded local assets for madodora-emulator to/from
 * Google Drive mounted on G:\ (default: G:\マイドライブ\Backup\madodora-emulator).
 *
 * Only handles the exact git-ignored asset paths; never touches git-tracked files
 * such as data/raw_wiki/portraits/portraits_5star.md.
 *
 * Usage:
 *   node scripts/sync_assets_gdrive.mjs --backup [--dry-run] [--force]
 *   node scripts/sync_assets_gdrive.mjs --restore [--dry-run] [--force]
 *   node scripts/sync_assets_gdrive.mjs --restore --gdrive-root "G:\My Drive\Backup\madodora-emulator"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const ASSET_ENTRIES = [
  { rel: 'data/characters/images', type: 'dir' },
  { rel: 'data/portraits/images', type: 'dir' },
  { rel: 'data/raw_wiki/kioku/img', type: 'dir' },
  { rel: 'data/raw_wiki/portraits/Portraits - Magia Exedra Wiki.html', type: 'file' },
  { rel: 'data/raw_wiki/portraits/Portraits - Magia Exedra Wiki_files', type: 'dir' },
];

const DRIVE_CANDIDATES = ['G:\\マイドライブ', 'G:\\My Drive'];
const BACKUP_SUBPATH = path.join('Backup', 'madodora-emulator');
const MANIFEST_NAME = 'manifest.json';

function parseArgs(argv) {
  const opts = {
    mode: null,
    dryRun: false,
    force: false,
    gdriveRoot: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--backup') {
      if (opts.mode && opts.mode !== 'backup') {
        throw new Error('Cannot specify both --backup and --restore.');
      }
      opts.mode = 'backup';
    } else if (arg === '--restore') {
      if (opts.mode && opts.mode !== 'restore') {
        throw new Error('Cannot specify both --backup and --restore.');
      }
      opts.mode = 'restore';
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--gdrive-root') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --gdrive-root.');
      }
      opts.gdriveRoot = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/sync_assets_gdrive.mjs (--backup | --restore) [options]',
          '  --backup               Copy git-excluded assets from repo to Google Drive',
          '  --restore              Copy git-excluded assets from Google Drive to repo',
          '  --dry-run              Show what would be copied without writing files',
          '  --force                Overwrite files even when sizes match',
          '  --gdrive-root <path>   Override backup folder (default: G:\\マイドライブ\\Backup\\madodora-emulator)',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!opts.mode) {
    throw new Error('Specify either --backup or --restore. Use --help for details.');
  }

  return opts;
}

function resolveGdriveRoot(overridePath) {
  if (overridePath) {
    return path.resolve(overridePath);
  }
  const existing = DRIVE_CANDIDATES.filter((p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  });
  if (existing.length === 1) {
    return path.join(existing[0], BACKUP_SUBPATH);
  }
  if (existing.length > 1) {
    throw new Error(
      `Multiple Google Drive roots found (${existing.join(', ')}). Specify --gdrive-root explicitly.`,
    );
  }
  throw new Error(
    `Google Drive root not found (checked: ${DRIVE_CANDIDATES.join(', ')}). Mount Google Drive or pass --gdrive-root <path>.`,
  );
}

function collectFiles(absPath, relBase, type) {
  if (!fs.existsSync(absPath)) {
    throw new Error(`Missing expected ${type}: ${absPath}`);
  }
  const results = [];
  if (type === 'file') {
    const stat = fs.statSync(absPath);
    results.push({ rel: relBase, abs: absPath, size: stat.size });
    return results;
  }

  function walk(curAbs, curRel) {
    const entries = fs.readdirSync(curAbs, { withFileTypes: true });
    for (const entry of entries) {
      const nextAbs = path.join(curAbs, entry.name);
      const nextRel = path.posix.join(curRel, entry.name);
      if (entry.isDirectory()) {
        walk(nextAbs, nextRel);
      } else if (entry.isFile()) {
        const stat = fs.statSync(nextAbs);
        results.push({ rel: nextRel, abs: nextAbs, size: stat.size });
      }
    }
  }

  walk(absPath, relBase);
  return results;
}

function formatMB(bytes) {
  return (bytes / 1024 / 1024).toFixed(2);
}

function toPlatformPath(root, posixRel) {
  return path.join(root, ...posixRel.split('/'));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const gdriveRoot = resolveGdriveRoot(opts.gdriveRoot);
  const srcRoot = opts.mode === 'backup' ? REPO_ROOT : gdriveRoot;
  const dstRoot = opts.mode === 'backup' ? gdriveRoot : REPO_ROOT;

  console.log(`Mode       : ${opts.mode}${opts.dryRun ? ' (DRY-RUN)' : ''}`);
  console.log(`Source     : ${srcRoot}`);
  console.log(`Destination: ${dstRoot}`);

  if (opts.mode === 'restore' && !fs.existsSync(gdriveRoot)) {
    throw new Error(`Backup folder not found: ${gdriveRoot}`);
  }

  const allFiles = [];
  const entrySummary = [];

  for (const entry of ASSET_ENTRIES) {
    const srcAbs = toPlatformPath(srcRoot, entry.rel);
    const files = collectFiles(srcAbs, entry.rel, entry.type);
    const bytes = files.reduce((sum, f) => sum + f.size, 0);
    entrySummary.push({
      path: entry.rel,
      type: entry.type,
      files: files.length,
      bytes,
    });
    for (const f of files) {
      allFiles.push(f);
    }
  }

  const totalFiles = allFiles.length;
  const totalBytes = allFiles.reduce((sum, f) => sum + f.size, 0);

  let toCopy = 0;
  let skipped = 0;
  let copied = 0;
  let copiedBytes = 0;
  const copyQueue = [];

  for (const file of allFiles) {
    const dstAbs = toPlatformPath(dstRoot, file.rel);
    let existsSameSize = false;
    if (!opts.force && fs.existsSync(dstAbs)) {
      const dstStat = fs.statSync(dstAbs);
      if (dstStat.isFile() && dstStat.size === file.size) {
        existsSameSize = true;
      }
    }
    if (existsSameSize) {
      skipped++;
    } else {
      toCopy++;
      copyQueue.push({ srcAbs: file.abs, dstAbs, size: file.size, rel: file.rel });
    }
  }

  console.log('\nEntries:');
  for (const e of entrySummary) {
    console.log(`  - ${e.path}: ${e.files} files (${formatMB(e.bytes)} MB)`);
  }
  console.log(
    `\nSummary: total=${totalFiles} files (${formatMB(totalBytes)} MB) | toCopy=${toCopy} | skipped(same-size)=${skipped}`,
  );

  if (opts.mode === 'restore') {
    const manifestPath = path.join(gdriveRoot, MANIFEST_NAME);
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      console.log(
        `Manifest   : ${manifest.totalFiles} files (${formatMB(manifest.totalBytes)} MB), generatedAt=${manifest.generatedAt}`,
      );
      if (manifest.totalFiles !== totalFiles) {
        console.warn(
          `WARN: Backup file count (${totalFiles}) differs from manifest (${manifest.totalFiles}).`,
        );
      }
    } else {
      console.warn(`WARN: ${MANIFEST_NAME} not found in backup folder.`);
    }
  }

  if (opts.dryRun) {
    console.log('\n[DRY-RUN] No files were copied.');
    return;
  }

  fs.mkdirSync(dstRoot, { recursive: true });

  for (let i = 0; i < copyQueue.length; i++) {
    const item = copyQueue[i];
    fs.mkdirSync(path.dirname(item.dstAbs), { recursive: true });
    fs.copyFileSync(item.srcAbs, item.dstAbs);
    copied++;
    copiedBytes += item.size;
    if (copied % 100 === 0 || copied === copyQueue.length) {
      console.log(`  [${copied}/${copyQueue.length}] ${item.rel}`);
    }
  }

  if (opts.mode === 'backup') {
    const manifest = {
      generatedAt: new Date().toISOString(),
      repoName: 'madodora-emulator',
      totalFiles,
      totalBytes,
      entries: entrySummary,
    };
    const manifestPath = path.join(gdriveRoot, MANIFEST_NAME);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    console.log(`Wrote manifest: ${manifestPath}`);
  } else {
    // Verify every file exists with matching size in destination repo
    let missingOrMismatch = 0;
    for (const file of allFiles) {
      const dstAbs = toPlatformPath(dstRoot, file.rel);
      if (!fs.existsSync(dstAbs) || fs.statSync(dstAbs).size !== file.size) {
        console.error(`MISSING/MISMATCH after restore: ${file.rel}`);
        missingOrMismatch++;
      }
    }
    if (missingOrMismatch > 0) {
      throw new Error(`Restore verification failed: ${missingOrMismatch} files missing/mismatched.`);
    }
    console.log(`Verified ${totalFiles} / ${totalFiles} restored files in repo.`);
  }

  console.log(
    `\nDone (${opts.mode}): copied=${copied} files (${formatMB(copiedBytes)} MB), skipped=${skipped} files.`,
  );
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
