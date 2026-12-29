import { useMemo } from 'react';
import type { GameDatabase, PartyPreset, SpeedDebuffSource } from '../core/types';
import { calculateMatchupStats, getOpeningSpeedDebuffKiokus } from '../core/statCalculator';
import { buildCombinedTurnOrder } from '../core/turnOrder';
import { getImageUrl } from '../data/loader';
import { formatNumber } from './labels';

interface CombinedTurnOrderBarProps {
  db: GameDatabase;
  allyParty: PartyPreset;
  enemyParty: PartyPreset;
}

function formatDebuffSourcesSummary(sources: SpeedDebuffSource[]): string {
  return sources
    .map((s) => {
      const ampNote = s.debuffAmpPct > 0 ? ` [効果+${s.debuffAmpPct}%]` : '';
      return `${s.sourceLabel} -${s.effectivePct.toFixed(1).replace(/\.0$/, '')}%${ampNote}`;
    })
    .join(' / ');
}

export function CombinedTurnOrderBar({ db, allyParty, enemyParty }: CombinedTurnOrderBarProps) {
  const { entries, allyIncomingSpdDebuffs, enemyIncomingSpdDebuffs } = useMemo(() => {
    const matchup = calculateMatchupStats(allyParty, enemyParty, db);
    return {
      entries: buildCombinedTurnOrder(matchup.ally, matchup.enemy),
      allyIncomingSpdDebuffs: matchup.allyIncomingSpdDebuffs,
      enemyIncomingSpdDebuffs: matchup.enemyIncomingSpdDebuffs,
    };
  }, [db, allyParty, enemyParty]);

  const openingSpdDebuffers = useMemo(() => getOpeningSpeedDebuffKiokus(db), [db]);
  const debufferSummary = useMemo(
    () =>
      openingSpdDebuffers
        .map(
          (d) =>
            `${d.japaneseName}${d.viaFollowUp ? '（開幕追撃）' : ''}-${
              d.rawPct > 0 ? `${d.rawPct}%` : d.rawFlat
            }`,
        )
        .join('、'),
    [openingSpdDebuffers],
  );

  const allyDebuffTotal = allyIncomingSpdDebuffs.reduce((s, d) => s + d.effectivePct, 0);
  const enemyDebuffTotal = enemyIncomingSpdDebuffs.reduce((s, d) => s + d.effectivePct, 0);

  return (
    <section className="combined-turn-panel" aria-label="予想行動順（開幕・味方×相手）">
      <div className="combined-turn-header">
        <div className="combined-turn-title-row">
          <h2 className="combined-turn-title">予想行動順（開幕・行動値昇順）</h2>
          <span className="hint-text">
            {`左から順に行動します（開幕SPDデバフ・デバフ効果アップ補正を必中扱いで反映${
              debufferSummary ? `／対象: ${debufferSummary}` : ''
            }）`}
          </span>
        </div>
        <div className="combined-turn-legend">
          <span className="turn-legend-pill ally">味方: {allyParty.name}</span>
          <span className="turn-legend-pill enemy">相手: {enemyParty.name}</span>
        </div>
      </div>

      {(allyDebuffTotal > 0 || enemyDebuffTotal > 0) && (
        <div className="turn-debuff-summary">
          {allyDebuffTotal > 0 && (
            <div className="turn-debuff-chip ally">
              <strong>味方へのSPDデバフ -{allyDebuffTotal.toFixed(1).replace(/\.0$/, '')}%</strong>
              <span>（{formatDebuffSourcesSummary(allyIncomingSpdDebuffs)}）</span>
            </div>
          )}
          {enemyDebuffTotal > 0 && (
            <div className="turn-debuff-chip enemy">
              <strong>相手へのSPDデバフ -{enemyDebuffTotal.toFixed(1).replace(/\.0$/, '')}%</strong>
              <span>（{formatDebuffSourcesSummary(enemyIncomingSpdDebuffs)}）</span>
            </div>
          )}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="hint-text" style={{ padding: '10px 4px' }}>
          味方または相手のキオクを編成すると予想行動順が表示されます。
        </div>
      ) : (
        <div className="combined-turn-row">
          {entries.map((entry, idx) => {
            const kioku = db.charactersById.get(entry.kiokuId);
            if (!kioku) return null;
            const sideLabel = entry.side === 'ally' ? '味方' : '相手';
            const hasSpdDebuff = entry.spdDebuffRatioPct > 0 || entry.spdDebuffFlat > 0;
            const debuffTooltip = hasSpdDebuff
              ? `\nSPD内訳: バフ後 ${entry.buffedSpd.toFixed(2)} → デバフ後 ${entry.spd.toFixed(2)}\nデバフ: ${formatDebuffSourcesSummary(entry.spdDebuffSources)}`
              : '';
            return (
              <div
                key={`${entry.side}-${entry.position}-${entry.kiokuId}`}
                className={`turn-card ${entry.side}`}
                title={`${sideLabel} #${entry.position} ${kioku.japaneseName}（${kioku.characterJapaneseName ?? kioku.character}）\n先頭との差: +${entry.deltaFromFirstAV.toFixed(6)}（ゲーム内表示: ${entry.inGameDisplayAV}）\n初期行動値: ${entry.initialAV.toFixed(6)}\n基礎行動値: ${entry.baseAV.toFixed(6)}\nSPD: ${entry.spd.toFixed(2)}${debuffTooltip}\n開幕行動順上昇: ${entry.hastePct}%`}
              >
                <div className="turn-card-top">
                  <span className="turn-card-rank">{idx + 1}</span>
                  <div
                    className="turn-card-delta tabular"
                    title={`先頭との行動値差: +${entry.deltaFromFirstAV.toFixed(6)}（ゲーム内整数表示: ${entry.inGameDisplayAV}）`}
                  >
                    <span className="turn-card-ingame-av">{entry.inGameDisplayAV}</span>
                    <span className="turn-card-delta-raw">+{formatNumber(entry.deltaFromFirstAV, 3)}</span>
                  </div>
                  <span className={`turn-side-tag ${entry.side}`}>
                    {sideLabel} #{entry.position}
                  </span>
                </div>
                <div className="turn-card-art-wrap">
                  <img
                    className="turn-card-art"
                    src={getImageUrl(kioku.image.webpPath, kioku.image.localPath)}
                    alt={kioku.japaneseName}
                  />
                </div>
                <div className="turn-card-body">
                  <div className="turn-card-left">
                    <div className="turn-card-kioku" title={kioku.japaneseName}>
                      {kioku.unreleased && (
                        <span className="badge badge-unreleased" style={{ marginRight: 3 }}>
                          [未実装]
                        </span>
                      )}
                      {kioku.japaneseName}
                    </div>
                    <div
                      className="turn-card-char"
                      title={`${kioku.characterJapaneseName ?? kioku.character} (${kioku.character})`}
                    >
                      {kioku.characterJapaneseName ?? kioku.character}
                    </div>
                  </div>
                  <div className="turn-card-right tabular">
                    <div className="turn-card-av">
                      <span className="av-prefix">AV</span> {formatNumber(entry.initialAV, 3)}
                    </div>
                    <div className="turn-card-sub">
                      <span>SPD {formatNumber(entry.spd, 1)}</span>
                      {entry.hastePct > 0 && (
                        <span className="turn-card-haste">行動順+{entry.hastePct}%</span>
                      )}
                    </div>
                    {hasSpdDebuff && (
                      <div className="turn-card-debuff-badge">
                        {entry.spdDebuffRatioPct > 0
                          ? `SPD -${entry.spdDebuffRatioPct.toFixed(1).replace(/\.0$/, '')}%`
                          : `SPD -${entry.spdDebuffFlat.toFixed(1).replace(/\.0$/, '')}`}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
