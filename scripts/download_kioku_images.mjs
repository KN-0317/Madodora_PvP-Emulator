#!/usr/bin/env node
/**
 * Polite, sequential, fail-safe downloader for 600px Kioku artwork PNGs.
 * Reads data/characters/characters.json and saves PNGs to data/characters/images/.
 * Reuses any matching PNGs already saved manually in data/raw_wiki/kioku/img/
 * without modifying or deleting those source files.
 *
 * Per user preference, no robots.txt pre-check is performed; instead a generous
 * sequential random delay (default 2.5s–4.0s) is used between network requests.
 *
 * Usage:
 *   node scripts/download_kioku_images.mjs --dry-run
 *   node scripts/download_kioku_images.mjs --limit 1
 *   node scripts/download_kioku_images.mjs [--min-delay 2500] [--max-delay 4000] [--timeout 20000]
 */

import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DATA_REL = 'data/characters/characters.json';
const IMAGES_DIR_REL = 'data/characters/images';
const SEED_DIR_REL = 'data/raw_wiki/kioku/img';

const DATA_PATH = path.join(REPO_ROOT, DATA_REL);
const IMAGES_DIR = path.join(REPO_ROOT, IMAGES_DIR_REL);
const SEED_DIR = path.join(REPO_ROOT, SEED_DIR_REL);

const ALLOWED_HOST = 'exedra.wiki';
const ALLOWED_URL_PREFIX = 'https://exedra.wiki/w/images/thumb/';
const USER_AGENT =
  'MadodoraEmulatorAssetFetcher/1.0 (personal-offline-tool; sequential-polite-delay)';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FATAL_HTTP_STATUSES = new Set([403, 429, 503]);
const TRANSIENT_HTTP_STATUSES = new Set([500, 502, 504]);
const RETRY_WAIT_MS = 10_000;
const MAX_TOTAL_ERRORS = 3;

let stopRequested = false;
let activeSleepCancel = null;

