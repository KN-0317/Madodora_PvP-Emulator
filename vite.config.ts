import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { ScreenshotWorkerBridge } from './scripts/viteScreenshotBridge';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, 'data');
const PARTIES_DIR = path.resolve(DATA_DIR, 'parties');
const MATCHUPS_DIR = path.resolve(DATA_DIR, 'matchups');
const BATTLE_LOGS_DIR = path.resolve(__dirname, '.local_logs', 'battle_logs');
const screenshotBridge = new ScreenshotWorkerBridge(__dirname);

const MIME_TYPES: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function sanitizePartyFilename(rawName: string): string | null {
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    return null;
  }
  const base = path.basename(decoded).trim();
  if (!base || base === '.' || base === '..') return null;
  // Remove Windows forbidden characters and control chars while keeping Japanese names
  const cleaned = base
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  if (!cleaned) return null;
  return cleaned.toLowerCase().endsWith('.json') ? cleaned : `${cleaned}.json`;
}

function sanitizeMarkdownFilename(rawName: string): string | null {
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    return null;
  }
  const base = path.basename(decoded).trim();
  if (!base || base === '.' || base === '..') return null;
  const cleaned = base
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  if (!cleaned) return null;
  return cleaned.toLowerCase().endsWith('.md') ? cleaned : `${cleaned}.md`;
}

function resolveInside(baseDir: string, relPath: string): string | null {
  const resolved = path.resolve(baseDir, relPath);
  const normalizedBase = path.resolve(baseDir) + path.sep;
  if (resolved === path.resolve(baseDir) || resolved.startsWith(normalizedBase)) {
    return resolved;
  }
  return null;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload, null, 2);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

function readRequestBody(req: IncomingMessage, maxBytes = 10 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function detectFileKind(parsed: unknown): 'party' | 'matchup' | 'all_presets' | 'unknown' {
  if (!parsed || typeof parsed !== 'object') return 'unknown';
  const obj = parsed as Record<string, unknown>;
  if (obj.kind === 'all_presets' && Array.isArray(obj.allies) && Array.isArray(obj.enemies)) {
    return 'all_presets';
  }
  if (obj.kind === 'matchup' && obj.ally && obj.enemy) {
    return 'matchup';
  }
  if (Array.isArray(obj.slots)) {
    return 'party';
  }
  return 'unknown';
}

const PLACEHOLDER_CHARACTER_SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
  <rect width="160" height="160" rx="12" fill="#1e2433"/>
  <rect x="4" y="4" width="152" height="152" rx="9" fill="none" stroke="#3b455e" stroke-width="2" stroke-dasharray="6 4"/>
  <circle cx="80" cy="64" r="24" fill="#2b344a"/>
  <path d="M40 124c0-20 18-32 40-32s40 12 40 32" fill="#2b344a"/>
  <text x="80" y="146" text-anchor="middle" fill="#8b97b3" font-family="sans-serif" font-size="11" letter-spacing="1">NO IMAGE</text>
</svg>`,
  'utf8',
);

const PLACEHOLDER_PORTRAIT_SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 112" width="200" height="112">
  <rect width="200" height="112" rx="10" fill="#1e2433"/>
  <rect x="4" y="4" width="192" height="104" rx="7" fill="none" stroke="#3b455e" stroke-width="2" stroke-dasharray="6 4"/>
  <rect x="58" y="24" width="84" height="50" rx="4" fill="#2b344a"/>
  <circle cx="76" cy="40" r="6" fill="#465373"/>
  <path d="M64 68l20-20 14 14 12-10 26 16H64z" fill="#465373"/>
  <text x="100" y="96" text-anchor="middle" fill="#8b97b3" font-family="sans-serif" font-size="11" letter-spacing="1">NO IMAGE</text>
</svg>`,
  'utf8',
);

