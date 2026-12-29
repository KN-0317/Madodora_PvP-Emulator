import type { DslEffect, Kioku } from './types';

function formatAmount(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim();
}

function parseNumAndUnit(raw: string | undefined): { value: number; unit: string } | null {
  if (!raw) return null;
  const m = /^([0-9.]+)(%?)$/.exec(raw.trim());
  if (!m) return null;
  return { value: Number(m[1]), unit: m[2] };
}

function skillTypeLabel(raw: string): string | null {
  if (raw === 'Basic Attack') return '通常攻撃';
  if (raw === 'Battle Skill') return '戦闘スキル';
  if (raw === 'Special Attack') return '必殺技';
  if (raw === 'Follow-up') return '追撃・反撃';
  if (raw === 'Ether Blow') return 'エーテルブロウ';
  return null;
}

function formatParamsSuffix(effect: DslEffect): string {
  const parts: string[] = [];
  const maxStacks = effect.params['Max Stacks'];
  if (maxStacks && Number(maxStacks) > 1) {
    parts.push(`最大${maxStacks}回`);
  }
  const turn = effect.params.Turn;
  if (turn && Number(turn) > 0) {
    parts.push(`${turn}T`);
  }
  const remain = effect.params.RemainCount;
  if (remain && Number(remain) > 0) {
    parts.push(`${remain}回`);
  }
  return parts.length > 0 ? `(${parts.join('/')})` : '';
}

function formatSingleTriggerGroup(
  group: string[],
  trigger: string | null,
): { text: string; targetOverride?: string } {
  const set = new Set(group.map((g) => g.trim()));
  let targetOverride: string | undefined;

  if (set.has('EachTarget.Role == Attacker')) {
    targetOverride = 'アタッカーの味方全員に';
  } else if (set.has('EachTarget.IsAttacked')) {
    targetOverride = '攻撃対象の';
  }

  const isSelf = set.has('Self.IsActor');
  const isNotSelf = set.has('Not Self.IsActor');
  const isFriend = set.has('Actor.IsFriend');
  const hasDamage = set.has('OpponentTeam.TotalDamage >= 1');
  const hasBreak = set.has('OpponentTeam.BreakUnitCount >= 1');
  const hasBrokenAttack = set.has('OpponentTeam.BrokenUnitsAttacked >= 1');
  const hasCrit = set.has('OpponentTeam.CritHitUnitCount >= 1');
  const hasMainTargetAttacked = set.has('MainTarget.IsAttacked');

  const skillTypes: string[] = [];
  let oppDebuffs: string | null = null;
  let dmgTakenPct: string | null = null;

  for (const raw of set) {
    if (raw.startsWith('ActorSkillType == ')) {
      const lbl = skillTypeLabel(raw.slice('ActorSkillType == '.length).trim());
      if (lbl) skillTypes.push(lbl);
      continue;
    }
    const debuffM = /^OpponentTeam\.TotalDebuffs\s*>=\s*([0-9]+)$/.exec(raw);
    if (debuffM) {
      oppDebuffs = debuffM[1];
      continue;
    }
    const dmgTakenM = /^Self\.DMGTakenPercentOfMaxHP\s*>=\s*([0-9.]+)%$/.exec(raw);
    if (dmgTakenM) {
      dmgTakenPct = dmgTakenM[1];
      continue;
    }
  }

  const skillText = skillTypes.join('・');

  if (trigger === 'TURN_START') {
    if (isSelf) return { text: '自身ターン開始時', targetOverride };
    return { text: 'ターン開始時', targetOverride };
  }

  if (dmgTakenPct !== null) {
    return { text: `最大HP${dmgTakenPct}%以上の被弾時`, targetOverride };
  }

  if (hasBreak) {
    return { text: '敵ブレイク時', targetOverride };
  }

  if (hasBrokenAttack) {
    return { text: isSelf ? 'ブレイク中の敵を攻撃時' : '味方がブレイク中の敵を攻撃時', targetOverride };
  }

  if (hasCrit) {
    const prefix = isSelf ? '自身の' : '';
    return { text: `${prefix}クリティカル発生時`, targetOverride };
  }

  if (hasDamage) {
    if (isNotSelf && isFriend) {
      return { text: '自分以外の味方が敵にダメージ時', targetOverride };
    }
    if (oppDebuffs !== null) {
      return { text: `敵全体にデバフ${oppDebuffs}個以上で敵にダメージ時`, targetOverride };
    }
    if (isSelf && skillText) {
      return { text: `自身の${skillText}で敵にダメージ時`, targetOverride };
    }
    if (isSelf) {
      return { text: '敵にダメージ時', targetOverride };
    }
    if (skillText) {
      return { text: `${skillText}で敵にダメージ時`, targetOverride };
    }
    return { text: '敵にダメージ時', targetOverride };
  }

  if (skillText) {
    if (isNotSelf && isFriend) {
      return { text: `自分以外の味方の${skillText}使用時`, targetOverride };
    }
    if (isFriend && !isSelf) {
      return { text: `自分・味方の${skillText}使用時`, targetOverride };
    }
    if (isSelf) {
      return { text: `自身の${skillText}使用時`, targetOverride };
    }
    return { text: `${skillText}使用時`, targetOverride };
  }

  if (hasMainTargetAttacked) {
    return { text: isSelf ? '自身の敵への攻撃時' : '敵へ攻撃時', targetOverride };
  }

  const fallbackParts: string[] = [];
  for (const raw of set) {
    if (
      raw === 'Self.IsActor' ||
      raw === 'Not Self.IsActor' ||
      raw === 'Actor.IsFriend' ||
      raw === 'EachTarget.Role == Attacker' ||
      raw === 'EachTarget.IsAttacked'
    ) {
      continue;
    }
    fallbackParts.push(raw);
  }
  return { text: fallbackParts.join('・'), targetOverride };
}

