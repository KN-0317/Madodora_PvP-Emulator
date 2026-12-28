import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

interface PendingRequest {
  resolve: (value: WorkerResponse) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export interface WorkerResponse {
  id?: string;
  ok: boolean;
  error?: string;
  captureSupported?: boolean;
  screenAiAvailable?: boolean;
  result?: unknown;
  results?: unknown[];
  capturedFrames?: number;
  previewDataUrl?: string;
  debugLogDir?: string | null;
}

export class ScreenshotWorkerBridge {
  private readonly repoRoot: string;
  private readonly scriptPath: string;
  private child: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private scriptMtimeMs: number | null = null;
  private pending = new Map<string, PendingRequest>();
  private reqSeq = 0;
  private hasCompletedFirstRequest = false;
  private stderrBuffer = '';
  private exitHookInstalled = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(repoRoot: string) {
    this.repoRoot = repoRoot;
    this.scriptPath = path.resolve(repoRoot, 'scripts', 'screenshot_importer.py');
  }

  private resolvePythonBin(): string {
    if (process.env.PYTHON_BIN && process.env.PYTHON_BIN.trim()) {
      return process.env.PYTHON_BIN.trim();
    }
    const venvPython =
      process.platform === 'win32'
        ? path.join(this.repoRoot, '.venv', 'Scripts', 'python.exe')
        : path.join(this.repoRoot, '.venv', 'bin', 'python');
    if (fs.existsSync(venvPython)) {
      return venvPython;
    }
    return 'python';
  }

  private formatExitMessage(reason: string): string {
    const stderr = this.stderrBuffer.trim();
    if (!this.hasCompletedFirstRequest) {
      if (
        /ENOENT|code=9009|Microsoft Store|was not found/i.test(reason) ||
        /Microsoft Store|Python was not found|コマンドが見つかりません/i.test(stderr)
      ) {
        return 'Python が見つかりませんでした。スクショ取込を使うには README.md の手順で Python 環境をセットアップしてください（手動編成・バトル模擬戦は Python なしでそのまま使えます）。';
      }
      const modMatch = stderr.match(/ModuleNotFoundError:\s*No module named ['"]([^'"]+)['"]/i);
      if (modMatch) {
        return `スクショ取込に必要な Python ライブラリ（${modMatch[1]}）が不足しています。pip install -r requirements-screenshot.txt を実行してください（手動編成・バトル模擬戦は Python なしでそのまま使えます）。`;
      }
    }
    if (stderr) {
      const compact = stderr.replace(/\s+/g, ' ').slice(-240);
      return `スクショ解析ワーカーが終了しました (${reason}: ${compact})`;
    }
    return `スクショ解析ワーカーが終了しました (${reason})`;
  }

  private ensureStarted(): void {
    let currentMtimeMs: number | null = null;
    try {
      currentMtimeMs = fs.statSync(this.scriptPath).mtimeMs;
    } catch {
      currentMtimeMs = null;
    }

    if (this.child && !this.child.killed && this.child.exitCode === null) {
      if (
        currentMtimeMs !== null &&
        this.scriptMtimeMs !== null &&
        currentMtimeMs !== this.scriptMtimeMs
      ) {
        process.stderr.write('[screenshot-bridge] Detected script update; restarting Python worker...\n');
        this.dispose();
      } else {
        return;
      }
    }

    this.scriptMtimeMs = currentMtimeMs;

    const pythonBin = this.resolvePythonBin();
    const child = spawn(pythonBin, [this.scriptPath, '--worker'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
      },
      windowsHide: true,
    });

    this.child = child;
    this.hasCompletedFirstRequest = false;
    this.stderrBuffer = '';

    const rl = readline.createInterface({
      input: child.stdout,
      crlfDelay: Infinity,
    });
    this.rl = rl;

    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: WorkerResponse;
      try {
        parsed = JSON.parse(trimmed) as WorkerResponse;
      } catch {
        process.stderr.write(`[screenshot-bridge] Non-JSON stdout ignored: ${trimmed}\n`);
        return;
      }
      const id = parsed.id;
      if (!id) return;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      clearTimeout(entry.timer);
      this.hasCompletedFirstRequest = true;
      entry.resolve(parsed);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (text.trim()) {
        this.stderrBuffer = (this.stderrBuffer + text).slice(-2000);
        process.stderr.write(text);
      }
    });

    const handleExit = (reason: string) => {
      if (this.child === child) {
        this.child = null;
      }
      if (this.rl === rl) {
        rl.close();
        this.rl = null;
      }
      const message = this.formatExitMessage(reason);
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(message));
        this.pending.delete(id);
      }
    };

    child.on('error', (err) => {
      handleExit(err.message);
    });
    child.on('exit', (code, signal) => {
      handleExit(`code=${code ?? 'null'}, signal=${signal ?? 'null'}`);
    });

    if (!this.exitHookInstalled) {
      this.exitHookInstalled = true;
      process.once('exit', () => this.dispose());
    }
  }

  public request(
    payload: Record<string, unknown>,
    customTimeoutMs?: number,
  ): Promise<WorkerResponse> {
    const run = async (): Promise<WorkerResponse> => {
      this.ensureStarted();
      const child = this.child;
      if (!child || !child.stdin.writable) {
        throw new Error('スクショ解析ワーカーを起動できませんでした。');
      }
      const id = `req_${++this.reqSeq}`;
      const timeoutMs =
        customTimeoutMs ?? (this.hasCompletedFirstRequest ? 15_000 : 30_000);

      return await new Promise<WorkerResponse>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('スクショ解析がタイムアウトしました。'));
        }, timeoutMs);

        this.pending.set(id, { resolve, reject, timer });

        const line = JSON.stringify({ ...payload, id }) + '\n';
        child.stdin.write(line, 'utf8', (err) => {
          if (err) {
            const entry = this.pending.get(id);
            if (entry) {
              clearTimeout(entry.timer);
              this.pending.delete(id);
              entry.reject(err);
            }
          }
        });
      });
    };

    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public dispose(): void {
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        // ignore
      }
      this.child = null;
    }
  }
}
