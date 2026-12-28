import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameDatabase, PartyPreset, PartySlot, SlotComputedStats } from '../core/types';
import { formatSharedCrystalEffectJa, getCrystalTone } from '../core/crystalMetadata';
import { getPortraitAbilityTextJa } from '../core/portraitCategories';
import {
  getEffectiveSpecialAttackLevel,
  getSpecialAttackLevelTable,
} from '../core/specialAttackLevels';
import { calculateMatchupStats } from '../core/statCalculator';
import { formatSupportAbilitySummary, formatUniqueCrystalSummary } from '../core/supportSummary';
import { getCrystalRarity } from '../core/validation';
import {
  calcAllyHpRatioPct,
  calcPvpMatchScore,
  calcPvpPointsFromBonus,
  clampPvpStreak,
  getPvpStreakShortLabel,
  getTimelineDisplayBaseAV,
  PVP_CHALLENGE_POINTS,
  PVP_MAX_HP_POINTS,
  PVP_MAX_PHASE_POINTS,
  PVP_MAX_STREAK,
  PVP_STREAK_OPTIONS,
  simulateBattle,
  startParallelLossSearch,
  summarizeLossSearchPvpScores,
  type BattleSide,
  type BattleStepKind,
  type BattleStepSnapshot,
  type BattleUnitSnapshot,
  type LossSearchHandle,
  type LossSearchProgressInfo,
  type LossSearchSummary,
} from '../core/battle';
import { getImageUrl } from '../data/loader';
import { downloadTextFile, saveBattleLogToServer } from '../data/storage';
import { formatBattleEventLine, formatModifierChip } from './battleLogFormatter';
import {
  buildBattleLogFilename,
  buildBattleLogMarkdown,
  buildLossSearchLogFilename,
  buildLossSearchLogMarkdown,
} from './battleLogExporter';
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

const LOSS_SEARCH_RUN_PRESETS = [2000, 5000, 10000, 20000] as const;
const PVP_STREAK_STORAGE_KEY = 'madodora_pvp_streak_v1';

function readStoredPvpStreak(): number {
  try {
    const raw = window.localStorage.getItem(PVP_STREAK_STORAGE_KEY);
    if (!raw) return PVP_MAX_STREAK;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? clampPvpStreak(parsed) : PVP_MAX_STREAK;
  } catch {
    return PVP_MAX_STREAK;
  }
}

function formatElapsedSec(elapsedMs: number): string {
  const sec = elapsedMs / 1000;
  return sec < 10 ? `${sec.toFixed(2)}s` : `${sec.toFixed(1)}s`;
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
          {unit.activeModifiers.slice(0, 12).map((mod, i) => {
            const chip = formatModifierChip(mod);
            return (
              <span key={`${mod.opcode}-${i}`} className={`sim-mod-chip ${chip.tone}`} title={chip.tooltip}>
                <span>{chip.label}</span>
                {chip.sourceShort && <span className="sim-mod-src">{chip.sourceShort}</span>}
              </span>
            );
          })}
          {unit.activeModifiers.length > 12 && (
            <span className="sim-mod-chip more">+{unit.activeModifiers.length - 12}</span>
          )}
        </div>
      )}
    </div>
  );
}

function formatCompactBoost(name: string): string {
  return name
    .replace('クリティカルダメージ', 'Critダメ')
    .replace('クリティカル率', 'Crit率')
    .replace('スピード', 'SPD')
    .replace('デバフ耐性', 'デバフ耐')
    .replace('デバフ命中率', 'デバフ命中')
    .replace('状態異常耐性', '異常耐')
    .replace('状態異常命中率', '異常命中')
    .replace('防御力', 'DEF')
    .replace('攻撃力', 'ATK')
    .replace('最大HP', 'HP')
    .replace('HP回復量', '回復量')
    .replace('ブレイク効率', 'BR効率');
}

