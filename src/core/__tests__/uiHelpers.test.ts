import { describe, expect, it } from 'vitest';
import { f32Sub } from '../float32';
import {
  getCrystalPriorityIndex,
  getCrystalTone,
  getPriorityCrystalFamilies,
  isElementCrystalMatchingKioku,
} from '../crystalMetadata';
import {
  compareKiokuByPvpTier,
  getPvpKiokuTier,
  PVP_KIOKU_BY_ID,
  PVP_KIOKU_TIER_GROUPS,
  PVP_KIOKU_TOTAL_COUNT,
} from '../kiokuTiers';
import {
  compareCuratedPortraits,
  comparePortraitsForCategory,
  CURATED_PORTRAITS,
  formatPortraitShortTags,
  matchesCuratedCategory,
  matchesPortraitCategory,
} from '../portraitCategories';
import { matchesKiokuQuery, matchesPortraitQuery } from '../searchText';
import { formatSupportAbilitySummary } from '../supportSummary';
import { createEmptyParty } from '../serialization';
import { calculatePartyStats } from '../statCalculator';
import { buildCombinedTurnOrder } from '../turnOrder';
import { loadDatabaseFromDisk } from './testDb';

const db = loadDatabaseFromDisk();

describe('crystalMetadata', () => {
  it('filters element-damage crystals to match the main Kioku element', () => {
    expect(isElementCrystalMatchingKioku('nullity', 'Void')).toBe(true);
    expect(isElementCrystalMatchingKioku('inferno', 'Void')).toBe(false);
    expect(isElementCrystalMatchingKioku('torrent', 'Void')).toBe(false);
    expect(isElementCrystalMatchingKioku('verdure', 'Void')).toBe(false);
    expect(isElementCrystalMatchingKioku('radiance', 'Void')).toBe(false);
    expect(isElementCrystalMatchingKioku('chaos', 'Void')).toBe(false);

    expect(isElementCrystalMatchingKioku('inferno', 'Flame')).toBe(true);
    expect(isElementCrystalMatchingKioku('quickstep', 'Void')).toBe(true);
    expect(isElementCrystalMatchingKioku('healing', 'Dark')).toBe(true);
  });

  it('orders the 12 priority families exactly as requested and assigns tone colors', () => {
    const voidPriority = getPriorityCrystalFamilies('Void');
    expect(voidPriority).toEqual([
      'quickstep',
      'mana_infusion',
      'heroic_grace',
      'towering_offense',
      'nullity',
      'mighty_hit',
      'indomitable_guard',
      'focused_guard',
      'towering_bulwark',
      'perseverance',
      'swift_grace',
      'healing',
    ]);
    expect(getCrystalPriorityIndex('quickstep', 'Void')).toBe(0);
    expect(getCrystalPriorityIndex('nullity', 'Void')).toBe(4);
    expect(getCrystalPriorityIndex('healing', 'Void')).toBe(11);
    expect(getCrystalPriorityIndex('vitality', 'Void')).toBe(-1);

    expect(getCrystalTone('towering_offense')).toBe('offense');
    expect(getCrystalTone('nullity')).toBe('offense');
    expect(getCrystalTone('mighty_hit')).toBe('offense');
    expect(getCrystalTone('indomitable_guard')).toBe('defense');
    expect(getCrystalTone('focused_guard')).toBe('defense');
    expect(getCrystalTone('towering_bulwark')).toBe('defense');
    expect(getCrystalTone('perseverance')).toBe('defense');
    expect(getCrystalTone('healing')).toBe('defense');
    expect(getCrystalTone('quickstep')).toBe('utility');
    expect(getCrystalTone('mana_infusion')).toBe('utility');
    expect(getCrystalTone('heroic_grace')).toBe('utility');
    expect(getCrystalTone('swift_grace')).toBe('utility');
  });
});

