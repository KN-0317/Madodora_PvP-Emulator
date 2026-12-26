import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameDatabase, PartyPreset } from '../core/types';
import { getSpecialAttackLevelTable } from '../core/specialAttackLevels';
import {
  simulateBattle,
  type BattleSide,
  type BattleStepKind,
  type BattleStepSnapshot,
  type BattleUnitSnapshot,
} from '../core/battle';
import { getImageUrl } from '../data/loader';
import { downloadTextFile, saveBattleLogToServer } from '../data/storage';
import { formatBattleEventLine, formatModifierChip } from './battleLogFormatter';
import { buildBattleLogFilename, buildBattleLogMarkdown } from './battleLogExporter';
import { ELEMENT_JP, ROLE_JP, formatNumber } from './labels';

interface BattleSimulatorViewProps {
  db: GameDatabase;
  allyPresets: PartyPreset[];
  enemyPresets: PartyPreset[];
  activeAllyIndex: number;
  activeEnemyIndex: number;
  onSelectAllyPreset: (index: number) => void;
  onSelectEnemyPreset: (index: number) => void;
  onChangeSpecialAttackLevel: (side: BattleSide, slotIdx: number, level: number) => void;
  onBackToEditor: (side: BattleSide) => void;
  onShowToast?: (kind: 'ok' | 'error', message: string) => void;
}

function getStepKindBadge(step: BattleStepSnapshot): { label: string; cls: string } {
  const kind: BattleStepKind = step.kind;
  switch (kind) {
    case 'initial':
      return { label: '開幕前', cls: 'initial' };
    case 'battle_start':
      return { label: '開幕', cls: 'battle_start' };
    case 'follow_up':
      return { label: '追撃', cls: 'follow_up' };
    case 'ultimate':
      return { label: '必殺', cls: 'ultimate' };
    case 'extra_turn':
      return { label: '⚡追加', cls: 'extra_turn' };
    case 'dot':
      return { label: 'DoT', cls: 'dot' };
    case 'stun_skip':
      return { label: '気絶', cls: 'stun_skip' };
    case 'timeout':
      return { label: '終了', cls: 'timeout' };
    case 'action': {
      const actEv = step.events.find((e) => e.type === 'action');
      return actEv?.skillType === 'Battle Skill'
        ? { label: 'スキル', cls: 'skill' }
        : { label: '通常', cls: 'basic' };
    }
  }
}

const END_REASON_JP: Record<'elimination' | 'timeout' | 'turn_limit', string> = {
  elimination: '全滅',
  timeout: '時間切れ（15フェイズ経過・防衛勝利）',
  turn_limit: 'ターン上限到達（防衛勝利）',
};

function DeltaBadge({
  delta,
  positiveIsGood = true,
  prefix = '',
}: {
  delta: number;
  positiveIsGood?: boolean;
  prefix?: string;
}) {
  if (!delta) return null;
  const isPos = delta > 0;
  const good = positiveIsGood ? isPos : !isPos;
  return (
    <span className={`sim-delta ${good ? 'good' : 'bad'}`}>
      {prefix}
      {isPos ? `+${formatNumber(delta)}` : formatNumber(delta)}
    </span>
  );
}

