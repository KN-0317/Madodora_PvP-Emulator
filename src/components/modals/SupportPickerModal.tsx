import { useMemo, useState } from 'react';
import { matchesKiokuQuery } from '../../core/searchText';
import { formatSupportAbilitySummary } from '../../core/supportSummary';
import type { ElementType, GameDatabase, Kioku, RoleType } from '../../core/types';
import { isSupportConditionMet } from '../../core/validation';
import { getImageUrl } from '../../data/loader';
import { ELEMENT_JP, ELEMENTS, ROLE_JP, ROLES } from '../labels';
import { Modal } from './Modal';

interface SupportPickerModalProps {
  db: GameDatabase;
  mainKioku: Kioku;
  usedIds: Set<string>;
  currentSupportId: string | null;
  onSelect: (support: Kioku | null) => void;
  onClose: () => void;
}

export function SupportPickerModal({
  db,
  mainKioku,
  usedIds,
  currentSupportId,
  onSelect,
  onClose,
}: SupportPickerModalProps) {
  const [query, setQuery] = useState('');
  const [matchedOnly, setMatchedOnly] = useState(false);
  const [element, setElement] = useState<ElementType | 'ALL'>('ALL');
  const [role, setRole] = useState<RoleType | 'ALL'>('ALL');

  const items = useMemo(() => {
    const list = db.characters
      .filter((c) => {
        if (element !== 'ALL' && c.element !== element) return false;
        if (role !== 'ALL' && c.role !== role) return false;
        if (matchedOnly && !isSupportConditionMet(mainKioku, c)) return false;
        if (!matchesKiokuQuery(c, query, true)) return false;
        return true;
      })
      .map((c) => ({
        kioku: c,
        matched: isSupportConditionMet(mainKioku, c),
        used: usedIds.has(c.id),
      }));

    list.sort((a, b) => {
      if (a.matched !== b.matched) return a.matched ? -1 : 1;
      if (a.used !== b.used) return a.used ? 1 : -1;
      return b.kioku.rarity - a.kioku.rarity;
    });
    return list;
  }, [db.characters, mainKioku, query, matchedOnly, element, role, usedIds]);

  return (
    <Modal
      title={`サポート選択（メイン: ${mainKioku.japaneseName} / ${ELEMENT_JP[mainKioku.element]}・${ROLE_JP[mainKioku.role]}）`}
      onClose={onClose}
    >
      <div className="modal-filters">
        <div className="filter-row">
          <input
            type="text"
            className="search-input"
            placeholder="キオク名・キャラ名（ほむら/暁美/マミ等）・サポート効果で検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <button
            type="button"
            className={`chip-btn ${matchedOnly ? 'active' : ''}`}
            onClick={() => setMatchedOnly((v) => !v)}
          >
            条件一致のみ
          </button>
          {currentSupportId && (
            <button type="button" className="btn btn-sm btn-danger" onClick={() => onSelect(null)}>
              サポートを外す
            </button>
          )}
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
          <span style={{ width: 8 }} />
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
          条件一致キオクを上部に表示しています。不一致キオクも装備可能（HP/ATK/DEF の 16% のみ加算・アビリティ無効）。
        </div>
        <div className="picker-grid kioku-grid">
          {items.map(({ kioku: c, matched, used }) => {
            const cond = c.skills.supportAbility?.supportCondition ?? null;
            return (
              <button
                key={c.id}
                type="button"
                className={`picker-card kioku-card ${matched ? 'matched' : ''} ${
                  used ? 'disabled-item' : ''
                }`}
                disabled={used}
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
                    {c.characterJapaneseName ?? c.character}
                  </div>
                  <div className="badges-row">
                    {c.unreleased && <span className="badge badge-unreleased">[未実装]</span>}
                    <span className="badge badge-role">★{c.rarity}</span>
                    <span className={`badge badge-el-${c.element}`}>{ELEMENT_JP[c.element]}</span>
                    {matched ? (
                      <span className="badge badge-ok">条件一致</span>
                    ) : (
                      <span className="badge badge-warn">条件: {cond ?? 'なし'}</span>
                    )}
                    {used && <span className="badge badge-warn">使用中</span>}
                  </div>
                  <div className="picker-desc" title={c.skills.supportAbility?.description}>
                    {formatSupportAbilitySummary(c)}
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