describe('portrait sorting', () => {
  it('sorts spd portraits by buff ratio desc, then ATK desc', () => {
    const homura = db.charactersById.get('10020101')!; // Void Buffer
    const spdPortraits = db.portraits
      .filter((p) => matchesPortraitCategory(p, 'spd'))
      .sort((a, b) => comparePortraitsForCategory(a, b, 'spd', homura, new Set(), 'hp'));

    const top5 = spdPortraits.slice(0, 5).map((p) => p.name);
    expect(top5).toEqual([
      'Proof of Friends Again', // 20%, ATK 268
      'Orbit of SORA', // 20%, ATK 214
      'For Hope That Lies Ahead', // 20%, ATK 207
      "Uwasa of the Commoner's Horse", // 15%, ATK 219
      'Suspicious Seventeen', // 12.5%, ATK 287
    ]);

    // Conditional Healer SPD portrait must rank after matching Buffer SPD portraits
    const healerIdx = spdPortraits.findIndex((p) => p.name === 'Rebellion Release Celebration');
    const bufferIdx = spdPortraits.findIndex((p) => p.name === 'Our Future');
    expect(bufferIdx).toBeLessThan(healerIdx);
  });

  it('sorts offense portraits by ATK desc before buff ratio desc', () => {
    const attacker = db.characters.find((c) => c.role === 'Attacker')!;
    const offList = db.portraits
      .filter((p) => matchesPortraitCategory(p, 'offense'))
      .sort((a, b) => comparePortraitsForCategory(a, b, 'offense', attacker, new Set(), 'hp'));

    const matched = offList.filter((p) =>
      p.ability.effects.some((e) => !e.condition || (e.condition.type === 'role' && e.condition.value === attacker.role)),
    );
    expect(matched.length).toBeGreaterThan(5);
    expect(offList[0].statsMax.atk).toBeGreaterThanOrEqual(offList[1].statsMax.atk);
    expect(offList[1].statsMax.atk).toBeGreaterThanOrEqual(offList[2].statsMax.atk);
    expect(offList[0].japaneseName).toBe('歩めぬ未来を見送って');
  });

  it('sorts defense portraits by HP or DEF desc before buff ratio desc', () => {
    const defender = db.characters.find((c) => c.role === 'Defender')!;
    const defList = db.portraits.filter((p) => matchesPortraitCategory(p, 'defense'));

    const byHp = [...defList].sort((a, b) =>
      comparePortraitsForCategory(a, b, 'defense', defender, new Set(), 'hp'),
    );
    const byDef = [...defList].sort((a, b) =>
      comparePortraitsForCategory(a, b, 'defense', defender, new Set(), 'def'),
    );

    expect(byHp[0].statsMax.hp).toBeGreaterThanOrEqual(byHp[1].statsMax.hp);
    expect(byHp[1].statsMax.hp).toBeGreaterThanOrEqual(byHp[2].statsMax.hp);
    expect(byDef[0].statsMax.def).toBeGreaterThanOrEqual(byDef[1].statsMax.def);
    expect(byDef[1].statsMax.def).toBeGreaterThanOrEqual(byDef[2].statsMax.def);
    expect(byHp[0].japaneseName).toBe('きっとまたいつか');
    expect(byDef.length).toBe(defList.length);
  });
});