function formatTriggerCondition(effect: DslEffect): { text: string | null; targetOverride?: string } {
  const groups = effect.condition ?? [];
  const trigger = effect.triggers?.[0] ?? null;

  if (groups.length === 0) {
    if (trigger === 'TURN_START') return { text: 'ターン開始時' };
    if (trigger === 'ATTACK_END') return { text: '行動後' };
    return { text: null };
  }

  const texts: string[] = [];
  let targetOverride: string | undefined;

  for (const group of groups) {
    const res = formatSingleTriggerGroup(group, trigger);
    if (res.targetOverride && !targetOverride) {
      targetOverride = res.targetOverride;
    }
    if (res.text && !texts.includes(res.text)) {
      texts.push(res.text);
    }
  }

  return {
    text: texts.length > 0 ? texts.join('または') : null,
    targetOverride,
  };
}

interface ParsedEffectScope {
  prefix: string;
  bodyPrefix: string;
  targetOverride?: string;
}

function parseEffectScope(effect: DslEffect): ParsedEffectScope {
  const groups = effect.effectConditions ?? [];
  if (groups.length === 0) {
    return { prefix: '', bodyPrefix: '' };
  }

  const isEnemyDebuff =
    effect.opcode === 'DWN_DEF_RATIO' ||
    effect.opcode === 'DWN_SPD_RATIO' ||
    effect.opcode === 'DWN_SPD_FIXED' ||
    effect.opcode === 'DWN_ELEMENT_RESIST_ACCUM_RATIO';

  const prefixParts: string[] = [];
  const bodyPrefixParts: string[] = [];
  let targetOverride: string | undefined;

  for (const group of groups) {
    for (const rawInput of group) {
      const raw = rawInput.trim();
      if (raw === 'Self.IsActor' || raw === 'Actor.IsOpponent' || raw === 'EachTarget.IsAttacked') {
        continue;
      }

      if (raw.startsWith('ActorSkillType == ')) {
        const lbl = skillTypeLabel(raw.slice('ActorSkillType == '.length).trim());
        if (lbl && !bodyPrefixParts.includes(lbl)) {
          bodyPrefixParts.push(lbl);
        }
        continue;
      }

      if (raw === 'BARRIER in Self.AbilityEffect') {
        if (effect.params.Range === 'All') {
          targetOverride = 'バリア中の味方全体';
        } else if (!prefixParts.includes('バリア中、')) {
          prefixParts.push('バリア中、');
        }
        continue;
      }

      if (raw === 'Self.HP% >= 100%') {
        prefixParts.push('HP最大時、');
        continue;
      }
      const hpM = /^Self\.HP%\s*>=\s*([0-9.]+)%$/.exec(raw);
      if (hpM) {
        prefixParts.push(`HP${hpM[1]}%以上時、`);
        continue;
      }
      const buffM = /^Self\.BuffCount\s*>=\s*([0-9]+)$/.exec(raw);
      if (buffM) {
        prefixParts.push(`自身バフ${buffM[1]}個以上時、`);
        continue;
      }

      if (raw === 'EachTarget.IsBreak') {
        bodyPrefixParts.push('ブレイク中の敵への');
        continue;
      }
      if (raw === 'EachTarget.DebuffCount >= 1') {
        bodyPrefixParts.push('デバフ付与中の敵への');
        continue;
      }
      if (raw === 'MainTarget.AbnormalStateCount >= 1') {
        bodyPrefixParts.push('状態異常の敵への');
        continue;
      }
      if (raw === 'Actor.DebuffCount >= 1') {
        bodyPrefixParts.push('デバフ付与中の敵からの');
        continue;
      }
      if (raw === 'Actor.AbnormalStateCount >= 1') {
        bodyPrefixParts.push('状態異常の敵からの');
        continue;
      }

      const oppDebuffM = /^OpponentTeam\.TotalDebuffs\s*>=\s*([0-9]+)$/.exec(raw);
      if (oppDebuffM) {
        prefixParts.push(`敵全体にデバフ${oppDebuffM[1]}個以上時、`);
        continue;
      }
      const friendDebuffM = /^FriendTeam\.TotalDebuffs\s*>=\s*([0-9]+)$/.exec(raw);
      if (friendDebuffM) {
        if (isEnemyDebuff) {
          prefixParts.push(`敵全体にデバフ${friendDebuffM[1]}個以上時、`);
        } else {
          prefixParts.push(`味方全体にデバフ${friendDebuffM[1]}個以上時、`);
        }
        continue;
      }
      const oppAliveM = /^OpponentTeam\.AliveUnitCount\s*>=\s*([0-9]+)$/.exec(raw);
      if (oppAliveM) {
        prefixParts.push(`敵${oppAliveM[1]}体以上時、`);
        continue;
      }

      prefixParts.push(`${raw}、`);
    }
  }

  return {
    prefix: prefixParts.join(''),
    bodyPrefix: bodyPrefixParts.join(''),
    targetOverride,
  };
}

