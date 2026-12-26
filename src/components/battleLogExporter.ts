import type { GameDatabase, PartyPreset } from '../core/types';
import { serializeParty } from '../core/serialization';
import type { BattleResult, BattleStepKind, BattleUnitSnapshot } from '../core/battle';
import { formatBattleEventLine, formatModifierChip } from './battleLogFormatter';
import { ROLE_JP } from './labels';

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
    const lvText =
      slot.specialAttackLevel !== undefined && slot.specialAttackLevel < 10
        ? ` / 必殺Lv.${slot.specialAttackLevel}`
        : '';
    const mainCell = main
      ? `${main.japaneseName}（${charName} / ${roleName} / A${slot.ascension}${lvText}）`
      : slot.kiokuId;

    const portrait = slot.portraitId ? db.portraitsById.get(slot.portraitId) : null;
    const portraitCell = portrait ? (portrait.japaneseName ?? portrait.name) : '-';

    const support = slot.support ? db.charactersById.get(slot.support.kiokuId) : null;
    const supportCell = support
      ? `${support.japaneseName}（${support.characterJapaneseName ?? support.character}）`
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
    tags.push(formatModifierChip(mod).label);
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
