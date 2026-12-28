import { useState } from 'react';
import { getCrystalTone } from '../core/crystalMetadata';
import {
  getEffectiveHeartphialLevel,
  getEffectiveKiokuLevel,
  getEffectiveMagicLevel,
  isMaxGrowth,
  MAX_HEARTPHIAL_LEVEL,
  MAX_KIOKU_LEVEL,
  MAX_MAGIC_LEVEL,
  MIN_HEARTPHIAL_LEVEL,
  MIN_KIOKU_LEVEL,
  MIN_MAGIC_LEVEL,
} from '../core/kiokuGrowth';
import { getPortraitAbilityTextJa } from '../core/portraitCategories';
import {
  getEffectiveSpecialAttackLevel,
  getSpecialAttackLevelTable,
} from '../core/specialAttackLevels';
import { formatSupportAbilitySummary } from '../core/supportSummary';
import type {
  AscensionLevel,
  GameDatabase,
  KiokuGrowthConfig,
  PartySlot,
  SlotComputedStats,
} from '../core/types';
import { getBoostSlotsForRarity, getCrystalRarity, MAX_CRYSTAL_SLOTS } from '../core/validation';
import { getImageUrl } from '../data/loader';
import {
  ELEMENT_JP,
  formatMpBreakdownTooltip,
  formatNumber,
  formatStatBreakdownTooltip,
  ROLE_JP,
} from './labels';

interface SlotCardProps {
  db: GameDatabase;
  position: 1 | 2 | 3 | 4 | 5;
  slot: PartySlot | null;
  computed: SlotComputedStats | null;
  isDragging: boolean;
  isDragOver: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onDuplicate: () => void;
  onClearSlot: () => void;
  onPickMain: () => void;
  onChangeMainGrowth: (patch: KiokuGrowthConfig) => void;
  onChangeSpecialAttackLevel: (level: number) => void;
  onPickSupport: () => void;
  onChangeSupportGrowth: (patch: KiokuGrowthConfig & { ascension?: AscensionLevel }) => void;
  onClearSupport: () => void;
  onPickPortrait: () => void;
  onClearPortrait: () => void;
  onOpenCrystalPicker: () => void;
  onSwitchCrystalRarity: (crystalIndex: number, rarity: 'S' | 'A' | 'B') => void;
  onRemoveCrystal: (crystalIndex: number) => void;
  onOpenBoostPicker: (crystalIndex: number) => void;
}