describe('buildCombinedTurnOrder', () => {
  it('merges ally and enemy mirror-match units sorted by initialAV ascending', () => {
    const ally = createEmptyParty('味方');
    ally.slots[0] = {
      position: 1,
      kiokuId: '10020101', // 時間停止攻撃
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    ally.slots[1] = {
      position: 2,
      kiokuId: '10010101', // ルクス☆マギカ (slower)
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const enemy = createEmptyParty('相手');
    enemy.slots[0] = {
      position: 1,
      kiokuId: '10020101', // same Kioku mirror match, with SPD+8 crystal so enemy acts first
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [{ type: 'shared', id: 'quickstep_s', boosts: [] }],
    };

    const allyStats = calculatePartyStats(ally, db);
    const enemyStats = calculatePartyStats(enemy, db);
    const order = buildCombinedTurnOrder(allyStats, enemyStats);

    expect(order).toHaveLength(3);
    expect(order[0].side).toBe('enemy');
    expect(order[0].kiokuId).toBe('10020101');
    expect(order[0].rank).toBe(1);

    expect(order[1].side).toBe('ally');
    expect(order[1].kiokuId).toBe('10020101');
    expect(order[1].rank).toBe(2);

    expect(order[2].side).toBe('ally');
    expect(order[2].kiokuId).toBe('10010101');
    expect(order[2].rank).toBe(3);

    expect(order[0].initialAV).toBeLessThan(order[1].initialAV);
    expect(order[1].initialAV).toBeLessThan(order[2].initialAV);

    expect(order[0].deltaFromFirstAV).toBe(0);
    expect(order[0].inGameDisplayAV).toBe(0);
    for (const entry of order.slice(1)) {
      const expectedDelta = f32Sub(entry.initialAV, order[0].initialAV);
      expect(entry.deltaFromFirstAV).toBe(expectedDelta);
      expect(entry.inGameDisplayAV).toBe(Math.trunc(expectedDelta));
    }
  });

  it('computes integer-cast delta AV matching in-game display (0, 0, 6 for 11.267 / 11.983 / 17.586)', () => {
    const base = {
      kiokuId: '10020101',
      hp: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      atk: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      def: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      spd: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      critRate: 10,
      critDmg: 20,
      baseCritRate: 10,
      baseCritDmg: 20,
      breakGaugePvp: 100,
      targetingWeight: 10,
      partyTargetingWeightTotal: 10,
      targetingProbabilityPct: 100,
      buffAmpPct: 0,
      buffAmpMultiplier: 1,
      debuffAmpPct: 0,
      buffedSpd: 300,
      spdDebuffRatioPct: 0,
      spdDebuffFlat: 0,
      spdDebuffSources: [],
      finalSpdAfterDebuff: 300,
      hastePct: 0,
      baseAV: 30,
      initialMagic: 0,
      hasInitialBarrier: false,
      maxMp: 90,
      isBpUnit: false,
      initialMp: 0,
      initialMpRaw: 0,
      mpRecoveryRatePct: 0,
      mpGainDetails: [],
      supportConditionMet: null,
      portraitConditionMet: null,
      effectTags: [],
      sourceDetails: [],
      warnings: [],
    };
    const allyStats = [
      { ...base, position: 5 as const, initialAV: Math.fround(11.267) },
      { ...base, position: 4 as const, initialAV: Math.fround(17.586) },
      null,
      null,
      null,
    ];
    const enemyStats = [
      { ...base, position: 5 as const, initialAV: Math.fround(11.983) },
      null,
      null,
      null,
      null,
    ];

    const order = buildCombinedTurnOrder(allyStats, enemyStats);
    expect(order.map((e) => e.inGameDisplayAV)).toEqual([0, 0, 6]);
    expect(order[1].deltaFromFirstAV).toBeCloseTo(0.716, 3);
    expect(order[2].deltaFromFirstAV).toBeCloseTo(6.319, 3);
  });

  it('breaks exact AV ties by defense (enemy) priority, then ally #1→#5 and enemy #5→#1 (PVP_SPEC Q1-1)', () => {
    const base = {
      kiokuId: '10020101',
      hp: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      atk: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      def: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      spd: { mainBase: 0, supportBase16: 0, portraitBase: 0, baseTotal: 0, ratioPct: 0, flatBonus: 0, finalValue: 0 },
      critRate: 10,
      critDmg: 20,
      baseCritRate: 10,
      baseCritDmg: 20,
      breakGaugePvp: 100,
      targetingWeight: 10,
      partyTargetingWeightTotal: 10,
      targetingProbabilityPct: 100,
      buffAmpPct: 0,
      buffAmpMultiplier: 1,
      debuffAmpPct: 0,
      buffedSpd: 300,
      spdDebuffRatioPct: 0,
      spdDebuffFlat: 0,
      spdDebuffSources: [],
      finalSpdAfterDebuff: 300,
      hastePct: 0,
      baseAV: 30,
      initialAV: Math.fround(50),
      initialMagic: 0,
      hasInitialBarrier: false,
      maxMp: 90,
      isBpUnit: false,
      initialMp: 0,
      initialMpRaw: 0,
      mpRecoveryRatePct: 0,
      mpGainDetails: [],
      supportConditionMet: null,
      portraitConditionMet: null,
      effectTags: [],
      sourceDetails: [],
      warnings: [],
    };
    const allyStats = [
      { ...base, position: 1 as const },
      { ...base, position: 3 as const },
      null,
      null,
      null,
    ];
    const enemyStats = [
      { ...base, position: 1 as const },
      null,
      null,
      null,
      { ...base, position: 5 as const },
    ];

    const order = buildCombinedTurnOrder(allyStats, enemyStats);
    expect(order.map((e) => `${e.side}-${e.position}`)).toEqual([
      'enemy-5',
      'enemy-1',
      'ally-1',
      'ally-3',
    ]);
  });
});

describe('Japanese character names and search', () => {
  it('populates characterJapaneseName and characterReading for all 125 Kioku', () => {
    for (const c of db.characters) {
      expect(c.characterJapaneseName, `${c.id} ${c.name}`).toBeTruthy();
      expect(c.characterReading, `${c.id} ${c.name}`).toBeTruthy();
      // Should contain Japanese characters (not plain ASCII fallback)
      expect(c.characterJapaneseName).toMatch(/[^\x00-\x7f]/);
    }
  });

  it('matches kanji, hiragana, katakana, and English queries via matchesKiokuQuery', () => {
    const homura = db.charactersById.get('10020101')!;
    const mami = db.charactersById.get('10030101')!;
    const alina = db.characters.find((c) => c.character === 'Alina Gray')!;
    const tsuruno = db.charactersById.get('10100101')!;
    const sorana = db.characters.find((c) => c.character === 'Sorana Nagiboshi')!;
    const akina = db.characters.find((c) => c.character === 'Akina Abiora Azunika')!;
    const darc = db.characters.find((c) => c.character === 'Darc')!;

    expect(matchesKiokuQuery(homura, 'ほむら')).toBe(true);
    expect(matchesKiokuQuery(homura, 'ホムラ')).toBe(true);
    expect(matchesKiokuQuery(homura, '暁美')).toBe(true);
    expect(matchesKiokuQuery(homura, 'あけみ 時間停止')).toBe(true);
    expect(matchesKiokuQuery(mami, 'まみ')).toBe(true);
    expect(matchesKiokuQuery(alina, 'ありな')).toBe(true);
    expect(matchesKiokuQuery(tsuruno, 'つるの')).toBe(true);
    expect(matchesKiokuQuery(sorana, 'そらな')).toBe(true);
    expect(matchesKiokuQuery(akina, 'アキナ')).toBe(true);
    expect(matchesKiokuQuery(darc, 'たると')).toBe(true);
    expect(matchesKiokuQuery(darc, 'タルト')).toBe(true);
    expect(matchesKiokuQuery(homura, 'まみ')).toBe(false);
  });
});

describe('Japanese portrait names and search', () => {
  it('populates japaneseName and Japanese ability text for all 216 portraits', () => {
    expect(db.portraits).toHaveLength(216);
    const forbiddenEn = /\b(Increases|Equipped|DMG|ATK|DEF|SPD|RES|Flame|Aqua|Forest|Light|Dark|Void)\b/;
    for (const p of db.portraits) {
      expect(p.japaneseName, `${p.id} ${p.name}`).toBeTruthy();
      expect(p.ability.japaneseText, `${p.id} ability.japaneseText`).toBeTruthy();
      expect(p.ability.japaneseText).toMatch(/[^\x00-\x7f]/);
      expect(p.ability.japaneseText, `${p.id} ${p.ability.japaneseText}`).not.toMatch(forbiddenEn);

      for (const tag of formatPortraitShortTags(p)) {
        expect(tag, `${p.id} tag ${tag}`).not.toMatch(/\b(Flame|Aqua|Forest|Light|Dark|Void)\s/);
      }
    }

    const sora = db.portraitsById.get('014_orbit_of_sora')!;
    expect(sora.ability.japaneseText).toBe('スピード+20%');

    const onElAttack = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'element_dmg_dealt' && e.trigger === 'on_element_attack'),
    )!;
    expect(onElAttack.ability.japaneseText).toContain('属性で攻撃時、与えるダメージ+');

    const ultMadoka = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.condition?.type === 'character' && e.condition.value === 'Ultimate Madoka'),
    )!;
    expect(ultMadoka.ability.japaneseText).toContain('[アルティメットまどか装備時]');

    const flatSpd = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'spd' && e.unit === 'flat'),
    )!;
    expect(flatSpd.ability.japaneseText).toMatch(/スピード\+\d+(?!%)/);

    const breakEff = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'break_effect'),
    )!;
    expect(breakEff.ability.japaneseText).toContain('ブレイク特効+');

    const flamePortrait = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'element_dmg_dealt' && e.element === 'Flame'),
    )!;
    expect(formatPortraitShortTags(flamePortrait).some((t) => t.startsWith('火属性与ダメ+'))).toBe(true);
  });

  it('matches Japanese, hiragana/katakana, and English portrait queries', () => {
    const sora = db.portraitsById.get('014_orbit_of_sora')!;
    const stardust = db.portraitsById.get('076_stardust_simulacrum')!;
    const lunar = db.portraitsById.get('046_lunar_bungee_adventure')!;
    const friends = db.portraits.find((p) => p.name === 'Proof of Friends Again')!;
    const breakEff = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'break_effect'),
    )!;
    const followup = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'followup_counter_dmg_dealt'),
    )!;
    const mpRec = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'mp_recovery_rate'),
    )!;
    const ultMadoka = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.condition?.type === 'character' && e.condition.value === 'Ultimate Madoka'),
    )!;

    expect(matchesPortraitQuery(friends, '仲直り')).toBe(true);
    expect(matchesPortraitQuery(stardust, '星屑')).toBe(true);
    expect(matchesPortraitQuery(stardust, 'しみゅらーくる')).toBe(true);
    expect(matchesPortraitQuery(lunar, '月面')).toBe(true);
    expect(matchesPortraitQuery(sora, 'SORA')).toBe(true);
    expect(matchesPortraitQuery(sora, '宇宙')).toBe(true);
    expect(matchesPortraitQuery(sora, '仲直り')).toBe(false);

    expect(matchesPortraitQuery(breakEff, 'ブレイク特効')).toBe(true);
    expect(matchesPortraitQuery(followup, '追撃')).toBe(true);
    expect(matchesPortraitQuery(mpRec, 'MP回復効率')).toBe(true);
    expect(matchesPortraitQuery(ultMadoka, 'アルティメットまどか')).toBe(true);
  });
});

