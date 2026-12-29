import { describe, expect, it } from 'vitest';
import { createInitialBattleState } from '../battle/unitInit';
import {
  computeKiokuBaseStats,
  getHeartphialBonus,
  getMagicLevelBonus,
  inferSupportGrowthFromBlueDelta,
  interpolateKiokuLevelStats,
  isMaxGrowth,
  verifyOrInferMainHeartphial,
} from '../kiokuGrowth';
import {
  clonePartyPreset,
  createEmptyParty,
  deserializeParty,
  serializeParty,
} from '../serialization';
import { calculatePartyStats } from '../statCalculator';
import { loadDatabaseFromDisk } from './testDb';

const db = loadDatabaseFromDisk();

describe('kiokuGrowth (TIP-15)', () => {
  it('matches stats.total at default MAX (Lv.160 / Magic 140 / Heartphial 50 / A5) for all 128 Kioku', () => {
    expect(db.characters.length).toBe(128);
    for (const k of db.characters) {
      const max = computeKiokuBaseStats(k, { ascension: 5 }, db.growthTables);
      expect(max.hp).toBe(k.stats.total.hp);
      expect(max.atk).toBe(k.stats.total.atk);
      expect(max.def).toBe(k.stats.total.def);
      expect(max.critRate).toBe(k.stats.total.critRate);
      expect(max.critDmg).toBe(k.stats.total.critDmg);
      expect(max.spd).toBe(k.stats.total.spd);
    }
  });

  it('reproduces real-game シート2 benchmark: 紅珠焼菓 Lv.127 / A1 / 魔129 / 心50', () => {
    const kyoko = db.characters.find((c) => c.japaneseName === '紅珠焼菓')!;
    expect(kyoko).toBeDefined();

    const stats = computeKiokuBaseStats(
      kyoko,
      {
        level: 127,
        ascension: 1,
        magicLevel: 129,
        heartphialLevel: 50,
      },
      db.growthTables,
    );

    expect(stats.hp).toBe(9622);
    expect(stats.atk).toBe(2905);
    expect(stats.def).toBe(3235);
    expect(stats.critRate).toBe(10);
    expect(stats.critDmg).toBe(20);
  });

  it('reproduces live-game screenshot benchmark: ジャッジメントアース Lv.147 / A5 / 魔130 / 心50 (proves floor in 140–160)', () => {
    const kaede = db.charactersById.get('10160101')!;
    expect(kaede.japaneseName).toBe('ジャッジメントアース');

    const stats = computeKiokuBaseStats(
      kaede,
      {
        level: 147,
        ascension: 5,
        magicLevel: 130,
        heartphialLevel: 50,
      },
      db.growthTables,
    );

    // DEF: 2130 + (2343 - 2130) * 7 / 20 = 2204.55 -> floor 2204 -> +10% (220) + 120 + 1044 = 3588
    expect(stats.hp).toBe(11677);
    expect(stats.atk).toBe(2739);
    expect(stats.def).toBe(3588);
    expect(stats.spd).toBe(107);
  });

  it('reproduces 5 additional live-game single-Kioku benchmarks (incl. special growth curves & A0)', () => {
    const cases: Array<{
      id: string;
      name: string;
      level: number;
      ascension: number;
      magicLevel: number;
      heartphialLevel: number;
      expected: { hp: number; atk: number; def: number; spd: number };
    }> = [
      {
        id: '10190101',
        name: 'ネオ・ジェネシス☆彡',
        level: 138,
        ascension: 5,
        magicLevel: 130,
        heartphialLevel: 50,
        expected: { hp: 10050, atk: 3182, def: 3545, spd: 118 },
      },
      {
        id: '10200101',
        name: '創造の子どもたち',
        level: 136,
        ascension: 5,
        magicLevel: 130,
        heartphialLevel: 50,
        expected: { hp: 9885, atk: 3142, def: 3569, spd: 121 },
      },
      {
        id: '11370101',
        name: 'もう絶望する必要なんてない！',
        level: 147,
        ascension: 0,
        magicLevel: 139,
        heartphialLevel: 50,
        expected: { hp: 8997, atk: 4256, def: 2995, spd: 98 },
      },
      {
        id: '10050101',
        name: '盟神抉槍',
        level: 138,
        ascension: 5,
        magicLevel: 129,
        heartphialLevel: 50,
        expected: { hp: 8745, atk: 4025, def: 3015, spd: 86 },
      },
      {
        id: '11240101',
        name: 'オラクルレイ',
        level: 147,
        ascension: 5,
        magicLevel: 139,
        heartphialLevel: 50,
        expected: { hp: 8987, atk: 4431, def: 3249, spd: 96 },
      },
    ];

    for (const tc of cases) {
      const kioku = db.charactersById.get(tc.id)!;
      expect(kioku.japaneseName).toBe(tc.name);
      const stats = computeKiokuBaseStats(
        kioku,
        {
          level: tc.level,
          ascension: tc.ascension,
          magicLevel: tc.magicLevel,
          heartphialLevel: tc.heartphialLevel,
        },
        db.growthTables,
      );
      expect(stats.hp, `${tc.name} HP`).toBe(tc.expected.hp);
      expect(stats.atk, `${tc.name} ATK`).toBe(tc.expected.atk);
      expect(stats.def, `${tc.name} DEF`).toBe(tc.expected.def);
      expect(stats.spd, `${tc.name} SPD`).toBe(tc.expected.spd);
    }
  });

  it('reproduces live-game party detail benchmark: 時間停止攻撃(150/138) + その先にある希望へ + 水着杏子(152/139)', () => {
    const party = createEmptyParty('パーティ詳細実機検証');
    party.slots[0] = {
      position: 1,
      kiokuId: '10020101', // 時間停止攻撃
      ascension: 5,
      level: 150,
      magicLevel: 138,
      heartphialLevel: 50,
      portraitId: '118_for_hope_that_lies_ahead', // その先にある希望へ+5
      support: {
        kiokuId: '10050201', // 真夏のファイヤーアタック！
        ascension: 5,
        level: 152,
        magicLevel: 139,
        heartphialLevel: 50,
      },
      crystals: [],
    };

    const s = calculatePartyStats(party, db)[0]!;
    expect(s.hp.mainBase).toBe(10317);
    expect(s.atk.mainBase).toBe(3614);
    expect(s.def.mainBase).toBe(3633);

    expect(s.hp.portraitBase).toBe(606);
    expect(s.atk.portraitBase).toBe(207);
    expect(s.def.portraitBase).toBe(303);

    expect(s.hp.supportBase16).toBe(1730);
    expect(s.atk.supportBase16).toBe(576);
    expect(s.def.supportBase16).toBe(610);

    expect(s.hp.baseTotal).toBe(12653);
    expect(s.atk.baseTotal).toBe(4397);
    expect(s.def.baseTotal).toBe(4546);
  });

  it('interpolates piecewise linearly across 1–120, 120–140, 140–160 with exact breakpoints', () => {
    const kyoko = db.characters.find((c) => c.japaneseName === '紅珠焼菓')!;
    const bp = db.growthTables.kiokuLevels[kyoko.id];
    expect(bp).toBeDefined();

    expect(interpolateKiokuLevelStats(kyoko, 1, db.growthTables)).toEqual(bp.lv1);
    expect(interpolateKiokuLevelStats(kyoko, 120, db.growthTables)).toEqual(bp.lv120);
    expect(interpolateKiokuLevelStats(kyoko, 140, db.growthTables)).toEqual(bp.lv140);
    expect(interpolateKiokuLevelStats(kyoko, 160, db.growthTables)).toEqual(bp.lv160);

    // Mid-segment 1..120 (Lv.60)
    const lv60 = interpolateKiokuLevelStats(kyoko, 60, db.growthTables);
    expect(lv60.hp).toBe(Math.floor(bp.lv1.hp + ((bp.lv120.hp - bp.lv1.hp) * 59) / 119));
    expect(lv60.atk).toBe(Math.floor(bp.lv1.atk + ((bp.lv120.atk - bp.lv1.atk) * 59) / 119));
    expect(lv60.def).toBe(Math.floor(bp.lv1.def + ((bp.lv120.def - bp.lv1.def) * 59) / 119));

    // Mid-segment 120..140 (Lv.127)
    const lv127 = interpolateKiokuLevelStats(kyoko, 127, db.growthTables);
    expect(lv127.hp).toBe(6326);
    expect(lv127.atk).toBe(1707);
    expect(lv127.def).toBe(2066);

    // Mid-segment 140..160 (Lv.150)
    const lv150 = interpolateKiokuLevelStats(kyoko, 150, db.growthTables);
    expect(lv150.hp).toBe(Math.floor(bp.lv140.hp + ((bp.lv160.hp - bp.lv140.hp) * 10) / 20));
    expect(lv150.atk).toBe(Math.floor(bp.lv140.atk + ((bp.lv160.atk - bp.lv140.atk) * 10) / 20));
    expect(lv150.def).toBe(Math.floor(bp.lv140.def + ((bp.lv160.def - bp.lv140.def) * 10) / 20));
  });

  it('reflects Magic Level crit rate & crit dmg thresholds', () => {
    const r5 = db.characters.find((c) => c.rarity === 5)!;
    const r3 = db.characters.find((c) => c.rarity === 3)!;

    const ml0 = computeKiokuBaseStats(r5, { ascension: 5, magicLevel: 0 }, db.growthTables);
    expect(ml0.critRate).toBe(5);
    expect(ml0.critDmg).toBe(10);

    const ml60 = computeKiokuBaseStats(r5, { ascension: 5, magicLevel: 60 }, db.growthTables);
    expect(ml60.critRate).toBe(5);
    expect(ml60.critDmg).toBe(14); // Lv.26 (+2%) + Lv.50 (+2%)

    const ml118 = computeKiokuBaseStats(r5, { ascension: 5, magicLevel: 118 }, db.growthTables);
    expect(ml118.critRate).toBe(7.5); // Lv.61 (+2.5%) only
    expect(ml118.critDmg).toBe(20); // Lv.26,50,76,100,116 (+10%)

    const ml140 = computeKiokuBaseStats(r5, { ascension: 5, magicLevel: 140 }, db.growthTables);
    expect(ml140.critRate).toBe(10);
    expect(ml140.critDmg).toBe(20);

    // Rarity 3/4 vs 5 HP/ATK/DEF differ
    expect(getMagicLevelBonus(r3, 140, db.growthTables)).toEqual({
      hp: 2840,
      atk: 1104,
      def: 1104,
      critRate: 5,
      critDmg: 10,
    });
    expect(getMagicLevelBonus(r5, 140, db.growthTables)).toEqual({
      hp: 3150,
      atk: 1236,
      def: 1236,
      critRate: 5,
      critDmg: 10,
    });
  });

  it('uses standard (270) vs noPortrait (450) Heartphial tables accurately', () => {
    const standardChar = db.characters.find((c) => c.stats.heartphial.hp === 270)!;
    const kako = db.characters.find((c) => c.id === '10670101')!; // かこのキオク
    const madokaSenpai = db.characters.find((c) => c.id === '11520101')!; // まどか先輩のキオク

    expect(getHeartphialBonus(standardChar, 1, db.growthTables)).toEqual({ hp: 0, atk: 0, def: 0 });
    expect(getHeartphialBonus(standardChar, 4, db.growthTables)).toEqual({ hp: 0, atk: 0, def: 0 });
    expect(getHeartphialBonus(standardChar, 6, db.growthTables)).toEqual({ hp: 30, atk: 0, def: 0 });
    expect(getHeartphialBonus(standardChar, 25, db.growthTables)).toEqual({ hp: 120, atk: 40, def: 40 });
    expect(getHeartphialBonus(standardChar, 50, db.growthTables)).toEqual({ hp: 270, atk: 120, def: 120 });

    expect(getHeartphialBonus(kako, 4, db.growthTables)).toEqual({ hp: 30, atk: 0, def: 0 });
    expect(getHeartphialBonus(kako, 50, db.growthTables)).toEqual({ hp: 450, atk: 120, def: 120 });
    expect(getHeartphialBonus(madokaSenpai, 50, db.growthTables)).toEqual({ hp: 450, atk: 120, def: 120 });
  });

  it('propagates main & support growth into calculatePartyStats and battle unitInit identically', () => {
    const main = db.charactersById.get('10020101')!; // 時間停止攻撃
    const sup = db.charactersById.get('10100101')!; // 炎扇斬舞

    const partyMax = createEmptyParty('MAX');
    partyMax.slots[0] = {
      position: 1,
      kiokuId: main.id,
      ascension: 5,
      support: { kiokuId: sup.id, ascension: 5 },
      portraitId: null,
      crystals: [],
    };

    const partyPartial = createEmptyParty('育成途中');
    partyPartial.slots[0] = {
      position: 1,
      kiokuId: main.id,
      ascension: 5,
      level: 130,
      magicLevel: 110,
      heartphialLevel: 20,
      support: {
        kiokuId: sup.id,
        ascension: 2,
        level: 125,
        magicLevel: 120,
        heartphialLevel: 30,
      },
      portraitId: null,
      crystals: [],
    };

    const statsMax = calculatePartyStats(partyMax, db)[0]!;
    const statsPartial = calculatePartyStats(partyPartial, db)[0]!;

    const expectedMain = computeKiokuBaseStats(main, partyPartial.slots[0]!, db.growthTables);
    const expectedSup = computeKiokuBaseStats(sup, partyPartial.slots[0]!.support!, db.growthTables);

    expect(statsPartial.hp.mainBase).toBe(expectedMain.hp);
    expect(statsPartial.hp.supportBase16).toBe(Math.floor(expectedSup.hp * 0.16));
    expect(statsPartial.atk.supportBase16).toBe(Math.floor(expectedSup.atk * 0.16));
    expect(statsPartial.def.supportBase16).toBe(Math.floor(expectedSup.def * 0.16));
    expect(statsPartial.hp.baseTotal).toBeLessThan(statsMax.hp.baseTotal);
    expect(statsPartial.baseCritRate).toBe(7.5);
    expect(statsPartial.baseCritDmg).toBe(18);
    expect(statsPartial.critRate).toBe(7.5);
    expect(statsPartial.critDmg).toBe(18);

    // Check BattleSimulator unitInit matches calculatePartyStats base stats exactly
    const battleState = createInitialBattleState(db, partyPartial, createEmptyParty('空'));
    const unit = battleState.units[0]!;
    expect(unit.baseHp).toBe(statsPartial.hp.baseTotal);
    expect(unit.baseAtk).toBe(statsPartial.atk.baseTotal);
    expect(unit.baseDef).toBe(statsPartial.def.baseTotal);
    expect(unit.baseCritRate).toBe(statsPartial.baseCritRate);
    expect(unit.baseCritDmg).toBe(statsPartial.baseCritDmg);
  });

  it('serializes growth fields backward-compatibly (omits MAX, preserves non-MAX, clones cleanly)', () => {
    const party = createEmptyParty('シリアライズ検証');
    party.slots[0] = {
      position: 1,
      kiokuId: '10020101',
      ascension: 5,
      level: 160,
      magicLevel: 140,
      heartphialLevel: 50,
      support: {
        kiokuId: '10100101',
        ascension: 5,
        level: 160,
        magicLevel: 140,
        heartphialLevel: 50,
      },
      portraitId: null,
      crystals: [],
    };
    party.slots[1] = {
      position: 2,
      kiokuId: '10050301',
      ascension: 1,
      level: 127,
      magicLevel: 129,
      heartphialLevel: 35,
      support: {
        kiokuId: '10030101',
        ascension: 3,
        level: 135,
        magicLevel: 118,
        heartphialLevel: 25,
      },
      portraitId: null,
      crystals: [],
    };

    const serialized = serializeParty(party);
    // MAX slot omits optional growth fields
    expect(serialized.slots[0].level).toBeUndefined();
    expect(serialized.slots[0].magicLevel).toBeUndefined();
    expect(serialized.slots[0].heartphialLevel).toBeUndefined();
    expect(serialized.slots[0].support?.level).toBeUndefined();
    expect(serialized.slots[0].support?.magicLevel).toBeUndefined();
    expect(serialized.slots[0].support?.heartphialLevel).toBeUndefined();
    expect(isMaxGrowth(serialized.slots[0])).toBe(true);
    expect(isMaxGrowth(serialized.slots[0].support ?? undefined, true)).toBe(true);

    // Non-MAX slot preserves values
    expect(serialized.slots[1].level).toBe(127);
    expect(serialized.slots[1].magicLevel).toBe(129);
    expect(serialized.slots[1].heartphialLevel).toBe(35);
    expect(serialized.slots[1].support?.ascension).toBe(3);
    expect(serialized.slots[1].support?.level).toBe(135);
    expect(serialized.slots[1].support?.magicLevel).toBe(118);
    expect(serialized.slots[1].support?.heartphialLevel).toBe(25);

    // Round-trip deserialize & clone
    const roundTripped = deserializeParty(JSON.parse(JSON.stringify(serialized)));
    expect(roundTripped.slots[1]?.level).toBe(127);
    expect(roundTripped.slots[1]?.magicLevel).toBe(129);
    expect(roundTripped.slots[1]?.heartphialLevel).toBe(35);
    expect(roundTripped.slots[1]?.support?.ascension).toBe(3);
    expect(roundTripped.slots[1]?.support?.level).toBe(135);

    const cloned = clonePartyPreset(roundTripped);
    expect(cloned.slots[1]?.level).toBe(127);
    expect(cloned.slots[1]?.support?.heartphialLevel).toBe(25);

    // Legacy JSON without growth fields deserializes cleanly as MAX
    const legacy = deserializeParty({
      schemaVersion: 1,
      name: '旧データ',
      updatedAt: '2026-12-01T00:00:00.000Z',
      slots: [
        {
          position: 1,
          kiokuId: '10020101',
          ascension: 5,
          support: { kiokuId: '10100101', ascension: 5 },
          portraitId: null,
          crystals: [],
        },
      ],
    });
    expect(legacy.slots[0]?.level).toBeUndefined();
    expect(legacy.slots[0]?.support?.ascension).toBe(5);
    expect(isMaxGrowth(legacy.slots[0] ?? undefined)).toBe(true);
  });

  it('inverse-solves all 7 real party-detail screenshots accurately via tiered search (TIP-16)', () => {
    const cases: Array<{
      label: string;
      supId: string;
      supLv: number;
      blue: { hp: number; atk: number; def: number };
      expectedAsc: number;
      expectedMl: number;
      expectedHfRange: [number, number];
      expectedPass: 1 | 2 | 3 | 4;
    }> = [
      {
        label: 'homura + 水着杏子',
        supId: '10050201',
        supLv: 152,
        blue: { hp: 1730, atk: 576, def: 610 },
        expectedAsc: 5,
        expectedMl: 139,
        expectedHfRange: [49, 50],
        expectedPass: 1,
      },
      {
        label: 'kirika + ★4 こころ (心6-8)',
        supId: '10720101',
        supLv: 147,
        blue: { hp: 1358, atk: 361, def: 571 },
        expectedAsc: 5,
        expectedMl: 122,
        expectedHfRange: [6, 8],
        expectedPass: 4,
      },
      {
        label: 'koito + Nine Phases',
        supId: '10210101',
        supLv: 151,
        blue: { hp: 1639, atk: 548, def: 581 },
        expectedAsc: 5,
        expectedMl: 130,
        expectedHfRange: [49, 50],
        expectedPass: 1,
      },
      {
        label: 'tart + プルウィア☆マギカ',
        supId: '10010701',
        supLv: 147,
        blue: { hp: 1682, atk: 536, def: 596 },
        expectedAsc: 5,
        expectedMl: 138,
        expectedHfRange: [49, 50],
        expectedPass: 1,
      },
      {
        label: 'sana + ウワサの雷扇痺舞',
        supId: '10100201',
        supLv: 147,
        blue: { hp: 1510, atk: 431, def: 660 },
        expectedAsc: 5,
        expectedMl: 122,
        expectedHfRange: [49, 50],
        expectedPass: 1,
      },
      {
        label: 'sayaka + インフィニットポセイドン',
        supId: '10150101',
        supLv: 151,
        blue: { hp: 1641, atk: 528, def: 582 },
        expectedAsc: 5,
        expectedMl: 130,
        expectedHfRange: [49, 50],
        expectedPass: 1,
      },
      {
        label: 'enemy fuka + ウルトラグレートビッグハンマー',
        supId: '10120101',
        supLv: 145,
        blue: { hp: 1649, atk: 583, def: 496 },
        expectedAsc: 5,
        expectedMl: 130,
        expectedHfRange: [49, 50],
        expectedPass: 1,
      },
    ];

    for (const tc of cases) {
      const sup = db.charactersById.get(tc.supId)!;
      const res = inferSupportGrowthFromBlueDelta(sup, tc.supLv, tc.blue, db.growthTables);
      expect(res.matched, tc.label).toBe(true);
      expect(res.ascension, `${tc.label} asc`).toBe(tc.expectedAsc);
      expect(res.magicLevel, `${tc.label} ml`).toBe(tc.expectedMl);
      expect(res.heartphialRange, `${tc.label} hfRange`).toEqual(tc.expectedHfRange);
      expect(res.pass, `${tc.label} pass`).toBe(tc.expectedPass);
    }
  });

  it('verifies main Kioku OCR stats and detects Heartphial < 50 or OCR mismatch (TIP-16)', () => {
    const fuka = db.charactersById.get('11460101')!;
    const pot = db.portraitsById.get('116_the_savior_s_apostle')!;

    // Exact enemy fuka screenshot (Heartphial 50)
    const ok = verifyOrInferMainHeartphial(
      fuka,
      { level: 152, ascension: 5, magicLevel: 140 },
      pot.statsMax,
      { hp: 13021, atk: 4481, def: 4673 },
      { hp: 1649, atk: 583, def: 496 },
      db.growthTables,
    );
    expect(ok.verified).toBe(true);
    expect(ok.heartphialLevel).toBe(50);

    // Lower Heartphial (e.g. Lv.25) inferred cleanly
    const fuka25 = computeKiokuBaseStats(
      fuka,
      { level: 152, ascension: 5, magicLevel: 140, heartphialLevel: 25 },
      db.growthTables,
    );
    const low = verifyOrInferMainHeartphial(
      fuka,
      { level: 152, ascension: 5, magicLevel: 140 },
      pot.statsMax,
      {
        hp: fuka25.hp + pot.statsMax.hp + 1649,
        atk: fuka25.atk + pot.statsMax.atk + 583,
        def: fuka25.def + pot.statsMax.def + 496,
      },
      { hp: 1649, atk: 583, def: 496 },
      db.growthTables,
    );
    expect(low.verified).toBe(true);
    expect(low.heartphialRange).toEqual([25, 26]);

    // Corrupted OCR number flagged as unverified
    const bad = verifyOrInferMainHeartphial(
      fuka,
      { level: 152, ascension: 5, magicLevel: 140 },
      pot.statsMax,
      { hp: 13022, atk: 4481, def: 4673 },
      { hp: 1649, atk: 583, def: 496 },
      db.growthTables,
    );
    expect(bad.verified).toBe(false);
  });
});
