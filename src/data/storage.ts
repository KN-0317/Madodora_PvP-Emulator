import type { PresetsWorkspaceState, SavedPartyFileSummary } from '../core/types';
import {
  createDefaultPresetsState,
  detectAndParseImportJson,
  sanitizeFilename,
  serializeAllPresets,
} from '../core/serialization';

const STORAGE_KEY = 'madodora_party_builder_v1';

export function loadWorkspaceFromLocalStorage(): PresetsWorkspaceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultPresetsState();
    const parsed = JSON.parse(raw);
    const result = detectAndParseImportJson(parsed);
    if (result.kind === 'all_presets') {
      return result.state;
    }
  } catch {
    // ignore corrupt localStorage
  }
  return createDefaultPresetsState();
}

export function saveWorkspaceToLocalStorage(state: PresetsWorkspaceState): boolean {
  try {
    const bundle = serializeAllPresets(state, 'localStorage_autosave');
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bundle));
    return true;
  } catch {
    return false;
  }
}

export type SavedFileFolder = 'parties' | 'matchups';

export async function listSavedParties(): Promise<SavedPartyFileSummary[]> {
  const res = await fetch('/api/parties', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`ローカル保存一覧の取得に失敗しました (HTTP ${res.status})`);
  }
  const json = (await res.json()) as { files: SavedPartyFileSummary[] };
  return json.files ?? [];
}

async function saveJsonToFolder(
  folder: SavedFileFolder,
  rawName: string,
  payload: unknown,
): Promise<string> {
  const filename = sanitizeFilename(rawName);
  const res = await fetch(`/api/${folder}/${encodeURIComponent(filename)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) detail = err.error;
    } catch {
      // ignore
    }
    throw new Error(`保存に失敗しました (${detail})`);
  }
  const json = (await res.json()) as { filename: string };
  return json.filename;
}

export async function savePartyToServer(rawName: string, payload: unknown): Promise<string> {
  return saveJsonToFolder('parties', rawName, payload);
}

export async function saveMatchupToServer(rawName: string, payload: unknown): Promise<string> {
  return saveJsonToFolder('matchups', rawName, payload);
}

export async function loadPartyFromServer(
  filename: string,
  folder: SavedFileFolder = 'parties',
): Promise<unknown> {
  const res = await fetch(`/api/${folder}/${encodeURIComponent(filename)}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`読込に失敗しました (HTTP ${res.status})`);
  }
  const json = (await res.json()) as { data: unknown };
  return json.data;
}

export async function deletePartyFromServer(
  filename: string,
  folder: SavedFileFolder = 'parties',
): Promise<void> {
  const res = await fetch(`/api/${folder}/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(`削除に失敗しました (HTTP ${res.status})`);
  }
}

export async function saveBattleLogToServer(
  filename: string,
  content: string,
): Promise<{ filename: string; relativePath: string }> {
  const res = await fetch('/api/battle-logs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, content }),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) detail = err.error;
    } catch {
      // ignore
    }
    throw new Error(`模擬戦ログの保存に失敗しました (${detail})`);
  }
  const json = (await res.json()) as { filename: string; relativePath: string };
  return { filename: json.filename, relativePath: json.relativePath };
}
