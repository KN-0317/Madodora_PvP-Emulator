import { useState } from 'react';
import type { EquippedCrystal, GameDatabase } from '../../core/types';
import { getBoostSlotsForRarity, getCrystalRarity } from '../../core/validation';
import { BOOST_STAT_JP, BOOST_STAT_ORDER } from '../labels';
import { Modal } from './Modal';

interface BoostPickerModalProps {
  db: GameDatabase;
  crystal: EquippedCrystal;
  crystalLabel: string;
  onConfirm: (nextBoosts: string[]) => void;
  onClose: () => void;
}

export function BoostPickerModal({
  db,
  crystal,
  crystalLabel,
  onConfirm,
  onClose,
}: BoostPickerModalProps) {
  const rarity = getCrystalRarity(crystal, db);
  const maxSlots = getBoostSlotsForRarity(rarity);

  const [draftBoosts, setDraftBoosts] = useState<string[]>(() =>
    crystal.boosts.slice(0, maxSlots),
  );

  const statKeys = [
    ...BOOST_STAT_ORDER.filter((s) => db.boostsByStat.has(s)),
    ...[...db.boostsByStat.keys()].filter((s) => !BOOST_STAT_ORDER.includes(s)),
  ];

  const getDraftIndexForStat = (stat: string): number =>
    draftBoosts.findIndex((bid) => db.boostsById.get(bid)?.stat === stat);

  const handleCardToggleMax = (stat: string, maxBoostId: string) => {
    const idx = getDraftIndexForStat(stat);
    let next: string[];
    if (idx >= 0) {
      next = draftBoosts.filter((_, i) => i !== idx);
    } else {
      if (draftBoosts.length >= maxSlots) return;
      next = [...draftBoosts, maxBoostId];
    }
    setDraftBoosts(next);
    if (draftBoosts.length < maxSlots && next.length === maxSlots) {
      onConfirm(next);
    }
  };

  const handleSelectRank = (stat: string, boostId: string) => {
    const idx = getDraftIndexForStat(stat);
    let next: string[];
    if (idx >= 0) {
      next = [...draftBoosts];
      next[idx] = boostId;
    } else {
      if (draftBoosts.length >= maxSlots) return;
      next = [...draftBoosts, boostId];
    }
    setDraftBoosts(next);
    if (draftBoosts.length < maxSlots && next.length === maxSlots) {
      onConfirm(next);
    }
  };

  const handleRemoveDraftSlot = (slotIdx: number) => {
    setDraftBoosts((prev) => prev.filter((_, i) => i !== slotIdx));
  };

  return (
    <Modal
      title={`ブースト選択（${crystalLabel} [${rarity}]）— 最大${maxSlots}つ連続選択`}
      onClose={onClose}
    >
      {/* Selected Boost Draft Bar */}
      <div
        className="crystal-draft-bar"
        style={{ gridTemplateColumns: `repeat(${maxSlots}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: maxSlots }, (_, idx) => {
          const bid = draftBoosts[idx];
          const boost = bid ? db.boostsById.get(bid) : null;
          if (!boost) {
            return (
              <div key={idx} className="draft-slot">
                <span className="hint-text">枠 {idx + 1}: 未選択</span>
              </div>
            );
          }
          return (
            <div
              key={`${bid}-${idx}`}
              className={`draft-slot filled ${boost.stat === 'spd' ? 'tone-utility' : 'tone-offense'}`}
              title="クリックして解除"
              onClick={() => handleRemoveDraftSlot(idx)}
            >
              <div className="draft-slot-label">
                <span className="badge badge-role">R{boost.rank}</span>
                <span className="name-text">{boost.japaneseName}</span>
              </div>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveDraftSlot(idx);
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      <div className="modal-body">
        <div className="hint-text" style={{ marginBottom: 10 }}>
          カード背景をクリックすると<strong>最高値（MAX）</strong>を選択・解除します。個別ランクは下のボタンで変更できます（{maxSlots}つ選んだ時点で自動確定）。
        </div>
        <div className="boost-editor-grid">
          {statKeys.map((stat) => {
            const ranks = db.boostsByStat.get(stat) ?? [];
            const maxBoost = ranks[0];
            if (!maxBoost) return null;
            const draftIdx = getDraftIndexForStat(stat);
            const isSelected = draftIdx >= 0;
            const selectedBoostId = isSelected ? draftBoosts[draftIdx] : null;
            const isFullAndUnselected = !isSelected && draftBoosts.length >= maxSlots;
            const isSpd = stat === 'spd';

            return (
              <div
                key={stat}
                role="button"
                tabIndex={isFullAndUnselected ? -1 : 0}
                className={[
                  'boost-stat-card',
                  isSpd ? 'tone-utility' : '',
                  isSelected ? 'selected' : '',
                  isFullAndUnselected ? 'disabled-item' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  if (isFullAndUnselected) return;
                  handleCardToggleMax(stat, maxBoost.id);
                }}
                onKeyDown={(e) => {
                  if (isFullAndUnselected) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardToggleMax(stat, maxBoost.id);
                  }
                }}
              >
                <div className="crystal-card-header">
                  <div className="crystal-card-title-group">
                    <span className="crystal-jp-title">{BOOST_STAT_JP[stat] ?? stat}</span>
                    <span className="badge badge-lg badge-S">
                      MAX: +{maxBoost.effect.value}
                      {maxBoost.effect.unit === 'percent' ? '%' : ''}
                    </span>
                    {isSelected && (
                      <span className="badge badge-lg badge-selected-slot">
                        選択中 #{draftIdx + 1}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="boost-rank-grid"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {ranks.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={`rank-btn ${b.id === selectedBoostId ? 'selected' : ''}`}
                      disabled={isFullAndUnselected}
                      onClick={() => handleSelectRank(stat, b.id)}
                    >
                      R{b.rank} (+{b.effect.value}
                      {b.effect.unit === 'percent' ? '%' : ''})
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="modal-footer">
        <div className="filter-row">
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={draftBoosts.length === 0}
            onClick={() => setDraftBoosts([])}
          >
            すべて解除
          </button>
          <span className="hint-text">
            1晶花内に同種ブーストは不可（別晶花との重複は可）
          </span>
        </div>
        <div className="filter-row">
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => onConfirm(draftBoosts)}
          >
            確定 ({draftBoosts.length}/{maxSlots})
          </button>
        </div>
      </div>
    </Modal>
  );
}
