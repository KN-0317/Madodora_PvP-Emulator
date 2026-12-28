import type { GameDatabase, PartyPreset } from '../core/types';
import {
  getEffectiveHeartphialLevel,
  getEffectiveKiokuLevel,
  getEffectiveMagicLevel,
  isMaxGrowth,
} from '../core/kiokuGrowth';
import { serializeParty } from '../core/serialization';
import type { BattleResult, BattleSide, BattleStepKind, BattleUnitSnapshot } from '../core/battle';
import { formatBattleEventLine, formatModifierChip } from './battleLogFormatter';
import { ROLE_JP } from './labels';

export interface LossSearchRunInfo {
  seed: number;
  turnsExecuted: number;
  phase: number;
  totalAV: number;
  allySurvivors: number;
  allyHpRatioPct: number;
  winner: BattleSide;
  endReason: BattleResult['endReason'];
}

export interface LossSearchSummary {
  status: 'found_loss' | 'all_wins' | 'cancelled';
  tried: number;
  winCount: number;
  elapsedMs: number;
  avgTurns: number;
  avgPhase: number;
  minPhase: number;
  maxPhase: number;
  phaseCounts: Record<number, number>;
  avgWinHpPct: number | null;
  minWinHpPct: number | null;
  maxWinHpPct: number | null;
  lossRun: LossSearchRunInfo | null;
  longestRun: LossSearchRunInfo | null;
  maxPhaseRun: LossSearchRunInfo | null;
  lowestHpWinRun: LossSearchRunInfo | null;
}

const LOSS_SEARCH_STATUS_JP: Record<LossSearchSummary['status'], string> = {
  found_loss: '敗北Seed発見',
  all_wins: '全勝（敗北Seedなし）',
  cancelled: '途中中止（探索分まで全勝）',
};

const LOSS_SEARCH_STATUS_FILE_TAG: Record<LossSearchSummary['status'], string> = {
  found_loss: 'loss',
  all_wins: 'allwin',
  cancelled: 'cancel',
};

const END_REASON_JP: Record<BattleResult['endReason'], string> = {
  elimination: '全滅',
  timeout: '時間切れ（15フェイズ経過・防衛勝利）',
  turn_limit: 'ターン上限到達（防衛勝利）',
};

const STEP_KIND_JP: Record<BattleStepKind, string> = {
  initial: '開幕前',
  battle_start: '開幕',
  follow_up: '追撃',
  dot: 'DoT',
  stun_skip: '気絶',
  ultimate: '必殺',
  action: '行動',
  extra_turn: '⚡追加行動',
  timeout: '終了',
};

