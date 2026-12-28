import type {
  BattleEvent,
  BattleModifierSnapshot,
  BattleUnitSnapshot,
} from '../core/battle';

export interface FormattedModifierChip {
  label: string;
  sourceShort?: string;
  tooltip: string;
  tone: 'buff' | 'debuff' | 'ailment' | 'unique';
}

const ELEMENT_SHORT_JP: Record<string, string> = {
  Flame: '火',
  Aqua: '水',
  Forest: '木',
  Light: '光',
  Dark: '闇',
  Void: '無',
};

export interface FormattedEventLine {
  icon: string;
  tone:
    | 'neutral'
    | 'action'
    | 'ultimate'
    | 'extra'
    | 'damage'
    | 'heal'
    | 'barrier'
    | 'break'
    | 'haste'
    | 'slow'
    | 'status'
    | 'resist'
    | 'ko'
    | 'resource';
  text: string;
  isResourceNoise: boolean;
}

const OPCODE_LABELS: Record<string, { short: string; isPct?: boolean }> = {
  UP_ATK_RATIO: { short: 'ATK+', isPct: true },
  UP_ATK_ACCUM_RATIO: { short: 'ATK+', isPct: true },
  UP_ATK_FIXED: { short: 'ATK+' },
  DWN_ATK_RATIO: { short: 'ATK-', isPct: true },
  UP_DEF_RATIO: { short: 'DEF+', isPct: true },
  UP_DEF_ACCUM_RATIO: { short: 'DEF+', isPct: true },
  UP_DEF_FIXED: { short: 'DEF+' },
  DWN_DEF_RATIO: { short: 'DEF-', isPct: true },
  DWN_DEF_ACCUM_RATIO: { short: 'DEF-', isPct: true },
  UP_HP_RATIO: { short: 'HP+', isPct: true },
  UP_HP_FIXED: { short: 'HP+' },
  UP_SPD_RATIO: { short: 'SPD+', isPct: true },
  UP_SPD_ACCUM_RATIO: { short: 'SPD+', isPct: true },
  UP_SPD_FIXED: { short: 'SPD+' },
  DWN_SPD_RATIO: { short: 'SPD-', isPct: true },
  UP_CTR_FIXED: { short: 'クリ率+', isPct: true },
  UP_CTR_RATIO: { short: 'クリ率+', isPct: true },
  UP_CTR_ACCUM_RATIO: { short: 'クリ率+', isPct: true },
  UP_RCV_CTR_RATIO: { short: '被クリ率+', isPct: true },
  UP_CTD_FIXED: { short: 'クリダメ+', isPct: true },
  UP_CTD_RATIO: { short: 'クリダメ+', isPct: true },
  UP_CTD_ACCUM_RATIO: { short: 'クリダメ+', isPct: true },
  UP_GIV_DMG_RATIO: { short: '与ダメ+', isPct: true },
  UP_GIV_DMG_ACCUM_RATIO: { short: '与ダメ+', isPct: true },
  UP_ELEMENT_DMG_RATE_RATIO: { short: '属性与ダメ+', isPct: true },
  UP_WEAK_ELEMENT_DMG_RATIO: { short: '弱点与ダメ+', isPct: true },
  UP_RCV_DMG_RATIO: { short: '被ダメ+', isPct: true },
  UP_AIM_RCV_DMG_RATIO: { short: '被ダメ+', isPct: true },
  DWN_RCV_DMG_RATIO: { short: '被ダメ-', isPct: true },
  UP_EP_RECOVER_RATE_RATIO: { short: 'MP効率+', isPct: true },
  UP_HEAL_RATE_RATIO: { short: '回復量+', isPct: true },
  UP_BREAK_EFFECT: { short: 'BG効率+', isPct: true },
  UP_BREAK_DAMAGE_RECEIVE_RATIO: { short: 'ブレイクボーナス増加+', isPct: true },
  UP_GIV_BREAK_POINT_DMG_FIXED: { short: 'BG削減+' },
  UP_RCV_BREAK_POINT_DMG_RATIO: { short: '被BG削減+', isPct: true },
  UP_GIV_SLIP_DMG_RATIO: { short: '継続ダメ+', isPct: true },
  UP_ABNORMAL_HIT_RATE_RATIO: { short: '異常命中+', isPct: true },
  UP_DEBUFF_HIT_RATE_RATIO: { short: 'デバフ命中+', isPct: true },
  UP_ABNORMAL_RESIST_RATIO: { short: '異常耐性+', isPct: true },
  UP_DEBUFF_RESIST_RATIO: { short: 'デバフ耐性+', isPct: true },
  UP_BUFF_EFFECT_VALUE: { short: 'バフ効果+', isPct: true },
  UP_DEBUFF_EFFECT_VALUE: { short: 'デバフ効果+', isPct: true },
  CONTINUOUS_RECOVERY: { short: 'リジェネ', isPct: true },
  SHIELD: { short: '軽減シールド', isPct: true },
  ADDITIONAL_DAMAGE: { short: '追撃ダメ', isPct: true },
  TSUBAME_LINK: { short: '追撃リンク', isPct: true },
  CURSE_ATK: { short: '呪い', isPct: true },
  BURN_ATK: { short: '燃焼', isPct: true },
  STUN: { short: '気絶' },
  WEAKNESS: { short: '衰弱' },
  CUTOUT: { short: 'カットアウト' },
  REFLECTION_RATIO: { short: '反射', isPct: true },
  DWN_ELEMENT_RESIST_ACCUM_RATIO: { short: '属性耐性-', isPct: true },
};