class FatalAbortError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FatalAbortError';
  }
}

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    limit: Infinity,
    minDelay: 2500,
    maxDelay: 4000,
    timeout: 20000,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option ${arg}`);
      }
      return argv[++i];
    };

    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--limit') {
      const n = Number(nextVal());
      if (!Number.isInteger(n) || n < 0) {
        throw new Error('--limit must be a non-negative integer.');
      }
      opts.limit = n;
    } else if (arg === '--min-delay') {
      const n = Number(nextVal());
      if (!Number.isFinite(n) || n < 0) {
        throw new Error('--min-delay must be a non-negative number (ms).');
      }
      opts.minDelay = Math.floor(n);
    } else if (arg === '--max-delay') {
      const n = Number(nextVal());
      if (!Number.isFinite(n) || n < 0) {
        throw new Error('--max-delay must be a non-negative number (ms).');
      }
      opts.maxDelay = Math.floor(n);
    } else if (arg === '--timeout') {
      const n = Number(nextVal());
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error('--timeout must be a positive number (ms).');
      }
      opts.timeout = Math.floor(n);
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/download_kioku_images.mjs [options]',
          '  --dry-run           Check local state and estimate time without network access',
          '  --limit <N>         Download at most N new images',
          '  --min-delay <ms>    Minimum random delay between requests (default: 2500)',
          '  --max-delay <ms>    Maximum random delay between requests (default: 4000)',
          '  --timeout <ms>      Per-request timeout in ms (default: 20000)',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.maxDelay < opts.minDelay) {
    opts.maxDelay = opts.minDelay;
  }

  return opts;
}

function isValidPngBuffer(buf) {
  return buf.length > PNG_MAGIC.length && buf.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC);
}

function isValidPngFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= PNG_MAGIC.length) {
      return false;
    }
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(PNG_MAGIC.length);
      const bytesRead = fs.readSync(fd, header, 0, PNG_MAGIC.length, 0);
      return bytesRead === PNG_MAGIC.length && header.equals(PNG_MAGIC);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function isValidWebpFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= 12) {
      return false;
    }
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

function assertSafeTargetPath(localRelPath) {
  const resolved = path.resolve(REPO_ROOT, localRelPath);
  const imagesRoot = path.resolve(IMAGES_DIR);
  const prefix = imagesRoot.endsWith(path.sep) ? imagesRoot : imagesRoot + path.sep;
  if (!resolved.startsWith(prefix)) {
    throw new FatalAbortError(`Unsafe target path outside ${IMAGES_DIR_REL}: ${localRelPath}`);
  }
  return resolved;
}

function assertAllowedUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new FatalAbortError(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== ALLOWED_HOST) {
    throw new FatalAbortError(`Blocked disallowed host/protocol: ${rawUrl}`);
  }
  if (!rawUrl.startsWith(ALLOWED_URL_PREFIX)) {
    throw new FatalAbortError(
      `Blocked non-thumbnail URL (must start with ${ALLOWED_URL_PREFIX}): ${rawUrl}`,
    );
  }
}

function randomDelayMs(minDelay, maxDelay) {
  if (maxDelay <= minDelay) return minDelay;
  return minDelay + Math.floor(Math.random() * (maxDelay - minDelay + 1));
}

function interruptibleSleep(ms) {
  if (ms <= 0 || stopRequested) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      activeSleepCancel = null;
      resolve();
    }, ms);
    activeSleepCancel = () => {
      clearTimeout(timer);
      activeSleepCancel = null;
      resolve();
    };
  });
}

function formatError(err) {
  const base = err instanceof Error ? err.message : String(err);
  if (err && typeof err === 'object' && 'cause' in err && err.cause) {
    const cause = err.cause;
    const causeMsg =
      cause instanceof Error
        ? `${cause.code ? `[${cause.code}] ` : ''}${cause.message}`
        : String(cause);
    return `${base} (cause: ${causeMsg})`;
  }
  return base;
}

function formatDuration(ms) {
  const totalSec = Math.round(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min > 0) return `${min}m ${sec}s`;
  return `${sec}s`;
}

async function fetchImageOnce(url, timeoutMs) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'image/png,image/*;q=0.8',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (FATAL_HTTP_STATUSES.has(res.status)) {
    throw new FatalAbortError(
      `Received HTTP ${res.status} from ${url}. Aborting immediately (no retry) to avoid rate-limit/ban.`,
    );
  }

  if (TRANSIENT_HTTP_STATUSES.has(res.status)) {
    const err = new Error(`Transient HTTP ${res.status} from ${url}`);
    err.transient = true;
    throw err;
  }

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.startsWith('image/')) {
    throw new Error(`Unexpected Content-Type "${contentType}" from ${url}`);
  }

  const arrayBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  if (!isValidPngBuffer(buf)) {
    throw new Error(`Response body is not a valid PNG (${buf.length} bytes) from ${url}`);
  }

  return buf;
}

async function downloadWithRetry(url, timeoutMs) {
  try {
    return await fetchImageOnce(url, timeoutMs);
  } catch (err) {
    if (err instanceof FatalAbortError || stopRequested) {
      throw err;
    }
    if (!err?.transient) {
      throw err;
    }
    console.warn(`  ${formatError(err)} — waiting ${RETRY_WAIT_MS / 1000}s before single retry...`);
    await interruptibleSleep(RETRY_WAIT_MS);
    if (stopRequested) {
      throw new Error('Interrupted during retry wait.');
    }
    return await fetchImageOnce(url, timeoutMs);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(DATA_PATH)) {
    throw new Error(`Missing ${DATA_REL}. Run scripts/build_kioku_data.mjs first.`);
  }

  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const characters = data.characters;
  if (!Array.isArray(characters) || characters.length === 0) {
    throw new Error(`Invalid or empty characters list in ${DATA_REL}.`);
  }

  const alreadyValid = [];
  const seedMatches = [];
  const pendingDownloads = [];

  for (const char of characters) {
    assertAllowedUrl(char.image.sourceUrl);
    const targetPath = assertSafeTargetPath(char.image.localPath);
    const webpPath = char.image.webpPath ? assertSafeTargetPath(char.image.webpPath) : null;
    const seedPath = path.join(SEED_DIR, char.image.rawManualFilename);

    if (isValidPngFile(targetPath) || (webpPath && isValidWebpFile(webpPath))) {
      alreadyValid.push({ char, targetPath });
    } else if (fs.existsSync(seedPath) && isValidPngFile(seedPath)) {
      seedMatches.push({ char, targetPath, seedPath });
    } else {
      pendingDownloads.push({ char, targetPath });
    }
  }

  const plannedDownloadCount = Math.min(opts.limit, pendingDownloads.length);
  const avgDelay = (opts.minDelay + opts.maxDelay) / 2;
  const estMs =
    plannedDownloadCount > 0 ? Math.max(0, plannedDownloadCount - 1) * avgDelay + plannedDownloadCount * 500 : 0;

  console.log(`Loaded ${characters.length} characters from ${DATA_REL}.`);
  console.log(`Target directory      : ${IMAGES_DIR_REL}`);
  console.log(`Manual seed directory : ${SEED_DIR_REL}`);
  console.log(`Already downloaded    : ${alreadyValid.length}`);
  console.log(`Seed PNGs to reuse    : ${seedMatches.length}`);
  console.log(`Remaining to download : ${pendingDownloads.length}`);
  console.log(
    `Delay range           : ${opts.minDelay}–${opts.maxDelay}ms (no robots.txt pre-check)`,
  );
  console.log(`Estimated time        : ~${formatDuration(estMs)} for ${plannedDownloadCount} downloads`);

  if (opts.dryRun) {
    console.log('--- DRY RUN (no files copied or downloaded) ---');
    if (seedMatches.length > 0) {
      console.log(`Seed matches (${seedMatches.length}):`);
      for (const s of seedMatches) {
        console.log(`  COPY ${s.char.image.rawManualFilename} -> ${s.char.image.filename}`);
      }
    }
    if (pendingDownloads.length > 0) {
      console.log(`First 5 pending downloads:`);
      for (const p of pendingDownloads.slice(0, 5)) {
        console.log(`  GET ${p.char.image.sourceUrl}`);
      }
    }
    return;
  }

  fs.mkdirSync(IMAGES_DIR, { recursive: true });

  // Copy any existing manual seed PNGs without deleting originals
  let copiedFromSeed = 0;
  for (const s of seedMatches) {
    const tmpPath = `${s.targetPath}.part`;
    fs.copyFileSync(s.seedPath, tmpPath);
    fs.renameSync(tmpPath, s.targetPath);
    copiedFromSeed++;
    console.log(`[SEED ${copiedFromSeed}/${seedMatches.length}] ${s.char.image.filename}`);
  }

  process.on('SIGINT', () => {
    if (stopRequested) {
      console.error('\nForce exit requested.');
      process.exit(130);
    }
    stopRequested = true;
    console.warn('\nSIGINT received — stopping gracefully after current operation...');
    if (activeSleepCancel) activeSleepCancel();
  });

  const toDownload = pendingDownloads.slice(0, plannedDownloadCount);
  let downloaded = 0;
  let errors = 0;
  const failedItems = [];

  for (let i = 0; i < toDownload.length; i++) {
    if (stopRequested) break;

    const { char, targetPath } = toDownload[i];
    const tmpPath = `${targetPath}.part`;

    if (i > 0) {
      const waitMs = randomDelayMs(opts.minDelay, opts.maxDelay);
      await interruptibleSleep(waitMs);
      if (stopRequested) break;
    }

    try {
      const buf = await downloadWithRetry(char.image.sourceUrl, opts.timeout);
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, targetPath);
      downloaded++;
      console.log(
        `[GET ${i + 1}/${toDownload.length}] ${char.image.filename} (${Math.round(buf.length / 1024)} KB)`,
      );
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
      }
      errors++;
      failedItems.push({ filename: char.image.filename, url: char.image.sourceUrl, error: formatError(err) });
      console.error(`[ERR ${i + 1}/${toDownload.length}] ${char.image.filename}: ${formatError(err)}`);

      if (err instanceof FatalAbortError) {
        console.error('Fatal HTTP status encountered — aborting immediately.');
        break;
      }
      if (errors >= MAX_TOTAL_ERRORS) {
        console.error(`Reached MAX_TOTAL_ERRORS (${MAX_TOTAL_ERRORS}) — aborting safely.`);
        break;
      }
    }
  }

  console.log('\n=== DOWNLOAD SUMMARY ===');
  console.log(`Already valid  : ${alreadyValid.length}`);
  console.log(`Copied seed    : ${copiedFromSeed}`);
  console.log(`Downloaded     : ${downloaded}`);
  console.log(`Errors         : ${errors}`);
  console.log(`Total valid    : ${alreadyValid.length + copiedFromSeed + downloaded} / ${characters.length}`);
  if (failedItems.length > 0) {
    console.log('Failed items:');
    for (const f of failedItems) {
      console.log(`  - ${f.filename}: ${f.error}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`FATAL: ${formatError(err)}`);
  process.exit(1);
});
