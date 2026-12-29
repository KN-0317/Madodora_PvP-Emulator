#!/usr/bin/env node
/**
 * Capacitor / Android オフライン APK 向けに、vite build 後の dist/data/ へ
 * マスター JSON・サンプル対戦セット・WebP 画像をコピーするスクリプト。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DATA_DIR = path.join(REPO_ROOT, 'dist', 'data');

const JSON_FILES = [
  'data/characters/characters.json',
  'data/portraits/portraits.json',
  'data/crystals/crystals.json',
  'data/master/master.json',
  'data/master/growth_tables.json',
  'data/samples/sample_pvp_matchup.json',
];

const WEBP_DIRS = [
  'data/characters/images',
  'data/portraits/images',
];

function formatMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function main() {
  if (!fs.existsSync(path.join(REPO_ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html が見つかりません。先に npm run build を実行してください。');
  }

  // Clean previous dist/data to avoid stale files
  fs.rmSync(DIST_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DATA_DIR, { recursive: true });

  let totalFiles = 0;
  let totalBytes = 0;

  for (const relPath of JSON_FILES) {
    const src = path.join(REPO_ROOT, ...relPath.split('/'));
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
      throw new Error(`必要なデータファイルが見つかりません: ${relPath}`);
    }
    const dst = path.join(REPO_ROOT, 'dist', ...relPath.split('/'));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    const size = fs.statSync(dst).size;
    totalFiles++;
    totalBytes += size;
  }

  console.log(`JSON コピー完了: ${JSON_FILES.length} 件 (${formatMB(totalBytes)})`);

  for (const relDir of WEBP_DIRS) {
    const srcDir = path.join(REPO_ROOT, ...relDir.split('/'));
    if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
      console.warn(`[警告] 画像ディレクトリが見つかりません（スキップ）: ${relDir}`);
      continue;
    }
    const dstDir = path.join(REPO_ROOT, 'dist', ...relDir.split('/'));
    fs.mkdirSync(dstDir, { recursive: true });

    const webpFiles = fs
      .readdirSync(srcDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.webp'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));

    let dirBytes = 0;
    for (const name of webpFiles) {
      const src = path.join(srcDir, name);
      const dst = path.join(dstDir, name);
      fs.copyFileSync(src, dst);
      const size = fs.statSync(dst).size;
      dirBytes += size;
      totalFiles++;
      totalBytes += size;
    }
    console.log(`  - ${relDir}: ${webpFiles.length} WebP (${formatMB(dirBytes)})`);
  }

  console.log(
    `dist/data 準備完了: 計 ${totalFiles} ファイル (${formatMB(totalBytes)})`,
  );
}

try {
  main();
} catch (err) {
  console.error(`[エラー] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