describe('formatSupportAbilitySummary', () => {
  it('returns detailed Japanese effect summaries for all 125 Kioku with no raw DSL tokens', () => {
    const rawDslPattern = /(Self\.|OpponentTeam\.|ActorSkillType|EachTarget\.|FriendTeam\.|MainTarget\.|BARRIER in)/;
    for (const c of db.characters) {
      const summary = formatSupportAbilitySummary(c);
      expect(summary, `${c.id} ${c.japaneseName}`).toBeTruthy();
      expect(summary, `${c.id} ${c.japaneseName}: ${summary}`).not.toMatch(rawDslPattern);
    }

    const tsuruno = db.charactersById.get('10100101')!; // 炎扇斬舞
    expect(formatSupportAbilitySummary(tsuruno)).toContain('SPD+15%');
    expect(formatSupportAbilitySummary(tsuruno)).toContain('バフ効果+30%');

    const kyoko = db.charactersById.get('10050201')!; // 真夏のファイヤーアタック！
    expect(formatSupportAbilitySummary(kyoko)).toContain('全体SPD+5%');
    expect(formatSupportAbilitySummary(kyoko)).toContain('全体与ダメ+8%');
    expect(formatSupportAbilitySummary(kyoko)).toContain(
      '自身の戦闘スキルで敵にダメージ時、アタッカーの味方全員にMP+2',
    );

    const santaSayaka = db.characters.find((c) => c.japaneseName === 'ボンナターレ・グラツィオーソ')!;
    expect(formatSupportAbilitySummary(santaSayaka)).toContain(
      '自分・味方の戦闘スキル使用時、全体ATK+1.5%(最大10回)',
    );

    const desint = db.charactersById.get('11170101')!; // デサンテグラシオン
    expect(formatSupportAbilitySummary(desint)).toContain('デバフ効果+10%');

    const missile = db.charactersById.get('10020201')!; // ミサイルによる集中砲火
    expect(formatSupportAbilitySummary(missile)).toContain('与ダメ+15%');
    expect(formatSupportAbilitySummary(missile)).toContain('追撃・反撃与ダメ+32%');

    const darkHomura = db.charactersById.get('10020301')!; // 黒い魔力による制圧
    expect(formatSupportAbilitySummary(darkHomura)).toContain('戦闘スキル与ダメ+15%');

    const timeHomura = db.charactersById.get('10020101')!; // 時間停止攻撃
    expect(formatSupportAbilitySummary(timeHomura)).toContain('自身の戦闘スキル使用時、全体行動順+5%');

    const quantum = db.charactersById.get('11570101')!; // クォンタム・コラプス
    expect(formatSupportAbilitySummary(quantum)).toContain('バリア中の味方全体Crit率+5%');

    const metalHomura = db.charactersById.get('10020801')!; // 金属体への変換と投擲
    expect(formatSupportAbilitySummary(metalHomura)).toContain('HP50%以上時、');

    const venusta = db.characters.find((c) => c.japaneseName === 'ヴェヌスタ・ディソナンツァ')!;
    expect(formatSupportAbilitySummary(venusta)).toContain(
      '自身の必殺技使用時、戦闘スキル与ダメ+25%(2T)',
    );

    const danzai = db.characters.find((c) => c.japaneseName === '断罪の光芒')!;
    expect(formatSupportAbilitySummary(danzai)).toContain(
      '自身の戦闘スキル使用時、必殺技与ダメ+5%(最大5回)',
    );

    const luce = db.characters.find((c) => c.japaneseName === 'ルーチェ・スペランツァー')!;
    expect(formatSupportAbilitySummary(luce)).toContain(
      '自分以外の味方が敵にダメージ時、MP+1',
    );

    const baldamente = db.characters.find((c) => c.japaneseName === 'バルダメンテ・フォルティッシモ')!;
    expect(formatSupportAbilitySummary(baldamente)).toContain(
      '敵にダメージ時、DEF+3.5%(最大5回)',
    );

    const tiroLib = db.characters.find((c) => c.japaneseName === 'ティロフィナーレリベレーション')!;
    expect(formatSupportAbilitySummary(tiroLib)).toContain('敵1体以上で');
    expect(formatSupportAbilitySummary(tiroLib)).toContain('最大+15%');

    const sacred = db.characters.find((c) => c.japaneseName === 'セイクリッド・ギフト')!;
    expect(formatSupportAbilitySummary(sacred)).toContain('HP50%以上で');
    expect(formatSupportAbilitySummary(sacred)).toContain('100%+4');

    const cheers = db.characters.find((c) => c.japaneseName === 'インフィニットチアーズ')!;
    expect(formatSupportAbilitySummary(cheers)).toContain(
      '敵全体にデバフ3個以上時、敵全体のDEF-9%',
    );
  });
});

