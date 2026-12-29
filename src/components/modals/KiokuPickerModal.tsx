import { useMemo, useState } from 'react';
import {
  compareKiokuByPvpTier,
  getPvpKiokuTier,
  PVP_KIOKU_TIER_GROUPS,
  PVP_KIOKU_TOTAL_COUNT,
} from '../../core/kiokuTiers';
import { matchesKiokuQuery } from '../../core/searchText';
import type { ElementType, GameDatabase, Kioku, RoleType } from '../../core/types';
import { getImageUrl } from '../../data/loader';
import { ELEMENT_JP, ELEMENTS, ROLE_JP, ROLES } from '../labels';
import { Modal } from './Modal';

interface KiokuPickerModalProps {
  db: GameDatabase;
  title: string;
  usedIds: Set<string>;
  currentId?: string;
  onSelect: (kioku: Kioku) => void;
  onClose: () => void;
}

export function KiokuPickerModal({
  db,
  title,
  usedIds,
  currentId,
  onSelect,
  onClose,
}: KiokuPickerModalProps) {
  const [query, setQuery] = useState('');
  const [onlyPvp, setOnlyPvp] = useState(true);
  const [element, setElement] = useState<ElementType | 'ALL'>('ALL');
  const [role, setRole] = useState<RoleType | 'ALL'>('ALL');
  const [rarity, setRarity] = useState<number | 'ALL'>('ALL');

  const filtered = useMemo(() => {
    const list = db.characters.filter((c) => {
      if (onlyPvp && !getPvpKiokuTier(c.id) && !c.unreleased) return false;
      if (element !== 'ALL' && c.element !== element) return false;
      if (role !== 'ALL' && c.role !== role) return false;
      if (rarity !== 'ALL' && c.rarity !== rarity) return false;
      if (!matchesKiokuQuery(c, query)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (!!a.unreleased !== !!b.unreleased) return a.unreleased ? -1 : 1;
      return compareKiokuByPvpTier(a, b);
    });
    return list;
  }, [db.characters, onlyPvp, query, element, role, rarity]);

  const groupedSections = useMemo(() => {
    if (!onlyPvp) return null;
    const sections: Array<{ id: string; label: string; entries: Kioku[] }> = [];
    const unreleasedEntries = filtered.filter((c) => c.unreleased);
    if (unreleasedEntries.length > 0) {
      sections.push({ id: 'unreleased', label: '[未実装] 新規テスト追加', entries: unreleasedEntries });
    }
    for (const group of PVP_KIOKU_TIER_GROUPS) {
      const entries = filtered.filter((c) => !c.unreleased && getPvpKiokuTier(c.id)?.tier === group.id);
      if (entries.length > 0) {
        sections.push({ id: group.id, label: group.label, entries });
      }
    }
    return sections;
  }, [onlyPvp, filtered]);

  const renderKiokuCard = (c: Kioku) => {
    const isUsed = usedIds.has(c.id);
    const isCurrent = c.id === currentId;
    const tierInfo = getPvpKiokuTier(c.id);
    return (
      <button
        key={c.id}
        type="button"
        className={`picker-card kioku-card ${isUsed ? 'disabled-item' : ''} ${
          isCurrent ? 'matched' : ''
        }`}
        disabled={isUsed}
        onClick={() => onSelect(c)}
      >
        <img
          className="picker-thumb"
          src={getImageUrl(c.image.webpPath, c.image.localPath)}
          alt={c.japaneseName}
          loading="lazy"
        />
        <div className="picker-info">
          <div className="picker-name">{c.japaneseName}</div>
          <div className="picker-sub">
            {c.characterJapaneseName ?? c.character} / 基礎SPD{' '}
            <strong className="stat-emph">{c.stats.total.spd}</strong>
          </div>
          <div className="badges-row" style={{ marginTop: 4 }}>
            {c.unreleased && <span className="badge badge-lg badge-unreleased">[未実装]</span>}
            {tierInfo && (
              <span className={`badge badge-lg badge-${tierInfo.tier}`}>
                {tierInfo.shortLabel}
              </span>
            )}
            <span className="badge badge-lg badge-role">★{c.rarity}</span>
            <span className={`badge badge-lg badge-el-${c.element}`}>
              {ELEMENT_JP[c.element]}
            </span>
            <span className="badge badge-lg badge-role">{ROLE_JP[c.role]}</span>
            {isUsed && <span className="badge badge-lg badge-warn">使用中</span>}
            {isCurrent && <span className="badge badge-lg badge-ok">選択中</span>}
          </div>
        </div>
      </button>
    );
  };

  return (
    <Modal title={title} onClose={onClose}>
      <div className="modal-filters">
        <div className="filter-row">
          <input
            type="text"
            className="search-input"
            placeholder="キオク名・キャラ名（ほむら/暁美/マミ等）・IDで検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <button
            type="button"
            className={`chip-btn ${onlyPvp ? 'active' : ''}`}
            onClick={() => setOnlyPvp(true)}
          >
            ★プレマ優先のみ ({PVP_KIOKU_TOTAL_COUNT})
          </button>
          <button
            type="button"
            className={`chip-btn ${!onlyPvp ? 'active' : ''}`}
            onClick={() => setOnlyPvp(false)}
          >
            全件表示 ({db.characters.length})
          </button>
        </div>
        <div className="filter-row">
          <button
            type="button"
            className={`chip-btn ${rarity === 'ALL' ? 'active' : ''}`}
            onClick={() => setRarity('ALL')}
          >
            全レア
          </button>
          <button
            type="button"
            className={`chip-btn ${rarity === 5 ? 'active' : ''}`}
            onClick={() => setRarity(5)}
          >
            ★5
          </button>
          <button
            type="button"
            className={`chip-btn ${rarity === 4 ? 'active' : ''}`}
            onClick={() => setRarity(4)}
          >
            ★4
          </button>
          <button
            type="button"
            className={`chip-btn ${rarity === 3 ? 'active' : ''}`}
            onClick={() => setRarity(3)}
          >
            ★3
          </button>
          <span className="hint-text" style={{ margin: '0 4px' }}>
            |
          </span>
          <button
            type="button"
            className={`chip-btn ${role === 'ALL' ? 'active' : ''}`}
            onClick={() => setRole('ALL')}
          >
            全ロール
          </button>
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              className={`chip-btn ${role === r ? 'active' : ''}`}
              onClick={() => setRole(r)}
            >
              {ROLE_JP[r]}
            </button>
          ))}
        </div>
        <div className="filter-row">
          <button
            type="button"
            className={`chip-btn ${element === 'ALL' ? 'active' : ''}`}
            onClick={() => setElement('ALL')}
          >
            全属性
          </button>
          {ELEMENTS.map((el) => (
            <button
              key={el}
              type="button"
              className={`chip-btn ${element === el ? 'active' : ''}`}
              onClick={() => setElement(el)}
            >
              {ELEMENT_JP[el]}
            </button>
          ))}
        </div>
      </div>
      <div className="modal-body">
        <div className="hint-text" style={{ marginBottom: 10 }}>
          表示中: {filtered.length} 件 / {onlyPvp ? PVP_KIOKU_TOTAL_COUNT : db.characters.length}{' '}
          件（使用中の同一キオクはグレーアウト・プレマ優先度順）
          {onlyPvp && filtered.length === 0 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginLeft: 10 }}
              onClick={() => setOnlyPvp(false)}
            >
              全 {db.characters.length} 件から検索
            </button>
          )}
        </div>
        {groupedSections ? (
          <div className="portrait-groups-wrap">
            {groupedSections.map((sec) => (
              <section key={sec.id} className="portrait-group-section">
                <h3 className="portrait-group-heading">
                  {sec.label} <span className="hint-text">({sec.entries.length})</span>
                </h3>
                <div className="picker-grid kioku-grid">{sec.entries.map(renderKiokuCard)}</div>
              </section>
            ))}
          </div>
        ) : (
          <div className="picker-grid kioku-grid">{filtered.map(renderKiokuCard)}</div>
        )}
      </div>
    </Modal>
  );
}
