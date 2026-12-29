import { useMemo, useState } from 'react';
import type {
  AscensionLevel,
  GameDatabase,
  KiokuGrowthConfig,
  PartyPreset,
} from '../core/types';
import { calculatePartyStats, getPartyWideSpeedAuraPct } from '../core/statCalculator';
import { validateParty } from '../core/validation';
import { formatNumber } from './labels';
import { SlotCard } from './SlotCard';

export type PartySide = 'ally' | 'enemy';

interface PartyPanelProps {
  db: GameDatabase;
  side: PartySide;
  isNative?: boolean;
  presets: PartyPreset[];
  activeIndex: number;
  onSelectPreset: (index: number) => void;
  onRenameParty: (name: string) => void;
  onSavePartyServer: () => void;
  onSaveMatchupServer: () => void;
  onSharePartyNative?: () => void;
  onShareMatchupNative?: () => void;
  onCopyToOtherSide: () => void;
  onOpenScreenshotImport: () => void;
  onClearParty: () => void;
  onSwapPositions: (fromIdx: number, toIdx: number) => void;
  onDuplicateSlot: (fromIdx: number) => void;
  onClearSlot: (slotIdx: number) => void;
  onPickMain: (slotIdx: number) => void;
  onChangeMainGrowth: (slotIdx: number, patch: KiokuGrowthConfig) => void;
  onChangeSpecialAttackLevel: (slotIdx: number, level: number) => void;
  onPickSupport: (slotIdx: number) => void;
  onChangeSupportGrowth: (
    slotIdx: number,
    patch: KiokuGrowthConfig & { ascension?: AscensionLevel },
  ) => void;
  onClearSupport: (slotIdx: number) => void;
  onPickPortrait: (slotIdx: number) => void;
  onClearPortrait: (slotIdx: number) => void;
  onOpenCrystalPicker: (slotIdx: number) => void;
  onSwitchCrystalRarity: (slotIdx: number, crystalIndex: number, rarity: 'S' | 'A' | 'B') => void;
  onRemoveCrystal: (slotIdx: number, crystalIndex: number) => void;
  onOpenBoostPicker: (slotIdx: number, crystalIndex: number) => void;
}