describe('curated portraits', () => {
  it('references 25 real portraits and groups defense (max_hp + def + hp_recovery = 7)', () => {
    expect(CURATED_PORTRAITS).toHaveLength(25);
    const ids = new Set<string>();
    for (const meta of CURATED_PORTRAITS) {
      expect(db.portraitsById.has(meta.id), `Missing portrait id: ${meta.id}`).toBe(true);
      expect(ids.has(meta.id), `Duplicate curated portrait id: ${meta.id}`).toBe(false);
      ids.add(meta.id);
    }

    const defCurated = db.portraits.filter((p) => matchesCuratedCategory(p, 'defense'));
    expect(defCurated).toHaveLength(7);

    const allCurated = db.portraits.filter((p) => matchesCuratedCategory(p, 'all'));
    expect(allCurated).toHaveLength(25);

    const homura = db.charactersById.get('10020101')!;
    const spdCurated = db.portraits
      .filter((p) => matchesCuratedCategory(p, 'spd'))
      .sort((a, b) => compareCuratedPortraits(a, b, 'spd', homura, new Set(), 'hp'));
    expect(spdCurated).toHaveLength(7);
    // Favorite tier (3 items) must precede occasional tier (4 items)
    expect(spdCurated.slice(0, 3).map((p) => p.id)).toEqual([
      '129_proof_of_friends_again',
      '014_orbit_of_sora',
      '118_for_hope_that_lies_ahead',
    ]);
  });
});