const STATUS_NAMES: Record<string, string> = {
  CURSE_ATK: '呪い',
  BURN_ATK: '燃焼',
  STUN: '気絶',
  WEAKNESS: '衰弱',
  DWN_ATK_RATIO: 'ATK低下',
  DWN_DEF_RATIO: 'DEF低下',
  DWN_DEF_ACCUM_RATIO: 'DEF低下',
  DWN_SPD_RATIO: 'SPD低下',
  UP_RCV_DMG_RATIO: '被ダメ増加',
  UP_AIM_RCV_DMG_RATIO: '属性被ダメ増加',
  UP_RCV_BREAK_POINT_DMG_RATIO: '被BG削減増加',
  DWN_ELEMENT_RESIST_ACCUM_RATIO: '属性耐性低下',
  SLOW: '行動順低下',
};

const MP_LABEL_JP: Record<string, string> = {
  basic_mp: '通常攻撃',
  skill_mp: '戦闘スキル',
  ult_mp: '必殺技後',
  hit_mp: '被弾',
  dot_mp: '継続ダメ被弾',
  kill_mp: '撃破',
};

function formatCompactNumber(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, '');
}

function unitShortName(
  uid: string | undefined,
  unitByUid: Map<string, BattleUnitSnapshot>,
): string {
  if (!uid) return '';
  const u = unitByUid.get(uid);
  if (!u) return uid;
  const sideLabel = u.side === 'ally' ? '味方' : '相手';
  return `${sideLabel}#${u.position} ${u.characterJapaneseName}`;
}