function formatSupportEffectBody(
  effect: DslEffect,
  bodyPrefix: string,
  targetOverride?: string,
): string | null {
  const trigger = effect.triggers?.[0] ?? null;
  const isAll = effect.params.Range === 'All';
  const scope = targetOverride ?? (isAll ? '全体' : '');
  const amt = formatAmount(effect.params.Amount);
  const meta = formatParamsSuffix(effect);

  const statName = (base: string) => `${bodyPrefix}${base}`;

  switch (effect.opcode) {
    case 'UP_SPD_RATIO':
    case 'UP_SPD_FIXED':
      return `${scope}${statName('SPD')}+${amt}${meta}`;
    case 'UP_ATK_RATIO':
    case 'UP_ATK_ACCUM_RATIO':
      return `${scope}${statName('ATK')}+${amt}${meta}`;
    case 'UP_DEF_RATIO':
    case 'UP_DEF_ACCUM_RATIO':
      return `${scope}${statName('DEF')}+${amt}${meta}`;
    case 'UP_HP_RATIO':
      return `${scope}${statName('最大HP')}+${amt}${meta}`;
    case 'UP_GIV_DMG_RATIO':
    case 'UP_GIV_DMG_ACCUM_RATIO':
      return `${scope}${statName('与ダメ')}+${amt}${meta}`;
    case 'UP_WEAK_ELEMENT_DMG_RATIO':
    case 'UP_WEAK_ELEMENT_DMG_ACCUM_RATIO':
      return `${scope}${statName('弱点与ダメ')}+${amt}${meta}`;
    case 'UP_GIV_BREAK_POINT_DMG_FIXED':
      return `${bodyPrefix}BG削減+${amt}${meta}`;
    case 'UP_BREAK_EFFECT':
      return `${bodyPrefix}ブレイク特効+${amt}${meta}`;
    case 'UP_BREAK_DAMAGE_RECEIVE_RATIO':
      return `${bodyPrefix}ブレイクボーナス+${amt}${meta}`;
    case 'DWN_RCV_DMG_RATIO':
      return `${scope}${statName('被ダメ')}-${amt}${meta}`;
    case 'UP_CTR_FIXED':
    case 'UP_CTR_RATIO':
    case 'UP_CTR_ACCUM_RATIO':
      return `${scope}${statName('Crit率')}+${amt}${meta}`;
    case 'UP_CTD_RATIO':
    case 'UP_CTD_ACCUM_RATIO':
      return `${scope}${statName('Critダメ')}+${amt}${meta}`;
    case 'UP_BUFF_EFFECT_VALUE':
      return `バフ効果+${amt}${meta}`;
    case 'UP_DEBUFF_EFFECT_VALUE':
      return `デバフ効果+${amt}${meta}`;
    case 'GAIN_EP_FIXED':
      return `${trigger === 'BATTLE_START' ? '開幕' : ''}${scope}MP+${amt}${meta}`;
    case 'UP_EP_RECOVER_RATE_RATIO':
      return `MP回復効率+${amt}${meta}`;
    case 'HASTE':
      return `${trigger === 'BATTLE_START' ? '開幕' : ''}${scope}行動順+${amt}${meta}`;
    case 'UP_HEAL_RATE_RATIO':
      return `HP回復量+${amt}${meta}`;
    case 'RECOVERY_HP':
      return `${scope}HP回復(自身HPの${amt})${meta}`;
    case 'RECOVERY_HP_ATK':
      return `${scope}HP回復(自身ATKの${amt})${meta}`;
    case 'SHIELD':
      return `${trigger === 'BATTLE_START' ? '開幕' : ''}${scope}シールド${amt}${meta}`;
    case 'UP_ABNORMAL_HIT_RATE_RATIO':
      return `状態異常命中+${amt}${meta}`;
    case 'UP_EFFECT_HIT_RATE_RATIO':
      return `デバフ命中+${amt}${meta}`;
    case 'UP_GIV_SLIP_DMG_RATIO':
      return `${bodyPrefix}継続ダメ+${amt}${meta}`;
    case 'UP_HATE':
      return `狙われやすさ+${amt}${meta}`;
    case 'DWN_ELEMENT_RESIST_ACCUM_RATIO':
      return `${targetOverride ?? (isAll ? '敵全体の' : '')}全属性耐性-${amt}${meta}`;
    case 'DWN_DEF_RATIO':
      return `${isAll ? '敵全体の' : ''}DEF-${amt}${meta}`;
    default:
      return null;
  }
}

