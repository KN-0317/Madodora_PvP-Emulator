import { describe, expect, it } from 'vitest';
import { applyHasteSequential, calcBaseAV, f32Add, f32Div, f32Mul, f32Sub } from '../float32';
import {
  calculateMatchupStats,
  calculatePartyStats,
  computeMainBaseStats,
  getOpeningSpeedDebuffKiokus,
  getPartyWideSpeedAuraPct,
} from '../statCalculator';
import { createEmptyParty } from '../serialization';
import { loadDatabaseFromDisk } from './testDb';

const db = loadDatabaseFromDisk();

describe('statCalculator', () => {
  it('reproduces Q2-5 / Q6-3 benchmark: Time Stop Strike Homura SPD === 281.0', () => {
    const party = createEmptyParty('ほむら最速テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: '10020101', // 時間停止攻撃 暁美ほむら
      ascension: 5,
      support: { kiokuId: '10100101', ascension: 5 }, // 炎扇斬舞 鶴乃 (Buffer)
      portraitId: '014_orbit_of_sora', // Orbit of SORA (SPD+20%)
      crystals: [
        {
          type: 'shared',
          id: 'quickstep_s', // 瞬速++ (SPD+8)
          boosts: ['boost_spd_flat_r4'],
        },
        {
          type: 'shared',
          id: 'direct_hit_s',
          boosts: ['boost_spd_flat_r4'],
        },
        {
          type: 'shared',
          id: 'crushing_blow_s',
          boosts: ['boost_spd_flat_r4'],
        },
      ],
    };

    const stats = calculatePartyStats(party, db);
    const homura = stats[0]!;
    expect(homura).not.toBeNull();
    expect(homura.buffAmpPct).toBeCloseTo(80, 6);
    expect(homura.spd.baseTotal).toBe(116);
    expect(homura.spd.ratioPct).toBeCloseTo(125, 6);
    expect(homura.spd.flatBonus).toBe(20);
    expect(homura.spd.finalValue).toBeCloseTo(281.0, 6);
    expect(homura.baseAV).toBeCloseTo(10000.0 / 281.0, 6);
    expect(homura.initialAV).toBeCloseTo(10000.0 / 281.0, 6);
    expect(homura.supportConditionMet).toBe(true);
    expect(homura.portraitConditionMet).toBe(true);
  });

  it('reproduces Q6-3 benchmark: party-wide SPD% aura === 89%', () => {
    const party = createEmptyParty('全体SPD89テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: '10020101', // 時間停止攻撃 A5
      ascension: 5,
      support: { kiokuId: '10100101', ascension: 5 }, // 炎扇斬舞
      portraitId: null,
      crystals: [],
    };
    party.slots[1] = {
      position: 2,
      kiokuId: '10030101', // ティロ・フィナーレ A5
      ascension: 5,
      support: { kiokuId: '10050201', ascension: 5 }, // 真夏のファイヤーアタック！ (Buffer)
      portraitId: null,
      crystals: [],
    };
    // Neutral 3rd member with no own SPD buffs to inspect aura directly
    const neutral = db.characters.find((c) => c.id === '10010101')!; // ルクス☆マギカ
    party.slots[2] = {
      position: 3,
      kiokuId: neutral.id,
      ascension: 0,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const aura = getPartyWideSpeedAuraPct(party, db);
    expect(aura).toBeCloseTo(89, 6);

    const stats = calculatePartyStats(party, db);
    const lux = stats[2]!;
    expect(lux.spd.ratioPct).toBeCloseTo(89, 6);
    expect(lux.spd.finalValue).toBe(f32Mul(neutral.stats.total.spd, f32Add(1, f32Div(89, 100))));

    // Mami has Self.HP% >= 50% -> +30% * 1.5 (+45%) on top of party aura +89% = 134%
    const mami = stats[1]!;
    expect(mami.buffAmpPct).toBeCloseTo(50, 6);
    expect(mami.spd.ratioPct).toBeCloseTo(134, 6);
  });

  it('computes initial AV with HASTE and does not amplify HASTE by UP_BUFF_EFFECT_VALUE', () => {
    const thunder = db.characters.find((c) => c.japaneseName === 'サンダー・トレント')!;
    const party = createEmptyParty('開幕行動値テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: thunder.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const stats = calculatePartyStats(party, db);
    const slot0 = stats[0]!;
    expect(slot0.hastePct).toBeCloseTo(65, 6);
    const expectedBaseAV = calcBaseAV(slot0.spd.finalValue);
    expect(slot0.baseAV).toBe(expectedBaseAV);
    expect(slot0.initialAV).toBe(applyHasteSequential(expectedBaseAV, expectedBaseAV, [35, 30], true));

    // Verify UP_BUFF_EFFECT_VALUE does NOT amplify HASTE on Doppel of Silence (40% + 15%) or A4 buffer
    const blackHomura = db.characters.find((c) => c.japaneseName === '黒い魔力による制圧')!;
    party.slots[1] = {
      position: 2,
      kiokuId: blackHomura.id,
      ascension: 5,
      support: { kiokuId: '10020201', ascension: 5 }, // check mismatched/matched HASTE
      portraitId: null,
      crystals: [],
    };
    const stats2 = calculatePartyStats(party, db);
    // Black Homura ability HASTE is 60%
    expect(stats2[1]!.hastePct).toBeGreaterThanOrEqual(60);
  });

  it('matches stats.total at A5 for all 128 Kioku and applies support 16% & portrait statsMax to base', () => {
    for (const k of db.characters) {
      const a5 = computeMainBaseStats(k, 5);
      expect(a5.hp).toBe(k.stats.total.hp);
      expect(a5.atk).toBe(k.stats.total.atk);
      expect(a5.def).toBe(k.stats.total.def);
      expect(a5.spd).toBe(k.stats.total.spd);

      const a0 = computeMainBaseStats(k, 0);
      expect(a0.hp).toBe(
        (k.stats.level.hp ?? 0) + (k.stats.heartphial.hp ?? 0) + (k.stats.magicLevel.hp ?? 0),
      );
    }

    const party = createEmptyParty('基礎ステ加算テスト');
    const main = db.charactersById.get('10020101')!; // 時間停止攻撃 (Void Buffer, ability ATK+5% All)
    const support = db.charactersById.get('10100101')!; // 炎扇斬舞 (Buffer -> matches!)
    const portrait = db.portraitsById.get('014_orbit_of_sora')!;

    party.slots[0] = {
      position: 1,
      kiokuId: main.id,
      ascension: 5,
      support: { kiokuId: support.id, ascension: 5 },
      portraitId: portrait.id,
      crystals: [],
    };

    const s = calculatePartyStats(party, db)[0]!;
    const expectedAtkBase =
      main.stats.total.atk + Math.floor(support.stats.total.atk * 0.16) + portrait.statsMax.atk;
    expect(s.atk.mainBase).toBe(main.stats.total.atk);
    expect(s.atk.supportBase16).toBe(Math.floor(support.stats.total.atk * 0.16));
    expect(s.atk.portraitBase).toBe(portrait.statsMax.atk);
    expect(s.atk.baseTotal).toBe(expectedAtkBase);
    // Ability ATK+5% amplified by A4(+50%)+Tsuruno(+30%) = 1.8x -> +9% applied to baseTotal (including portrait & support 16%)
    expect(s.atk.ratioPct).toBeCloseTo(9, 6);
    expect(s.atk.finalValue).toBeCloseTo(expectedAtkBase * 1.09, 6);
  });

  it('adds support 16% base stats even on condition mismatch while disabling support ability', () => {
    const party = createEmptyParty('条件不一致テスト');
    const main = db.charactersById.get('10020101')!; // Void Buffer
    const tsuruno = db.charactersById.get('10100101')!; // requires Buffer -> match
    const mami = db.charactersById.get('10030101')!; // requires Forest -> mismatch for Void Buffer!

    party.slots[0] = {
      position: 1,
      kiokuId: main.id,
      ascension: 5,
      support: { kiokuId: mami.id, ascension: 5 },
      portraitId: null,
      crystals: [],
    };

    const s = calculatePartyStats(party, db)[0]!;
    expect(s.supportConditionMet).toBe(false);
    expect(s.hp.supportBase16).toBe(Math.floor(mami.stats.total.hp * 0.16));
    expect(s.atk.supportBase16).toBe(Math.floor(mami.stats.total.atk * 0.16));
    expect(s.def.supportBase16).toBe(Math.floor(mami.stats.total.def * 0.16));
    // Mami support SPD+25% must NOT apply; only Homura's own (30+20)*1.5 = 75%
    expect(s.spd.ratioPct).toBeCloseTo(75, 6);
    expect(s.warnings.length).toBeGreaterThan(0);

    // Sanity check matching tsuruno is different
    expect(tsuruno.skills.supportAbility?.supportCondition).toBe('Buffer');
  });

  it('treats crystal and boost effects strictly as buffs, never modifying base stats', () => {
    const main = db.charactersById.get('10020101')!; // 時間停止攻撃 (ability ATK+5% All)
    const atkBoost = db.boostsById.get('boost_atk_flat_r10')!;
    const partyWithout = createEmptyParty('晶花なし');
    partyWithout.slots[0] = {
      position: 1,
      kiokuId: main.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const partyWith = createEmptyParty('武威・巧あり');
    partyWith.slots[0] = {
      position: 1,
      kiokuId: main.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [
        {
          type: 'shared',
          id: 'towering_offense_s', // 武威・巧++ (ATK+25%)
          boosts: [atkBoost.id],
        },
      ],
    };

    const sBase = calculatePartyStats(partyWithout, db)[0]!;
    const sEquipped = calculatePartyStats(partyWith, db)[0]!;

    // Base ATK must remain completely unchanged
    expect(sEquipped.atk.baseTotal).toBe(sBase.atk.baseTotal);
    expect(sEquipped.atk.mainBase).toBe(sBase.atk.mainBase);
    expect(sEquipped.atk.supportBase16).toBe(0);
    expect(sEquipped.atk.portraitBase).toBe(0);

    // Crystal +25% and boost flat go solely into buff ratio / flat bonus (no buffAmp on crystal)
    expect(sEquipped.atk.ratioPct).toBeCloseTo(sBase.atk.ratioPct + 25, 6);
    expect(sEquipped.atk.flatBonus).toBeCloseTo(atkBoost.effect.value, 6);
    expect(sEquipped.atk.finalValue).toBeCloseTo(
      sBase.atk.baseTotal * (1 + (sBase.atk.ratioPct + 25) / 100) + atkBoost.effect.value,
      6,
    );
  });

  it('computes targetingProbabilityPct from party targetingWeight sum', () => {
    const defender = db.characters.find((c) => c.targetingWeight === 15)!;
    const buffer = db.characters.find((c) => c.targetingWeight === 10)!;
    const attacker = db.characters.find((c) => c.targetingWeight === 5)!;

    const party = createEmptyParty('ヘイト確率テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: defender.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    party.slots[1] = {
      position: 2,
      kiokuId: buffer.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    party.slots[2] = {
      position: 3,
      kiokuId: attacker.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const stats = calculatePartyStats(party, db);
    expect(stats[0]!.partyTargetingWeightTotal).toBe(30);
    expect(stats[0]!.targetingProbabilityPct).toBeCloseTo(50, 6);
    expect(stats[1]!.targetingProbabilityPct).toBeCloseTo(100 / 3, 6);
    expect(stats[2]!.targetingProbabilityPct).toBeCloseTo(100 / 6, 6);
  });
});

describe('calculateMatchupStats (opening SPD debuffs & follow-ups)', () => {
  function buildMaxHomuraParty() {
    const party = createEmptyParty('最速ほむら');
    party.slots[0] = {
      position: 1,
      kiokuId: '10020101', // 時間停止攻撃 A5
      ascension: 5,
      support: { kiokuId: '10100101', ascension: 5 }, // 炎扇斬舞
      portraitId: '014_orbit_of_sora',
      crystals: [
        { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
        { type: 'shared', id: 'direct_hit_s', boosts: ['boost_spd_flat_r4'] },
        { type: 'shared', id: 'crushing_blow_s', boosts: ['boost_spd_flat_r4'] },
      ],
    };
    return party;
  }

  it('applies La Danse Macabre (A5) + Vinctio support (+10% debuff amp) -> -14% SPD debuff', () => {
    const ally = buildMaxHomuraParty();
    const enemy = createEmptyParty('マカブル防衛');
    enemy.slots[0] = {
      position: 1,
      kiokuId: '11200101', // ラ・ダンス・マカブル (Debuffer, A4 debuff amp +30%)
      ascension: 5,
      support: { kiokuId: '10010801', ascension: 5 }, // ウィンクティオ☆マギカ (Debuffer -> +10% debuff amp)
      portraitId: null,
      crystals: [],
    };

    const res = calculateMatchupStats(ally, enemy, db);
    const homura = res.ally[0]!;
    expect(res.enemy[0]!.debuffAmpPct).toBeCloseTo(40, 6);
    expect(homura.buffedSpd).toBeCloseTo(281.0, 6);
    expect(homura.spdDebuffRatioPct).toBeCloseTo(14.0, 6);
    const expectedSpd = f32Mul(281.0, f32Sub(1, f32Div(14.0, 100)));
    expect(homura.finalSpdAfterDebuff).toBe(expectedSpd);
    expect(homura.initialAV).toBe(calcBaseAV(expectedSpd));
  });

  it('applies Kyubey Bomb opening follow-up (Kyubey Blast -5% SPD) with A4+support debuff amp (-7%) and self buffs', () => {
    const ally = buildMaxHomuraParty();
    const kb = db.characters.find((c) => c.japaneseName === 'キュゥべえボムによる爆破攻撃')!;
    const enemy = createEmptyParty('ボム防衛');
    enemy.slots[0] = {
      position: 1,
      kiokuId: kb.id,
      ascension: 5,
      support: { kiokuId: '11170101', ascension: 5 }, // デサンテグラシオン (Debuffer -> +10% debuff amp +10% SPD)
      portraitId: null,
      crystals: [{ type: 'unique', id: `unique:${kb.id}`, boosts: [] }],
    };

    const res = calculateMatchupStats(ally, enemy, db);
    const homura = res.ally[0]!;
    const kbStats = res.enemy[0]!;

    expect(kbStats.debuffAmpPct).toBeCloseTo(40, 6);
    expect(homura.buffedSpd).toBeCloseTo(281.0, 6);
    expect(homura.spdDebuffRatioPct).toBeCloseTo(7.0, 6);
    const expectedSpd = f32Mul(281.0, f32Sub(1, f32Div(7.0, 100)));
    expect(homura.finalSpdAfterDebuff).toBe(expectedSpd);
    expect(homura.initialAV).toBe(calcBaseAV(expectedSpd));

    // Self: support SPD+10% + opening follow-up SPD+8% + uniqueCrystalis SPD+10% (Kyubey Blast enemy present) = +28%
    expect(kbStats.spd.ratioPct).toBeCloseTo(28, 6);
  });

  it('stacks La Danse Macabre (14%) and Kyubey Bomb A5 no-support (6.5%) -> -20.5% SPD debuff', () => {
    const ally = buildMaxHomuraParty();
    const kb = db.characters.find((c) => c.japaneseName === 'キュゥべえボムによる爆破攻撃')!;
    const enemy = createEmptyParty('複合デバフ防衛');
    enemy.slots[0] = {
      position: 1,
      kiokuId: '11200101', // ラ・ダンス・マカブル A5
      ascension: 5,
      support: { kiokuId: '10010801', ascension: 5 }, // ウィンクティオ☆マギカ (+10%)
      portraitId: null,
      crystals: [],
    };
    enemy.slots[1] = {
      position: 2,
      kiokuId: kb.id, // キュゥべえボム A5 (+30%)
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const res = calculateMatchupStats(ally, enemy, db);
    const homura = res.ally[0]!;
    expect(homura.spdDebuffRatioPct).toBeCloseTo(20.5, 6);
    expect(homura.finalSpdAfterDebuff).toBe(f32Mul(281.0, f32Sub(1, f32Div(20.5, 100))));
  });

  it('respects ascension and support condition for debuff amplification', () => {
    const ally = buildMaxHomuraParty();
    const enemyMismatch = createEmptyParty('A3不一致');
    enemyMismatch.slots[0] = {
      position: 1,
      kiokuId: '11200101', // A3 -> no A4 debuff amp
      ascension: 3,
      support: { kiokuId: '10010101', ascension: 5 }, // non-matching
      portraitId: null,
      crystals: [],
    };
    expect(calculateMatchupStats(ally, enemyMismatch, db).ally[0]!.spdDebuffRatioPct).toBeCloseTo(
      10,
      6,
    );

    const enemyMatchedSupport = createEmptyParty('A3一致サポート');
    enemyMatchedSupport.slots[0] = {
      position: 1,
      kiokuId: '11200101', // A3 -> no A4 debuff amp
      ascension: 3,
      support: { kiokuId: '10010801', ascension: 5 }, // Debuffer -> +10% debuff amp
      portraitId: null,
      crystals: [],
    };
    expect(
      calculateMatchupStats(ally, enemyMatchedSupport, db).ally[0]!.spdDebuffRatioPct,
    ).toBeCloseTo(11, 6);
  });
});

describe('getOpeningSpeedDebuffKiokus', () => {
  it('dynamically detects La Danse Macabre and Kyubey Bomb from characters.json', () => {
    const list = getOpeningSpeedDebuffKiokus(db);
    expect(list.length).toBe(2);

    const macabre = list.find((d) => d.japaneseName === 'ラ・ダンス・マカブル');
    expect(macabre).toEqual({
      kiokuId: '11200101',
      japaneseName: 'ラ・ダンス・マカブル',
      characterJapaneseName: expect.any(String),
      viaFollowUp: false,
      rawPct: 10,
      rawFlat: 0,
    });

    const kyubey = list.find((d) => d.japaneseName === 'キュゥべえボムによる爆破攻撃');
    expect(kyubey).toMatchObject({
      japaneseName: 'キュゥべえボムによる爆破攻撃',
      viaFollowUp: true,
      rawPct: 5,
      rawFlat: 0,
    });
  });

  it('detects and applies a synthetic future Kioku inflicting DWN_SPD_RATIO directly in opening follow-up', () => {
    const template = db.charactersById.get('10020101')!;
    const synthetic = {
      ...template,
      id: '99999901',
      japaneseName: 'テスト開幕デバフ',
      characterJapaneseName: 'テストキャラ',
      ascensions: [],
      skills: {
        ...template.skills,
        uniqueCrystalis: null,
        ability: {
          ...template.skills.ability,
          logic: {
            effects: [
              {
                opcode: 'ADDITIONAL_SKILL_ACT',
                params: { 'Skill ID': 'syn_followup_1', Range: 'All' },
                triggers: ['BATTLE_START'],
                condition: null,
                effectConditions: null,
              },
            ],
            conditionalSkills: [
              {
                skillId: 'syn_followup_1',
                name: 'Synthetic Opening Debuff',
                effects: [
                  {
                    opcode: 'DWN_SPD_RATIO',
                    params: { Range: 'All', Amount: '15%' },
                    triggers: ['ATTACK_END'],
                    condition: null,
                    effectConditions: null,
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const syntheticById = new Map(db.charactersById);
    syntheticById.set(synthetic.id, synthetic);
    const syntheticDb = {
      ...db,
      characters: [...db.characters, synthetic],
      charactersById: syntheticById,
    };

    const detected = getOpeningSpeedDebuffKiokus(syntheticDb).find(
      (d) => d.kiokuId === '99999901',
    );
    expect(detected).toEqual({
      kiokuId: '99999901',
      japaneseName: 'テスト開幕デバフ',
      characterJapaneseName: 'テストキャラ',
      viaFollowUp: true,
      rawPct: 15,
      rawFlat: 0,
    });

    const ally = createEmptyParty('味方');
    ally.slots[0] = {
      position: 1,
      kiokuId: '10020101',
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    const enemy = createEmptyParty('相手');
    enemy.slots[0] = {
      position: 1,
      kiokuId: '99999901',
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const res = calculateMatchupStats(ally, enemy, syntheticDb);
    expect(res.ally[0]!.spdDebuffRatioPct).toBeCloseTo(15, 6);
    expect(res.allyIncomingSpdDebuffs[0]).toMatchObject({
      sourceLabel: 'テスト開幕デバフ（開幕追撃）',
      rawPct: 15,
      effectivePct: 15,
    });
  });
});

describe('initial MP and left-to-right opening activation order', () => {
  it('applies Kirika barrier MP recovery aura only when Kirika is to the left of Fuuka', () => {
    const kirika = db.charactersById.get('11250101')!; // ヴァンパイアファング
    const fuuka = db.characters.find((c) => c.japaneseName === 'ファイナル・フェイトブルーム')!;

    // [Kirika, Fuuka] -> Kirika A2 grants barrier & ability gives +10% MP rec before Fuuka gains 60 MP -> 66 / 90
    const kirikaLeft = createEmptyParty('キリカ左');
    kirikaLeft.slots[0] = {
      position: 1,
      kiokuId: kirika.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    kirikaLeft.slots[1] = {
      position: 2,
      kiokuId: fuuka.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const resLeft = calculatePartyStats(kirikaLeft, db);
    expect(resLeft[1]!.maxMp).toBe(90);
    expect(resLeft[1]!.initialMp).toBe(66);
    expect(resLeft[1]!.initialMpRaw).toBeCloseTo(66, 6);
    expect(resLeft[1]!.mpGainDetails[0].ratePctAtGain).toBe(10);
    expect(resLeft[1]!.mpRecoveryRatePct).toBe(10);

    // [Fuuka, Kirika] -> Fuuka gains 60 MP before Kirika applies barrier -> 60 / 90, final eff +10%
    const fuukaLeft = createEmptyParty('ふうか左');
    fuukaLeft.slots[0] = {
      position: 1,
      kiokuId: fuuka.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    fuukaLeft.slots[1] = {
      position: 2,
      kiokuId: kirika.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };

    const resRight = calculatePartyStats(fuukaLeft, db);
    expect(resRight[0]!.initialMp).toBe(60);
    expect(resRight[0]!.mpGainDetails[0].ratePctAtGain).toBe(0);
    expect(resRight[0]!.mpRecoveryRatePct).toBe(10);
  });

  it('evaluates own stages in order: ability -> ascensions -> portrait -> support -> crystals', () => {
    const aquaTempest = db.characters.find((c) => c.japaneseName === 'アクア・テンペスト')!; // Aqua, A2: +30 MP
    const poseidon = db.characters.find((c) => c.japaneseName === 'インフィニットポセイドン')!; // supCond: Aqua, +15 MP
    const mpPortrait = db.portraits.find((p) =>
      p.ability.effects.some((e) => e.stat === 'mp_recovery_rate' && e.value === 15 && !e.condition),
    )!;
    const manaCrystal = db.sharedCrystalsById.get('mana_infusion_s')!;

    const party = createEmptyParty('装備順テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: aquaTempest.id,
      ascension: 5,
      support: { kiokuId: poseidon.id, ascension: 5 },
      portraitId: mpPortrait.id,
      crystals: [{ type: 'shared', id: manaCrystal.id, boosts: [] }],
    };

    const stats = calculatePartyStats(party, db)[0]!;
    // A2 +30 MP runs at 0% (before portrait/crystal) = 30
    // Support +15 MP runs after portrait (+15%) and before crystal (+10%) = 15 * 1.15 = 17.25
    expect(stats.mpGainDetails).toHaveLength(2);
    expect(stats.mpGainDetails[0].ratePctAtGain).toBe(0);
    expect(stats.mpGainDetails[0].effectiveAmount).toBeCloseTo(30, 6);
    expect(stats.mpGainDetails[1].ratePctAtGain).toBe(15);
    expect(stats.mpGainDetails[1].effectiveAmount).toBeCloseTo(17.25, 6);
    expect(stats.initialMpRaw).toBeCloseTo(47.25, 6);
    expect(stats.initialMp).toBe(47);
    expect(stats.mpRecoveryRatePct).toBe(25);
  });

  it('applies A1 MP recovery rate before A2 initial MP on self ascensions', () => {
    const unit = db.characters.find((c) => c.japaneseName === '絶対自壊演舞')!; // A1 +30%, A2 +50 MP
    const party = createEmptyParty('凸順テスト');
    party.slots[0] = {
      position: 1,
      kiokuId: unit.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    const stats = calculatePartyStats(party, db)[0]!;
    expect(stats.initialMp).toBe(65);
    expect(stats.mpGainDetails[0].ratePctAtGain).toBe(30);
  });

  it('evaluates crystal slots top-to-bottom (魔填++ before EX vs EX before 魔填++)', () => {
    const sakuragatari = db.characters.find((c) => c.japaneseName === '桜語り')!; // EX: +40 MP
    const manaCrystal = db.sharedCrystalsById.get('mana_infusion_s')!;

    const manaFirst = createEmptyParty('魔填先');
    manaFirst.slots[0] = {
      position: 1,
      kiokuId: sakuragatari.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [
        { type: 'shared', id: manaCrystal.id, boosts: [] },
        { type: 'unique', id: `unique:${sakuragatari.id}`, boosts: [] },
      ],
    };
    expect(calculatePartyStats(manaFirst, db)[0]!.initialMp).toBe(44);

    const exFirst = createEmptyParty('EX先');
    exFirst.slots[0] = {
      position: 1,
      kiokuId: sakuragatari.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [
        { type: 'unique', id: `unique:${sakuragatari.id}`, boosts: [] },
        { type: 'shared', id: manaCrystal.id, boosts: [] },
      ],
    };
    expect(calculatePartyStats(exFirst, db)[0]!.initialMp).toBe(40);
  });

  it('marks BP-based special attack units (e.g. Vinctio☆Magica) as isBpUnit', () => {
    const vinctio = db.characters.find((c) => c.japaneseName === 'ウィンクティオ☆マギカ')!;
    const party = createEmptyParty('BPテスト');
    party.slots[0] = {
      position: 1,
      kiokuId: vinctio.id,
      ascension: 5,
      support: null,
      portraitId: null,
      crystals: [],
    };
    const stats = calculatePartyStats(party, db)[0]!;
    expect(stats.isBpUnit).toBe(true);
    expect(stats.maxMp).toBe(0);
    expect(stats.initialMp).toBe(0);
  });

  it('computes opening SPD buffs accurately for 新春ほむら (10020901) main & support', () => {
    const nyHomura = db.charactersById.get('10020901')!;
    const fuuka = db.charactersById.get('11460101')!;
    const mami = db.charactersById.get('10030101')!;
    const tsuruno = db.charactersById.get('10100101')!;
    expect(nyHomura.unreleased).toBe(true);

    // A4: +15% all, +37.5% Dark (15 + 22.5), +150% self (+187.5% total on self!)
    const party = createEmptyParty('新春ほむら検証');
    party.slots[0] = { position: 1, kiokuId: nyHomura.id, ascension: 4, support: null, portraitId: null, crystals: [] };
    party.slots[1] = { position: 2, kiokuId: fuuka.id, ascension: 5, support: null, portraitId: null, crystals: [] };
    party.slots[2] = { position: 3, kiokuId: mami.id, ascension: 0, support: null, portraitId: null, crystals: [] };
    const stats = calculatePartyStats(party, db);
    expect(stats[0]!.spd.ratioPct).toBeCloseTo(187.5, 5);
    expect(stats[1]!.spd.ratioPct).toBeCloseTo(37.5, 5);
    expect(stats[2]!.spd.ratioPct).toBeCloseTo(45, 5); // Mami A0: own +30% + NY Homura +15% all (no Dark +22.5% leak!)

    // With Tsuruno support (+30% buff amp & +15% SPD): total amp +80% => self +180%, Dark +45% (18+27), non-Dark +18% (+ Mami self +30% = 48%)
    party.slots[0]!.support = { kiokuId: tsuruno.id, ascension: 5 };
    const statsAmp = calculatePartyStats(party, db);
    expect(statsAmp[0]!.spd.ratioPct).toBeCloseTo(18 + 27 + 180 + 15, 5);
    expect(statsAmp[1]!.spd.ratioPct).toBeCloseTo(18 + 27, 5);
    expect(statsAmp[2]!.spd.ratioPct).toBeCloseTo(48, 5);

    // As support on a Buffer (Mami A0): +10% self SPD + +5% all-ally SPD
    const supParty = createEmptyParty('新春ほむらサポ検証');
    supParty.slots[0] = { position: 1, kiokuId: mami.id, ascension: 0, support: { kiokuId: nyHomura.id, ascension: 5 }, portraitId: null, crystals: [] };
    supParty.slots[1] = { position: 2, kiokuId: fuuka.id, ascension: 5, support: null, portraitId: null, crystals: [] };
    const supStats = calculatePartyStats(supParty, db);
    expect(supStats[0]!.spd.ratioPct).toBeCloseTo(45, 5); // Mami self +30% + NY Homura support +10% self + +5% all
    expect(supStats[1]!.spd.ratioPct).toBeCloseTo(5, 5);
  });

  it('computes opening HASTE accurately for プリマ・ルーチェ (10080501) with Doppel Iroha support', () => {
    const prima = db.charactersById.get('10080501')!;
    const doppel = db.charactersById.get('10080102')!;
    const glassHomura = db.charactersById.get('10020101')!;
    const mami = db.charactersById.get('10030101')!;
    expect(prima.unreleased).toBe(true);

    const solo = createEmptyParty('プリマ単体');
    solo.slots[0] = { position: 1, kiokuId: prima.id, ascension: 5, support: null, portraitId: null, crystals: [] };
    expect(calculatePartyStats(solo, db)[0]!.hastePct).toBeCloseTo(60, 5);

    const fast = createEmptyParty('プリマ最速');
    fast.slots[0] = { position: 1, kiokuId: glassHomura.id, ascension: 5, support: { kiokuId: '10100101', ascension: 5 }, portraitId: null, crystals: [] };
    fast.slots[1] = { position: 2, kiokuId: mami.id, ascension: 5, support: { kiokuId: '10050201', ascension: 5 }, portraitId: null, crystals: [] };
    fast.slots[2] = {
      position: 3,
      kiokuId: prima.id,
      ascension: 5,
      support: { kiokuId: doppel.id, ascension: 5 },
      portraitId: '014_orbit_of_sora', // SPD +20%
      crystals: [{ type: 'shared', id: 'swiftness_s', boosts: ['spd_3'] }, { type: 'shared', id: 'hp_s', boosts: ['spd_3'] }, { type: 'shared', id: 'def_s', boosts: ['spd_3'] }],
    };
    const fastStats = calculatePartyStats(fast, db)[2]!;
    expect(fastStats.hastePct).toBeCloseTo(75, 5);
    expect(fastStats.initialAV).toBeLessThan(11.267);
  });

  it('computes Charge-scaled opening SPD for 志伸あきら (11580101) across A0/A2/EX', () => {
    const akira = db.charactersById.get('11580101')!;
    expect(akira.unreleased).toBe(true);
    const calc = (asc: 0 | 2, hasEx: boolean) => {
      const p = createEmptyParty('あきら検証');
      p.slots[0] = {
        position: 1,
        kiokuId: akira.id,
        ascension: asc,
        support: null,
        portraitId: null,
        crystals: hasEx ? [{ type: 'unique', id: `unique:${akira.id}`, boosts: [] }] : [],
      };
      return calculatePartyStats(p, db)[0]!.spd.ratioPct;
    };
    expect(calc(0, false)).toBeCloseTo(25, 5); // 50% Charge => 5 * 5%
    expect(calc(0, true)).toBeCloseTo(35, 5);  // 70% Charge => 7 * 5%
    expect(calc(2, false)).toBeCloseTo(40, 5); // 80% Charge => 8 * 5%
    expect(calc(2, true)).toBeCloseTo(50, 5);  // 100% Charge => 10 * 5%
  });
});