export function formatModifierChip(mod: BattleModifierSnapshot): FormattedModifierChip {
  const isUnique =
    mod.opcode === 'CUTOUT' ||
    mod.opcode === 'UNIQUE_BUFF' ||
    mod.opcode === 'UNIQUE_BUFF_ACCUM' ||
    mod.opcode === 'UNIQUE_DEBUFF' ||
    mod.opcode === 'UNIQUE_DEBUFF_ACCUM';

  const tone: FormattedModifierChip['tone'] =
    mod.category === 'ailment'
      ? 'ailment'
      : mod.category === 'debuff'
        ? 'debuff'
        : isUnique
          ? 'unique'
          : 'buff';

  let baseLabel: string;
  if (mod.opcode === 'CUTOUT') {
    baseLabel = 'カットアウト';
  } else if (mod.opcode.startsWith('UNIQUE_')) {
    baseLabel = mod.uniqueStateName || mod.opcode;
  } else {
    const info = OPCODE_LABELS[mod.opcode];
    if (info) {
      const totalAmt = mod.amount * mod.stacks;
      let prefix = info.short;
      if (
        mod.element &&
        (mod.opcode === 'UP_AIM_RCV_DMG_RATIO' ||
          mod.opcode === 'DWN_ELEMENT_RESIST_ACCUM_RATIO' ||
          mod.opcode === 'UP_ELEMENT_DMG_RATE_RATIO')
      ) {
        const elJp = ELEMENT_SHORT_JP[mod.element] ?? mod.element;
        prefix = `${elJp}${info.short.replace(/^属性/, '')}`;
      }
      if (mod.opcode === 'STUN' || mod.opcode === 'WEAKNESS') {
        baseLabel = prefix;
      } else if (totalAmt > 0) {
        baseLabel = `${prefix}${formatCompactNumber(totalAmt)}${info.isPct ? '%' : ''}`;
      } else {
        baseLabel = prefix;
      }
    } else {
      baseLabel = mod.opcode;
    }
  }

  const suffixes: string[] = [];
  if (mod.stacks > 1 && mod.opcode.startsWith('UNIQUE_')) {
    suffixes.push(`×${mod.stacks}`);
  }
  if (mod.remainingTurns !== null) {
    suffixes.push(`${mod.remainingTurns}T`);
  }
  if (mod.remainingHits !== null) {
    suffixes.push(`${mod.remainingHits}回`);
  }

  const label = suffixes.length > 0 ? `${baseLabel} ${suffixes.join('/')}` : baseLabel;
  const tooltipParts = [
    `[${mod.sourceLabel}]`,
    `効果: ${mod.opcode}${mod.uniqueStateName ? ` (${mod.uniqueStateName})` : ''}`,
    `数値: ${formatCompactNumber(mod.amount)} × ${mod.stacks}スタック`,
  ];
  if (mod.remainingTurns !== null) tooltipParts.push(`残りターン: ${mod.remainingTurns}`);
  if (mod.remainingHits !== null) tooltipParts.push(`残り回数: ${mod.remainingHits}`);

  return {
    label,
    sourceShort: mod.sourceShortName || undefined,
    tooltip: tooltipParts.join('\n'),
    tone,
  };
}