export function PartyPanel({
  db,
  side,
  isNative = false,
  presets,
  activeIndex,
  onSelectPreset,
  onRenameParty,
  onSavePartyServer,
  onSaveMatchupServer,
  onSharePartyNative,
  onShareMatchupNative,
  onCopyToOtherSide,
  onOpenScreenshotImport,
  onClearParty,
  onSwapPositions,
  onDuplicateSlot,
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
}: PartyPanelProps) {
  const party = presets[activeIndex];
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const computedStats = useMemo(() => calculatePartyStats(party, db), [party, db]);
  const validation = useMemo(() => validateParty(party, db), [party, db]);
  const partySpdAura = useMemo(() => getPartyWideSpeedAuraPct(party, db), [party, db]);

  const filledCount = party.slots.filter(Boolean).length;
  const errors = validation.issues.filter((i) => i.severity === 'error');
  const warnings = validation.issues.filter((i) => i.severity === 'warning');

  const turnOrder = useMemo(() => {
    return computedStats
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .map((s) => ({
        position: s.position,
        name: db.charactersById.get(s.kiokuId)?.japaneseName ?? s.kiokuId,
        initialAV: s.initialAV,
      }))
      .sort((a, b) => {
        // Exact 32-bit float comparison (no epsilon)
        if (a.initialAV !== b.initialAV) return a.initialAV - b.initialAV;
        return a.position - b.position;
      });
  }, [computedStats, db.charactersById]);

  const sideLabel = side === 'ally' ? '味方（攻撃側）' : '相手（防衛側）';
  const otherLabel = side === 'ally' ? '相手へコピー' : '味方へコピー';

  return (
    <section className={`party-panel ${side}`}>
      {/* 10-slot Preset Tabs */}
      <div className="preset-tabs" role="tablist" aria-label={`${sideLabel} 編成枠`}>
        {presets.map((p, idx) => {
          const count = p.slots.filter(Boolean).length;
          return (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={idx === activeIndex}
              className={`preset-tab ${idx === activeIndex ? `active ${side}` : ''}`}
              onClick={() => onSelectPreset(idx)}
              title={`${p.name} (${count}/5)`}
            >
              <span className="preset-tab-top">
                <span>#{idx + 1}</span>
                <span className="preset-tab-count">{count}/5</span>
              </span>
              <span className="preset-tab-name">{p.name}</span>
            </button>
          );
        })}
      </div>

      {/* Party Toolbar */}
      <div className="party-toolbar">
        <div className="party-name-group">
          <span className={`side-pill ${side}`}>{sideLabel}</span>
          <input
            type="text"
            className="party-name-input"
            value={party.name}
            onChange={(e) => onRenameParty(e.target.value)}
            placeholder="パーティ名を入力..."
            aria-label={`${sideLabel} パーティ名`}
          />
        </div>
        <div className="party-toolbar-actions">
          {!isNative && (
            <>
              <button type="button" className="btn btn-sm btn-accent-import" onClick={onOpenScreenshotImport}>
                📷 スクショ取込
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                title="data/parties/ に編成 JSON を保存"
                onClick={onSavePartyServer}
              >
                💾 編成保存
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="data/matchups/ に対戦セット JSON を保存"
                onClick={onSaveMatchupServer}
              >
                💾 対戦セット保存
              </button>
            </>
          )}
          {isNative && (
            <>
              {onSharePartyNative && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={onSharePartyNative}
                >
                  📤 編成共有
                </button>
              )}
              {onShareMatchupNative && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onShareMatchupNative}
                >
                  📤 対戦セット共有
                </button>
              )}
            </>
          )}
          <button type="button" className="btn btn-sm" onClick={onCopyToOtherSide}>
            {otherLabel}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={filledCount === 0}
            onClick={() => {
              if (window.confirm(`「${party.name}」の編成をすべてクリアしますか？`)) {
                onClearParty();
              }
            }}
          >
            全クリア
          </button>
        </div>
      </div>

      {/* Summary & Initial Turn Order Preview */}
      <div className="party-summary">
        <div className="summary-metrics tabular">
          <span>
            人数: <strong>{filledCount} / 5</strong>
          </span>
          <span>
            全体開幕 SPD バフ:{' '}
            <span className="summary-aura">
              +{partySpdAura.toFixed(1).replace(/\.0$/, '')}%
            </span>
          </span>
        </div>
        <div className="turn-order-strip">
          <span className="turn-order-label">初期行動順:</span>
          {turnOrder.length === 0 ? (
            <span className="hint-text">未編成</span>
          ) : (
            turnOrder.map((item, rank) => (
              <span key={item.position} className="turn-order-chip">
                <span className="turn-order-rank">{rank + 1}</span>
                <span>
                  #{item.position} {item.name}
                </span>
                <span className="turn-order-av">{formatNumber(item.initialAV, 3)}</span>
              </span>
            ))
          )}
        </div>
      </div>

      {/* Validation Banners */}
      {errors.length > 0 && (
        <div className="validation-banner error">
          {errors.map((err, i) => (
            <div key={i}>⛔ {err.message}</div>
          ))}
        </div>
      )}
      {warnings.length > 0 && (
        <div className="validation-banner warning">
          {warnings.map((w, i) => (
            <div key={i}>⚠ {w.message}</div>
          ))}
        </div>
      )}

      {/* 5 Slots Row */}
      <div className="slots-row">
        {party.slots.map((slot, idx) => (
          <SlotCard
            key={idx}
            db={db}
            side={side}
            position={(idx + 1) as 1 | 2 | 3 | 4 | 5}
            slot={slot}
            computed={computedStats[idx]}
            isDragging={dragIdx === idx}
            isDragOver={dragOverIdx === idx && dragIdx !== idx}
            onDragStart={() => setDragIdx(idx)}
            onDragEnd={() => {
              setDragIdx(null);
              setDragOverIdx(null);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (dragIdx !== null && dragIdx !== idx) {
                setDragOverIdx(idx);
              }
            }}
            onDrop={() => {
              if (dragIdx !== null && dragIdx !== idx) {
                onSwapPositions(dragIdx, idx);
              }
              setDragIdx(null);
              setDragOverIdx(null);
            }}
            onMoveLeft={() => {
              if (idx > 0) onSwapPositions(idx, idx - 1);
            }}
            onMoveRight={() => {
              if (idx < 4) onSwapPositions(idx, idx + 1);
            }}
            onDuplicate={() => onDuplicateSlot(idx)}
            onClearSlot={() => onClearSlot(idx)}
            onPickMain={() => onPickMain(idx)}
            onChangeMainGrowth={(patch) => onChangeMainGrowth(idx, patch)}
            onChangeSpecialAttackLevel={(level) => onChangeSpecialAttackLevel(idx, level)}
            onPickSupport={() => onPickSupport(idx)}
            onChangeSupportGrowth={(patch) => onChangeSupportGrowth(idx, patch)}
            onClearSupport={() => onClearSupport(idx)}
            onPickPortrait={() => onPickPortrait(idx)}
            onClearPortrait={() => onClearPortrait(idx)}
            onOpenCrystalPicker={() => onOpenCrystalPicker(idx)}
            onSwitchCrystalRarity={(cIdx, rarity) => onSwitchCrystalRarity(idx, cIdx, rarity)}
            onRemoveCrystal={(cIdx) => onRemoveCrystal(idx, cIdx)}
            onOpenBoostPicker={(cIdx) => onOpenBoostPicker(idx, cIdx)}
          />
        ))}
      </div>
    </section>
  );
}
