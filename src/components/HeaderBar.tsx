export type ViewMode = 'ally' | 'enemy' | 'split' | 'simulate';

interface HeaderBarProps {
  viewMode: ViewMode;
  isNative?: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  onSwapSides: () => void;
  onSaveAllToServer: () => void;
  onTriggerImport: () => void;
  onOpenSavedList: () => void;
  onLoadSampleMatchup?: () => void;
  onShareAllNative?: () => void;
  onOpenScreenshotImport: () => void;
  lastSavedAt: string | null;
}

export function HeaderBar({
  viewMode,
  isNative = false,
  onChangeViewMode,
  onSwapSides,
  onSaveAllToServer,
  onTriggerImport,
  onOpenSavedList,
  onLoadSampleMatchup,
  onShareAllNative,
  onOpenScreenshotImport,
  lastSavedAt,
}: HeaderBarProps) {
  return (
    <header className="header-bar">
      <div className="header-left">
        <h1 className="app-title">
          まどドラ PvP 編成ビルダー
          <span className="app-badge">Phase 5</span>
        </h1>
        <div className="view-toggle" role="tablist" aria-label="表示切替">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'ally'}
            className={viewMode === 'ally' ? 'active ally' : ''}
            onClick={() => onChangeViewMode('ally')}
          >
            味方編成 (5)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'enemy'}
            className={viewMode === 'enemy' ? 'active enemy' : ''}
            onClick={() => onChangeViewMode('enemy')}
          >
            相手編成 (5)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'split'}
            className={viewMode === 'split' ? 'active split' : ''}
            onClick={() => onChangeViewMode('split')}
          >
            左右2ペイン比較 (10)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'simulate'}
            className={viewMode === 'simulate' ? 'active simulate' : ''}
            onClick={() => onChangeViewMode('simulate')}
          >
            ⚔ バトル模擬戦 (1戦)
          </button>
        </div>
        {lastSavedAt && <span className="save-status">自動保存: {lastSavedAt}</span>}
      </div>

      <div className="header-actions">
        {!isNative && (
          <button type="button" className="btn btn-sm btn-accent-import" onClick={onOpenScreenshotImport}>
            📷 スクショ取込
          </button>
        )}
        {isNative && onLoadSampleMatchup && (
          <button type="button" className="btn btn-sm btn-primary" onClick={onLoadSampleMatchup}>
            📦 サンプル読込
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={onSwapSides}>
          味方 ↔ 相手 入替
        </button>
        {!isNative && (
          <button type="button" className="btn btn-sm" onClick={onOpenSavedList}>
            保存一覧
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={onTriggerImport}>
          JSON 読込
        </button>
        {isNative && onShareAllNative && (
          <button type="button" className="btn btn-sm btn-primary" onClick={onShareAllNative}>
            📤 全20枠 共有
          </button>
        )}
        {!isNative && (
          <button type="button" className="btn btn-sm btn-primary" onClick={onSaveAllToServer}>
            全20枠 保存
          </button>
        )}
      </div>
    </header>
  );
}
