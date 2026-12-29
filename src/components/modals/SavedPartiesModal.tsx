import { useEffect, useState } from 'react';
import type { SavedPartyFileSummary } from '../../core/types';
import { deletePartyFromServer, listSavedParties, type SavedFileFolder } from '../../data/storage';
import { Modal } from './Modal';

interface SavedPartiesModalProps {
  onLoadFile: (filename: string, folder?: SavedFileFolder) => Promise<void>;
  onClose: () => void;
}

const KIND_LABELS: Record<SavedPartyFileSummary['kind'], string> = {
  party: '単体編成',
  matchup: '対戦セット',
  all_presets: '全20枠',
  unknown: '不明',
};

export function SavedPartiesModal({ onLoadFile, onClose }: SavedPartiesModalProps) {
  const [files, setFiles] = useState<SavedPartyFileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listSavedParties();
      setFiles(list);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'ローカル保存 API に接続できません（npm run dev で起動しているか確認してください）',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleDelete = async (filename: string, folder: SavedFileFolder = 'parties') => {
    if (!window.confirm(`「data/${folder}/${filename}」を削除しますか？`)) return;
    try {
      await deletePartyFromServer(filename, folder);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除に失敗しました');
    }
  };

  return (
    <Modal title="保存済みファイル一覧（data/parties/・data/matchups/）" narrow onClose={onClose}>
      <div className="modal-body">
        {loading && <div className="hint-text">読込中...</div>}
        {error && (
          <div className="validation-banner error" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}
        {!loading && !error && files.length === 0 && (
          <div className="hint-text">
            保存済みファイルはまだありません。各編成の「保存」ボタンまたは「全20枠保存」で直接保存できます。
          </div>
        )}
        <div className="saved-list">
          {files.map((f) => {
            const folder: SavedFileFolder = f.folder ?? 'parties';
            return (
              <div key={`${folder}/${f.filename}`} className="saved-row">
                <div className="saved-meta">
                  <div className="saved-name">
                    <span className="badge badge-role">{KIND_LABELS[f.kind]}</span>
                    <span>{f.name}</span>
                  </div>
                  <div className="saved-sub">
                    data/{folder}/{f.filename} / {(f.size / 1024).toFixed(1)} KB /{' '}
                    {new Date(f.updatedAt).toLocaleString('ja-JP')}
                  </div>
                </div>
                <div className="filter-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void onLoadFile(f.filename, folder)}
                  >
                    読込
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void handleDelete(f.filename, folder)}
                  >
                    削除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="modal-footer">
        <span className="hint-text">単体編成は現在アクティブな側（味方/相手）に読み込みます</span>
        <button type="button" className="btn btn-sm" onClick={() => void refresh()}>
          再読込
        </button>
      </div>
    </Modal>
  );
}
