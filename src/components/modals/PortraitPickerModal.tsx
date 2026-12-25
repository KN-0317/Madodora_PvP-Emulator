import { useMemo, useState } from 'react';
import { matchesPortraitQuery } from '../../core/searchText';
import type { GameDatabase, Kioku, Portrait } from '../../core/types';
import {
  compareCuratedPortraits,
  comparePortraitsForCategory,
  CURATED_EFFECT_GROUPS,
  CURATED_PORTRAITS,
  formatConditionBadge,
  formatPortraitShortTags,
  getCuratedPortraitMeta,
  getPortraitAbilityTextJa,
  getPortraitCategoryBuffScore,
  matchesCuratedCategory,
  matchesPortraitCategory,
  PORTRAIT_CATEGORIES,
  type CuratedEffectGroupMeta,
  type PortraitCategoryId,
} from '../../core/portraitCategories';
import { getImageUrl } from '../../data/loader';
import { Modal } from './Modal';

interface PortraitPickerModalProps {
  db: GameDatabase;
  mainKioku: Kioku;
  usedIds: Set<string>;
  currentPortraitId: string | null;
  onSelect: (portrait: Portrait | null) => void;
  onClose: () => void;
}

export function PortraitPickerModal({
  db,
  mainKioku,
  usedIds,
  currentPortraitId,
  onSelect,
  onClose,
}: PortraitPickerModalProps) {
  const [query, setQuery] = useState('');
  const [onlyCurated, setOnlyCurated] = useState(true);
  // Default tab: スピード
  const [category, setCategory] = useState<PortraitCategoryId>('spd');
  // For defense tab tie-breaker: DEF for Defender role, HP otherwise
  const [defenseTieBreak, setDefenseTieBreak] = useState<'hp' | 'def'>(
    mainKioku.role === 'Defender' ? 'def' : 'hp',
  );

  const items = useMemo(() => {
    const filtered = db.portraits.filter((p) => {
      if (onlyCurated) {
        if (!matchesCuratedCategory(p, category)) return false;
      } else {
        if (!matchesPortraitCategory(p, category)) return false;
      }
      if (!matchesPortraitQuery(p, query)) return false;
      return true;
    });

    filtered.sort((a, b) =>
      onlyCurated
        ? compareCuratedPortraits(a, b, category, mainKioku, usedIds, defenseTieBreak)
        : comparePortraitsForCategory(a, b, category, mainKioku, usedIds, defenseTieBreak),
    );

    return filtered.map((p) => ({
      portrait: p,
      score: getPortraitCategoryBuffScore(p, category, mainKioku),
      used: usedIds.has(p.id),
      curatedMeta: getCuratedPortraitMeta(p.id),
    }));
  }, [db.portraits, mainKioku, query, category, usedIds, defenseTieBreak, onlyCurated]);

  const showGrouped = onlyCurated && (category === 'all' || category === 'defense');
  const groupedSections = useMemo(() => {
    if (!showGrouped) return null;
    const sections: Array<{ group: CuratedEffectGroupMeta; entries: typeof items }> = [];
    for (const group of CURATED_EFFECT_GROUPS) {
      if (category !== 'all' && group.category !== category) continue;
      const entries = items.filter((item) => item.curatedMeta?.group === group.id);
      if (entries.length > 0) {
        sections.push({ group, entries });
      }
    }
    return sections;
  }, [showGrouped, category, items]);

  const sortHint = onlyCurated
    ? 'ソート順: ★よく使う → ◯たまに使う → 条件一致 → 効果/ステ順'
    : category === 'offense'
      ? 'ソート順: 条件一致 → ATK ↓ → HP ↓ → DEF ↓ → バフ割合 ↓'
      : category === 'defense'
        ? `ソート順: 条件一致 → ${
            defenseTieBreak === 'def' ? 'DEF ↓ → HP ↓' : 'HP ↓ → DEF ↓'
          } → バフ割合 ↓`
        : 'ソート順: 条件一致 → バフ割合 ↓ → ATK ↓';

  const renderPortraitCard = ({ portrait: p, score, used, curatedMeta }: (typeof items)[number]) => {
    const tags = formatPortraitShortTags(p);
    const firstCond = p.ability.effects.find((e) => e.condition)?.condition ?? null;
    const condLabel = formatConditionBadge(firstCond);
    const isMatched = score.hasMatchedEffect;
    const isDef = category === 'defense';
    return (
      <button
        key={p.id}
        type="button"
        className={`picker-card portrait-card ${isMatched ? 'matched' : ''} ${
          used ? 'disabled-item' : ''
        }`}
        disabled={used}
        onClick={() => onSelect(p)}
      >
        <img
          className="portrait-big-thumb"
          src={getImageUrl(p.image.webpPath, p.image.localPath)}
          alt={p.japaneseName ?? p.name}
          loading="lazy"
        />
        <div className="picker-info">
          <div className="picker-name" title={p.name}>
            {p.japaneseName ?? p.name}
          </div>
          <div className="picker-sub tabular">
            <span className={isDef && defenseTieBreak === 'hp' ? 'stat-emph-def' : ''}>
              HP {p.statsMax.hp}
            </span>{' '}
            /{' '}
            <span className={!isDef ? 'stat-emph' : ''}>ATK {p.statsMax.atk}</span> /{' '}
            <span className={isDef && defenseTieBreak === 'def' ? 'stat-emph-def' : ''}>
              DEF {p.statsMax.def}
            </span>
          </div>
          <div className="badges-row">
            {curatedMeta?.tier === 'favorite' && (
              <span className="badge badge-fav">★よく使う</span>
            )}
            {curatedMeta?.tier === 'occasional' && (
              <span className="badge badge-occ">◯たまに使う</span>
            )}
            {curatedMeta?.note && <span className="badge badge-warn">{curatedMeta.note}</span>}
            {tags.map((t) => (
              <span key={t} className="badge badge-role">
                {t}
              </span>
            ))}
            {condLabel && (
              <span className={`badge ${isMatched ? 'badge-ok' : 'badge-warn'}`}>
                {condLabel}限定
              </span>
            )}
            {used && <span className="badge badge-warn">使用中</span>}
          </div>
          <div className="picker-desc" title={p.ability.text}>
            {getPortraitAbilityTextJa(p)}
          </div>
        </div>
      </button>
    );
  };

  return (
    <Modal title={`ポートレイト選択（メイン: ${mainKioku.japaneseName}）`} onClose={onClose}>
      <div className="modal-filters">
        <div className="filter-row">
          <input
            type="text"
            className="search-input"
            placeholder="ポートレイト名（日本語/英語）・効果テキストで検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {currentPortraitId && (
            <button type="button" className="btn btn-sm btn-danger" onClick={() => onSelect(null)}>
              ポートレイトを外す
            </button>
          )}
        </div>
        <div className="filter-row">
          <button
            type="button"
            className={`chip-btn ${onlyCurated ? 'active' : ''}`}
            onClick={() => setOnlyCurated(true)}
          >
            ★よく使うのみ ({CURATED_PORTRAITS.length})
          </button>
          <button
            type="button"
            className={`chip-btn ${!onlyCurated ? 'active' : ''}`}
            onClick={() => setOnlyCurated(false)}
          >
            すべて表示 ({db.portraits.length})
          </button>
          <span className="hint-text" style={{ margin: '0 4px' }}>
            |
          </span>
          {PORTRAIT_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`chip-btn ${category === cat.id ? 'active' : ''}`}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
          {category === 'defense' && (
            <>
              <span className="hint-text" style={{ marginLeft: 8 }}>
                優先ステ:
              </span>
              <button
                type="button"
                className={`chip-btn ${defenseTieBreak === 'hp' ? 'active' : ''}`}
                onClick={() => setDefenseTieBreak('hp')}
              >
                HP順
              </button>
              <button
                type="button"
                className={`chip-btn ${defenseTieBreak === 'def' ? 'active' : ''}`}
                onClick={() => setDefenseTieBreak('def')}
              >
                DEF順
              </button>
            </>
          )}
        </div>
      </div>
      <div className="modal-body">
        <div className="hint-text" style={{ marginBottom: 10 }}>
          表示中: {items.length} 件 / {onlyCurated ? CURATED_PORTRAITS.length : db.portraits.length} 件　|　
          {sortHint}
          {onlyCurated && query.trim() && items.length === 0 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginLeft: 10 }}
              onClick={() => setOnlyCurated(false)}
            >
              全 {db.portraits.length} 件から検索
            </button>
          )}
        </div>
        {onlyCurated && items.length === 0 && !query.trim() ? (
          <div className="hint-text" style={{ padding: '24px 8px' }}>
            このカテゴリに「よく使う」登録されたポートレイトはありません。
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginLeft: 10 }}
              onClick={() => setOnlyCurated(false)}
            >
              全 {db.portraits.length} 件を表示
            </button>
          </div>
        ) : groupedSections ? (
          <div className="portrait-groups-wrap">
            {groupedSections.map(({ group, entries }) => (
              <section key={group.id} className="portrait-group-section">
                <h3 className="portrait-group-heading">
                  {group.label} <span className="hint-text">({entries.length})</span>
                </h3>
                <div className="picker-grid portraits">{entries.map(renderPortraitCard)}</div>
              </section>
            ))}
          </div>
        ) : (
          <div className="picker-grid portraits">{items.map(renderPortraitCard)}</div>
        )}
      </div>
    </Modal>
  );
}
