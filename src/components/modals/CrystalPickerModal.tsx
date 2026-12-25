import { useMemo, useState } from 'react';
import {
  getCrystalPriorityIndex,
  getCrystalTone,
  getCrystalToneLabel,
  isElementCrystalMatchingKioku,
} from '../../core/crystalMetadata';
import type { EquippedCrystal, GameDatabase, Kioku, SharedCrystal } from '../../core/types';
import { getBoostSlotsForRarity, MAX_CRYSTAL_SLOTS } from '../../core/validation';
import { ELEMENT_JP } from '../labels';
import { Modal } from './Modal';

interface CrystalPickerModalProps {
  db: GameDatabase;
  mainKioku: Kioku;
  initialCrystals: EquippedCrystal[];
  onConfirm: (nextCrystals: EquippedCrystal[]) => void;
  onClose: () => void;
}

export function CrystalPickerModal({
  db,
  mainKioku,
  initialCrystals,
  onConfirm,
  onClose,
}: CrystalPickerModalProps) {
  const [draft, setDraft] = useState<EquippedCrystal[]>(() =>
    initialCrystals.map((c) => ({ type: c.type, id: c.id, boosts: [...c.boosts] })),
  );
  const [query, setQuery] = useState('');
  const [defaultRarity, setDefaultRarity] = useState<'S' | 'A' | 'B'>('S');
  const [showOtherElements, setShowOtherElements] = useState(false);

  // Preserve existing boosts when toggling/switching rarity of a family already equipped
  const preservedBoostsByKey = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of initialCrystals) {
      if (c.type === 'unique') {
        map.set('unique', [...c.boosts]);
      } else {
        const sc = db.sharedCrystalsById.get(c.id);
        if (sc) map.set(sc.familyId, [...c.boosts]);
      }
    }
    return map;
  }, [initialCrystals, db.sharedCrystalsById]);

  const uniqueCrystal = mainKioku.skills.uniqueCrystalis;
  const uniqueId = `unique:${mainKioku.id}`;
  const selectedUniqueIdx = draft.findIndex((c) => c.type === 'unique' && c.id === uniqueId);

  const { priorityFamilies, otherFamilies } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const prio: Array<{
      familyId: string;
      chosen: SharedCrystal;
      allRarities: SharedCrystal[];
      prioIdx: number;
    }> = [];
    const other: Array<{
      familyId: string;
      chosen: SharedCrystal;
      allRarities: SharedCrystal[];
    }> = [];

    for (const [familyId, variants] of db.sharedCrystalsByFamily.entries()) {
      if (!showOtherElements && !isElementCrystalMatchingKioku(familyId, mainKioku.element)) {
        continue;
      }
      const chosen = variants.find((v) => v.rarity === defaultRarity) ?? variants[0];
      if (!chosen) continue;
      if (q) {
        const hay = `${chosen.japaneseName} ${chosen.name} ${chosen.familyName} ${chosen.description} ${chosen.effectTags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const prioIdx = getCrystalPriorityIndex(familyId, mainKioku.element);
      if (prioIdx >= 0) {
        prio.push({ familyId, chosen, allRarities: variants, prioIdx });
      } else {
        other.push({ familyId, chosen, allRarities: variants });
      }
    }

    prio.sort((a, b) => a.prioIdx - b.prioIdx);
    other.sort((a, b) => a.chosen.japaneseName.localeCompare(b.chosen.japaneseName, 'ja'));
    return { priorityFamilies: prio, otherFamilies: other };
  }, [db.sharedCrystalsByFamily, mainKioku.element, query, defaultRarity, showOtherElements]);

  const getDraftIndexForFamily = (familyId: string): number =>
    draft.findIndex(
      (c) => c.type === 'shared' && db.sharedCrystalsById.get(c.id)?.familyId === familyId,
    );

  const toggleUnique = () => {
    if (!uniqueCrystal) return;
    const idx = draft.findIndex((c) => c.type === 'unique' && c.id === uniqueId);
    let next: EquippedCrystal[];
    if (idx >= 0) {
      next = draft.filter((_, i) => i !== idx);
    } else {
      if (draft.length >= MAX_CRYSTAL_SLOTS) return;
      next = [
        ...draft,
        {
          type: 'unique',
          id: uniqueId,
          boosts: preservedBoostsByKey.get('unique') ?? [],
        },
      ];
    }
    setDraft(next);
    if (draft.length < MAX_CRYSTAL_SLOTS && next.length === MAX_CRYSTAL_SLOTS) {
      onConfirm(next);
    }
  };

  const selectShared = (familyId: string, variant: SharedCrystal, mode: 'toggle' | 'setRarity') => {
    const idx = draft.findIndex(
      (c) => c.type === 'shared' && db.sharedCrystalsById.get(c.id)?.familyId === familyId,
    );
    const maxB = getBoostSlotsForRarity(variant.rarity);

    let next: EquippedCrystal[];
    if (idx >= 0) {
      if (mode === 'toggle') {
        next = draft.filter((_, i) => i !== idx);
      } else {
        next = [...draft];
        next[idx] = {
          type: 'shared',
          id: variant.id,
          boosts: next[idx].boosts.slice(0, maxB),
        };
      }
    } else {
      if (draft.length >= MAX_CRYSTAL_SLOTS) return;
      const inherited = preservedBoostsByKey.get(familyId) ?? [];
      next = [
        ...draft,
        {
          type: 'shared',
          id: variant.id,
          boosts: inherited.slice(0, maxB),
        },
      ];
    }
    setDraft(next);
    if (draft.length < MAX_CRYSTAL_SLOTS && next.length === MAX_CRYSTAL_SLOTS) {
      onConfirm(next);
    }
  };

  const renderSharedCard = (
    familyId: string,
    defaultVariant: SharedCrystal,
    allRarities: SharedCrystal[],
  ) => {
    const draftIdx = getDraftIndexForFamily(familyId);
    const isSelected = draftIdx >= 0;
    const activeVariant = isSelected
      ? db.sharedCrystalsById.get(draft[draftIdx].id) ?? defaultVariant
      : defaultVariant;
    const isFullAndUnselected = !isSelected && draft.length >= MAX_CRYSTAL_SLOTS;
    const tone = getCrystalTone(familyId);

    return (
      <div
        key={familyId}
        role="button"
        tabIndex={isFullAndUnselected ? -1 : 0}
        className={[
          'crystal-family-card',
          `tone-${tone}`,
          isSelected ? 'selected' : '',
          isFullAndUnselected ? 'disabled-item' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => {
          if (isFullAndUnselected) return;
          selectShared(familyId, activeVariant, 'toggle');
        }}
        onKeyDown={(e) => {
          if (isFullAndUnselected) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectShared(familyId, activeVariant, 'toggle');
          }
        }}
      >
        <div className="crystal-card-header">
          <div className="crystal-card-title-group">
            <span className={`badge badge-lg badge-${activeVariant.rarity}`}>
              {activeVariant.rarity}
            </span>
            <span className="crystal-jp-title">{activeVariant.japaneseName}</span>
            {isSelected && (
              <span className="badge badge-lg badge-selected-slot">選択中 #{draftIdx + 1}</span>
            )}
          </div>
          <div
            className="rarity-switcher"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {allRarities.map((variant) => (
              <button
                key={variant.id}
                type="button"
                className={variant.rarity === activeVariant.rarity ? `active ${variant.rarity}` : ''}
                disabled={isFullAndUnselected}
                title={`${variant.japaneseName} を${isSelected ? '切替' : '装備'}`}
                onClick={() => selectShared(familyId, variant, 'setRarity')}
              >
                {variant.rarity}
              </button>
            ))}
          </div>
        </div>
        <div className="crystal-en-desc">{activeVariant.description}</div>
        <div className="badges-row">
          <span className="badge badge-role">{getCrystalToneLabel(tone)}</span>
          {activeVariant.effectTags.map((t) => (
            <span key={t} className="badge badge-role">
              {t}
            </span>
          ))}
        </div>
      </div>
    );
  };

  return (
    <Modal
      title={`晶花選択（${mainKioku.japaneseName} / ${ELEMENT_JP[mainKioku.element]}属性）— 最大3つ連続選択`}
      onClose={onClose}
    >
      {/* Continuous 3-slot Draft Bar */}
      <div className="crystal-draft-bar">
        {Array.from({ length: MAX_CRYSTAL_SLOTS }, (_, idx) => {
          const item = draft[idx];
          if (!item) {
            return (
              <div key={idx} className="draft-slot">
                <span className="hint-text">枠 {idx + 1}: 未選択</span>
              </div>
            );
          }
          const isUnique = item.type === 'unique';
          const shared = isUnique ? null : db.sharedCrystalsById.get(item.id);
          const tone = isUnique ? 'ex' : getCrystalTone(shared?.familyId ?? '');
          const rarity = isUnique ? 'EX' : shared?.rarity ?? 'S';
          const label = isUnique
            ? uniqueCrystal?.japaneseName ?? '固有EX'
            : shared?.japaneseName ?? item.id;
          return (
            <div
              key={`${item.id}-${idx}`}
              className={`draft-slot filled tone-${tone}`}
              title="クリックして解除"
              onClick={() => setDraft((prev) => prev.filter((_, i) => i !== idx))}
            >
              <div className="draft-slot-label">
                <span className={`badge badge-${rarity}`}>{rarity}</span>
                <span className="name-text">{label}</span>
              </div>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                onClick={(e) => {
                  e.stopPropagation();
                  setDraft((prev) => prev.filter((_, i) => i !== idx));
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="modal-filters">
        <div className="filter-row">
          <input
            type="text"
            className="search-input"
            placeholder="晶花名（日/英）・効果で検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <span className="hint-text">初期レア:</span>
          {(['S', 'A', 'B'] as const).map((r) => (
            <button
              key={r}
              type="button"
              className={`chip-btn ${defaultRarity === r ? 'active' : ''}`}
              onClick={() => setDefaultRarity(r)}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            className={`chip-btn ${showOtherElements ? 'active' : ''}`}
            onClick={() => setShowOtherElements((v) => !v)}
          >
            他属性も表示
          </button>
        </div>
      </div>

      {/* Cards Body */}
      <div className="modal-body">
        <div className="crystal-section-heading">
          <span>よく使う晶花（優先表示）</span>
          <span className="crystal-legend">
            <span className="legend-dot offense">攻撃寄り</span>
            <span className="legend-dot defense">防御寄り</span>
            <span className="legend-dot utility">速度/MP</span>
          </span>
        </div>
        <div className="crystal-family-list">
          {uniqueCrystal && (
            <div
              role="button"
              tabIndex={selectedUniqueIdx < 0 && draft.length >= MAX_CRYSTAL_SLOTS ? -1 : 0}
              className={[
                'crystal-family-card',
                'tone-ex',
                selectedUniqueIdx >= 0 ? 'selected' : '',
                selectedUniqueIdx < 0 && draft.length >= MAX_CRYSTAL_SLOTS ? 'disabled-item' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={toggleUnique}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleUnique();
                }
              }}
            >
              <div className="crystal-card-header">
                <div className="crystal-card-title-group">
                  <span className="badge badge-lg badge-ex">EX 固有</span>
                  <span className="crystal-jp-title">
                    {uniqueCrystal.japaneseName ?? uniqueCrystal.name}
                  </span>
                  {selectedUniqueIdx >= 0 && (
                    <span className="badge badge-lg badge-selected-slot">
                      選択中 #{selectedUniqueIdx + 1}
                    </span>
                  )}
                </div>
              </div>
              <div className="crystal-en-desc">
                {uniqueCrystal.description.replace(/\n/g, ' / ')}
              </div>
            </div>
          )}

          {priorityFamilies.map(({ familyId, chosen, allRarities }) =>
            renderSharedCard(familyId, chosen, allRarities),
          )}
        </div>

        {otherFamilies.length > 0 && (
          <>
            <div className="crystal-section-heading">
              <span>その他の晶花（{otherFamilies.length}件）</span>
            </div>
            <div className="crystal-family-list">
              {otherFamilies.map(({ familyId, chosen, allRarities }) =>
                renderSharedCard(familyId, chosen, allRarities),
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer with Confirm Button */}
      <div className="modal-footer">
        <div className="filter-row">
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={draft.length === 0}
            onClick={() => setDraft([])}
          >
            すべて解除
          </button>
          <span className="hint-text">カードクリックで連続選択できます（3つ選んだ時点で自動確定）</span>
        </div>
        <div className="filter-row">
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => onConfirm(draft)}
          >
            確定 ({draft.length}/{MAX_CRYSTAL_SLOTS})
          </button>
        </div>
      </div>
    </Modal>
  );
}
