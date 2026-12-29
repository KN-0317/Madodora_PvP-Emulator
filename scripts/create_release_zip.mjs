#!/usr/bin/env node
/**
 * 配布用クリーン ZIP 作成スクリプト（git archive + WebP 画像のみ同梱）.
 *
 * Git 追跡ファイルのみをベースにするため、.obsidian/、data/parties/、
 * data/matchups/、data/match-up/、.local_logs/、node_modules/ 等のローカル専用ファイルは
 * 絶対に混入しません。画像アセットは軽量な .webp のみ追加します。
 *
 * Usage:
 *   node scripts/create_release_zip.mjs [--ref HEAD] [--out path.zip] [--no-images] [--dry-run]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const ARCHIVE_PREFIX = 'madodora-pvp-emulator';
const IMAGE_DIRS = ['data/characters/images', 'data/portraits/images'];

const REQUIRED_FILES = [
  `${ARCHIVE_PREFIX}/start.bat`,
  `${ARCHIVE_PREFIX}/README.md`,
  `${ARCHIVE_PREFIX}/data/samples/sample_pvp_matchup.json`,
];

const FORBIDDEN_RULES = [
  { label: '.obsidian/', test: (p) => /(^|\/)\.obsidian(\/|$)/.test(p) },
  { label: '.local_logs/', test: (p) => /(^|\/)\.local_logs(\/|$)/.test(p) },
  { label: 'node_modules/', test: (p) => /(^|\/)node_modules(\/|$)/.test(p) },
  { label: 'data/parties/', test: (p) => p.includes('/data/parties/') || p.endsWith('/data/parties') },
  { label: 'data/matchups/', test: (p) => p.includes('/data/matchups/') || p.endsWith('/data/matchups') },
  { label: 'data/match-up/', test: (p) => p.includes('/data/match-up/') || p.endsWith('/data/match-up') },
  { label: '.git/', test: (p) => /(^|\/)\.git(\/|$)/.test(p) },
  { label: '無題のファイル.md', test: (p) => p.includes('無題のファイル.md') },
  {
    label: 'data/characters/images/*.png',
    test: (p) => /^madodora-pvp-emulator\/data\/characters\/images\/.+\.png$/i.test(p),
  },
  {
    label: 'data/portraits/images/*.png',
    test: (p) => /^madodora-pvp-emulator\/data\/portraits\/images\/.+\.png$/i.test(p),
  },
];

function formatDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function formatMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function parseArgs(argv) {
  const opts = {
    ref: 'HEAD',
    out: path.join(REPO_ROOT, 'release', `${ARCHIVE_PREFIX}-${formatDateStamp()}.zip`),
    noImages: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--ref') {
      if (i + 1 >= argv.length) throw new Error('--ref の値が指定されていません。');
      opts.ref = argv[++i];
    } else if (arg === '--out') {
      if (i + 1 >= argv.length) throw new Error('--out の値が指定されていません。');
      opts.out = path.resolve(REPO_ROOT, argv[++i]);
    } else if (arg === '--no-images') {
      opts.noImages = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/create_release_zip.mjs [options]',
          '  --ref <git-ref>   アーカイブ対象の Git リファレンス（既定: HEAD）',
          '  --out <path>      出力 ZIP パス（既定: release/madodora-pvp-emulator-YYYYMMDD.zip）',
          '  --no-images       WebP 画像を同梱せず git archive のみで作成',
          '  --dry-run         対象件数・サイズ見込みだけ表示し、ZIP を作成しない',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`不明な引数: ${arg}`);
    }
  }

  return opts;
}

function collectWebpFiles(relDir) {
  const absDir = path.join(REPO_ROOT, ...relDir.split('/'));
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    return { relDir, absDir, files: [], totalBytes: 0 };
  }
  const files = fs
    .readdirSync(absDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.webp'))
    .map((e) => {
      const absPath = path.join(absDir, e.name);
      const size = fs.statSync(absPath).size;
      return { name: e.name, absPath, size };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  return { relDir, absDir, files, totalBytes };
}

function checkUncommittedTrackedChanges(ref) {
  const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();

  if (out) {
    console.warn(
      `\n[警告] 追跡ファイルに未コミットの変更があります。\n` +
        `       未コミットの変更は git archive ${ref} に含まれません。\n` +
        `       反映したい場合は先にコミットしてから再実行してください。\n` +
        out
          .split(/\r?\n/)
          .map((line) => `       ${line}`)
          .join('\n') +
        '\n',
    );
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  // Verify ref exists
  execFileSync('git', ['rev-parse', '--verify', `${opts.ref}^{commit}`], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
  });

  console.log(`Ref      : ${opts.ref}`);
  console.log(`Output   : ${opts.out}`);
  console.log(`Images   : ${opts.noImages ? '同梱しない (--no-images)' : 'WebP のみ同梱'}`);
  if (opts.dryRun) {
    console.log('Mode     : DRY-RUN（ZIP は作成しません）');
  }

  checkUncommittedTrackedChanges(opts.ref);

  const trackedListRaw = execFileSync('git', ['ls-tree', '-r', '--name-only', opts.ref], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  const trackedFiles = trackedListRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  console.log(`Git tracked files (${opts.ref}): ${trackedFiles.length}`);

  const webpGroups = opts.noImages ? [] : IMAGE_DIRS.map((d) => collectWebpFiles(d));
  let totalWebpCount = 0;
  let totalWebpBytes = 0;
  for (const grp of webpGroups) {
    totalWebpCount += grp.files.length;
    totalWebpBytes += grp.totalBytes;
    console.log(`  - ${grp.relDir}: ${grp.files.length} WebP (${formatMB(grp.totalBytes)})`);
    if (grp.files.length === 0) {
      console.warn(`[警告] ${grp.relDir} に .webp ファイルが見つかりませんでした。`);
    }
  }

  if (opts.dryRun) {
    console.log(
      `\n[DRY-RUN] 予定ファイル総数: ${trackedFiles.length + totalWebpCount} 件` +
        (opts.noImages ? '' : `（うち WebP 画像 ${totalWebpCount} 枚 / ${formatMB(totalWebpBytes)}）`),
    );
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'madodora-release-'));
  try {
    const tarPath = path.join(tmpDir, 'archive.tar');
    const stageRoot = path.join(tmpDir, ARCHIVE_PREFIX);

    console.log('\n[1/4] git archive を作成中...');
    execFileSync(
      'git',
      ['archive', '--format=tar', `--prefix=${ARCHIVE_PREFIX}/`, `--output=${tarPath}`, opts.ref],
      { cwd: REPO_ROOT },
    );

    console.log('[2/4] 一時ディレクトリへ展開中...');
    execFileSync('tar', ['-xf', tarPath, '-C', tmpDir]);
    fs.unlinkSync(tarPath);

    if (!opts.noImages) {
      console.log('[3/4] WebP 画像をコピー中...');
      for (const grp of webpGroups) {
        if (grp.files.length === 0) continue;
        const dstDir = path.join(stageRoot, ...grp.relDir.split('/'));
        fs.mkdirSync(dstDir, { recursive: true });
        for (const f of grp.files) {
          fs.copyFileSync(f.absPath, path.join(dstDir, f.name));
        }
      }
    } else {
      console.log('[3/4] 画像コピーをスキップ (--no-images)');
    }

    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    if (fs.existsSync(opts.out)) {
      fs.unlinkSync(opts.out);
    }

    console.log('[4/4] ZIP を生成・検証中...');
    execFileSync('tar', ['-a', '-c', '-f', opts.out, '-C', tmpDir, ARCHIVE_PREFIX]);

    const zipEntriesRaw = execFileSync('tar', ['-tf', opts.out], {
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
    });
    const zipEntries = zipEntriesRaw
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/\\/g, '/'))
      .filter(Boolean);
    const zipFiles = zipEntries.filter((e) => !e.endsWith('/'));
    const entrySet = new Set(zipFiles);

    const missing = REQUIRED_FILES.filter((req) => !entrySet.has(req));
    if (missing.length > 0) {
      throw new Error(`必須ファイルが ZIP に含まれていません:\n  - ${missing.join('\n  - ')}`);
    }

    const forbiddenHits = [];
    for (const rule of FORBIDDEN_RULES) {
      const matched = zipEntries.filter((e) => rule.test(e));
      if (matched.length > 0) {
        forbiddenHits.push(`${rule.label} (${matched.length} 件、例: ${matched[0]})`);
      }
    }
    if (forbiddenHits.length > 0) {
      throw new Error(`禁止ファイル/パスが ZIP に混入しています:\n  - ${forbiddenHits.join('\n  - ')}`);
    }

    const zipSize = fs.statSync(opts.out).size;
    console.log('\n=== 配布用 ZIP 作成完了 ===');
    console.log(`出力ファイル : ${opts.out}`);
    console.log(`ZIP サイズ   : ${formatMB(zipSize)}`);
    console.log(`収録ファイル : ${zipFiles.length} 件`);
    if (!opts.noImages) {
      console.log(`WebP 画像    : ${totalWebpCount} 枚 (${formatMB(totalWebpBytes)})`);
    }
    console.log('検証結果     : OK（必須ファイル確認・個人ファイル/PNG 非混入）');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error(`\n[エラー] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