export function formatBattleEventLine(
  ev: BattleEvent,
  unitByUid: Map<string, BattleUnitSnapshot>,
): FormattedEventLine {
  const actor = unitShortName(ev.actorUid, unitByUid);
  const target = unitShortName(ev.targetUid, unitByUid);

  switch (ev.type) {
    case 'battle_start':
      return { icon: '🚩', tone: 'neutral', text: 'バトル開始（開幕パッシブ発動）', isResourceNoise: false };
    case 'turn_start':
      return { icon: '▶', tone: 'neutral', text: `${actor} のターン開始`, isResourceNoise: false };
    case 'action': {
      const kind = ev.skillType === 'Battle Skill' ? '戦闘スキル' : '通常攻撃';
      const tgt = target && ev.targetUid !== ev.actorUid ? ` → ${target}` : '';
      return {
        icon: ev.skillType === 'Battle Skill' ? '✨' : '⚔',
        tone: 'action',
        text: `${actor} が${kind}${ev.label ? `「${ev.label}」` : ''}${tgt}`,
        isResourceNoise: false,
      };
    }
    case 'ultimate': {
      const tgt = target && ev.targetUid !== ev.actorUid ? ` → ${target}` : '';
      return {
        icon: '🌟',
        tone: 'ultimate',
        text: `${actor} が必殺技${ev.label ? `「${ev.label}」` : ''}${tgt}`,
        isResourceNoise: false,
      };
    }
    case 'follow_up':
      return {
        icon: '🔁',
        tone: 'action',
        text: `${actor} の追撃 → ${target}`,
        isResourceNoise: false,
      };
    case 'extra_turn':
      return {
        icon: '⚡',
        tone: 'extra',
        text: `${actor} の追加ターン発動`,
        isResourceNoise: false,
      };
    case 'damage':
    case 'additional_damage':
    case 'dot': {
      const dmg = ev.value ?? 0;
      const absorbed = ev.barrierAbsorbed ?? 0;
      const critTag = ev.isCrit ? ' [CRIT]' : '';
      const kindTag =
        ev.type === 'dot'
          ? `継続ダメ(${STATUS_NAMES[ev.label ?? ''] ?? ev.label ?? 'DoT'})`
          : ev.type === 'additional_damage'
            ? ev.label === 'reflection'
              ? '反射ダメ'
              : ev.label === 'break_damage'
                ? 'ブレイクダメ'
                : '追加ダメ'
            : 'ダメージ';
      const dmgPart =
        absorbed > 0 && dmg > 0
          ? `${dmg.toLocaleString('ja-JP')}（バリア吸収 ${absorbed.toLocaleString('ja-JP')} / 計 ${(dmg + absorbed).toLocaleString('ja-JP')}）`
          : absorbed > 0
            ? `0（バリア吸収 ${absorbed.toLocaleString('ja-JP')}）`
            : `${dmg.toLocaleString('ja-JP')}`;
      const altCritTag =
        ev.isCrit && ev.nonCritDamage !== undefined
          ? `〔非クリ時: ${ev.nonCritDamage.toLocaleString('ja-JP')}〕`
          : !ev.isCrit && ev.critDamage !== undefined
            ? `〔クリ時: ${ev.critDamage.toLocaleString('ja-JP')}〕`
            : '';
      return {
        icon: ev.type === 'dot' ? '🟣' : ev.isCrit ? '💥' : '•',
        tone: 'damage',
        text: `${target} に ${kindTag} ${dmgPart}${critTag}${altCritTag}`,
        isResourceNoise: false,
      };
    }
    case 'heal':
      return {
        icon: '💚',
        tone: 'heal',
        text: `${target} のHP +${(ev.value ?? 0).toLocaleString('ja-JP')}${ev.label === 'regen' ? '（リジェネ）' : ''}`,
        isResourceNoise: false,
      };
    case 'barrier':
      return {
        icon: '🛡',
        tone: 'barrier',
        text: `${target} にバリア ${(ev.value ?? 0).toLocaleString('ja-JP')}`,
        isResourceNoise: false,
      };
    case 'break':
      return {
        icon: '💔',
        tone: 'break',
        text: `${target} をブレイク！（行動順 -25%）`,
        isResourceNoise: false,
      };
    case 'break_recover':
      return {
        icon: '🔄',
        tone: 'break',
        text: `${actor} がブレイクから復帰`,
        isResourceNoise: false,
      };
    case 'haste': {
      let scope = target;
      if (!scope && ev.detail) {
        const [side, cnt] = ev.detail.split(':');
        scope = `${side === 'ally' ? '味方' : '相手'}${cnt}体`;
      }
      return {
        icon: '⏩',
        tone: 'haste',
        text: `${scope || '対象'} の行動順 +${formatCompactNumber(ev.value ?? 0)}%（${ev.label ?? ''}）`,
        isResourceNoise: false,
      };
    }
    case 'slow':
      return {
        icon: '⏪',
        tone: 'slow',
        text: `${target} の行動順 -${formatCompactNumber(ev.value ?? 0)}%`,
        isResourceNoise: false,
      };
    case 'mp': {
      const reason = ev.label ? (MP_LABEL_JP[ev.label] ?? ev.label) : '';
      return {
        icon: '🔹',
        tone: 'resource',
        text: `${target} のMP +${ev.value ?? 0}${reason ? `（${reason}）` : ''}`,
        isResourceNoise: true,
      };
    }
    case 'sp': {
      const sideLabel = ev.detail === 'ally' ? '味方' : ev.detail === 'enemy' ? '相手' : '';
      return {
        icon: '✦',
        tone: 'resource',
        text: `${sideLabel}SP +${ev.value ?? 0}`,
        isResourceNoise: true,
      };
    }
    case 'status_apply':
      return {
        icon: '⚠',
        tone: 'status',
        text: `${target} に ${STATUS_NAMES[ev.label ?? ''] ?? ev.label ?? '状態'} 付与`,
        isResourceNoise: false,
      };
    case 'status_resist':
      return {
        icon: '🚫',
        tone: 'resist',
        text: `${target} が ${STATUS_NAMES[ev.label ?? ''] ?? ev.label ?? '状態'} を耐性で回避`,
        isResourceNoise: false,
      };
    case 'status_remove':
      return {
        icon: '✨',
        tone: 'neutral',
        text: `${target} の ${ev.label ?? '状態'} を解除`,
        isResourceNoise: false,
      };
    case 'stun_skip':
      return {
        icon: '💫',
        tone: 'status',
        text: `${actor} は気絶のため行動不能`,
        isResourceNoise: false,
      };
    case 'ko':
      return {
        icon: '☠',
        tone: 'ko',
        text: `${target} が戦闘不能！`,
        isResourceNoise: false,
      };
    case 'battle_end':
      return {
        icon: '🏁',
        tone: 'neutral',
        text: `バトル終了（${ev.label ?? ''}）`,
        isResourceNoise: false,
      };
  }
}