function attachMadodoraMiddleware(
  middlewares: {
    use: (
      handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
    ) => void;
  },
): void {
  middlewares.use((req, res, next) => {
    const rawUrl = req.url ?? '/';
    const qIndex = rawUrl.indexOf('?');
    const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
    const method = (req.method ?? 'GET').toUpperCase();

    // Serve /data/* directly from repository data/ directory (no duplication to public/)
    if (pathname.startsWith('/data/') && (method === 'GET' || method === 'HEAD')) {
      let relPath = pathname.slice('/data/'.length);
      try {
        relPath = decodeURIComponent(relPath);
      } catch {
        sendJson(res, 400, { error: 'Invalid URL encoding' });
        return;
      }
      const target = resolveInside(DATA_DIR, relPath);
      if (!target) {
        sendJson(res, 403, { error: 'Forbidden path' });
        return;
      }

      const normRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const isCharImg = normRel.startsWith('characters/images/');
      const isPortraitImg = normRel.startsWith('portraits/images/');
      const isManagedImage = isCharImg || isPortraitImg;
      const reqExt = path.extname(target).toLowerCase();

      let serveTarget = target;
      if (!fs.existsSync(serveTarget) || !fs.statSync(serveTarget).isFile()) {
        // Fallback: if a .webp image is missing, serve the same-named .png when present
        if (isManagedImage && reqExt === '.webp') {
          const pngRel = normRel.replace(/\.webp$/i, '.png');
          const pngTarget = resolveInside(DATA_DIR, pngRel);
          if (pngTarget && fs.existsSync(pngTarget) && fs.statSync(pngTarget).isFile()) {
            serveTarget = pngTarget;
          }
        }
      }

      if (!fs.existsSync(serveTarget) || !fs.statSync(serveTarget).isFile()) {
        // Fallback: return a lightweight placeholder SVG for missing character/portrait images
        if (isManagedImage && ['.webp', '.png', '.jpg', '.jpeg'].includes(reqExt)) {
          const svg = isPortraitImg ? PLACEHOLDER_PORTRAIT_SVG : PLACEHOLDER_CHARACTER_SVG;
          res.statusCode = 200;
          res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
          res.setHeader('Content-Length', svg.length);
          res.setHeader('Cache-Control', 'no-store');
          if (method === 'HEAD') {
            res.end();
            return;
          }
          res.end(svg);
          return;
        }
        sendJson(res, 404, { error: 'Data file not found' });
        return;
      }

      const ext = path.extname(serveTarget).toLowerCase();
      const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
      const stat = fs.statSync(serveTarget);
      res.statusCode = 200;
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Cache-Control', ext === '.json' ? 'no-cache' : 'public, max-age=3600');
      if (method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(serveTarget).pipe(res);
      return;
    }

    // Screenshot Import API
    if (pathname === '/api/import/status' && method === 'GET') {
      void (async () => {
        try {
          const resp = await screenshotBridge.request({ action: 'ping' });
          if (!resp.ok) {
            sendJson(res, 200, {
              ok: false,
              captureSupported: false,
              screenAiAvailable: false,
              error: resp.error ?? 'ワーカー初期化に失敗しました',
            });
            return;
          }
          sendJson(res, 200, {
            ok: true,
            captureSupported: Boolean(resp.captureSupported),
            screenAiAvailable: Boolean(resp.screenAiAvailable),
          });
        } catch (err) {
          sendJson(res, 200, {
            ok: false,
            captureSupported: false,
            screenAiAvailable: false,
            error: err instanceof Error ? err.message : 'Python ワーカーを起動できませんでした',
          });
        }
      })();
      return;
    }

    if (pathname === '/api/import/analyze' && method === 'POST') {
      void (async () => {
        try {
          const rawBody = await readRequestBody(req, 30 * 1024 * 1024);
          const parsed = JSON.parse(rawBody) as {
            images?: Array<{ filename?: string; dataUrl?: string }>;
            saveDebugLog?: boolean;
          };
          const saveDebugLog = Boolean(parsed.saveDebugLog);
          const images = Array.isArray(parsed.images) ? parsed.images : [];
          if (images.length === 0) {
            sendJson(res, 400, { ok: false, error: '画像データがありません。' });
            return;
          }
          const results: unknown[] = [];
          let lastDebugLogDir: string | null = null;
          for (const item of images) {
            const dataUrl = typeof item?.dataUrl === 'string' ? item.dataUrl : '';
            if (!dataUrl) {
              results.push({
                screenType: 'unknown',
                suggestedSide: 'ally',
                slots: [],
                warnings: [],
                error: '空の画像データです。',
                sourceFilename: item?.filename,
              });
              continue;
            }
            const resp = await screenshotBridge.request({
              action: 'analyze',
              imageBase64: dataUrl,
              filename: item?.filename ?? undefined,
              saveDebugLog,
            });
            if (!resp.ok) {
              results.push({
                screenType: 'unknown',
                suggestedSide: 'ally',
                slots: [],
                warnings: [],
                error: resp.error ?? '解析エラーが発生しました。',
                sourceFilename: item?.filename,
              });
            } else {
              results.push(resp.result);
              if (resp.debugLogDir) lastDebugLogDir = resp.debugLogDir;
            }
          }
          sendJson(res, 200, { ok: true, results, debugLogDir: lastDebugLogDir });
        } catch (err) {
          sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : '画像解析 API でエラーが発生しました。',
          });
        }
      })();
      return;
    }

    if (pathname === '/api/import/capture-game' && method === 'POST') {
      void (async () => {
        try {
          let saveDebugLog = false;
          try {
            const rawBody = await readRequestBody(req, 1024 * 1024);
            if (rawBody.trim()) {
              const parsed = JSON.parse(rawBody) as { saveDebugLog?: boolean };
              saveDebugLog = Boolean(parsed.saveDebugLog);
            }
          } catch {
            // empty or optional body
          }
          const resp = await screenshotBridge.request({ action: 'capture_game', saveDebugLog });
          if (!resp.ok) {
            sendJson(res, 200, {
              ok: false,
              error: resp.error ?? 'ゲームウィンドウの撮影に失敗しました。',
            });
            return;
          }
          sendJson(res, 200, {
            ok: true,
            result: resp.result,
            previewDataUrl: resp.previewDataUrl ?? null,
            debugLogDir: resp.debugLogDir ?? null,
          });
        } catch (err) {
          sendJson(res, 200, {
            ok: false,
            error: err instanceof Error ? err.message : 'ゲームウィンドウの撮影に失敗しました。',
          });
        }
      })();
      return;
    }

    if (pathname === '/api/import/capture-party-tour' && method === 'POST') {
      void (async () => {
        try {
          let includeCrystals = false;
          let tourMode: 'detail' | 'crystal' | 'full' | undefined;
          let saveDebugLog = false;
          try {
            const rawBody = await readRequestBody(req, 1024 * 1024);
            if (rawBody.trim()) {
              const parsed = JSON.parse(rawBody) as {
                includeCrystals?: boolean;
                tourMode?: string;
                saveDebugLog?: boolean;
              };
              includeCrystals = Boolean(parsed.includeCrystals);
              if (
                parsed.tourMode === 'detail' ||
                parsed.tourMode === 'crystal' ||
                parsed.tourMode === 'full'
              ) {
                tourMode = parsed.tourMode;
              }
              saveDebugLog = Boolean(parsed.saveDebugLog);
            }
          } catch {
            // ignore optional body parse errors
          }
          const resolvedTourMode = tourMode ?? (includeCrystals ? 'crystal' : 'detail');
          const resp = await screenshotBridge.request(
            {
              action: 'capture_party_tour',
              includeCrystals: resolvedTourMode !== 'detail',
              tourMode: resolvedTourMode,
              saveDebugLog,
            },
            resolvedTourMode === 'full' ? 120_000 : 75_000,
          );
          if (!resp.ok) {
            sendJson(res, 200, {
              ok: false,
              error: resp.error ?? '自動巡回キャプチャに失敗しました。',
            });
            return;
          }
          sendJson(res, 200, {
            ok: true,
            results: resp.results ?? [],
            capturedFrames: resp.capturedFrames ?? 0,
            previewDataUrl: resp.previewDataUrl ?? null,
            debugLogDir: resp.debugLogDir ?? null,
          });
        } catch (err) {
          sendJson(res, 200, {
            ok: false,
            error: err instanceof Error ? err.message : '自動巡回キャプチャに失敗しました。',
          });
        }
      })();
      return;
    }

    // Battle Log Save API (.local_logs/battle_logs/*.md)
    if (pathname === '/api/battle-logs' && method === 'POST') {
      void (async () => {
        try {
          const rawBody = await readRequestBody(req, 10 * 1024 * 1024);
          const parsed = JSON.parse(rawBody) as { filename?: string; content?: string };
          const safeName = sanitizeMarkdownFilename(typeof parsed.filename === 'string' ? parsed.filename : '');
          if (!safeName) {
            sendJson(res, 400, { ok: false, error: 'Invalid battle log filename' });
            return;
          }
          const content = typeof parsed.content === 'string' ? parsed.content : '';
          if (!content) {
            sendJson(res, 400, { ok: false, error: 'Battle log content is empty' });
            return;
          }
          const target = resolveInside(BATTLE_LOGS_DIR, safeName);
          if (!target) {
            sendJson(res, 403, { ok: false, error: 'Forbidden path' });
            return;
          }
          fs.mkdirSync(BATTLE_LOGS_DIR, { recursive: true });
          fs.writeFileSync(target, content, 'utf8');
          const stat = fs.statSync(target);
          sendJson(res, 200, {
            ok: true,
            filename: safeName,
            relativePath: `.local_logs/battle_logs/${safeName}`,
            size: stat.size,
          });
        } catch (err) {
          sendJson(res, 400, {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to save battle log',
          });
        }
      })();
      return;
    }

    // CRUD API for data/parties/*.json and data/matchups/*.json
    const listJsonFilesInDir = (dirPath: string, folder: 'parties' | 'matchups') => {
      fs.mkdirSync(dirPath, { recursive: true });
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      return entries
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.json'))
        .map((e) => {
          const fullPath = path.join(dirPath, e.name);
          const stat = fs.statSync(fullPath);
          let kind: 'party' | 'matchup' | 'all_presets' | 'unknown' = 'unknown';
          let name = e.name.replace(/\.json$/i, '');
          let updatedAt = stat.mtime.toISOString();
          try {
            const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Record<string, unknown>;
            kind = detectFileKind(parsed);
            if (typeof parsed.name === 'string' && parsed.name.trim()) {
              name = parsed.name;
            }
            if (typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()) {
              updatedAt = parsed.updatedAt;
            }
          } catch {
            // keep defaults if JSON is malformed
          }
          return {
            filename: e.name,
            folder,
            kind,
            name,
            updatedAt,
            size: stat.size,
          };
        });
    };

    const handleJsonFileCrud = (baseDir: string, rawFilename: string) => {
      if (rawFilename.includes('/')) {
        sendJson(res, 400, { error: 'Nested paths are not allowed' });
        return;
      }
      const safeName = sanitizePartyFilename(rawFilename);
      if (!safeName) {
        sendJson(res, 400, { error: 'Invalid filename' });
        return;
      }
      const target = resolveInside(baseDir, safeName);
      if (!target) {
        sendJson(res, 403, { error: 'Forbidden path' });
        return;
      }

      if (method === 'GET') {
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          sendJson(res, 404, { error: 'Saved file not found' });
          return;
        }
        try {
          const text = fs.readFileSync(target, 'utf8');
          const parsed = JSON.parse(text);
          sendJson(res, 200, { filename: safeName, data: parsed });
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'Failed to read file',
          });
        }
        return;
      }

      if (method === 'PUT') {
        void (async () => {
          try {
            const rawBody = await readRequestBody(req);
            const parsed = JSON.parse(rawBody);
            fs.mkdirSync(baseDir, { recursive: true });
            const formatted = JSON.stringify(parsed, null, 2) + '\n';
            fs.writeFileSync(target, formatted, 'utf8');
            const stat = fs.statSync(target);
            sendJson(res, 200, {
              ok: true,
              filename: safeName,
              size: stat.size,
              updatedAt: stat.mtime.toISOString(),
            });
          } catch (err) {
            sendJson(res, 400, {
              error: err instanceof Error ? err.message : 'Failed to save file',
            });
          }
        })();
        return;
      }

      if (method === 'DELETE') {
        if (!fs.existsSync(target)) {
          sendJson(res, 404, { error: 'Saved file not found' });
          return;
        }
        try {
          fs.unlinkSync(target);
          sendJson(res, 200, { ok: true, filename: safeName });
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'Failed to delete file',
          });
        }
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    };

    if (pathname === '/api/parties' && method === 'GET') {
      try {
        const files = [
          ...listJsonFilesInDir(PARTIES_DIR, 'parties'),
          ...listJsonFilesInDir(MATCHUPS_DIR, 'matchups'),
        ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        sendJson(res, 200, { files });
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Failed to list saved files',
        });
      }
      return;
    }

    if (pathname === '/api/matchups' && method === 'GET') {
      try {
        const files = listJsonFilesInDir(MATCHUPS_DIR, 'matchups').sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        );
        sendJson(res, 200, { files });
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Failed to list matchups',
        });
      }
      return;
    }

    if (pathname.startsWith('/api/parties/')) {
      handleJsonFileCrud(PARTIES_DIR, pathname.slice('/api/parties/'.length));
      return;
    }

    if (pathname.startsWith('/api/matchups/')) {
      handleJsonFileCrud(MATCHUPS_DIR, pathname.slice('/api/matchups/'.length));
      return;
    }

    next();
  });
}

function madodoraDataPlugin(): Plugin {
  return {
    name: 'madodora-data-and-party-api',
    configureServer(server) {
      attachMadodoraMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMadodoraMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), madodoraDataPlugin()],
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
});