function formatSupportEffectClause(effect: DslEffect): string | null {
  const triggerInfo = formatTriggerCondition(effect);
  const scopeInfo = parseEffectScope(effect);
  const body = formatSupportEffectBody(
    effect,
    scopeInfo.bodyPrefix,
    triggerInfo.targetOverride ?? scopeInfo.targetOverride,
  );
  if (!body) return null;

  const fullPrefix = [
    triggerInfo.text ? `${triggerInfo.text}、` : '',
    scopeInfo.prefix,
  ].join('');

  return `${fullPrefix}${body}`;
}

function extractAliveCountThreshold(eff: DslEffect): number | null {
  if (eff.condition && eff.condition.length > 0) return null;
  if (!eff.effectConditions || eff.effectConditions.length !== 1) return null;
  const g = eff.effectConditions[0];
  for (const raw of g) {
    const m = /^OpponentTeam\.AliveUnitCount\s*>=\s*([0-9]+)$/.exec(raw.trim());
    if (m) return Number(m[1]);
  }
  return null;
}

function extractSelfHpThreshold(eff: DslEffect): number | null {
  if (eff.condition && eff.condition.length > 0) return null;
  if (!eff.effectConditions || eff.effectConditions.length !== 1) return null;
  if (eff.effectConditions[0].length !== 1) return null;
  const m = /^Self\.HP%\s*>=\s*([0-9.]+)%$/.exec(eff.effectConditions[0][0].trim());
  return m ? Number(m[1]) : null;
}