function LoadoutSlotCard({
  db,
  side,
  position,
  slot,
  computed,
}: {
  db: GameDatabase;
  side: BattleSide;
  position: number;
  slot: PartySlot | null;
  computed: SlotComputedStats | null;
}) {
  if (!slot) {
    return (
      <div className={`sim-loadout-card ${side} empty`}>
        <div className="sim-loadout-main">
          <span className={`sim-pos-pill ${side}`}>#{position}</span>
          <span className="sim-loadout-empty-label">（空枠）</span>
        </div>
      </div>
    );
  }

  const main = db.charactersById.get(slot.kiokuId);
  const mainImg = main ? getImageUrl(main.image.webpPath, main.image.localPath) : '';
  const mainCharName = main?.characterJapaneseName ?? main?.character ?? '';
  const support = slot.support ? db.charactersById.get(slot.support.kiokuId) : null;
  const supImg = support ? getImageUrl(support.image.webpPath, support.image.localPath) : '';
  const portrait = slot.portraitId ? db.portraitsById.get(slot.portraitId) : null;
  const potImg = portrait ? getImageUrl(portrait.image.webpPath, portrait.image.localPath) : '';
  const effectiveUltLv = getEffectiveSpecialAttackLevel(
    slot.specialAttackLevel,
    slot.kiokuId,
    side,
  );
  const hasCustomUltLv = effectiveUltLv < 10;

  const statsTooltip = computed
    ? [
        `[開幕ステータス]`,
        `初期AV: ${computed.initialAV.toFixed(6)}${computed.hastePct > 0 ? ` (行動順+${computed.hastePct}%)` : ''}`,
        `開幕SPD: ${computed.finalSpdAfterDebuff.toFixed(2)}${computed.spd.ratioPct > 0 ? ` (バフ+${computed.spd.ratioPct.toFixed(1).replace(/\.0$/, '')}%)` : ''}${computed.spdDebuffRatioPct > 0 ? ` (デバフ-${computed.spdDebuffRatioPct.toFixed(1).replace(/\.0$/, '')}%)` : ''}`,
        `HP: ${formatNumber(Math.floor(computed.hp.finalValue))} / ATK: ${formatNumber(Math.floor(computed.atk.finalValue))} / DEF: ${formatNumber(Math.floor(computed.def.finalValue))}`,
        computed.isBpUnit
          ? `MP: BP制`
          : `初期MP: ${computed.initialMp}/${computed.maxMp} (効率+${computed.mpRecoveryRatePct.toFixed(1).replace(/\.0$/, '')}%)`,
        `Crit率: ${formatNumber(computed.critRate, 1)}% / Critダメ: ${formatNumber(computed.critDmg, 1)}%`,
        `狙われ率: ${computed.targetingProbabilityPct.toFixed(1)}% (重み ${computed.targetingWeight}) / BG耐久: ${computed.breakGaugePvp}`,
        ...(computed.effectTags.length > 0 ? [`効果: ${computed.effectTags.join(' / ')}`] : []),
      ].join('\n')
    : '';

  return (
    <div className={`sim-loadout-card ${side}`}>
      {/* Row 1: Main Kioku + Inline Opening AV/SPD */}
      <div className="sim-loadout-main">
        {mainImg && (
          <div className="sim-loadout-main-thumb">
            <img src={mainImg} alt={main?.japaneseName ?? ''} />
            <span className={`sim-loadout-pos-pip ${side}`}>#{slot.position}</span>
          </div>
        )}
        <div className="sim-loadout-main-text">
          <div
            className="sim-loadout-kioku"
            title={main ? `${main.japaneseName}（${mainCharName}）` : slot.kiokuId}
          >
            {main?.japaneseName ?? slot.kiokuId}
          </div>
          <div className="sim-loadout-sub-row">
            <span className="sim-loadout-char">{mainCharName}</span>
            {main && (
              <>
                <span className={`badge badge-el-${main.element}`}>
                  {ELEMENT_JP[main.element]}
                </span>
                <span className="badge badge-role">{ROLE_JP[main.role]}</span>
              </>
            )}
            <span className="sim-loadout-asc">A{slot.ascension}</span>
            {hasCustomUltLv && (
              <span className="sim-loadout-ult-lv tabular">Lv.{effectiveUltLv}</span>
            )}
          </div>
        </div>
        {computed && (
          <div className="sim-loadout-av-inline tabular" title={statsTooltip}>
            <span className="sim-loadout-av-pill av">
              <span className="k">AV</span>
              <span className="v">{formatNumber(computed.initialAV, 3)}</span>
              {computed.hastePct > 0 && <span className="tag">-{computed.hastePct}%</span>}
            </span>
            <span className="sim-loadout-av-pill spd">
              <span className="k">SPD</span>
              <span className="v">{formatNumber(computed.finalSpdAfterDebuff, 1)}</span>
              {computed.spdDebuffRatioPct > 0 && (
                <span className="tag debuff">-{computed.spdDebuffRatioPct.toFixed(0)}%</span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* Row 2: 2-Column Portrait & Support */}
      <div className="sim-loadout-equip-pair">
        <div
          className={`sim-loadout-equip-box ${computed?.portraitConditionMet === false ? 'mismatch' : ''}`}
          title={
            portrait
              ? `[ポートレイト] ${portrait.japaneseName ?? portrait.name}\n${getPortraitAbilityTextJa(portrait)}`
              : 'ポートレイト未装備'
          }
        >
          {portrait ? (
            <>
              {potImg && (
                <img
                  className="sim-loadout-avatar equip portrait"
                  src={potImg}
                  alt={portrait.japaneseName ?? portrait.name}
                />
              )}
              <div className="sim-loadout-eq-text">
                <div className="sim-loadout-eq-name">
                  <span className="sim-loadout-eq-tag">ポトレ</span>
                  {portrait.japaneseName ?? portrait.name}
                </div>
                <div className="sim-loadout-eq-desc portrait">
                  {computed?.portraitConditionMet === false ? (
                    <span className="warn">⚠ 条件不一致</span>
                  ) : (
                    getPortraitAbilityTextJa(portrait)
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="sim-loadout-none">ポトレ: なし</div>
          )}
        </div>

        <div
          className={`sim-loadout-equip-box ${computed?.supportConditionMet === false ? 'mismatch' : ''}`}
          title={
            support
              ? `[サポート] ${support.japaneseName}（${support.characterJapaneseName ?? support.character}）\n${formatSupportAbilitySummary(support)}`
              : 'サポート未装備'
          }
        >
          {support ? (
            <>
              {supImg && (
                <img
                  className="sim-loadout-avatar equip"
                  src={supImg}
                  alt={support.japaneseName}
                />
              )}
              <div className="sim-loadout-eq-text">
                <div className="sim-loadout-eq-name">
                  <span className="sim-loadout-eq-tag sup">サポ</span>
                  {support.japaneseName}
                </div>
                <div className="sim-loadout-eq-desc support">
                  {computed?.supportConditionMet === false ? (
                    <span className="warn">⚠ 条件不一致</span>
                  ) : (
                    formatSupportAbilitySummary(support)
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="sim-loadout-none">サポ: なし</div>
          )}
        </div>
      </div>

      {/* Rows 3–5: Single-line Crystals */}
      <div className="sim-loadout-crystals">
        {slot.crystals.length === 0 ? (
          <div className="sim-loadout-none">晶花: なし</div>
        ) : (
          slot.crystals.slice(0, 3).map((c, idx) => {
            const rarity = getCrystalRarity(c, db);
            const shared = c.type === 'shared' ? db.sharedCrystalsById.get(c.id) : null;
            const tone = c.type === 'unique' ? 'ex' : getCrystalTone(shared?.familyId ?? '');
            const fullName =
              c.type === 'unique'
                ? main?.skills.uniqueCrystalis?.japaneseName ?? '固有EX'
                : shared?.japaneseName ?? c.id;
            const desc =
              c.type === 'unique'
                ? main?.skills.uniqueCrystalis?.description
                : shared?.description;
            const effectJa =
              c.type === 'unique'
                ? main
                  ? formatUniqueCrystalSummary(main)
                  : ''
                : shared
                  ? formatSharedCrystalEffectJa(shared)
                  : '';
            return (
              <div
                key={`${c.id}-${idx}`}
                className={`sim-loadout-crystal-item tone-${tone}`}
                title={
                  effectJa
                    ? `${fullName}\n${effectJa}${desc ? `\n\n${desc}` : ''}`
                    : desc
                      ? `${fullName}\n${desc}`
                      : fullName
                }
              >
                <div className="sim-loadout-cry-top">
                  <div className="sim-loadout-cry-head">
                    <span className={`badge badge-${rarity}`}>{rarity}</span>
                    <span className="sim-loadout-cry-name">{fullName}</span>
                  </div>
                  {c.boosts.length > 0 && (
                    <div className="sim-loadout-boost-chips">
                      {c.boosts.map((bid, bIdx) => {
                        const boost = db.boostsById.get(bid);
                        const fullBoost = boost?.japaneseName ?? bid;
                        return (
                          <span
                            key={`${bid}-${bIdx}`}
                            className={`sim-loadout-boost-chip ${boost?.stat === 'spd' ? 'spd' : ''}`}
                            title={fullBoost}
                          >
                            {formatCompactBoost(fullBoost)}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
                {effectJa && <div className="sim-loadout-cry-effect">{effectJa}</div>}
              </div>
            );
          })
        )}
      </div>

      {/* Opening Effect Tags */}
      {computed && computed.effectTags.length > 0 && (
        <div className="sim-loadout-tags">
          {computed.effectTags.slice(0, 6).map((tag, idx) => (
            <span key={`${tag}-${idx}`} className="sim-loadout-effect-tag">
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function PartyLoadoutSection({
  db,
  allyParty,
  enemyParty,
  allyComputed,
  enemyComputed,
  showLoadout,
  onToggle,
  onEditSide,
}: {
  db: GameDatabase;
  allyParty: PartyPreset;
  enemyParty: PartyPreset;
  allyComputed: Array<SlotComputedStats | null>;
  enemyComputed: Array<SlotComputedStats | null>;
  showLoadout: boolean;
  onToggle: () => void;
  onEditSide: (side: BattleSide) => void;
}) {
  return (
    <section className="sim-loadout-panel">
      <div className="sim-loadout-header">
        <div className="sim-loadout-title">
          <strong>編成確認</strong>
          <span className="hint-text">（ポトレ・サポ・晶花 / AV・SPDホバーで開幕ステ詳細）</span>
        </div>
        <div className="sim-loadout-actions">
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => onEditSide('ally')}
          >
            味方編成を編集
          </button>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => onEditSide('enemy')}
          >
            相手編成を編集
          </button>
          <button type="button" className="btn btn-xs" onClick={onToggle}>
            {showLoadout ? '折りたたむ ▲' : '展開 ▼'}
          </button>
        </div>
      </div>

      {showLoadout && (
        <div className="sim-loadout-body">
          <div className="sim-loadout-side enemy">
            <div className="sim-loadout-side-label">
              <span>相手（防衛側）</span>
              <span className="sim-side-sub">{enemyParty.name}</span>
            </div>
            <div className="sim-loadout-grid">
              {[0, 1, 2, 3, 4].map((idx) => (
                <LoadoutSlotCard
                  key={`enemy-loadout-${idx}`}
                  db={db}
                  side="enemy"
                  position={idx + 1}
                  slot={enemyParty.slots[idx] ?? null}
                  computed={enemyComputed[idx] ?? null}
                />
              ))}
            </div>
          </div>

          <div className="sim-loadout-side ally">
            <div className="sim-loadout-side-label">
              <span>味方（攻撃側）</span>
              <span className="sim-side-sub">{allyParty.name}</span>
            </div>
            <div className="sim-loadout-grid">
              {[0, 1, 2, 3, 4].map((idx) => (
                <LoadoutSlotCard
                  key={`ally-loadout-${idx}`}
                  db={db}
                  side="ally"
                  position={idx + 1}
                  slot={allyParty.slots[idx] ?? null}
                  computed={allyComputed[idx] ?? null}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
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
  const [showLoadout, setShowLoadout] = useState(true);
  const [savingLog, setSavingLog] = useState(false);
  const [lastSavedLogPath, setLastSavedLogPath] = useState<string | null>(null);
  const [lossSearchMaxRuns, setLossSearchMaxRuns] = useState<number>(20000);
  const [pvpStreak, setPvpStreak] = useState<number>(readStoredPvpStreak);
  const [lossSearchProgress, setLossSearchProgress] = useState<LossSearchProgressInfo | null>(null);
  const [lossSearchSummary, setLossSearchSummary] = useState<LossSearchSummary | null>(null);
  const lossSearchHandleRef = useRef<LossSearchHandle | null>(null);
  const activeStepItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(PVP_STREAK_STORAGE_KEY, String(pvpStreak));
    } catch {
      // Ignore storage errors (private mode / unavailable)
    }
  }, [pvpStreak]);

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

  const matchupStats = useMemo(
    () => (canSimulate ? calculateMatchupStats(allyParty, enemyParty, db) : null),
    [allyParty, enemyParty, db, canSimulate],
  );

  const steps: BattleStepSnapshot[] = result?.steps ?? [];
  const lastStepIndex = Math.max(0, steps.length - 1);
  const clampedStepIndex = Math.min(stepIndex, lastStepIndex);

  const allyFinalHpPct = useMemo(
    () => (result ? calcAllyHpRatioPct(result.units) : 0),
    [result],
  );
  const matchScore = useMemo(
    () =>
      result
        ? calcPvpMatchScore({
            winner: result.winner,
            phase: result.phase,
            allyHpRatioPct: allyFinalHpPct,
            streak: pvpStreak,
          })
        : null,
    [result, allyFinalHpPct, pvpStreak],
  );
  const lossSearchScoreSummary = useMemo(
    () =>
      lossSearchSummary
        ? summarizeLossSearchPvpScores(
            lossSearchSummary.winBaseBonusCounts,
            lossSearchSummary.winCount,
            pvpStreak,
          )
        : null,
    [lossSearchSummary, pvpStreak],
  );

  // Reset to opening step when matchup or seed changes
  useEffect(() => {
    setStepIndex(0);
  }, [activeAllyIndex, activeEnemyIndex, seed, allyParty.updatedAt, enemyParty.updatedAt]);

  // Cancel any active loss-seed search when matchup changes or view unmounts
  useEffect(() => {
    lossSearchHandleRef.current?.cancel();
    lossSearchHandleRef.current = null;
    setLossSearchProgress(null);
    setLossSearchSummary(null);
    return () => {
      lossSearchHandleRef.current?.cancel();
      lossSearchHandleRef.current = null;
    };
  }, [activeAllyIndex, activeEnemyIndex, allyParty.updatedAt, enemyParty.updatedAt]);

  const autoSaveLossSearchSummary = async (summary: LossSearchSummary) => {
    try {
      const now = new Date();
      const filename = buildLossSearchLogFilename(
        allyParty.name,
        enemyParty.name,
        summary.tried,
        summary.status,
        now,
      );
      const md = buildLossSearchLogMarkdown({
        db,
        allyParty,
        enemyParty,
        summary,
        streak: pvpStreak,
        savedAt: now,
      });
      const saved = await saveBattleLogToServer(filename, md);
      setLastSavedLogPath(saved.relativePath);
    } catch {
      // Ignore server auto-save errors so search completion UX is not disrupted
    }
  };

  const handleDownloadLossSearchLog = () => {
    if (!lossSearchSummary) return;
    const now = new Date();
    const filename = buildLossSearchLogFilename(
      allyParty.name,
      enemyParty.name,
      lossSearchSummary.tried,
      lossSearchSummary.status,
      now,
    );
    const md = buildLossSearchLogMarkdown({
      db,
      allyParty,
      enemyParty,
      summary: lossSearchSummary,
      streak: pvpStreak,
      savedAt: now,
    });
    downloadTextFile(md, filename);
    onShowToast?.('ok', `${filename} をダウンロードしました`);
  };

  const handleStartLossSearch = () => {
    if (!canSimulate) return;
    lossSearchHandleRef.current?.cancel();
    lossSearchHandleRef.current = null;
    const baseSeed = Math.floor(Math.random() * 899999) + 100000;
    const initialSeed = seed;
    const maxRuns = lossSearchMaxRuns;

    setLossSearchSummary(null);

    const handle = startParallelLossSearch({
      db,
      allyParty,
      enemyParty,
      baseSeed,
      initialSeed,
      maxRuns,
      onProgress: (info) => {
        setLossSearchProgress(info);
      },
      onComplete: (summary) => {
        lossSearchHandleRef.current = null;
        setLossSearchProgress(null);
        setLossSearchSummary(summary);
        if (summary.status === 'found_loss' && summary.lossRun) {
          setSeed(summary.lossRun.seed);
          onShowToast?.(
            'ok',
            `敗北Seedを発見しました（${summary.tried}戦目 / Seed: ${summary.lossRun.seed} / ${END_REASON_JP[summary.lossRun.endReason]}・Phase ${summary.lossRun.phase}・残HP ${summary.lossRun.allyHpRatioPct.toFixed(1)}%）`,
          );
        } else if (summary.status === 'all_wins') {
          onShowToast?.(
            'ok',
            `${maxRuns.toLocaleString('ja-JP')}戦連続で味方勝利（敗北Seedなし）`,
          );
        }
        void autoSaveLossSearchSummary(summary);
      },
      onError: (message) => {
        onShowToast?.('error', `並列探索エラー: ${message}`);
      },
    });
    lossSearchHandleRef.current = handle;
  };

  const handleCancelLossSearch = () => {
    const partial = lossSearchHandleRef.current?.cancel() ?? null;
    const tried = partial?.tried ?? lossSearchProgress?.tried ?? 0;
    lossSearchHandleRef.current = null;
    setLossSearchProgress(null);
    if (partial && tried > 0) {
      setLossSearchSummary(partial);
      void autoSaveLossSearchSummary(partial);
    }
    onShowToast?.('ok', `敗北Seed探索を中止しました（${tried}戦まで全勝）`);
  };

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
  const displayBaseAv = getTimelineDisplayBaseAV(currentStep.kind, firstAv);

  const formattedEvents = currentStep.events
    .map((ev) => formatBattleEventLine(ev, unitByUid))
    .filter((line) => showResourceLogs || !line.isResourceNoise);

  const isFinalStep = clampedStepIndex === lastStepIndex;
  const streakShortLabel = getPvpStreakShortLabel(pvpStreak);
  const scoreTooltip = matchScore
    ? matchScore.winner === 'ally'
      ? `計算式: (素点 + Phase点 ${matchScore.phasePoints}/${PVP_MAX_PHASE_POINTS} + 残HP点 ${matchScore.hpPoints}/${PVP_MAX_HP_POINTS}) × ${matchScore.multiplier.toFixed(2)}（切り捨て）\n※PvP Guide Season 6 docu v3.1.0 基準（残HP点は暫定近似・Phase 8以降は-3/Phase）`
      : `敗北時は一律 -30pt（連勝リセット）\n${streakShortLabel} からの満点比単戦差: 45:${matchScore.entries[45].defeatSingleSwing} / 90:${matchScore.entries[90].defeatSingleSwing} / 135:${matchScore.entries[135].defeatSingleSwing}pt\n連勝再蓄積ロス込み実質差: 45:${matchScore.entries[45].defeatEffectiveLoss} / 90:${matchScore.entries[90].defeatEffectiveLoss} / 135:${matchScore.entries[135].defeatEffectiveLoss}pt`
    : '';
  const bannerScoreText = matchScore
    ? matchScore.winner === 'ally'
      ? `獲得Pt(${streakShortLabel}): ` +
        PVP_CHALLENGE_POINTS.map((cp) => {
          const e = matchScore.entries[cp];
          return `${cp}→${e.points}${e.diffFromMax < 0 ? `(${e.diffFromMax})` : ''}`;
        }).join(' / ')
      : `獲得Pt: -30pt（連勝リセット）`
    : '';

  const handleSaveBattleLog = async () => {
    setSavingLog(true);
    try {
      const now = new Date();
      const filename = buildBattleLogFilename(allyParty.name, enemyParty.name, result.seed, now);
      const md = buildBattleLogMarkdown({
        db,
        allyParty,
        enemyParty,
        result,
        streak: pvpStreak,
        savedAt: now,
      });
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
    const md = buildBattleLogMarkdown({
      db,
      allyParty,
      enemyParty,
      result,
      streak: pvpStreak,
      savedAt: now,
    });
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
                disabled={lossSearchProgress !== null}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setSeed(Number.isFinite(val) && val > 0 ? val : 1);
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-sm"
              disabled={lossSearchProgress !== null}
              onClick={() => setSeed(Math.floor(Math.random() * 999999) + 1)}
            >
              🎲 ランダム再戦
            </button>
            <div className="sim-loss-search-ctrl">
              {lossSearchProgress === null ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  title={`味方が敗北するSeedが見つかるまで最大${formatNumber(lossSearchMaxRuns)}回ランダム再戦し、見つかったSeedを自動表示します`}
                  onClick={handleStartLossSearch}
                >
                  🔍 負けるまで再戦
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-danger tabular"
                  title="クリックして探索を中止"
                  onClick={handleCancelLossSearch}
                >
                  ⏹ 探索中止 ({formatNumber(lossSearchProgress.tried)}/{formatNumber(lossSearchProgress.max)}{lossSearchProgress.workers > 1 ? `・${lossSearchProgress.workers}並列` : ''})
                </button>
              )}
              <select
                className="sim-loss-runs-select tabular"
                aria-label="負けるまで再戦の最大回数"
                title="探索する最大試合数"
                value={lossSearchMaxRuns}
                disabled={lossSearchProgress !== null}
                onChange={(e) => setLossSearchMaxRuns(Number(e.target.value))}
              >
                {LOSS_SEARCH_RUN_PRESETS.map((n) => (
                  <option key={n} value={n}>
                    最大{formatNumber(n)}回
                  </option>
                ))}
              </select>
            </div>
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
            <span className="tabular">
              {END_REASON_JP[result.endReason]}・全{lastStepIndex}手・Phase {result.phase}・残HP {allyFinalHpPct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* PvP Point Score Strip */}
        {matchScore && (
          <div className={`sim-score-strip ${matchScore.winner} tabular`}>
            <label className="sim-streak-picker" title="連勝ボーナス倍率を選択（設定はブラウザに保存されます）">
              <span>連勝</span>
              <select
                className="sim-streak-select tabular"
                aria-label="連勝ボーナス選択"
                value={pvpStreak}
                onChange={(e) => setPvpStreak(clampPvpStreak(Number(e.target.value)))}
              >
                {PVP_STREAK_OPTIONS.map((opt) => (
                  <option key={opt.streak} value={opt.streak}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {matchScore.winner === 'ally' ? (
              <>
                <div className="sim-score-chips" title={scoreTooltip}>
                  {PVP_CHALLENGE_POINTS.map((cp) => {
                    const entry = matchScore.entries[cp];
                    const cls = entry.diffFromMax === 0 ? 'perfect' : 'dropped';
                    return (
                      <span key={cp} className={`sim-score-chip ${cls}`}>
                        <span className="sim-score-base">{cp}:</span>{' '}
                        <strong>{entry.points}</strong>
                        {entry.diffFromMax < 0 && (
                          <span className="sim-score-diff">({entry.diffFromMax})</span>
                        )}
                      </span>
                    );
                  })}
                  {matchScore.isPerfect && (
                    <span className="sim-score-perfect-tag">理論値</span>
                  )}
                </div>
                <span className="sim-score-breakdown" title={scoreTooltip}>
                  Phase {matchScore.phasePoints}/{PVP_MAX_PHASE_POINTS}・残HP{' '}
                  {matchScore.hpPoints}/{PVP_MAX_HP_POINTS}
                </span>
              </>
            ) : (
              <>
                <div className="sim-score-chips" title={scoreTooltip}>
                  <span className="sim-score-chip loss">
                    敗北: <strong>-30pt</strong>（連勝リセット）
                  </span>
                </div>
                <span className="sim-score-breakdown loss" title={scoreTooltip}>
                  満点比単戦差 45:{matchScore.entries[45].defeatSingleSwing} / 90:
                  {matchScore.entries[90].defeatSingleSwing} / 135:
                  {matchScore.entries[135].defeatSingleSwing}pt（再蓄積ロス込み 45:
                  {matchScore.entries[45].defeatEffectiveLoss} / 90:
                  {matchScore.entries[90].defeatEffectiveLoss} / 135:
                  {matchScore.entries[135].defeatEffectiveLoss}pt）
                </span>
              </>
            )}
          </div>
        )}

        {lossSearchSummary && (
          <div className={`sim-loss-summary-bar ${lossSearchSummary.status} tabular`}>
            <span className="sim-loss-status">
              {lossSearchSummary.status === 'found_loss' &&
                `⚠ 敗北発見（${formatNumber(lossSearchSummary.tried)}戦目・${formatElapsedSec(lossSearchSummary.elapsedMs)}・平均${lossSearchSummary.avgTurns.toFixed(1)}T・平均${lossSearchSummary.avgPhase.toFixed(2)}P/最大${lossSearchSummary.maxPhase}P${lossSearchSummary.avgWinHpPct !== null ? `・勝利平均残HP ${lossSearchSummary.avgWinHpPct.toFixed(1)}%` : ''}）`}
              {lossSearchSummary.status === 'all_wins' &&
                `✅ ${formatNumber(lossSearchSummary.tried)}戦全勝（${formatElapsedSec(lossSearchSummary.elapsedMs)}・平均${lossSearchSummary.avgTurns.toFixed(1)}T・平均${lossSearchSummary.avgPhase.toFixed(2)}P/最大${lossSearchSummary.maxPhase}P${lossSearchSummary.avgWinHpPct !== null ? `・平均残HP ${lossSearchSummary.avgWinHpPct.toFixed(1)}%` : ''}）`}
              {lossSearchSummary.status === 'cancelled' &&
                `⏹ 中止（${formatNumber(lossSearchSummary.tried)}戦まで全勝・${formatElapsedSec(lossSearchSummary.elapsedMs)}・平均${lossSearchSummary.avgTurns.toFixed(1)}T・平均${lossSearchSummary.avgPhase.toFixed(2)}P/最大${lossSearchSummary.maxPhase}P${lossSearchSummary.avgWinHpPct !== null ? `・平均残HP ${lossSearchSummary.avgWinHpPct.toFixed(1)}%` : ''}）`}
            </span>
            <div className="sim-loss-jumps">
              {lossSearchSummary.lossRun && (() => {
                const defeatRef = calcPvpMatchScore({
                  winner: 'enemy',
                  phase: lossSearchSummary.lossRun.phase,
                  allyHpRatioPct: 0,
                  streak: pvpStreak,
                });
                return (
                  <button
                    type="button"
                    className={`sim-loss-jump-btn loss ${seed === lossSearchSummary.lossRun.seed ? 'active' : ''}`}
                    title={`敗北Seed (-30pt・連勝リセット)\n経過AV: ${lossSearchSummary.lossRun.totalAV.toFixed(3)} / 残HP: ${lossSearchSummary.lossRun.allyHpRatioPct.toFixed(2)}%\n満点比単戦差: 45:${defeatRef.entries[45].defeatSingleSwing} / 90:${defeatRef.entries[90].defeatSingleSwing} / 135:${defeatRef.entries[135].defeatSingleSwing}pt\n連勝再蓄積ロス込み: 45:${defeatRef.entries[45].defeatEffectiveLoss} / 90:${defeatRef.entries[90].defeatEffectiveLoss} / 135:${defeatRef.entries[135].defeatEffectiveLoss}pt`}
                    onClick={() => setSeed(lossSearchSummary.lossRun!.seed)}
                  >
                    敗北 Seed:{lossSearchSummary.lossRun.seed} ({lossSearchSummary.lossRun.turnsExecuted}T / P{lossSearchSummary.lossRun.phase} / 残HP {lossSearchSummary.lossRun.allyHpRatioPct.toFixed(1)}% / -30pt)
                  </button>
                );
              })()}
              {lossSearchSummary.longestRun && (
                <button
                  type="button"
                  className={`sim-loss-jump-btn ${seed === lossSearchSummary.longestRun.seed ? 'active' : ''}`}
                  title={`最も手順（ターン数）が多かった乱数\n経過AV: ${lossSearchSummary.longestRun.totalAV.toFixed(3)} / 味方生存: ${lossSearchSummary.longestRun.allySurvivors}体 / 残HP: ${lossSearchSummary.longestRun.allyHpRatioPct.toFixed(2)}%`}
                  onClick={() => setSeed(lossSearchSummary.longestRun!.seed)}
                >
                  最長 Seed:{lossSearchSummary.longestRun.seed} ({lossSearchSummary.longestRun.turnsExecuted}T / P{lossSearchSummary.longestRun.phase} / 残HP {lossSearchSummary.longestRun.allyHpRatioPct.toFixed(1)}%)
                </button>
              )}
              {lossSearchSummary.maxPhaseRun &&
                lossSearchSummary.maxPhaseRun.seed !== lossSearchSummary.longestRun?.seed && (
                  <button
                    type="button"
                    className={`sim-loss-jump-btn ${seed === lossSearchSummary.maxPhaseRun.seed ? 'active' : ''}`}
                    title={`最もフェイズ数がかかった乱数\n経過AV: ${lossSearchSummary.maxPhaseRun.totalAV.toFixed(3)} / 味方生存: ${lossSearchSummary.maxPhaseRun.allySurvivors}体 / 残HP: ${lossSearchSummary.maxPhaseRun.allyHpRatioPct.toFixed(2)}%`}
                    onClick={() => setSeed(lossSearchSummary.maxPhaseRun!.seed)}
                  >
                    最大P Seed:{lossSearchSummary.maxPhaseRun.seed} (P{lossSearchSummary.maxPhaseRun.phase} / {lossSearchSummary.maxPhaseRun.turnsExecuted}T / 残HP {lossSearchSummary.maxPhaseRun.allyHpRatioPct.toFixed(1)}%)
                  </button>
                )}
              {lossSearchSummary.lowestHpWinRun && (
                <button
                  type="button"
                  className={`sim-loss-jump-btn ${seed === lossSearchSummary.lowestHpWinRun.seed ? 'active' : ''}`}
                  title={`勝利時の味方残HP率が最も低かった乱数\n経過AV: ${lossSearchSummary.lowestHpWinRun.totalAV.toFixed(3)} / 味方生存: ${lossSearchSummary.lowestHpWinRun.allySurvivors}体 / 残HP: ${lossSearchSummary.lowestHpWinRun.allyHpRatioPct.toFixed(2)}%`}
                  onClick={() => setSeed(lossSearchSummary.lowestHpWinRun!.seed)}
                >
                  最低残HP Seed:{lossSearchSummary.lowestHpWinRun.seed} (残HP {lossSearchSummary.lowestHpWinRun.allyHpRatioPct.toFixed(1)}% / 残{lossSearchSummary.lowestHpWinRun.allySurvivors}体 / P{lossSearchSummary.lowestHpWinRun.phase} / 135→{calcPvpPointsFromBonus(135, lossSearchSummary.lowestHpWinRun.bonusPoints, pvpStreak)}pt)
                </button>
              )}
              {lossSearchSummary.lowestScoreWinRun &&
                lossSearchSummary.lowestScoreWinRun.seed !== lossSearchSummary.lowestHpWinRun?.seed && (
                  <button
                    type="button"
                    className={`sim-loss-jump-btn ${seed === lossSearchSummary.lowestScoreWinRun.seed ? 'active' : ''}`}
                    title={`勝利時の獲得ポイントが最も低かった乱数\n経過AV: ${lossSearchSummary.lowestScoreWinRun.totalAV.toFixed(3)} / 味方生存: ${lossSearchSummary.lowestScoreWinRun.allySurvivors}体 / 残HP: ${lossSearchSummary.lowestScoreWinRun.allyHpRatioPct.toFixed(2)}%`}
                    onClick={() => setSeed(lossSearchSummary.lowestScoreWinRun!.seed)}
                  >
                    最低Pt Seed:{lossSearchSummary.lowestScoreWinRun.seed} (135→{calcPvpPointsFromBonus(135, lossSearchSummary.lowestScoreWinRun.bonusPoints, pvpStreak)}pt / P{lossSearchSummary.lowestScoreWinRun.phase} / 残HP {lossSearchSummary.lowestScoreWinRun.allyHpRatioPct.toFixed(1)}%)
                  </button>
                )}
            </div>
            <button
              type="button"
              className="btn btn-xs"
              title="探索サマリーログ (.md) をダウンロード"
              onClick={handleDownloadLossSearchLog}
            >
              ⬇ MD
            </button>
            <button
              type="button"
              className="btn btn-xs sim-loss-close"
              title="探索ログを閉じる"
              onClick={() => setLossSearchSummary(null)}
            >
              ✕
            </button>
            {lossSearchScoreSummary && (
              <div className="sim-loss-score-row">
                <span>
                  理論値: <strong>{formatNumber(lossSearchScoreSummary.perfectWinCount)}</strong>/
                  {formatNumber(lossSearchScoreSummary.winCount)} (
                  {lossSearchScoreSummary.perfectRatePct.toFixed(1)}%)
                </span>
                <span
                  className={`sim-loss-drop-badge ${lossSearchScoreSummary.droppedPerfectWinCount === 0 ? 'zero' : 'nonzero'}`}
                >
                  理論値落ち: {formatNumber(lossSearchScoreSummary.droppedPerfectWinCount)}回
                </span>
                <span>
                  勝利平均Pt({streakShortLabel}): 45→
                  <strong>{lossSearchScoreSummary.entries[45].avgPoints.toFixed(2)}</strong> / 90→
                  <strong>{lossSearchScoreSummary.entries[90].avgPoints.toFixed(2)}</strong> / 135→
                  <strong>{lossSearchScoreSummary.entries[135].avgPoints.toFixed(2)}</strong>
                </span>
              </div>
            )}
          </div>
        )}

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
            <span className="tabular">
              {END_REASON_JP[result.endReason]} ／ 生存: 味方 {result.allySurvivors}・相手{' '}
              {result.enemySurvivors} ／ 味方残HP {allyFinalHpPct.toFixed(1)}% ／ 決着 Phase {result.phase}（経過AV{' '}
              {formatNumber(result.totalAV, 3)}）
              {bannerScoreText && ` ／ ${bannerScoreText}`}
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
                const displayAv = Math.max(0, u.av - displayBaseAv);
                const intDiff = Math.floor(displayAv);
                const diffFromNext = Math.max(0, u.av - firstAv);
                const isNext = idx === 0 && currentStep.pendingExtraTurnUids.length === 0;
                const tlTitle =
                  displayBaseAv > 0
                    ? `${u.side === 'ally' ? '味方' : '相手'}#${u.position} ${u.japaneseName}\n残AV: ${u.av.toFixed(6)}\n先頭との差: +${displayAv.toFixed(6)}（ゲーム内表示: ${intDiff}）`
                    : `${u.side === 'ally' ? '味方' : '相手'}#${u.position} ${u.japaneseName}\n残AV: ${u.av.toFixed(6)}（ゲーム内表示: ${intDiff}）\n次行動者との差: +${diffFromNext.toFixed(6)}`;
                return (
                  <div
                    key={uid}
                    className={`sim-tl-card ${u.side} ${isNext ? 'is-next' : ''}`}
                    title={tlTitle}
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

          {/* Compact Dual-Party Loadout Summary */}
          <PartyLoadoutSection
            db={db}
            allyParty={allyParty}
            enemyParty={enemyParty}
            allyComputed={matchupStats?.ally ?? []}
            enemyComputed={matchupStats?.enemy ?? []}
            showLoadout={showLoadout}
            onToggle={() => setShowLoadout((v) => !v)}
            onEditSide={onBackToEditor}
          />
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