describe('PvP priority Kioku tiers', () => {
  it('references 40 real unique Kioku across 4 tiers and sorts tier1 -> tier4 -> others', () => {
    expect(PVP_KIOKU_TIER_GROUPS.map((g) => g.ids.length)).toEqual([4, 13, 13, 10]);
    expect(PVP_KIOKU_TOTAL_COUNT).toBe(40);
    expect(PVP_KIOKU_BY_ID.size).toBe(40);

    const seen = new Set<string>();
    for (const group of PVP_KIOKU_TIER_GROUPS) {
      for (const id of group.ids) {
        expect(db.charactersById.has(id), `Missing Kioku id: ${id}`).toBe(true);
        expect(seen.has(id), `Duplicate PvP Kioku id: ${id}`).toBe(false);
        seen.add(id);
      }
    }

    expect(getPvpKiokuTier('10020101')?.tier).toBe('tier1');
    expect(getPvpKiokuTier('10620101')?.tier).toBe('tier2'); // あーしのヤバめなハート
    expect(getPvpKiokuTier('10120101')?.tier).toBe('tier3'); // ウルトラグレートビッグハンマー
    expect(getPvpKiokuTier('10080102')?.tier).toBe('tier4'); // 沈黙のドッペル

    const sorted = [...db.characters].sort(compareKiokuByPvpTier);
    expect(sorted.slice(0, 4).map((c) => c.id)).toEqual([
      '10020101',
      '10030101',
      '10820101',
      '11460101',
    ]);
    expect(getPvpKiokuTier(sorted[39].id)?.tier).toBe('tier4');
    expect(getPvpKiokuTier(sorted[40].id)).toBeNull();
  });
});
