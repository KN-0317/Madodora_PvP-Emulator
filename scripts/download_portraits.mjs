#!/usr/bin/env node
/**
 * Polite, sequential, fail-safe downloader for portrait thumbnail images.
 * Reads data/portraits/portraits.json and saves PNGs to data/portraits/images/.
 *
 * Usage:
 *   node scripts/download_portraits.mjs --dry-run
 *   node scripts/download_portraits.mjs --limit 1
 *   node scripts/download_portraits.mjs [--min-delay 1500] [--max-delay 2500] [--timeout 15000]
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

const DATA_REL = 'data/portraits/portraits.json';
const IMAGES_DIR_REL = 'data/portraits/images';
const DATA_PATH = path.join(REPO_ROOT, DATA_REL);
const IMAGES_DIR = path.join(REPO_ROOT, IMAGES_DIR_REL);

const ALLOWED_HOST = 'exedra.wiki';
const ALLOWED_URL_PREFIX = 'https://exedra.wiki/w/images/thumb/';
const TARGET_ROBOTS_PATH = '/w/images/thumb/';
const ROBOTS_URL = 'https://exedra.wiki/robots.txt';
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
    minDelay: 1500,
    maxDelay: 2500,
    timeout: 15000,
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
          'Usage: node scripts/download_portraits.mjs [options]',
          '  --dry-run           Check local state and estimate time without network access',
          '  --limit <N>         Download at most N new images',
          '  --min-delay <ms>    Minimum random delay between requests (default: 1500)',
          '  --max-delay <ms>    Maximum random delay between requests (default: 2500)',
          '  --timeout <ms>      Per-request timeout in ms (default: 15000)',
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

function parseRobotsTxt(body) {
  const lines = body.split(/\r?\n/);
  const groups = [];
  let current = null;
  let lastWasAgent = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const sep = line.indexOf(':');
    if (sep === -1) continue;
    const key = line.slice(0, sep).trim().toLowerCase();
    const val = line.slice(sep + 1).trim();

    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (current) {
      lastWasAgent = false;
      if (key === 'disallow' || key === 'allow') {
        if (val) {
          current.rules.push({ type: key, path: val });
        }
      } else if (key === 'crawl-delay') {
        const delay = Number(val);
        if (Number.isFinite(delay) && delay > 0) {
          current.crawlDelay = delay;
        }
      }
    }
  }

  const applicable = groups.filter(
    (g) => g.agents.includes('*') || g.agents.includes('madodoraemulatorassetfetcher'),
  );

  // Longest-match rule check against /w/images/thumb/
  let bestRule = null;
  let maxCrawlDelay = null;

  for (const group of applicable) {
    if (group.crawlDelay !== null) {
      maxCrawlDelay =
        maxCrawlDelay === null ? group.crawlDelay : Math.max(maxCrawlDelay, group.crawlDelay);
    }
    for (const rule of group.rules) {
      const rulePath = rule.path;
      const matches =
        TARGET_ROBOTS_PATH.startsWith(rulePath) || rulePath.startsWith(TARGET_ROBOTS_PATH);
      if (!matches) continue;
      if (
        !bestRule ||
        rulePath.length > bestRule.path.length ||
        (rulePath.length === bestRule.path.length && rule.type === 'allow')
      ) {
        bestRule = rule;
      }
    }
  }

  return {
    disallowed: bestRule?.type === 'disallow',
    matchedRule: bestRule,
    crawlDelay: maxCrawlDelay,
  };
}

async function checkRobotsTxt(opts) {
  console.log(`Checking ${ROBOTS_URL} ...`);
  const res = await fetch(ROBOTS_URL, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(opts.timeout),
  });

  if (FATAL_HTTP_STATUSES.has(res.status)) {
    throw new FatalAbortError(
      `robots.txt returned HTTP ${res.status}. Aborting immediately to protect access.`,
    );
  }
  if (res.status === 404) {
    console.log('robots.txt not found (HTTP 404); continuing with polite defaults.');
    return;
  }
  if (!res.ok) {
    throw new FatalAbortError(
      `robots.txt returned unexpected HTTP ${res.status}. Aborting safely.`,
    );
  }

  const text = await res.text();
  const result = parseRobotsTxt(text);

  if (result.disallowed) {
    throw new FatalAbortError(
      `robots.txt disallows "${TARGET_ROBOTS_PATH}" (rule: Disallow: ${result.matchedRule.path}). Aborting.`,
    );
  }

  if (result.crawlDelay !== null) {
    const requiredMs = Math.ceil(result.crawlDelay * 1000);
    if (requiredMs > opts.minDelay) {
      opts.minDelay = requiredMs;
      opts.maxDelay = Math.max(opts.maxDelay, opts.minDelay + 1000);
      console.log(
        `robots.txt Crawl-delay=${result.crawlDelay}s detected. Adjusted delay to ${opts.minDelay}-${opts.maxDelay}ms.`,
      );
    } else {
      console.log(
        `robots.txt Crawl-delay=${result.crawlDelay}s (current delay ${opts.minDelay}-${opts.maxDelay}ms already satisfies it).`,
      );
    }
  } else {
    console.log('robots.txt check passed (no disallow rule for /w/images/thumb/).');
  }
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
  if (!contentType.startsWith('image/')) {
    throw new FatalAbortError(
      `Expected image/* Content-Type but got "${contentType || 'missing'}" for ${url}. Possible challenge/HTML page — aborting immediately.`,
    );
  }

  const arrayBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  if (!isValidPngBuffer(buf)) {
    throw new FatalAbortError(
      `Downloaded data for ${url} is not a valid PNG (${buf.length} bytes). Aborting immediately.`,
    );
  }

  return buf;
}

function writeAtomic(targetPath, buf) {
  const tmpPath = `${targetPath}.tmp`;
  try {
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

function cleanupTmpFiles(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (entry.endsWith('.tmp')) {
      try {
        fs.unlinkSync(path.join(dir, entry));
      } catch {
        // ignore cleanup error
      }
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(DATA_PATH)) {
    throw new Error(
      `Metadata file not found: ${DATA_REL}. Run scripts/build_portraits_data.mjs first.`,
    );
  }

  const metadata = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const portraits = metadata.portraits;
  if (!Array.isArray(portraits) || portraits.length === 0) {
    throw new Error(`${DATA_REL} contains no portraits.`);
  }

  // Validate entries and compute resume state offline
  let alreadyValid = 0;
  const pending = [];

  for (const p of portraits) {
    assertAllowedUrl(p.image?.sourceUrl);
    const targetPath = assertSafeTargetPath(p.image?.localPath);
    if (isValidPngFile(targetPath)) {
      alreadyValid++;
    } else {
      pending.push({ portrait: p, targetPath });
    }
  }

  const plannedCount = Math.min(pending.length, opts.limit);
  const avgDelayMs = (opts.minDelay + opts.maxDelay) / 2;
  const estMs = plannedCount * (avgDelayMs + 300);

  console.log(`Total portraits  : ${portraits.length}`);
  console.log(`Already valid PNG: ${alreadyValid}`);
  console.log(`Missing/pending  : ${pending.length}`);
  console.log(`Planned download : ${plannedCount}`);
  console.log(`Delay range      : ${opts.minDelay}-${opts.maxDelay} ms (concurrency=1)`);
  console.log(`Estimated time   : ~${formatDuration(estMs)}`);

  if (opts.dryRun) {
    console.log('\n[DRY-RUN] No network requests were made.');
    return;
  }

  if (plannedCount === 0) {
    console.log('\nNothing to download. All target portraits are already saved.');
    return;
  }

  process.on('SIGINT', () => {
    if (!stopRequested) {
      stopRequested = true;
      console.log('\nStop requested (Ctrl+C). Finishing current step cleanly...');
      if (activeSleepCancel) activeSleepCancel();
    }
  });

  await checkRobotsTxt(opts);
  if (stopRequested) {
    console.log('Stopped before starting image downloads.');
    return;
  }

  // Polite pause between robots.txt and first image request
  await interruptibleSleep(randomDelayMs(opts.minDelay, opts.maxDelay));

  fs.mkdirSync(IMAGES_DIR, { recursive: true });

  const startTime = Date.now();
  let downloaded = 0;
  let totalErrors = 0;
  const total = portraits.length;

  try {
    for (let i = 0; i < plannedCount; i++) {
      if (stopRequested) break;

      const { portrait, targetPath } = pending[i];
      const label = `[${String(portrait.index).padStart(3, '0')}/${total}]`;

      if (i > 0) {
        const delay = randomDelayMs(opts.minDelay, opts.maxDelay);
        await interruptibleSleep(delay);
        if (stopRequested) break;
      }

      let buf = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          buf = await fetchImageOnce(portrait.image.sourceUrl, opts.timeout);
          break;
        } catch (err) {
          if (err instanceof FatalAbortError) {
            throw err;
          }

          const isTransient =
            err?.transient === true ||
            err?.name === 'TimeoutError' ||
            err?.name === 'TypeError' ||
            err?.code === 'ECONNRESET' ||
            err?.code === 'ETIMEDOUT';

          if (attempt === 1 && isTransient && !stopRequested) {
            console.warn(
              `${label} WARN ${portrait.image.filename}: ${formatError(err)}. Waiting ${RETRY_WAIT_MS / 1000}s before single retry...`,
            );
            await interruptibleSleep(RETRY_WAIT_MS);
            if (stopRequested) break;
            continue;
          }

          totalErrors++;
          console.error(
            `${label} FAIL ${portrait.image.filename}: ${formatError(err)} (errors: ${totalErrors}/${MAX_TOTAL_ERRORS})`,
          );
          if (totalErrors >= MAX_TOTAL_ERRORS) {
            throw new FatalAbortError(
              `Reached ${MAX_TOTAL_ERRORS} errors. Aborting run safely.`,
            );
          }
          break;
        }
      }

      if (buf) {
        writeAtomic(targetPath, buf);
        downloaded++;
        console.log(`${label} OK   ${portrait.image.filename} (${buf.length} B)`);
      }
    }
  } finally {
    cleanupTmpFiles(IMAGES_DIR);
  }

  const elapsedMs = Date.now() - startTime;
  const remaining = pending.length - downloaded;

  console.log('\n--- Summary ---');
  console.log(`Downloaded : ${downloaded}`);
  console.log(`Skipped    : ${alreadyValid}`);
  console.log(`Errors     : ${totalErrors}`);
  console.log(`Remaining  : ${remaining}`);
  console.log(`Elapsed    : ${formatDuration(elapsedMs)}`);
  if (stopRequested) {
    console.log('Interrupted cleanly. Re-run the script to resume remaining portraits.');
  }
}

main().catch((err) => {
  console.error(`\nABORTED: ${formatError(err)}`);
  process.exit(1);
});
