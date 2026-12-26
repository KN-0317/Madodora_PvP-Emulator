import { useMemo, useState } from 'react';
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
  const [element, setElement] = useState<ElementType | 'ALL'>('ALL');
  const [role, setRole] = useState<RoleType | 'ALL'>('ALL');
  const [rarity, setRarity] = useState<number | 'ALL'>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim();
    void q;
    return db.characters.filter((c) => {
      if (element !== 'ALL' && c.element !== element) return false;
      if (role !== 'ALL' && c.role !== role) return false;
      if (rarity !== 'ALL' && c.rarity !== rarity) return false;
      if (!matchesKiokuQuery(c, query)) return false;
      return true;
    });
  }, [db.characters, query, element, role, rarity]);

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
        <div className="filter-row">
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
      </div>
      <div className="modal-body">
        <div className="hint-text" style={{ marginBottom: 10 }}>
          表示中: {filtered.length} 件 / {db.characters.length} 件（使用中の同一キオクはグレーアウト）
        </div>
        <div className="picker-grid kioku-grid">
          {filtered.map((c) => {
            const isUsed = usedIds.has(c.id);
            const isCurrent = c.id === currentId;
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
          })}
        </div>
      </div>
    </Modal>
  );
}
