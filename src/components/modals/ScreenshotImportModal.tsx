import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCrystalTone } from '../../core/crystalMetadata';
import { getPortraitAbilityTextJa } from '../../core/portraitCategories';
import {
  buildCrystalSlotInfos,
  buildPartySlotFromDraft,
  DEFAULT_CRYSTAL_PRESETS,
  enrichDraftGrowthWithInference,
  isDefaultPartyName,
  isPartyPresetEmpty,
  mergeAnalyzeResultIntoDrafts,
  type AnalyzedSlotDraft,
  type DefaultCrystalPresetId,
  type ScreenshotAnalyzeResult,
} from '../../core/screenshotImport';
import { formatSupportAbilitySummary } from '../../core/supportSummary';
import type { GameDatabase, PartyPreset, PartySlot } from '../../core/types';
import { getImageUrl } from '../../data/loader';
import type { PartySide } from '../PartyPanel';

interface ScreenshotImportModalProps {
  db: GameDatabase;
  initialSide: PartySide;
  allyParty: PartyPreset;
  enemyParty: PartyPreset;
  onApply: (
    side: PartySide,
    slots: Array<PartySlot | null>,
    partyName?: string,
  ) => void;
  onClose: () => void;
}

interface ImportStatus {
  checked: boolean;
  ok: boolean;
  captureSupported: boolean;
  screenAiAvailable: boolean;
  error?: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`${file.name} の読込に失敗しました`));
    reader.readAsDataURL(file);
  });
}

function formatSlotSummary(result: ScreenshotAnalyzeResult, db: GameDatabase): string {
  if (result.screenType === 'party_overview') {
    const count = result.slots.filter(Boolean).length;
    const namePart = result.partyName ? `「${result.partyName}」` : '';
    return `編成画面${namePart}から ${count} 人を読み込みました`;
  }
  if (result.screenType === 'party_detail' && result.slots[0]) {
    const sl = result.slots[0];
    const mainName = sl.mainKiokuId
      ? db.charactersById.get(sl.mainKiokuId)?.japaneseName ?? sl.mainKiokuId
      : '不明';
    if (result.activeTab === 'crystal') {
      const parsedCount = (sl.parsedCrystals ?? []).filter(Boolean).length;
      return `枠 #${sl.position}（${mainName}）の晶花 ${parsedCount} 枠を読み込みました`;
    }
    return `枠 #${sl.position}（${mainName}）を読み込みました`;
  }
  return result.error ?? '画面を認識できませんでした';
}

