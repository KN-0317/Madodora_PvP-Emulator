import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCrystalTone } from '../../core/crystalMetadata';
import { getPortraitAbilityTextJa } from '../../core/portraitCategories';
import {
  buildCrystalsFromHints,
  buildPartySlotFromDraft,
  DEFAULT_CRYSTAL_PRESETS,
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
    const tabNote = result.activeTab === 'crystal' ? '（能力晶花タブ）' : '';
    return `枠 #${sl.position}（${mainName}）を読み込みました${tabNote}`;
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
  const [userPickedSide, setUserPickedSide] = useState(false);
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
      let nextSuggested: PartySide | null = null;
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
        nextDrafts = mergeAnalyzeResultIntoDrafts(nextDrafts, res);
        if (!nextSuggested) nextSuggested = res.suggestedSide;
        if (res.partyName) nextPartyName = res.partyName;
        if (res.warnings?.length) warns.push(...res.warnings);
        lastOkSummary = formatSlotSummary(res, db);
      }

      setDrafts(nextDrafts);
      setDetectedPartyName(nextPartyName);
      setGlobalWarnings(warns);
      setConfirmOverwrite(false);

      if (!userPickedSide && nextSuggested && loadedCount === 0) {
        setTargetSide(nextSuggested);
      }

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
    [db, detectedPartyName, drafts, loadedCount, userPickedSide],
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
          body: JSON.stringify({ images }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          results?: ScreenshotAnalyzeResult[];
          error?: string;
        };
        if (!res.ok || !data.ok || !Array.isArray(data.results)) {
          throw new Error(data.error ?? '解析 API でエラーが発生しました');
        }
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
    [applyResultsToDrafts],
  );

  const handleCaptureGame = useCallback(async () => {
    setIsBusy(true);
    setStatusMessage({
      kind: 'info',
      text: 'ゲームウィンドウを撮影して解析中...',
    });
    try {
      const res = await fetch('/api/import/capture-game', { method: 'POST' });
      const data = (await res.json()) as {
        ok: boolean;
        result?: ScreenshotAnalyzeResult;
        previewDataUrl?: string | null;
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
      applyResultsToDrafts([data.result]);
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'ゲームウィンドウの撮影に失敗しました',
      });
    } finally {
      setIsBusy(false);
    }
  }, [applyResultsToDrafts]);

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
      next[idx] = updater(current);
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
                  setUserPickedSide(true);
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
                  setUserPickedSide(true);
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
                <button
                  type="button"
                  className="btn btn-primary import-capture-btn"
                  disabled={isBusy || !importStatus.screenAiAvailable}
                  onClick={() => void handleCaptureGame()}
                >
                  {isBusy ? '解析中...' : '📷 今のゲーム画面を 1 枚取込'}
                </button>
                <div className="import-capture-guide">
                  味方「編成」は 1 回で 5 人一括。相手「パーティ詳細」はゲーム側で{' '}
                  <kbd>D</kbd> キーを押して枠を切り替えながら 1 枚ずつ押してください。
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
              const equippedCrystals = mainKioku
                ? buildCrystalsFromHints(mainKioku, draft.crystalSlots, crystalPreset, db)
                : [];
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
                    <span className="import-field-label">晶花</span>
                    <div className="import-crystal-pills">
                      {equippedCrystals.length === 0 ? (
                        <span className="hint-text">なし（{presetInfo.shortLabel}）</span>
                      ) : (
                        equippedCrystals.map((ec, ci) => {
                          const isEx = ec.type === 'unique';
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
                          return (
                            <span
                              key={`${ec.type}-${ec.id}-${ci}`}
                              className={`import-crystal-pill ${
                                isEx ? 'badge-ex' : `tone-${tone}`
                              }`}
                            >
                              {label}
                              {ec.boosts.length > 0 && (
                                <span className="import-boost-mini"> (+SPD4)</span>
                              )}
                            </span>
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