function BattleUnitCard({
  db,
  unit,
  prevUnit,
  isActor,
  wasHit,
  isPendingExtra,
  onChangeSpecialAttackLevel,
}: {
  db: GameDatabase;
  unit: BattleUnitSnapshot;
  prevUnit?: BattleUnitSnapshot;
  isActor: boolean;
  wasHit: boolean;
  isPendingExtra: boolean;
  onChangeSpecialAttackLevel: (level: number) => void;
}) {
  const kioku = db.charactersById.get(unit.kiokuId);
  const imgUrl = kioku ? getImageUrl(kioku.image.webpPath, kioku.image.localPath) : '';
  const ultTable = getSpecialAttackLevelTable(unit.kiokuId);

  const hpPct = unit.maxHp > 0 ? Math.max(0, Math.min(100, (unit.hp / unit.maxHp) * 100)) : 0;
  const mpPct = unit.maxMp > 0 ? Math.max(0, Math.min(100, (unit.mp / unit.maxMp) * 100)) : 0;
  const bgPct =
    unit.maxBreakGauge > 0
      ? Math.max(0, Math.min(100, (unit.breakGauge / unit.maxBreakGauge) * 100))
      : 0;

  const hpDelta = prevUnit ? unit.hp - prevUnit.hp : 0;
  const mpDelta = prevUnit ? unit.mp - prevUnit.mp : 0;
  const bgDelta = prevUnit ? unit.breakGauge - prevUnit.breakGauge : 0;
  const barrierDelta = prevUnit ? unit.barrier - prevUnit.barrier : 0;
  const ultReady = unit.alive && !unit.isBroken && !unit.isBpUnit && unit.mp >= unit.maxMp;

  const classes = [
    'sim-unit-card',
    unit.side,
    !unit.alive ? 'ko' : '',
    isActor ? 'is-actor' : '',
    wasHit ? 'was-hit' : '',
    unit.isBroken ? 'is-broken' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div className="sim-unit-header">
        <div className="sim-unit-avatar-wrap">
          {imgUrl && <img className="sim-unit-avatar" src={imgUrl} alt={unit.japaneseName} />}
          {!unit.alive && <span className="sim-ko-overlay">KO</span>}
        </div>
        <div className="sim-unit-meta">
          <div className="sim-unit-badges">
            <span className={`sim-pos-pill ${unit.side}`}>#{unit.position}</span>
            <span className="sim-mini-tag">{ELEMENT_JP[unit.element]}</span>
            <span className="sim-mini-tag">{ROLE_JP[unit.role]}</span>
          </div>
          <div className="sim-unit-char" title={unit.characterJapaneseName}>
            {unit.characterJapaneseName}
          </div>
          <div className="sim-unit-kioku" title={unit.japaneseName}>
            {unit.japaneseName}
          </div>
        </div>
      </div>

      {(isActor || ultReady || isPendingExtra || wasHit) && (
        <div className="sim-status-flags">
          {isActor && <span className="sim-flag actor">今回行動</span>}
          {isPendingExtra && <span className="sim-flag extra">⚡次:追加行動</span>}
          {ultReady && <span className="sim-flag ult">ULT READY</span>}
          {wasHit && <span className="sim-flag hit">被弾</span>}
        </div>
      )}

      {ultTable && (
        <div className="sim-ult-level-row">
          <span className="sim-ult-level-label">必殺Lv</span>
          <select
            className="sim-ult-level-select tabular"
            value={unit.specialAttackLevel}
            onChange={(e) => onChangeSpecialAttackLevel(Number(e.target.value))}
            aria-label={`${unit.japaneseName} 必殺技レベル`}
          >
            {ultTable.map((entry) => (
              <option key={entry.level} value={entry.level}>
                Lv.{entry.level} [BG{entry.breakGaugeDepletion.join('/')}]
              </option>
            ))}
          </select>
        </div>
      )}

      {/* HP Bar */}
      <div className="sim-meter">
        <div className="sim-meter-head tabular">
          <span className="sim-meter-label">HP</span>
          <span className="sim-meter-value">
            {formatNumber(unit.hp)} / {formatNumber(unit.maxHp)}
            <DeltaBadge delta={hpDelta} positiveIsGood />
          </span>
        </div>
        <div className="sim-bar-track">
          <div
            className={`sim-bar-fill hp ${hpPct <= 25 ? 'low' : hpPct <= 50 ? 'mid' : ''}`}
            style={{ width: `${hpPct}%` }}
          />
        </div>
      </div>

      {/* Barrier (shown when active or changed) */}
      {(unit.barrier > 0 || barrierDelta !== 0) && (
        <div className="sim-barrier-row tabular">
          <span>
            🛡 バリア {formatNumber(unit.barrier)}
            {unit.barrier > 0 && unit.barrierTurns > 0 ? ` (${unit.barrierTurns}T)` : ''}
          </span>
          <DeltaBadge delta={barrierDelta} positiveIsGood />
        </div>
      )}

      {/* MP Bar */}
      <div className="sim-meter">
        <div className="sim-meter-head tabular">
          <span className="sim-meter-label">MP</span>
          {unit.isBpUnit ? (
            <span className="sim-meter-value muted">BP制</span>
          ) : (
            <span className="sim-meter-value">
              {unit.mp} / {unit.maxMp}
              <DeltaBadge delta={mpDelta} positiveIsGood />
            </span>
          )}
        </div>
        {!unit.isBpUnit && (
          <div className="sim-bar-track">
            <div
              className={`sim-bar-fill mp ${ultReady ? 'ready' : ''}`}
              style={{ width: `${mpPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Break Gauge Bar */}
      <div className="sim-meter">
        <div className="sim-meter-head tabular">
          <span className="sim-meter-label">BG</span>
          {unit.isBroken ? (
            <span className="sim-meter-value broken">BREAK! {unit.breakBonusPct}%</span>
          ) : (
            <span className="sim-meter-value">
              {formatNumber(unit.breakGauge)} / {formatNumber(unit.maxBreakGauge)}
              <DeltaBadge delta={bgDelta} positiveIsGood />
            </span>
          )}
        </div>
        <div className="sim-bar-track">
          <div
            className={`sim-bar-fill bg ${unit.isBroken ? 'broken' : ''}`}
            style={{ width: `${unit.isBroken ? 100 : bgPct}%` }}
          />
        </div>
      </div>

      {/* AV & SPD & Special Stacks */}
      <div className="sim-unit-nums tabular">
        <span>
          <strong>AV</strong> {formatNumber(unit.av, 3)}
        </span>
        <span>
          <strong>SPD</strong> {formatNumber(unit.spd, 1)}
        </span>
      </div>
      {(unit.magicMax > 0 || unit.countMax > 0) && (
        <div className="sim-unit-stacks tabular">
          {unit.magicMax > 0 && (
            <span>
              魔力 {unit.magic}/{unit.magicMax}
            </span>
          )}
          {unit.countMax > 0 && (
            <span>
              カウント {unit.countPoint}/{unit.countMax}
            </span>
          )}
        </div>
      )}

      {/* Active Modifiers */}
      {unit.activeModifiers.length > 0 && (
        <div className="sim-mod-list">
          {unit.activeModifiers.slice(0, 8).map((mod, i) => {
            const chip = formatModifierChip(mod);
            return (
              <span key={`${mod.opcode}-${i}`} className={`sim-mod-chip ${chip.tone}`} title={chip.tooltip}>
                {chip.label}
              </span>
            );
          })}
          {unit.activeModifiers.length > 8 && (
            <span className="sim-mod-chip more">+{unit.activeModifiers.length - 8}</span>
          )}
        </div>
      )}
    </div>
  );
}

function SpDots({ side, sp }: { side: BattleSide; sp: number }) {
  return (
    <div className={`sim-sp-box ${side}`}>
      <span className="sim-sp-label">{side === 'ally' ? '味方SP' : '相手SP'}</span>
      <div className="sim-sp-dots" aria-label={`${side === 'ally' ? '味方' : '相手'}SP ${sp}/6`}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={`sim-sp-dot ${i < sp ? 'filled' : ''}`} />
        ))}
      </div>
      <span className="sim-sp-num tabular">{sp}/6</span>
    </div>
  );
}

export function BattleSimulatorView({
  db,
  allyPresets,
  enemyPresets,
  activeAllyIndex,
  activeEnemyIndex,
  onSelectAllyPreset,
  onSelectEnemyPreset,
  onChangeSpecialAttackLevel,
  onBackToEditor,
  onShowToast,
}: BattleSimulatorViewProps) {
  const [seed, setSeed] = useState(1);
  const [stepIndex, setStepIndex] = useState(0);
  const [showResourceLogs, setShowResourceLogs] = useState(true);
  const [savingLog, setSavingLog] = useState(false);
  const [lastSavedLogPath, setLastSavedLogPath] = useState<string | null>(null);
  const activeStepItemRef = useRef<HTMLButtonElement | null>(null);

  const allyParty = allyPresets[activeAllyIndex];
  const enemyParty = enemyPresets[activeEnemyIndex];
  const allyCount = allyParty.slots.filter(Boolean).length;
  const enemyCount = enemyParty.slots.filter(Boolean).length;
  const canSimulate = allyCount > 0 && enemyCount > 0;

  const result = useMemo(() => {
    if (!canSimulate) return null;
    return simulateBattle(db, allyParty, enemyParty, {
      seed,
      isPvp: true,
      recordLog: true,
      recordSteps: true,
    });
  }, [db, allyParty, enemyParty, seed, canSimulate]);

  const steps: BattleStepSnapshot[] = result?.steps ?? [];
  const lastStepIndex = Math.max(0, steps.length - 1);
  const clampedStepIndex = Math.min(stepIndex, lastStepIndex);

  // Reset to opening step when matchup or seed changes
  useEffect(() => {
    setStepIndex(0);
  }, [activeAllyIndex, activeEnemyIndex, seed, allyParty.updatedAt, enemyParty.updatedAt]);

  // Keyboard navigation (← / → / Home / End)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (steps.length === 0) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStepIndex((idx) => Math.min(steps.length - 1, idx + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setStepIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setStepIndex(steps.length - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [steps.length]);

  // Keep active step visible in step list
  useEffect(() => {
    activeStepItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [clampedStepIndex]);

  if (!canSimulate) {
    return (
      <section className="sim-empty-panel">
        <h2>バトル模擬戦（1戦・ステップ再生）</h2>
        <p>
          シミュレーションを開始するには、味方・相手それぞれ 1 体以上のキオクを編成してください。
          （現在: 味方 {allyCount}/5 体・相手 {enemyCount}/5 体）
        </p>
        <div className="sim-empty-actions">
          <button type="button" className="btn btn-primary" onClick={() => onBackToEditor('ally')}>
            味方編成を編集する
          </button>
          <button type="button" className="btn btn-danger" onClick={() => onBackToEditor('enemy')}>
            相手編成を編集する
          </button>
        </div>
      </section>
    );
  }

  const currentStep = steps[clampedStepIndex];
  const prevStep = clampedStepIndex > 0 ? steps[clampedStepIndex - 1] : undefined;

  if (!result || !currentStep) {
    return (
      <section className="sim-empty-panel">
        <p>シミュレーション結果を生成できませんでした。</p>
      </section>
    );
  }

  const unitByUid = new Map(currentStep.units.map((u) => [u.uid, u]));
  const prevUnitByUid = prevStep ? new Map(prevStep.units.map((u) => [u.uid, u])) : new Map();

  const hitUids = new Set<string>();
  for (const ev of currentStep.events) {
    if (
      (ev.type === 'damage' || ev.type === 'additional_damage' || ev.type === 'dot') &&
      ev.targetUid
    ) {
      hitUids.add(ev.targetUid);
    }
  }

  const allyUnits = currentStep.units.filter((u) => u.side === 'ally');
  const enemyUnits = currentStep.units.filter((u) => u.side === 'enemy');
  const pendingExtraSet = new Set(currentStep.pendingExtraTurnUids);

  const firstTimelineUnit =
    currentStep.timelineUids.length > 0 ? unitByUid.get(currentStep.timelineUids[0]) : undefined;
  const firstAv = firstTimelineUnit?.av ?? 0;

  const formattedEvents = currentStep.events
    .map((ev) => formatBattleEventLine(ev, unitByUid))
    .filter((line) => showResourceLogs || !line.isResourceNoise);

  const isFinalStep = clampedStepIndex === lastStepIndex;

  const handleSaveBattleLog = async () => {
    setSavingLog(true);
    try {
      const now = new Date();
      const filename = buildBattleLogFilename(allyParty.name, enemyParty.name, result.seed, now);
      const md = buildBattleLogMarkdown({ db, allyParty, enemyParty, result, savedAt: now });
      const saved = await saveBattleLogToServer(filename, md);
      setLastSavedLogPath(saved.relativePath);
      onShowToast?.('ok', `模擬戦ログを保存しました: ${saved.relativePath}`);
    } catch (err) {
      onShowToast?.(
        'error',
        err instanceof Error ? err.message : '模擬戦ログの保存に失敗しました',
      );
    } finally {
      setSavingLog(false);
    }
  };

  const handleDownloadBattleLog = () => {
    const now = new Date();
    const filename = buildBattleLogFilename(allyParty.name, enemyParty.name, result.seed, now);
    const md = buildBattleLogMarkdown({ db, allyParty, enemyParty, result, savedAt: now });
    downloadTextFile(md, filename);
    onShowToast?.('ok', `${filename} をダウンロードしました`);
  };

  const handleCopySavedPath = async () => {
    if (!lastSavedLogPath) return;
    try {
      await navigator.clipboard.writeText(lastSavedLogPath);
      onShowToast?.('ok', '保存パスをコピーしました');
    } catch {
      onShowToast?.('error', 'クリップボードへのコピーに失敗しました');
    }
  };

  return (
    <div className="sim-shell">
      {/* Top Control Bar */}
      <section className="sim-controls-panel">
        <div className="sim-controls-row">
          <div className="sim-matchup-pickers">
            <label className="sim-picker ally">
              <span>味方</span>
              <select
                value={activeAllyIndex}
                onChange={(e) => onSelectAllyPreset(Number(e.target.value))}
              >
                {allyPresets.map((p, i) => (
                  <option key={i} value={i}>
                    [{i + 1}] {p.name} ({p.slots.filter(Boolean).length}体)
                  </option>
                ))}
              </select>
            </label>
            <span className="sim-vs">VS</span>
            <label className="sim-picker enemy">
              <span>相手</span>
              <select
                value={activeEnemyIndex}
                onChange={(e) => onSelectEnemyPreset(Number(e.target.value))}
              >
                {enemyPresets.map((p, i) => (
                  <option key={i} value={i}>
                    [{i + 1}] {p.name} ({p.slots.filter(Boolean).length}体)
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="sim-seed-group">
            <label className="sim-seed-label">
              <span>Seed</span>
              <input
                type="number"
                className="sim-seed-input tabular"
                value={seed}
                min={1}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setSeed(Number.isFinite(val) && val > 0 ? val : 1);
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSeed(Math.floor(Math.random() * 999999) + 1)}
            >
              🎲 ランダム再戦
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={savingLog}
              title="対戦パーティ・全ステップ手順・再現JSONを .local_logs/battle_logs/ に Markdown 保存"
              onClick={() => void handleSaveBattleLog()}
            >
              {savingLog ? '保存中...' : '💾 ログ保存'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title="模擬戦ログ (.md) をブラウザからダウンロード"
              onClick={handleDownloadBattleLog}
            >
              ⬇ MD DL
            </button>
          </div>

          <div className={`sim-result-pill ${result.winner}`}>
            <strong>
              結果: {result.winner === 'ally' ? '味方勝利' : '相手勝利'}
            </strong>
            <span>
              {END_REASON_JP[result.endReason]}・全{lastStepIndex}手・Phase {result.phase}
            </span>
          </div>
        </div>

        {lastSavedLogPath && (
          <div className="sim-saved-log-bar">
            <span>
              保存済み: <code>{lastSavedLogPath}</code>
            </span>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => void handleCopySavedPath()}
            >
              📋 パスをコピー
            </button>
          </div>
        )}

        {/* Playback Controls */}
        <div className="sim-playback-row">
          <div className="sim-playback-buttons">
            <button
              type="button"
              className="btn btn-sm"
              disabled={clampedStepIndex === 0}
              onClick={() => setStepIndex(0)}
            >
              ⏮ 開幕
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={clampedStepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            >
              ◀ 1手戻す
            </button>
            <span className="sim-step-counter tabular">
              Step <strong>{clampedStepIndex}</strong> / {lastStepIndex}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isFinalStep}
              onClick={() => setStepIndex((i) => Math.min(lastStepIndex, i + 1))}
            >
              1手進む ▶
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={isFinalStep}
              onClick={() => setStepIndex(lastStepIndex)}
            >
              最後まで ⏭
            </button>
          </div>

          <input
            type="range"
            className="sim-step-slider"
            min={0}
            max={lastStepIndex}
            value={clampedStepIndex}
            onChange={(e) => setStepIndex(Number(e.target.value))}
            aria-label="ステップ位置スライダー"
          />

          <span className="hint-text sim-kbd-hint">← / → キー（Home / End）でも操作可</span>
        </div>

        {/* Battle HUD */}
        <div className="sim-hud-row">
          <div className="sim-hud-chip tabular">
            <strong>Phase {currentStep.phase}</strong> / 15
          </div>
          <div className="sim-hud-chip tabular">
            経過AV <strong>{formatNumber(currentStep.totalAV, 3)}</strong>
            {currentStep.deltaAV > 0 && (
              <span className="sim-hud-delta"> (+{formatNumber(currentStep.deltaAV, 3)})</span>
            )}
          </div>
          <SpDots side="ally" sp={currentStep.sp.ally} />
          <SpDots side="enemy" sp={currentStep.sp.enemy} />
          <div className="sim-current-summary">
            {currentStep.actorSide && (
              <span className={`sim-summary-side ${currentStep.actorSide}`}>
                {currentStep.actorSide === 'ally' ? '味方' : '相手'} {currentStep.actorName}
              </span>
            )}
            <span>{currentStep.actionSummary}</span>
          </div>
        </div>

        {isFinalStep && (
          <div className={`sim-victory-banner ${result.winner}`}>
            <strong>
              {result.winner === 'ally' ? '🏆 味方（攻撃側）勝利' : '🛡 相手（防衛側）勝利'}
            </strong>
            <span>
              {END_REASON_JP[result.endReason]} ／ 生存: 味方 {result.allySurvivors}・相手{' '}
              {result.enemySurvivors} ／ 決着 Phase {result.phase}（経過AV{' '}
              {formatNumber(result.totalAV, 3)}）
            </span>
          </div>
        )}
      </section>

      {/* Main 3-Column Layout: Left Vertical Timeline | Center Battlefield | Right Logs & Steps */}
      <div className="sim-main-grid">
        {/* Left: Game-style Vertical Timeline */}
        <aside className="sim-timeline-sidebar" aria-label="現在の行動順">
          <div className="sim-section-title">行動順</div>
          {currentStep.pendingExtraTurnUids.length === 0 &&
          currentStep.timelineUids.length === 0 ? (
            <div className="hint-text">生存なし</div>
          ) : (
            <div className="sim-timeline-col">
              {currentStep.pendingExtraTurnUids.map((uid, idx) => {
                const u = unitByUid.get(uid);
                if (!u) return null;
                const kioku = db.charactersById.get(u.kiokuId);
                return (
                  <div
                    key={`extra-${uid}-${idx}`}
                    className={`sim-tl-card ${u.side} is-extra`}
                    title={`追加行動待機中: ${u.japaneseName}`}
                  >
                    <div className="sim-tl-row">
                      {kioku && (
                        <img
                          className="sim-tl-img"
                          src={getImageUrl(kioku.image.webpPath, kioku.image.localPath)}
                          alt={u.japaneseName}
                        />
                      )}
                      <div className="sim-tl-info">
                        <div className="sim-tl-top">
                          <span className="sim-tl-extra-tag">⚡追加</span>
                          <span className={`sim-tl-side ${u.side}`}>
                            {u.side === 'ally' ? '味' : '敵'}#{u.position}
                          </span>
                        </div>
                        <div className="sim-tl-name">{u.characterJapaneseName}</div>
                        <div className="sim-tl-av tabular">AV 消費なし</div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {currentStep.timelineUids.map((uid, idx) => {
                const u = unitByUid.get(uid);
                if (!u) return null;
                const kioku = db.charactersById.get(u.kiokuId);
                const diff = Math.max(0, u.av - firstAv);
                const intDiff = Math.floor(diff);
                const isNext = idx === 0 && currentStep.pendingExtraTurnUids.length === 0;
                return (
                  <div
                    key={uid}
                    className={`sim-tl-card ${u.side} ${isNext ? 'is-next' : ''}`}
                    title={`${u.side === 'ally' ? '味方' : '相手'}#${u.position} ${u.japaneseName}\n残AV: ${u.av.toFixed(6)}\n先頭との差: +${diff.toFixed(6)}`}
                  >
                    <div className="sim-tl-row">
                      {kioku && (
                        <img
                          className="sim-tl-img"
                          src={getImageUrl(kioku.image.webpPath, kioku.image.localPath)}
                          alt={u.japaneseName}
                        />
                      )}
                      <div className="sim-tl-info">
                        <div className="sim-tl-top">
                          <span className="sim-tl-int-diff tabular">{intDiff}</span>
                          <span className={`sim-tl-side ${u.side}`}>
                            {u.side === 'ally' ? '味' : '敵'}#{u.position}
                          </span>
                        </div>
                        <div className="sim-tl-name">{u.characterJapaneseName}</div>
                        <div className="sim-tl-av tabular">AV {formatNumber(u.av, 3)}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Center: Battlefield */}
        <div className="sim-battlefield">
          {/* Enemy Row */}
          <section className="sim-side-section enemy">
            <div className="sim-side-header">
              <span>相手（防衛側）</span>
              <span className="sim-side-sub">
                {enemyParty.name}（生存 {enemyUnits.filter((u) => u.alive).length}/{enemyUnits.length}）
              </span>
            </div>
            <div className="sim-unit-grid">
              {enemyUnits.map((u) => (
                <BattleUnitCard
                  key={u.uid}
                  db={db}
                  unit={u}
                  prevUnit={prevUnitByUid.get(u.uid)}
                  isActor={currentStep.actorUid === u.uid}
                  wasHit={hitUids.has(u.uid)}
                  isPendingExtra={pendingExtraSet.has(u.uid)}
                  onChangeSpecialAttackLevel={(lv) =>
                    onChangeSpecialAttackLevel('enemy', u.position - 1, lv)
                  }
                />
              ))}
            </div>
          </section>

          {/* Ally Row */}
          <section className="sim-side-section ally">
            <div className="sim-side-header">
              <span>味方（攻撃側）</span>
              <span className="sim-side-sub">
                {allyParty.name}（生存 {allyUnits.filter((u) => u.alive).length}/{allyUnits.length}）
              </span>
            </div>
            <div className="sim-unit-grid">
              {allyUnits.map((u) => (
                <BattleUnitCard
                  key={u.uid}
                  db={db}
                  unit={u}
                  prevUnit={prevUnitByUid.get(u.uid)}
                  isActor={currentStep.actorUid === u.uid}
                  wasHit={hitUids.has(u.uid)}
                  isPendingExtra={pendingExtraSet.has(u.uid)}
                  onChangeSpecialAttackLevel={(lv) =>
                    onChangeSpecialAttackLevel('ally', u.position - 1, lv)
                  }
                />
              ))}
            </div>
          </section>
        </div>

        {/* Right: Event Log & Step List */}
        <aside className="sim-sidebar">
          <section className="sim-log-panel">
            <div className="sim-panel-header">
              <h3>Step {clampedStepIndex} の詳細ログ</h3>
              <label className="sim-toggle-label">
                <input
                  type="checkbox"
                  checked={showResourceLogs}
                  onChange={(e) => setShowResourceLogs(e.target.checked)}
                />
                MP/SPログ表示
              </label>
            </div>
            <div className="sim-log-list">
              {formattedEvents.length === 0 ? (
                <div className="hint-text">表示対象のログがありません</div>
              ) : (
                formattedEvents.map((line, i) => (
                  <div key={i} className={`sim-log-item ${line.tone}`}>
                    <span className="sim-log-icon">{line.icon}</span>
                    <span className="sim-log-text">{line.text}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="sim-steps-panel">
            <div className="sim-panel-header">
              <h3>全 {lastStepIndex} 手（クリックでジャンプ）</h3>
            </div>
            <div className="sim-steps-list">
              {steps.map((s) => {
                const isActive = s.stepIndex === clampedStepIndex;
                const badge = getStepKindBadge(s);
                return (
                  <button
                    key={s.stepIndex}
                    ref={isActive ? activeStepItemRef : null}
                    type="button"
                    className={`sim-step-row ${isActive ? 'active' : ''} ${s.actorSide ?? s.kind}`}
                    onClick={() => setStepIndex(s.stepIndex)}
                  >
                    <span className="sim-step-idx tabular">#{s.stepIndex}</span>
                    <span className={`sim-step-kind-badge ${badge.cls}`}>{badge.label}</span>
                    <span className="sim-step-desc">
                      {s.actorSide && (
                        <strong className={s.actorSide}>
                          [{s.actorSide === 'ally' ? '味' : '敵'}] {s.actorName}:{' '}
                        </strong>
                      )}
                      {s.actionSummary}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