export function ScreenshotImportModal({
  db,
  initialSide,
  allyParty,
  enemyParty,
  onApply,
  onClose,
}: ScreenshotImportModalProps) {
  const [targetSide, setTargetSide] = useState<PartySide>(initialSide);
  const [crystalPreset, setCrystalPreset] = useState<DefaultCrystalPresetId>('enemy_worst');
  const [drafts, setDrafts] = useState<Array<AnalyzedSlotDraft | null>>([
    null,
    null,
    null,
    null,
    null,
  ]);
  const [detectedPartyName, setDetectedPartyName] = useState<string | null>(null);
  const [applyPartyName, setApplyPartyName] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'info' | 'ok' | 'error';
    text: string;
  } | null>(null);
  const [globalWarnings, setGlobalWarnings] = useState<string[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [capturePreviewUrl, setCapturePreviewUrl] = useState<string | null>(null);
  const [saveDebugLog, setSaveDebugLog] = useState(true);
  const [lastDebugLogDir, setLastDebugLogDir] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<ImportStatus>({
    checked: false,
    ok: false,
    captureSupported: false,
    screenAiAvailable: false,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTargetParty = targetSide === 'ally' ? allyParty : enemyParty;
  const loadedCount = drafts.filter(Boolean).length;
  const hasReviewItems = drafts.some(
    (d) => d && (d.mainNeedsReview || d.portraitNeedsReview || d.supportNeedsReview),
  );

  // Check worker status once when modal opens
  useEffect(() => {
    let active = true;
    fetch('/api/import/status')
      .then((res) => res.json())
      .then((data: Partial<ImportStatus>) => {
        if (!active) return;
        setImportStatus({
          checked: true,
          ok: Boolean(data.ok),
          captureSupported: Boolean(data.captureSupported),
          screenAiAvailable: Boolean(data.screenAiAvailable),
          error: data.error,
        });
      })
      .catch((err) => {
        if (!active) return;
        setImportStatus({
          checked: true,
          ok: false,
          captureSupported: false,
          screenAiAvailable: false,
          error: err instanceof Error ? err.message : '解析サーバーに接続できませんでした',
        });
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-toggle partyName checkbox depending on target party name when detected
  useEffect(() => {
    if (detectedPartyName) {
      setApplyPartyName(isDefaultPartyName(activeTargetParty.name));
    }
  }, [detectedPartyName, activeTargetParty.name]);

  const applyResultsToDrafts = useCallback(
    (results: ScreenshotAnalyzeResult[]) => {
      let nextDrafts = drafts;
      let lastOkSummary = '';
      const errors: string[] = [];
      const warns: string[] = [];
      let nextPartyName: string | null = detectedPartyName;

      for (const res of results) {
        if (res.screenType === 'unknown') {
          errors.push(
            `${res.sourceFilename ? `[${res.sourceFilename}] ` : ''}${
              res.error ?? '未対応の画面です'
            }`,
          );
          if (res.warnings?.length) warns.push(...res.warnings);
          continue;
        }
        nextDrafts = mergeAnalyzeResultIntoDrafts(nextDrafts, res, db);
        if (res.partyName) nextPartyName = res.partyName;
        if (res.warnings?.length) warns.push(...res.warnings);
        lastOkSummary = formatSlotSummary(res, db);
      }

      setDrafts(nextDrafts);
      setDetectedPartyName(nextPartyName);
      setGlobalWarnings(warns);
      setConfirmOverwrite(false);

      if (errors.length > 0 && !lastOkSummary) {
        setStatusMessage({ kind: 'error', text: errors.join(' / ') });
      } else if (errors.length > 0) {
        setStatusMessage({
          kind: 'info',
          text: `${lastOkSummary}（一部エラー: ${errors.join(' / ')}）`,
        });
      } else if (lastOkSummary) {
        setStatusMessage({
          kind: 'ok',
          text:
            results.length > 1
              ? `${results.length} 枚の画像を解析しました（最新: ${lastOkSummary}）`
              : lastOkSummary,
        });
      }
    },
    [db, detectedPartyName, drafts],
  );

  const handleAnalyzeFiles = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) {
        setStatusMessage({ kind: 'error', text: '画像ファイル（PNG / JPEG / WebP）を選択してください。' });
        return;
      }
      setIsBusy(true);
      setCapturePreviewUrl(null);
      setStatusMessage({
        kind: 'info',
        text: `${imageFiles.length} 枚の画像を解析中...（初回は OCR エンジン起動のため数秒かかります）`,
      });
      try {
        const images = await Promise.all(
          imageFiles.map(async (f) => ({
            filename: f.name || 'image.png',
            dataUrl: await readFileAsDataUrl(f),
          })),
        );
        const res = await fetch('/api/import/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images, saveDebugLog }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          results?: ScreenshotAnalyzeResult[];
          debugLogDir?: string | null;
          error?: string;
        };
        if (!res.ok || !data.ok || !Array.isArray(data.results)) {
          throw new Error(data.error ?? '解析 API でエラーが発生しました');
        }
        setLastDebugLogDir(data.debugLogDir ?? null);
        applyResultsToDrafts(data.results);
      } catch (err) {
        setStatusMessage({
          kind: 'error',
          text: err instanceof Error ? err.message : '画像解析に失敗しました',
        });
      } finally {
        setIsBusy(false);
      }
    },
    [applyResultsToDrafts, saveDebugLog],
  );

  const handleCaptureGame = useCallback(async () => {
    setIsBusy(true);
    setStatusMessage({
      kind: 'info',
      text: 'ゲームウィンドウを撮影して解析中...',
    });
    try {
      const res = await fetch('/api/import/capture-game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saveDebugLog }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        result?: ScreenshotAnalyzeResult;
        previewDataUrl?: string | null;
        debugLogDir?: string | null;
        error?: string;
      };
      if (!data.ok || !data.result) {
        setStatusMessage({
          kind: 'error',
          text: data.error ?? 'ゲームウィンドウの撮影に失敗しました',
        });
        return;
      }
      if (data.previewDataUrl) {
        setCapturePreviewUrl(data.previewDataUrl);
      }
      setLastDebugLogDir(data.debugLogDir ?? null);
      applyResultsToDrafts([data.result]);
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'ゲームウィンドウの撮影に失敗しました',
      });
    } finally {
      setIsBusy(false);
    }
  }, [applyResultsToDrafts, saveDebugLog]);

  const handleCapturePartyTour = useCallback(
    async (tourMode: 'detail' | 'crystal' | 'full') => {
      setIsBusy(true);
      setCapturePreviewUrl(null);
      const modeWaitMsg =
        tourMode === 'full'
          ? 'ゲーム画面をクリックして前面にしてください（詳細 D×5 → Q → 能力晶花 D×5 で完全巡回します）'
          : tourMode === 'crystal'
            ? 'ゲーム画面をクリックして前面にしてください（最大 12 秒待機・前面化後 1 秒待って晶花まで自動巡回します）'
            : 'ゲーム画面をクリックして前面にしてください（最大 12 秒待機・前面化後 1 秒待って詳細のみ自動巡回します）';
      setStatusMessage({
        kind: 'info',
        text: modeWaitMsg,
      });
      try {
        const res = await fetch('/api/import/capture-party-tour', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tourMode,
            includeCrystals: tourMode !== 'detail',
            saveDebugLog,
          }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          results?: ScreenshotAnalyzeResult[];
          capturedFrames?: number;
          previewDataUrl?: string | null;
          debugLogDir?: string | null;
          error?: string;
        };
        if (!data.ok || !Array.isArray(data.results)) {
          setStatusMessage({
            kind: 'error',
            text: data.error ?? '自動巡回キャプチャに失敗しました',
          });
          return;
        }
        if (data.previewDataUrl) {
          setCapturePreviewUrl(data.previewDataUrl);
        }
        setLastDebugLogDir(data.debugLogDir ?? null);
        applyResultsToDrafts(data.results);
        const frames = data.capturedFrames ?? data.results.length;
        setStatusMessage({
          kind: 'ok',
          text:
            tourMode === 'full'
              ? `5 人の完全巡回（詳細＋晶花＋育成逆算）が完了しました（撮影 ${frames} 枚）`
              : tourMode === 'crystal'
                ? `5 人の自動巡回（晶花まで）が完了しました（撮影 ${frames} 枚）`
                : `5 人の自動巡回（詳細のみ）が完了しました（撮影 ${frames} 枚）`,
        });
      } catch (err) {
        setStatusMessage({
          kind: 'error',
          text: err instanceof Error ? err.message : '自動巡回キャプチャに失敗しました',
        });
      } finally {
        setIsBusy(false);
      }
    },
    [applyResultsToDrafts, saveDebugLog],
  );

  // Listen to Ctrl+V paste ONLY while this modal is open (no background clipboard polling)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isBusy) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void handleAnalyzeFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleAnalyzeFiles, isBusy]);

  const updateDraftField = (
    idx: number,
    updater: (prev: AnalyzedSlotDraft) => AnalyzedSlotDraft,
  ) => {
    setDrafts((prev) => {
      const current = prev[idx];
      if (!current) return prev;
      const next = [...prev];
      next[idx] = enrichDraftGrowthWithInference(updater(current), db);
      return next;
    });
    setConfirmOverwrite(false);
  };

  const buildFinalSlots = useMemo(() => {
    const isFullReplace = loadedCount === 5;
    const nextSlots: Array<PartySlot | null> = isFullReplace
      ? [null, null, null, null, null]
      : [...activeTargetParty.slots];
    for (let i = 0; i < 5; i++) {
      const draft = drafts[i];
      if (!draft) continue;
      nextSlots[i] = buildPartySlotFromDraft(draft, db, crystalPreset);
    }
    return { nextSlots, isFullReplace };
  }, [activeTargetParty.slots, crystalPreset, db, drafts, loadedCount]);

  const executeApply = () => {
    const optionalName =
      detectedPartyName && applyPartyName ? detectedPartyName : undefined;
    onApply(targetSide, buildFinalSlots.nextSlots, optionalName);
    onClose();
  };

  const handleClickApply = () => {
    if (loadedCount === 0) return;
    if (isPartyPresetEmpty(activeTargetParty)) {
      executeApply();
      return;
    }
    setConfirmOverwrite(true);
  };

  const presetInfo = DEFAULT_CRYSTAL_PRESETS[crystalPreset];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-dialog modal-screenshot-import"
        role="dialog"
        aria-modal="true"
        aria-label="スクショから編成取込"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 className="modal-title">📷 スクショから編成取込（試験実装）</h2>
            <div className="modal-subtitle">
              クリップボードの常時監視は行わず、この画面での画像投入・貼り付け・ゲーム直接 1 枚撮影のみ動作します。
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            閉じる
          </button>
        </div>

        {/* Top controls: Target Side & Default Crystal Preset */}
        <div className="import-controls-bar">
          <div className="import-control-group">
            <span className="import-control-label">反映先:</span>
            <div className="view-toggle">
              <button
                type="button"
                className={targetSide === 'ally' ? 'active ally' : ''}
                onClick={() => {
                  setTargetSide('ally');
                  setConfirmOverwrite(false);
                }}
              >
                味方（{allyParty.name}）
              </button>
              <button
                type="button"
                className={targetSide === 'enemy' ? 'active enemy' : ''}
                onClick={() => {
                  setTargetSide('enemy');
                  setConfirmOverwrite(false);
                }}
              >
                相手（{enemyParty.name}）
              </button>
            </div>
          </div>

          <div className="import-control-group">
            <label className="import-control-label" htmlFor="crystal-preset-select">
              種類不明の仮晶花:
            </label>
            <select
              id="crystal-preset-select"
              className="import-select"
              value={crystalPreset}
              onChange={(e) => setCrystalPreset(e.target.value as DefaultCrystalPresetId)}
            >
              {(Object.keys(DEFAULT_CRYSTAL_PRESETS) as DefaultCrystalPresetId[]).map((id) => (
                <option key={id} value={id}>
                  {DEFAULT_CRYSTAL_PRESETS[id].label}
                </option>
              ))}
            </select>
            <span className="import-hint">※全晶花の先頭ブーストに「スピード+4」を自動設定</span>
          </div>
        </div>

        <div className="modal-body import-modal-body">
          {/* Input Zone */}
          <div className="import-input-row">
            <div
              className={`import-dropzone ${isDragActive ? 'drag-active' : ''} ${
                isBusy ? 'busy' : ''
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragActive(true);
              }}
              onDragLeave={() => setIsDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragActive(false);
                if (isBusy) return;
                void handleAnalyzeFiles(Array.from(e.dataTransfer.files));
              }}
              onClick={() => {
                if (!isBusy) fileInputRef.current?.click();
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (files.length > 0) void handleAnalyzeFiles(files);
                }}
              />
              <div className="import-dropzone-title">
                画像をドラッグ＆ドロップ / クリックして選択 / <code>Ctrl+V</code> で貼り付け
              </div>
              <div className="import-dropzone-sub">
                味方「編成」画面 1 枚（5 人一括）または「パーティ詳細」画面（1〜5 枚まとめ可・順不同）
              </div>
            </div>

            {importStatus.captureSupported && (
              <div className="import-capture-box">
                <div className="import-capture-btn-row">
                  <button
                    type="button"
                    className="btn btn-primary import-capture-btn"
                    disabled={isBusy || !importStatus.screenAiAvailable}
                    onClick={() => void handleCaptureGame()}
                  >
                    {isBusy ? '処理中...' : '📷 今のゲーム画面を 1 枚取込'}
                  </button>
                  <button
                    type="button"
                    className="btn import-tour-btn"
                    disabled={isBusy || !importStatus.screenAiAvailable}
                    onClick={() => void handleCapturePartyTour('detail')}
                    title="パーティ詳細画面（味方・相手共通）で押すと、Dキーで5枠を高速巡回して取り込みます"
                  >
                    ⚡ 5 人一括（詳細のみ）
                  </button>
                  <button
                    type="button"
                    className="btn import-tour-btn-full"
                    disabled={isBusy || !importStatus.screenAiAvailable}
                    onClick={() => void handleCapturePartyTour('crystal')}
                    title="パーティ詳細画面（味方・相手共通）で押すと、能力晶花タブへ自動切替し上下スクロールで実晶花・ブーストまで取込します"
                  >
                    ⚡ 5 人一括（晶花まで）
                  </button>
                  <button
                    type="button"
                    className="btn import-tour-btn-complete"
                    disabled={isBusy || !importStatus.screenAiAvailable}
                    onClick={() => void handleCapturePartyTour('full')}
                    title="詳細タブで D×5 巡回（Lv/魔力/凸/白・青数字＋サポLv逆算）→ Q で能力晶花タブへ移動 → D×5 巡回を1回で実行します"
                  >
                    🚀 5 人一括（詳細＋晶花＋育成完全）
                  </button>
                </div>
                <div className="import-capture-meta">
                  <label className="import-debug-toggle">
                    <input
                      type="checkbox"
                      checked={saveDebugLog}
                      onChange={(e) => setSaveDebugLog(e.target.checked)}
                    />
                    <span>デバッグログ保存（WebP + OCR JSON）</span>
                  </label>
                  {lastDebugLogDir && (
                    <span className="import-debug-path" title={lastDebugLogDir}>
                      保存先: <code>{lastDebugLogDir}</code>
                    </span>
                  )}
                </div>
                <div className="import-capture-guide">
                  一括ボタンを押した後、ゲーム画面をクリックして前面にすると 1 秒後に自動巡回を開始します（ウィンドウの強制操作は行いません）。
                </div>
              </div>
            )}
          </div>

          {!importStatus.checked ? null : !importStatus.ok ? (
            <div className="import-alert error">
              ローカル解析エンジンに接続できません: {importStatus.error ?? '不明なエラー'}
            </div>
          ) : !importStatus.screenAiAvailable ? (
            <div className="import-alert error">
              ChromeScreenAI (chrome_screen_ai.dll) が見つかりませんでした。Chrome または Edge のインストール状態を確認してください。
            </div>
          ) : null}

          {statusMessage && (
            <div className={`import-alert ${statusMessage.kind}`} role="status">
              {statusMessage.text}
            </div>
          )}

          {globalWarnings.length > 0 && (
            <div className="import-alert info">
              {globalWarnings.map((w, i) => (
                <div key={i}>⚠ {w}</div>
              ))}
            </div>
          )}

          {capturePreviewUrl && (
            <div className="import-last-preview">
              <img src={capturePreviewUrl} alt="直近のゲーム撮影プレビュー" />
              <span className="hint-text">直近の撮影画像（プレビュー）</span>
            </div>
          )}

          {/* Detected party name option */}
          {detectedPartyName && (
            <label className="import-party-name-opt">
              <input
                type="checkbox"
                checked={applyPartyName}
                onChange={(e) => setApplyPartyName(e.target.checked)}
              />
              <span>
                検出した編成名「<strong>{detectedPartyName}</strong>」を反映先の編成名にも適用する
              </span>
            </label>
          )}

          {/* 5-Slot Preview Grid */}
          <div className="import-preview-header">
            <div className="import-preview-title">
              取込プレビュー（<strong>{loadedCount} / 5</strong> 枠）
              {hasReviewItems && (
                <span className="import-review-badge">⚠ 要確認あり</span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loadedCount === 0}
              onClick={() => {
                setDrafts([null, null, null, null, null]);
                setDetectedPartyName(null);
                setGlobalWarnings([]);
                setCapturePreviewUrl(null);
                setConfirmOverwrite(false);
                setStatusMessage(null);
              }}
            >
              プレビュー全クリア
            </button>
          </div>

          <div className="import-slots-grid">
            {drafts.map((draft, idx) => {
              const pos = (idx + 1) as 1 | 2 | 3 | 4 | 5;
              if (!draft) {
                return (
                  <div key={pos} className="import-slot-card empty">
                    <div className="import-slot-head">
                      <span className="slot-pos">#{pos}</span>
                      <span className="hint-text">未読込</span>
                    </div>
                    <div className="import-slot-empty-body">
                      編成画面または枠 #{pos} の詳細スクショを取り込んでください
                    </div>
                  </div>
                );
              }

              const mainKioku = draft.mainKiokuId
                ? db.charactersById.get(draft.mainKiokuId) ?? null
                : null;
              const portrait = draft.portraitId
                ? db.portraitsById.get(draft.portraitId) ?? null
                : null;
              const support = draft.supportKiokuId
                ? db.charactersById.get(draft.supportKiokuId) ?? null
                : null;
              const crystalInfos = mainKioku
                ? buildCrystalSlotInfos(
                    mainKioku,
                    draft.crystalSlots,
                    crystalPreset,
                    db,
                    draft.parsedCrystals,
                  )
                : [];
              const parsedCrystalCount = (draft.parsedCrystals ?? []).filter(Boolean).length;
              const anyWarn =
                draft.mainNeedsReview ||
                draft.portraitNeedsReview ||
                draft.supportNeedsReview ||
                draft.warnings.length > 0;

              return (
                <div
                  key={pos}
                  className={`import-slot-card filled ${anyWarn ? 'needs-review' : ''}`}
                >
                  <div className="import-slot-head">
                    <span className="slot-pos">#{pos}</span>
                    {draft.sourceFilename && (
                      <span className="import-slot-src" title={draft.sourceFilename}>
                        {draft.sourceFilename}
                      </span>
                    )}
                    <button
                      type="button"
                      className="equip-clear-btn"
                      title="この枠をプレビューから外す"
                      aria-label="この枠をプレビューから外す"
                      onClick={() => {
                        setDrafts((prev) => {
                          const next = [...prev];
                          next[idx] = null;
                          return next;
                        });
                        setConfirmOverwrite(false);
                      }}
                    >
                      ✕
                    </button>
                  </div>

                  {/* Main Kioku */}
                  {mainKioku ? (
                    <div className="import-slot-main">
                      <img
                        src={getImageUrl(mainKioku.image.webpPath, mainKioku.image.localPath)}
                        alt={mainKioku.japaneseName}
                        className="import-slot-art"
                      />
                      <div className="import-slot-main-text">
                        <div className="import-kioku-name">{mainKioku.japaneseName}</div>
                        <div className="import-char-name">
                          {mainKioku.characterJapaneseName ?? mainKioku.character}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="import-slot-missing">メインキオク未認識</div>
                  )}

                  {/* Growth summary (read-only OCR + inverse-solve verification) */}
                  {(draft.mainLevel != null ||
                    draft.mainMagicLevel != null ||
                    draft.supportLevel != null) && (
                    <div className="import-growth-box tabular">
                      {(draft.mainLevel != null || draft.mainMagicLevel != null) && (
                        <div className="import-growth-row">
                          <span className="import-growth-key">育成</span>
                          <span className="import-growth-val">
                            Lv.{draft.mainLevel ?? 160} / A{draft.mainAscension ?? 5} / 魔
                            {draft.mainMagicLevel ?? 140} / 心{draft.mainHeartphialLevel ?? 50}
                          </span>
                          {draft.mainStatsVerified === true && (
                            <span className="badge badge-ok import-growth-badge">✓検算OK</span>
                          )}
                          {draft.mainStatsVerified === false && (
                            <span className="badge badge-warn import-growth-badge">⚠要確認</span>
                          )}
                        </div>
                      )}
                      {support && draft.supportLevel != null && (
                        <div className="import-growth-row">
                          <span className="import-growth-key">サポ</span>
                          <span className="import-growth-val">
                            Lv.{draft.supportLevel}
                            {draft.supportGrowthNote
                              ? ` / ${draft.supportGrowthNote}`
                              : ` / A${draft.supportAscension ?? 5} 魔${
                                  draft.supportMagicLevel ?? 140
                                } 心${draft.supportHeartphialLevel ?? 50}`}
                          </span>
                          {draft.supportGrowthInferred && (
                            <span className="badge badge-ok import-growth-badge">逆算済</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {draft.mainNeedsReview && draft.mainCandidates.length > 1 && (
                    <div className="import-cand-block">
                      <span className="import-review-tag">⚠ メイン候補</span>
                      <div className="import-cand-list">
                        {draft.mainCandidates.map((c) => {
                          const candKioku = db.charactersById.get(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className={`import-cand-chip ${
                                draft.mainKiokuId === c.id ? 'active' : ''
                              }`}
                              onClick={() =>
                                updateDraftField(idx, (prev) => ({
                                  ...prev,
                                  mainKiokuId: c.id,
                                  mainNeedsReview: false,
                                }))
                              }
                            >
                              {candKioku && (
                                <img
                                  className="import-cand-thumb kioku"
                                  src={getImageUrl(candKioku.image.webpPath, candKioku.image.localPath)}
                                  alt={candKioku.japaneseName}
                                />
                              )}
                              <span className="import-cand-text">
                                <span className="import-cand-title">{c.label}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Portrait (above Support, matching in-game screen) */}
                  <div className="import-field-row">
                    <span className="import-field-label">ポトレ</span>
                    <div className="import-field-val">
                      {portrait ? (
                        <div className="import-equip-card">
                          <img
                            className="import-equip-thumb portrait"
                            src={getImageUrl(portrait.image.webpPath, portrait.image.localPath)}
                            alt={portrait.japaneseName ?? portrait.name}
                          />
                          <div className="import-equip-text">
                            <div className="import-equip-title">
                              {portrait.japaneseName ?? portrait.name}
                            </div>
                            <div className="import-equip-eff">
                              {getPortraitAbilityTextJa(portrait)}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <span className="hint-text">なし</span>
                      )}
                    </div>
                  </div>
                  {draft.portraitNeedsReview && draft.portraitCandidates.length > 1 && (
                    <div className="import-cand-block">
                      <span className="import-review-tag">⚠ ポトレ候補</span>
                      <div className="import-cand-list">
                        {draft.portraitCandidates.map((c) => {
                          const candPort = db.portraitsById.get(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className={`import-cand-chip ${
                                draft.portraitId === c.id ? 'active' : ''
                              }`}
                              onClick={() =>
                                updateDraftField(idx, (prev) => ({
                                  ...prev,
                                  portraitId: c.id,
                                  portraitNeedsReview: false,
                                }))
                              }
                            >
                              {candPort && (
                                <img
                                  className="import-cand-thumb portrait"
                                  src={getImageUrl(candPort.image.webpPath, candPort.image.localPath)}
                                  alt={candPort.japaneseName ?? candPort.name}
                                />
                              )}
                              <span className="import-cand-text">
                                <span className="import-cand-title">{c.label}</span>
                                {candPort && (
                                  <span className="import-cand-sub">
                                    {getPortraitAbilityTextJa(candPort)}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Support (below Portrait, matching in-game screen) */}
                  <div className="import-field-row">
                    <span className="import-field-label">サポ</span>
                    <div className="import-field-val">
                      {support ? (
                        <div className="import-equip-card">
                          <img
                            className="import-equip-thumb kioku"
                            src={getImageUrl(support.image.webpPath, support.image.localPath)}
                            alt={support.japaneseName}
                          />
                          <div className="import-equip-text">
                            <div className="import-equip-title">
                              {support.japaneseName}
                              <span className="import-equip-char">
                                （{support.characterJapaneseName ?? support.character}）
                              </span>
                            </div>
                            <div className="import-equip-eff">
                              {formatSupportAbilitySummary(support)}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <span className="hint-text">なし</span>
                      )}
                    </div>
                  </div>
                  {draft.supportNeedsReview && draft.supportCandidates.length > 1 && (
                    <div className="import-cand-block">
                      <span className="import-review-tag">⚠ サポ候補</span>
                      <div className="import-cand-list">
                        {draft.supportCandidates.map((c) => {
                          const candSup = db.charactersById.get(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className={`import-cand-chip ${
                                draft.supportKiokuId === c.id ? 'active' : ''
                              }`}
                              onClick={() =>
                                updateDraftField(idx, (prev) => ({
                                  ...prev,
                                  supportKiokuId: c.id,
                                  supportNeedsReview: false,
                                }))
                              }
                            >
                              {candSup && (
                                <img
                                  className="import-cand-thumb kioku"
                                  src={getImageUrl(candSup.image.webpPath, candSup.image.localPath)}
                                  alt={candSup.japaneseName}
                                />
                              )}
                              <span className="import-cand-text">
                                <span className="import-cand-title">
                                  {candSup
                                    ? `${candSup.japaneseName}（${candSup.characterJapaneseName ?? candSup.character}）`
                                    : c.label}
                                </span>
                                {candSup && (
                                  <span className="import-cand-sub">
                                    {formatSupportAbilitySummary(candSup)}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Crystals preview */}
                  <div className="import-field-row">
                    <div className="import-crystal-header-row">
                      <span className="import-field-label">晶花</span>
                      {parsedCrystalCount === 3 ? (
                        <span className="badge badge-ok import-parsed-badge">実測 3/3</span>
                      ) : parsedCrystalCount > 0 ? (
                        <span className="badge badge-role import-parsed-badge">
                          実測 {parsedCrystalCount}/3
                        </span>
                      ) : null}
                    </div>
                    <div className="import-crystal-pills">
                      {crystalInfos.length === 0 ? (
                        <span className="hint-text">なし（{presetInfo.shortLabel}）</span>
                      ) : (
                        crystalInfos.map((info, ci) => {
                          const ec = info.equipped;
                          const isEx = ec.type === 'unique';
                          const isParsed = info.source === 'parsed';
                          const shared =
                            ec.type === 'shared'
                              ? db.sharedCrystalsById.get(ec.id)
                              : null;
                          const tone = isEx
                            ? 'ex'
                            : shared
                              ? getCrystalTone(shared.familyId)
                              : 'utility';
                          const label = isEx
                            ? `EX ${mainKioku?.skills.uniqueCrystalis?.japaneseName ?? '固有'}`
                            : shared?.japaneseName ?? ec.id;
                          const boostLabels = ec.boosts.map(
                            (bid) => db.boostsById.get(bid)?.japaneseName ?? bid,
                          );
                          return (
                            <div
                              key={`${ec.type}-${ec.id}-${ci}`}
                              className={`import-crystal-pill ${
                                isEx ? 'badge-ex' : `tone-${tone}`
                              } ${isParsed ? 'parsed' : 'preset'}`}
                            >
                              <div className="import-crystal-pill-top">
                                <span>{label}</span>
                                {!isParsed && <span className="import-preset-tag">仮</span>}
                              </div>
                              {isParsed ? (
                                <div className="import-boost-detail">
                                  {boostLabels.length > 0
                                    ? boostLabels.join(' / ')
                                    : 'ブーストなし'}
                                </div>
                              ) : (
                                ec.boosts.length > 0 && (
                                  <span className="import-boost-mini"> (+SPD4)</span>
                                )
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {draft.warnings.length > 0 && (
                    <div className="import-slot-warnings">
                      {draft.warnings.map((w, wi) => (
                        <div key={wi}>⚠ {w}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer & Overwrite Confirmation */}
        <div className="modal-footer import-footer">
          {confirmOverwrite ? (
            <div className="import-confirm-bar">
              <div className="import-confirm-text">
                {targetSide === 'ally' ? '味方' : '相手'}の「
                <strong>{activeTargetParty.name}</strong>」には既に編成が入っています。
                {buildFinalSlots.isFullReplace
                  ? '編成全体を上書きしますか？'
                  : `読み込んだ ${loadedCount} 枠を上書きしますか？（未読込枠は維持されます）`}
                （晶花・EX はスクショ側を優先します）
              </div>
              <div className="import-confirm-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmOverwrite(false)}
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={executeApply}
                >
                  上書きして反映
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="hint-text">
                {loadedCount === 0
                  ? '画像を読み込むと反映できます'
                  : isPartyPresetEmpty(activeTargetParty)
                    ? `${targetSide === 'ally' ? '味方' : '相手'}「${activeTargetParty.name}」は空のため確認なしで即反映します`
                    : `${targetSide === 'ally' ? '味方' : '相手'}「${activeTargetParty.name}」は既存編成あり（反映時に確認します）`}
              </div>
              <div className="import-footer-actions">
                <button type="button" className="btn" onClick={onClose}>
                  キャンセル
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={loadedCount === 0 || isBusy}
                  onClick={handleClickApply}
                >
                  この内容で反映（{loadedCount}/5）
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