function sanitizePart(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  return cleaned || 'party';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildBattleLogFilename(
  allyName: string,
  enemyName: string,
  seed: number,
  now: Date = new Date(),
): string {
  const ts = [
    now.getFullYear(),
    pad2(now.getMonth() + 1),
    pad2(now.getDate()),
  ].join('') + '_' + [
    pad2(now.getHours()),
    pad2(now.getMinutes()),
    pad2(now.getSeconds()),
  ].join('');
  return `${ts}_${sanitizePart(allyName)}_vs_${sanitizePart(enemyName)}_seed${seed}.md`;
}

function formatPartyTable(title: string, party: PartyPreset, db: GameDatabase): string[] {
  const lines = [
    `### ${title}: ${party.name}`,
    '',
    '| 枠 | キオク（キャラ / ロール / 必殺Lv） | ポートレイト | サポート | 晶花（ブースト） |',
    '|---|---|---|---|---|',
  ];

  for (let i = 0; i < 5; i++) {
    const slot = party.slots[i];
    if (!slot) {
      lines.push(`| #${i + 1} | （空） | - | - | - |`);
      continue;
    }
    const main = db.charactersById.get(slot.kiokuId);
    const charName = main?.characterJapaneseName ?? main?.character ?? '';
    const roleName = main ? ROLE_JP[main.role] : '';
    const growthParts: string[] = [];
    if (!isMaxGrowth(slot)) {
      const lv = getEffectiveKiokuLevel(slot.level);
      const ml = getEffectiveMagicLevel(slot.magicLevel);
      const hf = getEffectiveHeartphialLevel(slot.heartphialLevel);
      if (lv < 160) growthParts.push(`Lv.${lv}`);
      if (ml < 140) growthParts.push(`魔${ml}`);
      if (hf < 50) growthParts.push(`心${hf}`);
    }
    const growthText = growthParts.length > 0 ? ` / ${growthParts.join(' ')}` : '';
    const lvText =
      slot.specialAttackLevel !== undefined && slot.specialAttackLevel < 10
        ? ` / 必殺Lv.${slot.specialAttackLevel}`
        : '';
    const mainCell = main
      ? `${main.japaneseName}（${charName} / ${roleName} / A${slot.ascension}${growthText}${lvText}）`
      : slot.kiokuId;

    const portrait = slot.portraitId ? db.portraitsById.get(slot.portraitId) : null;
    const portraitCell = portrait ? (portrait.japaneseName ?? portrait.name) : '-';

    const support = slot.support ? db.charactersById.get(slot.support.kiokuId) : null;
    const supGrowthParts: string[] = [];
    if (slot.support && !isMaxGrowth(slot.support, true)) {
      const slv = getEffectiveKiokuLevel(slot.support.level);
      const sml = getEffectiveMagicLevel(slot.support.magicLevel);
      const shf = getEffectiveHeartphialLevel(slot.support.heartphialLevel);
      if (slv < 160) supGrowthParts.push(`Lv.${slv}`);
      if (sml < 140) supGrowthParts.push(`魔${sml}`);
      if (shf < 50) supGrowthParts.push(`心${shf}`);
      if (slot.support.ascension < 5) supGrowthParts.push(`A${slot.support.ascension}`);
    }
    const supGrowthText = supGrowthParts.length > 0 ? ` / ${supGrowthParts.join(' ')}` : '';
    const supportCell = support
      ? `${support.japaneseName}（${support.characterJapaneseName ?? support.character}${supGrowthText}）`
      : '-';

    const crystalCell =
      slot.crystals.length === 0
        ? '-'
        : slot.crystals
            .map((c) => {
              const name =
                c.type === 'unique'
                  ? `EX:${main?.skills.uniqueCrystalis?.japaneseName ?? '固有EX'}`
                  : db.sharedCrystalsById.get(c.id)?.japaneseName ?? c.id;
              const boosts = c.boosts
                .map((bid) => db.boostsById.get(bid)?.japaneseName ?? bid)
                .join(', ');
              return boosts ? `${name}[${boosts}]` : name;
            })
            .join(' / ');

    lines.push(`| #${slot.position} | ${mainCell} | ${portraitCell} | ${supportCell} | ${crystalCell} |`);
  }

  lines.push('');
  return lines;
}

function formatUnitStateCell(u: BattleUnitSnapshot): string {
  if (!u.alive) return 'KO';
  const tags: string[] = [];
  if (u.isBroken) tags.push(`BREAK(${u.breakBonusPct}%)`);
  if (u.magicMax > 0) tags.push(`魔力${u.magic}/${u.magicMax}`);
  if (u.countMax > 0) tags.push(`カウント${u.countPoint}/${u.countMax}`);
  for (const mod of u.activeModifiers) {
    const chip = formatModifierChip(mod);
    tags.push(chip.sourceShort ? `${chip.label}[${chip.sourceShort}]` : chip.label);
  }
  return tags.length > 0 ? tags.join(' / ') : '-';
}

export function buildBattleLogMarkdown(params: {
  db: GameDatabase;
  allyParty: PartyPreset;
  enemyParty: PartyPreset;
  result: BattleResult;
  savedAt?: Date;
}): string {
  const { db, allyParty, enemyParty, result, savedAt = new Date() } = params;
  const steps = result.steps ?? [];
  const lastStepIndex = Math.max(0, steps.length - 1);
  const allyUnits = result.units.filter((u) => u.side === 'ally');
  const allyMaxHpTotal = allyUnits.reduce((sum, u) => sum + u.maxHp, 0);
  const allyHpTotal = allyUnits.reduce((sum, u) => sum + Math.max(0, u.hp), 0);
  const allyHpRatioPct = allyMaxHpTotal > 0 ? (allyHpTotal / allyMaxHpTotal) * 100 : 0;

  const lines: string[] = [
    `# 模擬戦ログ: ${allyParty.name} vs ${enemyParty.name}`,
    '',
    '## 1. 対戦サマリー',
    '',
    `- **保存日時**: ${savedAt.toISOString()}`,
    `- **Seed**: \`${result.seed}\``,
    `- **勝者**: ${result.winner === 'ally' ? '味方（攻撃側）' : '相手（防衛側）'}`,
    `- **決着理由**: ${END_REASON_JP[result.endReason]}`,
    `- **決着 Phase**: ${result.phase} / 15`,
    `- **経過 AV**: ${result.totalAV.toFixed(3)}`,
    `- **総ステップ数**: ${lastStepIndex}`,
    `- **生存数**: 味方 ${result.allySurvivors} / 相手 ${result.enemySurvivors}`,
    `- **味方残HP率**: ${allyHpRatioPct.toFixed(1)}% (${allyHpTotal} / ${allyMaxHpTotal})`,
    '',
    '## 2. 対戦パーティ',
    '',
    ...formatPartyTable('味方（攻撃側）', allyParty, db),
    ...formatPartyTable('相手（防衛側）', enemyParty, db),
    `## 3. 全ステップ手順（Step 0 〜 Step ${lastStepIndex}）`,
    '',
  ];

  for (const step of steps) {
    const unitByUid = new Map(step.units.map((u) => [u.uid, u]));
    const kindLabel = STEP_KIND_JP[step.kind] ?? step.kind;
    const deltaStr = step.deltaAV > 0 ? ` (+${step.deltaAV.toFixed(3)})` : '';
    lines.push(
      `### Step ${step.stepIndex} [${kindLabel}] Phase ${step.phase} | AV ${step.totalAV.toFixed(3)}${deltaStr} | SP 味方:${step.sp.ally}/6 相手:${step.sp.enemy}/6`,
    );
    lines.push('');

    if (step.actorName) {
      const sideLabel = step.actorSide === 'ally' ? '味方' : '相手';
      lines.push(`**${sideLabel} ${step.actorName}**: ${step.actionSummary}`);
    } else {
      lines.push(`**${step.actionSummary}**`);
    }
    if (step.pendingExtraTurnUids.length > 0) {
      const names = step.pendingExtraTurnUids
        .map((uid) => {
          const u = unitByUid.get(uid);
          return u ? `${u.side === 'ally' ? '味方' : '相手'}#${u.position} ${u.characterJapaneseName}` : uid;
        })
        .join(', ');
      lines.push(`- ⚡追加行動待機: ${names}`);
    }

    if (step.events.length > 0) {
      lines.push('');
      for (const ev of step.events) {
        const formatted = formatBattleEventLine(ev, unitByUid);
        lines.push(`- ${formatted.icon} ${formatted.text}`);
      }
    }

    lines.push('');
    lines.push('| 枠 | キオク | HP (バリア) | MP | BG | AV | SPD | 状態 |');
    lines.push('|---|---|---|---|---|---|---|---|');
    for (const u of step.units) {
      const sideShort = u.side === 'ally' ? '味' : '敵';
      const barrierText = u.barrier > 0 ? ` (🛡${u.barrier}${u.barrierTurns > 0 ? `/${u.barrierTurns}T` : ''})` : '';
      const mpText = u.isBpUnit ? 'BP制' : `${u.mp}/${u.maxMp}`;
      const bgText = u.isBroken ? `BREAK(${u.breakBonusPct}%)` : `${u.breakGauge}/${u.maxBreakGauge}`;
      lines.push(
        `| ${sideShort}#${u.position} | ${u.characterJapaneseName} | ${u.hp}/${u.maxHp}${barrierText} | ${mpText} | ${bgText} | ${u.av.toFixed(3)} | ${u.spd.toFixed(1)} | ${formatUnitStateCell(u)} |`,
      );
    }
    lines.push('');
  }

  const reproPayload = {
    seed: result.seed,
    ally: serializeParty(allyParty),
    enemy: serializeParty(enemyParty),
  };

  lines.push('## 4. 再現用データ（JSON）');
  lines.push('');
  lines.push('<details>');
  lines.push('<summary>再現用パーティ＆Seed JSON を開く</summary>');
  lines.push('');
  lines.push('```json');
  lines.push(JSON.stringify(reproPayload, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('</details>');
  lines.push('');

  return lines.join('\n');
}

export function buildLossSearchLogFilename(
  allyName: string,
  enemyName: string,
  tried: number,
  status: LossSearchSummary['status'],
  now: Date = new Date(),
): string {
  const ts =
    [now.getFullYear(), pad2(now.getMonth() + 1), pad2(now.getDate())].join('') +
    '_' +
    [pad2(now.getHours()), pad2(now.getMinutes()), pad2(now.getSeconds())].join('');
  return `${ts}_${sanitizePart(allyName)}_vs_${sanitizePart(enemyName)}_search${tried}_${LOSS_SEARCH_STATUS_FILE_TAG[status]}.md`;
}

export function buildLossSearchLogMarkdown(params: {
  db: GameDatabase;
  allyParty: PartyPreset;
  enemyParty: PartyPreset;
  summary: LossSearchSummary;
  savedAt?: Date;
}): string {
  const { db, allyParty, enemyParty, summary, savedAt = new Date() } = params;
  const lossCount = Math.max(0, summary.tried - summary.winCount);
  const winRatePct = summary.tried > 0 ? (summary.winCount / summary.tried) * 100 : 0;

  const phaseBreakdown = Object.entries(summary.phaseCounts)
    .map(([p, count]) => ({ phase: Number(p), count }))
    .sort((a, b) => a.phase - b.phase)
    .map(({ phase, count }) => `P${phase}: ${count}回`)
    .join(', ');

  const hpStatsText =
    summary.avgWinHpPct !== null && summary.minWinHpPct !== null && summary.maxWinHpPct !== null
      ? `平均 ${summary.avgWinHpPct.toFixed(2)}% / 最小 ${summary.minWinHpPct.toFixed(2)}% / 最大 ${summary.maxWinHpPct.toFixed(2)}%`
      : '-';

  const representativeRows: Array<{ label: string; run: LossSearchRunInfo }> = [];
  if (summary.lossRun) representativeRows.push({ label: '敗北', run: summary.lossRun });
  if (summary.longestRun) representativeRows.push({ label: '最長ターン', run: summary.longestRun });
  if (summary.maxPhaseRun) representativeRows.push({ label: '最大Phase', run: summary.maxPhaseRun });
  if (summary.lowestHpWinRun) representativeRows.push({ label: '勝利時最低残HP', run: summary.lowestHpWinRun });

  const lines: string[] = [
    `# 敗北探索サマリーログ: ${allyParty.name} vs ${enemyParty.name}`,
    '',
    '## 1. 探索サマリー',
    '',
    `- **保存日時**: ${savedAt.toISOString()}`,
    `- **結果ステータス**: ${LOSS_SEARCH_STATUS_JP[summary.status]}`,
    `- **試行数 / 勝敗 / 勝率**: ${summary.tried}戦（${summary.winCount}勝 ${lossCount}敗 / 勝率 ${winRatePct.toFixed(2)}%）`,
    `- **所要時間**: ${(summary.elapsedMs / 1000).toFixed(2)}s`,
    `- **平均ターン数**: ${summary.avgTurns.toFixed(2)}T`,
    `- **Phase統計**: 平均 ${summary.avgPhase.toFixed(2)}P / 最小 P${summary.minPhase} / 最大 P${summary.maxPhase}`,
    `- **Phase別件数**: ${phaseBreakdown || '-'}`,
    `- **勝利時味方残HP率**: ${hpStatsText}`,
    '',
    '## 2. 代表Seed一覧',
    '',
    '| 区分 | Seed | 結果 | ターン数 | Phase | 経過AV | 味方生存 | 残HP率 |',
    '|---|---|---|---|---|---|---|---|',
  ];

  for (const { label, run } of representativeRows) {
    const resultLabel = `${run.winner === 'ally' ? '味方勝' : '相手勝'} (${END_REASON_JP[run.endReason]})`;
    lines.push(
      `| ${label} | \`${run.seed}\` | ${resultLabel} | ${run.turnsExecuted}T | P${run.phase} | ${run.totalAV.toFixed(3)} | ${run.allySurvivors}体 | ${run.allyHpRatioPct.toFixed(2)}% |`,
    );
  }

  lines.push('');
  lines.push('## 3. 対戦パーティ');
  lines.push('');
  lines.push(...formatPartyTable('味方（攻撃側）', allyParty, db));
  lines.push(...formatPartyTable('相手（防衛側）', enemyParty, db));

  return lines.join('\n');
}