export function SlotCard({
  db,
  position,
  slot,
  computed,
  isDragging,
  isDragOver,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onMoveLeft,
  onMoveRight,
  onDuplicate,
  onClearSlot,
  onPickMain,
  onChangeMainGrowth,
  onChangeSpecialAttackLevel,
  onPickSupport,
  onChangeSupportGrowth,
  onClearSupport,
  onPickPortrait,
  onClearPortrait,
  onOpenCrystalPicker,
  onSwitchCrystalRarity,
  onRemoveCrystal,
  onOpenBoostPicker,
}: SlotCardProps) {
  const [mainHfOpen, setMainHfOpen] = useState(false);
  const [supportGrowthOpen, setSupportGrowthOpen] = useState(false);

  const main = slot ? db.charactersById.get(slot.kiokuId) ?? null : null;
  const support = slot?.support ? db.charactersById.get(slot.support.kiokuId) ?? null : null;
  const portrait = slot?.portraitId ? db.portraitsById.get(slot.portraitId) ?? null : null;

  const mainLv = getEffectiveKiokuLevel(slot?.level);
  const mainMl = getEffectiveMagicLevel(slot?.magicLevel);
  const mainHf = getEffectiveHeartphialLevel(slot?.heartphialLevel);
  const mainIsMax = isMaxGrowth(slot ?? undefined);

  const supLv = getEffectiveKiokuLevel(slot?.support?.level);
  const supMl = getEffectiveMagicLevel(slot?.support?.magicLevel);
  const supHf = getEffectiveHeartphialLevel(slot?.support?.heartphialLevel);
  const supAsc: AscensionLevel = slot?.support?.ascension ?? 5;
  const supIsMax = isMaxGrowth(slot?.support ?? undefined, true);

  const clampNum = (raw: string, min: number, max: number): number | null => {
    if (raw === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  const stopDragPropagation = {
    draggable: false as const,
    onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
    onDragStart: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
    },
  };

  const cardClass = [
    'slot-card',
    !slot || !main ? 'empty' : '',
    isDragging ? 'dragging' : '',
    isDragOver ? 'drag-over' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cardClass}
      draggable
      onDragStart={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('.growth-controls, input, select, button')) {
          e.preventDefault();
          return;
        }
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
    >
      <div className="slot-header">
        <span className="slot-pos-handle" title="ドラッグしてスロット順を入れ替え">
          <span>⋮⋮</span>
          <span>#{position}</span>
        </span>
        <div className="slot-header-btns">
          <button
            type="button"
            className="btn btn-icon"
            disabled={position === 1}
            title="左へ移動"
            onClick={onMoveLeft}
          >
            ←
          </button>
          <button
            type="button"
            className="btn btn-icon"
            disabled={position === 5}
            title="右へ移動"
            onClick={onMoveRight}
          >
            →
          </button>
          {slot && (
            <>
              <button
                type="button"
                className="btn btn-icon"
                title="空枠へ装備複製（キオクは再選択）"
                onClick={onDuplicate}
              >
                ⧉
              </button>
              <button
                type="button"
                className="btn btn-icon btn-danger"
                title="この枠をクリア"
                onClick={onClearSlot}
              >
                ✕
              </button>
            </>
          )}
        </div>
      </div>

      {!slot || !main ? (
        <div className="empty-slot-body">
          <button type="button" className="empty-slot-btn" onClick={onPickMain}>
            + メインキオクを選択
          </button>
          <span className="hint-text">配置順 #{position}（ドラッグで入替可）</span>
        </div>
      ) : (
        <>
          {/* Main Kioku */}
          <div className="slot-main-section">
            <div className="main-hero" onClick={onPickMain} title="クリックしてメインキオクを変更">
              <div className="main-thumb-wrap">
                <img
                  src={getImageUrl(main.image.webpPath, main.image.localPath)}
                  alt={main.japaneseName}
                />
                <span className="rarity-pip">★{main.rarity}</span>
              </div>
              <div className="main-meta-grid">
                <div className="main-meta-left">
                  <div className="main-kioku-name" title={`${main.japaneseName} (${main.name})`}>
                    {main.japaneseName}
                  </div>
                  <div
                    className="main-char-name"
                    title={`${main.characterJapaneseName ?? main.character} (${main.character})`}
                  >
                    {main.characterJapaneseName ?? main.character}
                  </div>
                </div>
                <div className="main-meta-right">
                  <span className={`badge badge-el-${main.element}`}>
                    {ELEMENT_JP[main.element]}
                  </span>
                  <span className="badge badge-role">{ROLE_JP[main.role]}</span>
                </div>
              </div>
            </div>
            <div className="growth-controls" {...stopDragPropagation}>
              <div className={`growth-slider-row ${mainLv < MAX_KIOKU_LEVEL ? 'is-modified' : ''}`}>
                <span className="growth-label">Lv</span>
                <input
                  type="range"
                  className="growth-range"
                  min={MIN_KIOKU_LEVEL}
                  max={MAX_KIOKU_LEVEL}
                  value={mainLv}
                  aria-label={`${main.japaneseName} キオクレベル`}
                  onChange={(e) => onChangeMainGrowth({ level: Number(e.target.value) })}
                />
                <input
                  type="number"
                  className="growth-num tabular"
                  min={MIN_KIOKU_LEVEL}
                  max={MAX_KIOKU_LEVEL}
                  value={mainLv}
                  aria-label={`${main.japaneseName} キオクレベル数値`}
                  onChange={(e) => {
                    const v = clampNum(e.target.value, MIN_KIOKU_LEVEL, MAX_KIOKU_LEVEL);
                    if (v !== null) onChangeMainGrowth({ level: v });
                  }}
                />
              </div>
              <div className={`growth-slider-row ${mainMl < MAX_MAGIC_LEVEL ? 'is-modified' : ''}`}>
                <span className="growth-label">魔力</span>
                <input
                  type="range"
                  className="growth-range"
                  min={MIN_MAGIC_LEVEL}
                  max={MAX_MAGIC_LEVEL}
                  value={mainMl}
                  aria-label={`${main.japaneseName} 魔力解放レベル`}
                  onChange={(e) => onChangeMainGrowth({ magicLevel: Number(e.target.value) })}
                />
                <input
                  type="number"
                  className="growth-num tabular"
                  min={MIN_MAGIC_LEVEL}
                  max={MAX_MAGIC_LEVEL}
                  value={mainMl}
                  aria-label={`${main.japaneseName} 魔力解放レベル数値`}
                  onChange={(e) => {
                    const v = clampNum(e.target.value, MIN_MAGIC_LEVEL, MAX_MAGIC_LEVEL);
                    if (v !== null) onChangeMainGrowth({ magicLevel: v });
                  }}
                />
              </div>
              <div className="growth-toggle-row">
                <button
                  type="button"
                  className={`growth-toggle-btn ${mainHf < MAX_HEARTPHIAL_LEVEL ? 'is-modified' : ''}`}
                  aria-expanded={mainHfOpen}
                  onClick={() => setMainHfOpen((prev) => !prev)}
                >
                  <span>{mainHfOpen ? '▾' : '▸'} 心の器</span>
                  <span className="tabular">Lv.{mainHf}</span>
                </button>
                {!mainIsMax && (
                  <button
                    type="button"
                    className="growth-max-btn"
                    title="Lv / 魔力 / 心の器をすべて MAX に戻す"
                    onClick={() =>
                      onChangeMainGrowth({
                        level: MAX_KIOKU_LEVEL,
                        magicLevel: MAX_MAGIC_LEVEL,
                        heartphialLevel: MAX_HEARTPHIAL_LEVEL,
                      })
                    }
                  >
                    MAX
                  </button>
                )}
              </div>
              {mainHfOpen && (
                <div className={`growth-slider-row ${mainHf < MAX_HEARTPHIAL_LEVEL ? 'is-modified' : ''}`}>
                  <span className="growth-label">心</span>
                  <input
                    type="range"
                    className="growth-range"
                    min={MIN_HEARTPHIAL_LEVEL}
                    max={MAX_HEARTPHIAL_LEVEL}
                    value={mainHf}
                    aria-label={`${main.japaneseName} 心の器レベル`}
                    onChange={(e) =>
                      onChangeMainGrowth({ heartphialLevel: Number(e.target.value) })
                    }
                  />
                  <input
                    type="number"
                    className="growth-num tabular"
                    min={MIN_HEARTPHIAL_LEVEL}
                    max={MAX_HEARTPHIAL_LEVEL}
                    value={mainHf}
                    aria-label={`${main.japaneseName} 心の器レベル数値`}
                    onChange={(e) => {
                      const v = clampNum(
                        e.target.value,
                        MIN_HEARTPHIAL_LEVEL,
                        MAX_HEARTPHIAL_LEVEL,
                      );
                      if (v !== null) onChangeMainGrowth({ heartphialLevel: v });
                    }}
                  />
                </div>
              )}
            </div>
            {(() => {
              const ultTable = getSpecialAttackLevelTable(main.id);
              if (!ultTable) return null;
              const currentLv = getEffectiveSpecialAttackLevel(slot.specialAttackLevel);
              return (
                <div className="slot-ult-level-row">
                  <span className="slot-ult-level-label">必殺技Lv</span>
                  <select
                    className="slot-ult-level-select tabular"
                    value={currentLv}
                    onChange={(e) => onChangeSpecialAttackLevel(Number(e.target.value))}
                    aria-label={`${main.japaneseName} 必殺技レベル`}
                  >
                    {ultTable.map((entry) => {
                      const bgText = entry.breakGaugeDepletion.join('/');
                      const maxNote = entry.level === 10 ? ' MAX' : '';
                      return (
                        <option key={entry.level} value={entry.level}>
                          Lv.{entry.level}{maxNote}（BG {bgText} / {entry.damagePct}%）
                        </option>
                      );
                    })}
                  </select>
                </div>
              );
            })()}
          </div>

          {/* Realtime Stats */}
          {computed && (
            <div className="slot-stats-section">
              <div className="av-highlight-grid">
                <div
                  className="av-box av has-tooltip"
                  title={`初期行動値 (float): ${computed.initialAV.toFixed(6)}\n基礎行動値 (10000/SPD): ${computed.baseAV.toFixed(6)}\n開幕行動順上昇: ${computed.hastePct}%`}
                >
                  <span className="av-label">
                    <span>
                      初期行動値<span className="tip-icon">ⓘ</span>
                    </span>
                    {computed.hastePct > 0 && <span>-{computed.hastePct}%</span>}
                  </span>
                  <span className="av-val tabular">
                    {formatNumber(computed.initialAV, 3)}
                  </span>
                </div>
                <div
                  className="av-box spd has-tooltip"
                  title={formatStatBreakdownTooltip('SPD', computed.spd)}
                >
                  <span className="av-label">
                    <span>
                      SPD<span className="tip-icon">ⓘ</span>
                    </span>
                    {computed.spd.ratioPct > 0 && (
                      <span>+{computed.spd.ratioPct.toFixed(0)}%</span>
                    )}
                  </span>
                  <span className="av-val tabular">
                    {formatNumber(computed.spd.finalValue, 1)}
                  </span>
                </div>
              </div>

              <div className="stats-primary-grid">
                {(() => {
                  const renderStatCell = (key: 'hp' | 'atk' | 'def') => {
                    const bd = computed[key];
                    const label = key.toUpperCase();
                    const buffDelta = Math.floor(bd.finalValue) - bd.baseTotal;
                    const buffText =
                      buffDelta >= 0 ? `+${formatNumber(buffDelta)}` : formatNumber(buffDelta);
                    return (
                      <div
                        key={key}
                        className="stat-primary-block has-tooltip"
                        title={formatStatBreakdownTooltip(label, bd)}
                      >
                        <div className="stat-primary-top">
                          <span className="stat-k">
                            {label}
                            <span className="tip-icon">ⓘ</span>
                          </span>
                          <span className="stat-base-val tabular">{formatNumber(bd.baseTotal)}</span>
                        </div>
                        <div className="stat-primary-sub">
                          <span className={`stat-buff-val tabular ${buffDelta === 0 ? 'zero' : ''}`}>
                            {buffText}
                          </span>
                        </div>
                      </div>
                    );
                  };

                  const mpEffText = `効率 +${computed.mpRecoveryRatePct.toFixed(1).replace(/\.0$/, '')}%`;

                  return (
                    <>
                      {renderStatCell('hp')}
                      <div
                        className="stat-primary-block has-tooltip"
                        title={formatMpBreakdownTooltip(computed)}
                      >
                        <div className="stat-primary-top">
                          <span className="stat-k">
                            MP
                            <span className="tip-icon">ⓘ</span>
                          </span>
                          {computed.isBpUnit ? (
                            <span className="stat-mp-val bp">BP制</span>
                          ) : (
                            <span className="stat-mp-val tabular">
                              {computed.initialMp}
                              <span className="stat-mp-max"> / {computed.maxMp}</span>
                            </span>
                          )}
                        </div>
                        <div className="stat-primary-sub">
                          <span
                            className={`stat-buff-val tabular ${
                              computed.mpRecoveryRatePct === 0 ? 'zero' : ''
                            }`}
                          >
                            {mpEffText}
                          </span>
                        </div>
                      </div>
                      {renderStatCell('atk')}
                      {renderStatCell('def')}
                    </>
                  );
                })()}
              </div>

              <div className="stats-secondary-pair">
                <div className="stat-row has-tooltip" title={`基礎 ${computed.baseCritRate}% + 効果分`}>
                  <span className="stat-k">Crit率</span>
                  <span className="stat-v tabular">{formatNumber(computed.critRate, 1)}%</span>
                </div>
                <div className="stat-row has-tooltip" title={`基礎 ${computed.baseCritDmg}% + 効果分`}>
                  <span className="stat-k">Critダメ</span>
                  <span className="stat-v tabular">{formatNumber(computed.critDmg, 1)}%</span>
                </div>
              </div>

              <div className="stats-secondary-list">
                <div className="stat-row" title="Break Gauge (PvP)">
                  <span className="stat-k">BG耐久値</span>
                  <span className="stat-v tabular">{computed.breakGaugePvp}</span>
                </div>
                <div
                  className="stat-target-row has-tooltip"
                  title={`狙われる確率: ${computed.targetingWeight} / ${computed.partyTargetingWeightTotal} = ${computed.targetingProbabilityPct.toFixed(2)}%（内部重み: ${computed.targetingWeight}）`}
                >
                  <span className="stat-target-prob">
                    <span className="stat-k">狙われ率</span>
                    <span className="stat-v stat-prob tabular">
                      {formatNumber(computed.targetingProbabilityPct, 1)}%
                    </span>
                  </span>
                  <span className="stat-target-weight tabular">重み {computed.targetingWeight}</span>
                </div>
              </div>
            </div>
          )}

          {/* Equipment */}
          <div className="equip-section">
            {/* Portrait */}
            <div>
              <div className="equip-group-label">
                <span>ポートレイト</span>
              </div>
              {portrait ? (
                <div
                  className={`equip-box ${computed?.portraitConditionMet === false ? 'mismatch' : ''}`}
                  onClick={onPickPortrait}
                  title={`${portrait.japaneseName ?? portrait.name}\n${portrait.name}\n${getPortraitAbilityTextJa(portrait)}\n\n${portrait.ability.text}`}
                >
                  <img
                    className="equip-thumb portrait"
                    src={getImageUrl(portrait.image.webpPath, portrait.image.localPath)}
                    alt={portrait.japaneseName ?? portrait.name}
                  />
                  <div className="equip-text">
                    <div className="equip-name">{portrait.japaneseName ?? portrait.name}</div>
                    <div className="equip-sub portrait-eff">
                      {computed?.portraitConditionMet === false ? (
                        <span style={{ color: '#fbbf24' }}>⚠ 条件不一致・無効</span>
                      ) : (
                        getPortraitAbilityTextJa(portrait)
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="equip-clear-btn"
                    title="ポートレイトを外す"
                    aria-label="ポートレイトを外す"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClearPortrait();
                    }}
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <div className="equip-box empty" onClick={onPickPortrait}>
                  + ポートレイト選択
                </div>
              )}
            </div>

            {/* Support */}
            <div>
              <div className="equip-group-label">
                <span>サポート</span>
              </div>
              {support ? (
                <>
                  <div
                    className={`equip-box ${computed?.supportConditionMet === false ? 'mismatch' : ''}`}
                    onClick={onPickSupport}
                    title={`${support.japaneseName}（${support.characterJapaneseName ?? support.character}）\n${support.skills.supportAbility?.japaneseName ?? ''}\n${formatSupportAbilitySummary(support)}\n\n${support.skills.supportAbility?.description ?? ''}`}
                  >
                    <img
                      className="equip-thumb kioku"
                      src={getImageUrl(support.image.webpPath, support.image.localPath)}
                      alt={support.japaneseName}
                    />
                    <div className="equip-text">
                      <div className="equip-name">{support.japaneseName}</div>
                      <div className="equip-sub support-eff">
                        {computed?.supportConditionMet === false ? (
                          <span style={{ color: '#fbbf24' }}>⚠ 条件不一致・無効</span>
                        ) : (
                          <span>{formatSupportAbilitySummary(support)}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="equip-clear-btn"
                      title="サポートを外す"
                      aria-label="サポートを外す"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearSupport();
                      }}
                    >
                      ✕
                    </button>
                  </div>
                  <div className="growth-controls support-growth-controls" {...stopDragPropagation}>
                    <div className="growth-toggle-row">
                      <button
                        type="button"
                        className={`growth-toggle-btn ${!supIsMax ? 'is-modified' : ''}`}
                        aria-expanded={supportGrowthOpen}
                        onClick={() => setSupportGrowthOpen((prev) => !prev)}
                      >
                        <span>
                          {supportGrowthOpen ? '▾' : '▸'} 育成
                        </span>
                        <span className="tabular">
                          Lv.{supLv} 魔{supMl} 心{supHf} A{supAsc}
                        </span>
                      </button>
                      {!supIsMax && (
                        <button
                          type="button"
                          className="growth-max-btn"
                          title="サポートの育成をすべて MAX に戻す"
                          onClick={() =>
                            onChangeSupportGrowth({
                              level: MAX_KIOKU_LEVEL,
                              magicLevel: MAX_MAGIC_LEVEL,
                              heartphialLevel: MAX_HEARTPHIAL_LEVEL,
                              ascension: 5,
                            })
                          }
                        >
                          MAX
                        </button>
                      )}
                    </div>
                    {supportGrowthOpen && (
                      <div className="support-growth-body">
                        <div className={`growth-slider-row ${supLv < MAX_KIOKU_LEVEL ? 'is-modified' : ''}`}>
                          <span className="growth-label">Lv</span>
                          <input
                            type="range"
                            className="growth-range"
                            min={MIN_KIOKU_LEVEL}
                            max={MAX_KIOKU_LEVEL}
                            value={supLv}
                            aria-label={`${support.japaneseName} サポートレベル`}
                            onChange={(e) =>
                              onChangeSupportGrowth({ level: Number(e.target.value) })
                            }
                          />
                          <input
                            type="number"
                            className="growth-num tabular"
                            min={MIN_KIOKU_LEVEL}
                            max={MAX_KIOKU_LEVEL}
                            value={supLv}
                            aria-label={`${support.japaneseName} サポートレベル数値`}
                            onChange={(e) => {
                              const v = clampNum(e.target.value, MIN_KIOKU_LEVEL, MAX_KIOKU_LEVEL);
                              if (v !== null) onChangeSupportGrowth({ level: v });
                            }}
                          />
                        </div>
                        <div className={`growth-slider-row ${supMl < MAX_MAGIC_LEVEL ? 'is-modified' : ''}`}>
                          <span className="growth-label">魔力</span>
                          <input
                            type="range"
                            className="growth-range"
                            min={MIN_MAGIC_LEVEL}
                            max={MAX_MAGIC_LEVEL}
                            value={supMl}
                            aria-label={`${support.japaneseName} サポート魔力解放レベル`}
                            onChange={(e) =>
                              onChangeSupportGrowth({ magicLevel: Number(e.target.value) })
                            }
                          />
                          <input
                            type="number"
                            className="growth-num tabular"
                            min={MIN_MAGIC_LEVEL}
                            max={MAX_MAGIC_LEVEL}
                            value={supMl}
                            aria-label={`${support.japaneseName} サポート魔力解放レベル数値`}
                            onChange={(e) => {
                              const v = clampNum(e.target.value, MIN_MAGIC_LEVEL, MAX_MAGIC_LEVEL);
                              if (v !== null) onChangeSupportGrowth({ magicLevel: v });
                            }}
                          />
                        </div>
                        <div className={`growth-slider-row ${supHf < MAX_HEARTPHIAL_LEVEL ? 'is-modified' : ''}`}>
                          <span className="growth-label">心</span>
                          <input
                            type="range"
                            className="growth-range"
                            min={MIN_HEARTPHIAL_LEVEL}
                            max={MAX_HEARTPHIAL_LEVEL}
                            value={supHf}
                            aria-label={`${support.japaneseName} サポート心の器レベル`}
                            onChange={(e) =>
                              onChangeSupportGrowth({ heartphialLevel: Number(e.target.value) })
                            }
                          />
                          <input
                            type="number"
                            className="growth-num tabular"
                            min={MIN_HEARTPHIAL_LEVEL}
                            max={MAX_HEARTPHIAL_LEVEL}
                            value={supHf}
                            aria-label={`${support.japaneseName} サポート心の器レベル数値`}
                            onChange={(e) => {
                              const v = clampNum(
                                e.target.value,
                                MIN_HEARTPHIAL_LEVEL,
                                MAX_HEARTPHIAL_LEVEL,
                              );
                              if (v !== null) onChangeSupportGrowth({ heartphialLevel: v });
                            }}
                          />
                        </div>
                        <div className="asc-row support-asc-row">
                          {([0, 1, 2, 3, 4, 5] as AscensionLevel[]).map((a) => (
                            <button
                              key={a}
                              type="button"
                              className={`asc-btn ${supAsc === a ? 'active' : ''}`}
                              onClick={() => onChangeSupportGrowth({ ascension: a })}
                            >
                              A{a}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="equip-box empty" onClick={onPickSupport}>
                  + サポート選択
                </div>
              )}
            </div>

            {/* Crystals (max 3) */}
            <div>
              <div className="equip-group-label">
                <span>
                  晶花 ({slot.crystals.length}/{MAX_CRYSTAL_SLOTS})
                </span>
              </div>
              <div className="crystals-list">
                {slot.crystals.map((c, cIdx) => {
                  const rarity = getCrystalRarity(c, db);
                  const maxBoosts = getBoostSlotsForRarity(rarity);
                  const shared = c.type === 'shared' ? db.sharedCrystalsById.get(c.id) : null;
                  const variants = shared ? db.sharedCrystalsByFamily.get(shared.familyId) ?? [] : [];
                  const tone = c.type === 'unique' ? 'ex' : getCrystalTone(shared?.familyId ?? '');
                  const displayName =
                    c.type === 'unique'
                      ? main.skills.uniqueCrystalis?.japaneseName ?? '固有EX'
                      : shared?.japaneseName ?? c.id;
                  const desc =
                    c.type === 'unique'
                      ? main.skills.uniqueCrystalis?.description
                      : shared?.description;

                  return (
                    <div key={`${c.id}-${cIdx}`} className={`crystal-item tone-${tone}`}>
                      <div className="crystal-top">
                        <button
                          type="button"
                          className="crystal-title-btn"
                          title={desc}
                          onClick={onOpenCrystalPicker}
                        >
                          <span className={`badge badge-${rarity}`}>{rarity}</span>
                          <span className="crystal-name">{displayName}</span>
                        </button>
                        {c.type === 'shared' && variants.length > 1 && (
                          <div className="rarity-switcher">
                            {variants.map((v) => (
                              <button
                                key={v.id}
                                type="button"
                                className={v.rarity === rarity ? `active ${v.rarity}` : ''}
                                onClick={() => onSwitchCrystalRarity(cIdx, v.rarity)}
                              >
                                {v.rarity}
                              </button>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          title="晶花を外す"
                          onClick={() => onRemoveCrystal(cIdx)}
                        >
                          ✕
                        </button>
                      </div>
                      <div className="boost-pills-row">
                        {Array.from({ length: maxBoosts }, (_, bIdx) => {
                          const bid = c.boosts[bIdx];
                          const boost = bid ? db.boostsById.get(bid) : null;
                          if (boost) {
                            return (
                              <button
                                key={`${cIdx}-b-${bIdx}`}
                                type="button"
                                className={`boost-pill ${boost.stat === 'spd' ? 'spd' : ''}`}
                                onClick={() => onOpenBoostPicker(cIdx)}
                              >
                                {boost.japaneseName}
                              </button>
                            );
                          }
                          return (
                            <button
                              key={`${cIdx}-b-${bIdx}`}
                              type="button"
                              className="boost-pill empty"
                              onClick={() => onOpenBoostPicker(cIdx)}
                            >
                              +ブースト
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {slot.crystals.length === 0 && (
                  <div className="equip-box empty" onClick={onOpenCrystalPicker}>
                    + 晶花を選択（最大3）
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Concise Effect Tags */}
          {computed && computed.effectTags.length > 0 && (
            <div className="slot-tags">
              {computed.effectTags.slice(0, 8).map((tag, idx) => (
                <span key={`${tag}-${idx}`} className="effect-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
