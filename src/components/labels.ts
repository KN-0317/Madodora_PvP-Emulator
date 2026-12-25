import type { ElementType, RoleType, SlotComputedStats } from '../core/types';

export const ELEMENTS: ElementType[] = ['Flame', 'Aqua', 'Forest', 'Light', 'Dark', 'Void'];
export const ROLES: RoleType[] = ['Attacker', 'Breaker', 'Buffer', 'Debuffer', 'Defender', 'Healer'];

export const ELEMENT_JP: Record<ElementType, string> = {
  Flame: '火',
  Aqua: '水',
  Forest: '木',
  Light: '光',
  Dark: '闇',
  Void: '無',
};

export const ROLE_JP: Record<RoleType, string> = {
  Attacker: 'アタッカー',
  Breaker: 'ブレイカー',
  Buffer: 'バッファー',
  Debuffer: 'デバッファー',
  Defender: 'ディフェンダー',
  Healer: 'ヒーラー',
};

export const BOOST_STAT_ORDER = [
  'spd',
  'atk',
  'def',
  'max_hp',
  'crit_rate',
  'crit_dmg',
  'break_effect',
  'hp_recovery_amount',
  'debuff_hit_rate',
  'debuff_res',
];

export const BOOST_STAT_JP: Record<string, string> = {
  spd: 'スピード',
  atk: 'ATK',
  def: 'DEF',
  max_hp: '最大HP',
  crit_rate: 'クリティカル率',
  crit_dmg: 'クリティカルダメージ',
  break_effect: 'ブレイク効率',
  hp_recovery_amount: 'HP回復量',
  debuff_hit_rate: 'デバフ命中率',
  debuff_res: 'デバフ耐性',
};

export function formatNumber(val: number, decimals = 0): string {
  if (!Number.isFinite(val)) return '-';
  return val.toLocaleString('ja-JP', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatStatBreakdownTooltip(
  label: string,
  bd: {
    mainBase: number;
    supportBase16: number;
    portraitBase: number;
    baseTotal: number;
    ratioPct: number;
    flatBonus: number;
    finalValue: number;
  },
): string {
  const parts = [`[${label}]`];
  parts.push(`基礎合計: ${formatNumber(bd.baseTotal)} (本体 ${formatNumber(bd.mainBase)}`);
  if (bd.supportBase16 > 0) parts[parts.length - 1] += ` + サポ16% ${formatNumber(bd.supportBase16)}`;
  if (bd.portraitBase > 0) parts[parts.length - 1] += ` + ポート ${formatNumber(bd.portraitBase)}`;
  parts[parts.length - 1] += ')';
  if (bd.ratioPct !== 0) parts.push(`割合バフ: +${bd.ratioPct.toFixed(1).replace(/\.0$/, '')}%`);
  if (bd.flatBonus !== 0) parts.push(`固定値: +${formatNumber(bd.flatBonus)}`);
  parts.push(`最終値: ${bd.finalValue.toFixed(2).replace(/\.00$/, '')}`);
  return parts.join('\n');
}

export function formatMpBreakdownTooltip(computed: SlotComputedStats): string {
  if (computed.isBpUnit) {
    return '[MP]\nBP制の必殺技のため初期MPはありません';
  }
  const parts = [
    '[初期MP（発動順: 左→右 / 無凸アビ→A1〜A5→ポトレ→サポ→晶花[上→下]）]',
    `初期MP: ${computed.initialMp} / ${computed.maxMp}（厳密値: ${computed.initialMpRaw.toFixed(2)}）`,
    `開幕後MP回復効率: +${computed.mpRecoveryRatePct.toFixed(1).replace(/\.0$/, '')}%`,
  ];
  if (computed.mpGainDetails.length === 0) {
    parts.push('・開幕MP獲得なし');
  } else {
    parts.push('内訳:');
    for (const d of computed.mpGainDetails) {
      const rateStr = d.ratePctAtGain.toFixed(1).replace(/\.0$/, '');
      const effStr = d.effectiveAmount.toFixed(2).replace(/\.00$/, '');
      const srcStr =
        d.activeRateSources.length > 0 ? ` [${d.activeRateSources.join(', ')}]` : '';
      parts.push(`・${d.sourceLabel}: +${d.rawAmount} × (1 + ${rateStr}%) = +${effStr}${srcStr}`);
    }
  }
  return parts.join('\n');
}