function formatConsolidatedEffects(effects: DslEffect[]): string[] {
  const consumed = new Set<number>();
  const clauses: string[] = [];

  // Pre-detect AliveUnitCount >= 2..N scaling groups
  const aliveGroups = new Map<string, Array<{ idx: number; threshold: number }>>();
  for (let i = 0; i < effects.length; i++) {
    const t = extractAliveCountThreshold(effects[i]);
    if (t === null) continue;
    const key = `${effects[i].opcode}|${effects[i].params.Range ?? ''}|${effects[i].params.Amount ?? ''}`;
    const list = aliveGroups.get(key) ?? [];
    list.push({ idx: i, threshold: t });
    aliveGroups.set(key, list);
  }

  // Pre-detect Self.HP% >= T1, T2, ... scaling groups
  const hpGroups = new Map<string, Array<{ idx: number; threshold: number }>>();
  for (let i = 0; i < effects.length; i++) {
    const t = extractSelfHpThreshold(effects[i]);
    if (t === null) continue;
    const key = `${effects[i].opcode}|${effects[i].params.Range ?? ''}|${effects[i].params.Amount ?? ''}`;
    const list = hpGroups.get(key) ?? [];
    list.push({ idx: i, threshold: t });
    hpGroups.set(key, list);
  }

  const emittedAliveKeys = new Set<string>();
  const emittedHpKeys = new Set<string>();

  for (let i = 0; i < effects.length; i++) {
    if (consumed.has(i)) continue;
    const eff = effects[i];
    const key = `${eff.opcode}|${eff.params.Range ?? ''}|${eff.params.Amount ?? ''}`;
    const amtInfo = parseNumAndUnit(eff.params.Amount);

    // Check if this is an unconditional base effect matching an AliveUnitCount scaling group
    const aliveList = aliveGroups.get(key);
    const isUnconditionalMatchForAlive =
      aliveList &&
      aliveList.length >= 2 &&
      !emittedAliveKeys.has(key) &&
      (!eff.condition || eff.condition.length === 0) &&
      (!eff.effectConditions || eff.effectConditions.length === 0);

    if (isUnconditionalMatchForAlive && aliveList && amtInfo) {
      consumed.add(i);
      for (const item of aliveList) consumed.add(item.idx);
      emittedAliveKeys.add(key);
      const count = aliveList.length + 1;
      const body = formatSupportEffectBody(eff, '') ?? '';
      const total = `${amtInfo.value * count}${amtInfo.unit}`;
      clauses.push(
        `敵1体以上で${body}(1体増える毎に+${amtInfo.value}${amtInfo.unit}、最大+${total})`,
      );
      continue;
    }

    // Check AliveUnitCount group without unconditional base (e.g., >=2..>=5)
    if (aliveList && aliveList.length >= 2 && !emittedAliveKeys.has(key) && amtInfo) {
      const sorted = [...aliveList].sort((a, b) => a.threshold - b.threshold);
      if (sorted[0].idx === i) {
        for (const item of sorted) consumed.add(item.idx);
        emittedAliveKeys.add(key);
        const body = formatSupportEffectBody(eff, '') ?? '';
        const total = `${amtInfo.value * sorted.length}${amtInfo.unit}`;
        clauses.push(
          `敵${sorted[0].threshold}体以上で${body}(1体増える毎に+${amtInfo.value}${amtInfo.unit}、最大+${total})`,
        );
        continue;
      }
    }

    // Check Self.HP% >= T1, T2, ... scaling group
    const hpList = hpGroups.get(key);
    if (hpList && hpList.length >= 2 && !emittedHpKeys.has(key) && amtInfo) {
      const sorted = [...hpList].sort((a, b) => a.threshold - b.threshold);
      if (sorted.some((x) => x.idx === i)) {
        for (const item of sorted) consumed.add(item.idx);
        emittedHpKeys.add(key);
        const body = formatSupportEffectBody(eff, '') ?? '';
        const rest = sorted
          .slice(1)
          .map((item, k) => `${item.threshold}%+${amtInfo.value * (k + 2)}${amtInfo.unit}`)
          .join(' / ');
        clauses.push(`HP${sorted[0].threshold}%以上で${body}(${rest})`);
        continue;
      }
    }

    const label = formatSupportEffectClause(eff);
    if (label && !clauses.includes(label)) {
      clauses.push(label);
    }
  }

  return clauses;
}

export function formatSupportAbilitySummary(support: Kioku): string {
  const sa = support.skills.supportAbility;
  if (!sa) return '—';

  const effects = sa.logic?.effects ?? [];
  const clauses = formatConsolidatedEffects(effects);

  if (clauses.length > 0) {
    return clauses.join('\n');
  }
  return sa.description.replace(/\n/g, ' ');
}

export function formatUniqueCrystalSummary(kioku: Kioku): string {
  const uc = kioku.skills.uniqueCrystalis;
  if (!uc) return '';

  const effects = uc.logic?.effects ?? [];
  const clauses = formatConsolidatedEffects(effects);

  if (clauses.length > 0) {
    return clauses.join(' / ');
  }
  return uc.description.replace(/\n/g, ' ');
}
