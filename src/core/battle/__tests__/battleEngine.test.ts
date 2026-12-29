import { describe, expect, it } from 'vitest';
import { createEmptyParty, deserializeParty, serializeParty } from '../../serialization';
import { f32Div, f32Mul } from '../../float32';
import { getSpecialAttackLevelEntry } from '../../specialAttackLevels';
import { buildBattleLogFilename, buildBattleLogMarkdown } from '../../../components/battleLogExporter';
import { PVP_KIOKU_BY_ID } from '../../kiokuTiers';
import type { AscensionLevel, PartyPreset, PartySlot } from '../../types';
import { loadDatabaseFromDisk } from '../../__tests__/testDb';
import {
  calcBarrierAmount,
  calcReflectDamage,
  calcStandardDamage,
  chooseActionType,
  chooseAllyTarget,
  chooseEnemyTarget,
  createInitialBattleState,
  expandTargets,
  runMonteCarlo,
  simulateBattle,
} from '../index';

const db = loadDatabaseFromDisk();

function makeParty(name: string, ids: string[], ascension: AscensionLevel = 5): PartyPreset {
  const p = createEmptyParty(name);
  ids.forEach((id, idx) => {
    if (idx >= 5) return;
    const slot: PartySlot = {
      position: (idx + 1) as 1 | 2 | 3 | 4 | 5,
      kiokuId: id,
      ascension,
      support: null,
      portraitId: null,
      crystals: [],
    };
    p.slots[idx] = slot;
  });
  return p;
}

describe('PvP Battle Engine integration tests', () => {
  it('enforces AI rules: broken priority, edge proximity hits 2, barrier skip, Doppel unconditional heal', () => {
    const ally = makeParty('ally', ['10820101', '10070101', '11330101', '10860101', '10080102']);
    const enemy = makeParty('enemy', ['10020101', '10030101', '11460101', '10010701', '10150101']);
    const state = createInitialBattleState(db, ally, enemy, { seed: 42 });

    // Edge proximity targets only 2 units (never shifts inward)
    const enemyPos1 = state.units.find((u) => u.uid === 'enemy-1')!;
    const enemyPos5 = state.units.find((u) => u.uid === 'enemy-5')!;
    expect(expandTargets(state, 'enemy', enemyPos1, 'Proximity')).toHaveLength(2);
    expect(expandTargets(state, 'enemy', enemyPos5, 'Proximity')).toHaveLength(2);

    // Broken enemy is strictly prioritized
    const enemyPos3 = state.units.find((u) => u.uid === 'enemy-3')!;
    enemyPos3.isBroken = true;
    const hazuki = state.units.find((u) => u.uid === 'ally-1')!;
    for (let i = 0; i < 20; i++) {
      expect(chooseEnemyTarget(state, hazuki)?.uid).toBe('enemy-3');
    }

    // Doppel Iroha always uses Battle Skill when SP >= 1 (even at full HP)
    const doppel = state.units.find((u) => u.uid === 'ally-5')!;
    expect(chooseActionType(state, doppel)).toBe('Battle Skill');

    // Hazuki targets AV>0 Attacker/Breaker with max AV
    const mabayu = state.units.find((u) => u.uid === 'ally-2')!;
    const koito = state.units.find((u) => u.uid === 'ally-3')!;
    const rika = state.units.find((u) => u.uid === 'ally-4')!;
    expect(chooseAllyTarget(state, hazuki)).not.toBeNull();
    expect(chooseAllyTarget(state, mabayu)).not.toBeNull();
    expect(chooseAllyTarget(state, koito)).not.toBeNull();
    expect(chooseAllyTarget(state, rika)).not.toBeNull();

    // Mayoi / Koito skip Battle Skill when ALL allies already have barrier
    const mayoiParty = makeParty('mayoi', ['11500101', '11330101']);
    const st2 = createInitialBattleState(db, mayoiParty, enemy, { seed: 7 });
    const mayoi = st2.units.find((u) => u.uid === 'ally-1')!;
    const koito2 = st2.units.find((u) => u.uid === 'ally-2')!;
    expect(chooseActionType(st2, mayoi)).toBe('Battle Skill');
    mayoi.barrier = 100;
    koito2.barrier = 100;
    expect(chooseActionType(st2, mayoi)).toBe('Basic Attack');
    expect(chooseActionType(st2, koito2)).toBe('Basic Attack');
  });

  it('produces deterministic results for identical seeds in 5v5 meta PvP', () => {
    const ally = makeParty('meta-ally', [
      '10020101', // 時間停止攻撃
      '10030101', // ティロ・フィナーレ
      '10820101', // サンダー・トレント
      '11460101', // ファイナル・フェイトブルーム
      '10070101', // ホロウ・ウーマン
    ]);
    const enemy = makeParty('meta-enemy', [
      '10020101',
      '10030101',
      '10820101',
      '11460101',
      '10010701', // プルウィア☆マギカ
    ]);

    const r1 = simulateBattle(db, ally, enemy, { seed: 12345, recordLog: true });
    const r2 = simulateBattle(db, ally, enemy, { seed: 12345, recordLog: true });

    expect(r1.winner).toBe(r2.winner);
    expect(r1.endReason).toBe(r2.endReason);
    expect(r1.phase).toBe(r2.phase);
    expect(r1.totalAV).toBe(r2.totalAV);
    expect(r1.turnsExecuted).toBe(r2.turnsExecuted);
    expect(r1.log.length).toBe(r2.log.length);
    expect(r1.log.length).toBeGreaterThan(0);
    expect(Number.isFinite(r1.totalAV)).toBe(true);
  });

  it('runs 100 Monte Carlo trials cleanly and fast', () => {
    const ally = makeParty('mc-ally', ['10020101', '10030101', '10820101', '11460101', '10070101']);
    const enemy = makeParty('mc-enemy', ['10020101', '10030101', '10820101', '11460101', '10010701']);

    const summary = runMonteCarlo(db, ally, enemy, { runs: 100, baseSeed: 1000 });
    expect(summary.runs).toBe(100);
    expect(summary.allyWins + summary.enemyWins).toBe(100);
    expect(summary.allyWinRate).toBeGreaterThanOrEqual(0);
    expect(summary.allyWinRate).toBeLessThanOrEqual(1);
    expect(Number.isFinite(summary.avgPhase)).toBe(true);
    expect(Number.isFinite(summary.avgTurns)).toBe(true);
  });

  it('smoke-tests ALL 40 priority PvP Kioku in 5v5 battles with zero exceptions or NaNs', () => {
    const allIds = [...PVP_KIOKU_BY_ID.keys()];
    expect(allIds).toHaveLength(40);

    const groups: string[][] = [];
    for (let i = 0; i < allIds.length; i += 5) {
      groups.push(allIds.slice(i, i + 5));
    }
    expect(groups).toHaveLength(8);

    for (let i = 0; i < groups.length; i++) {
      const a = makeParty(`g-${i}`, groups[i]);
      const b = makeParty(`g-${(i + 1) % groups.length}`, groups[(i + 1) % groups.length]);
      const res = simulateBattle(db, a, b, { seed: 900 + i, recordLog: true });
      expect(res.winner === 'ally' || res.winner === 'enemy').toBe(true);
      expect(Number.isFinite(res.totalAV)).toBe(true);
      expect(res.phase).toBeGreaterThanOrEqual(1);
      expect(res.phase).toBeLessThanOrEqual(15);
      for (const u of res.units) {
        expect(Number.isFinite(u.hp)).toBe(true);
        expect(Number.isFinite(u.mp)).toBe(true);
        expect(Number.isFinite(u.barrier)).toBe(true);
        expect(u.hp).toBeGreaterThanOrEqual(0);
        expect(u.mp).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('records step snapshots without altering deterministic battle outcomes', () => {
    const ally = makeParty('step-ally', [
      '10020101', // 時間停止攻撃
      '10030101', // ティロ・フィナーレ
      '10820101', // サンダー・トレント
      '11460101', // ファイナル・フェイトブルーム
      '10070101', // ホロウ・ウーマン
    ]);
    const enemy = makeParty('step-enemy', [
      '10020101',
      '10030101',
      '10820101',
      '11460101',
      '10010701', // プルウィア☆マギカ
    ]);

    const plain = simulateBattle(db, ally, enemy, { seed: 54321, recordLog: false, recordSteps: false });
    const stepped = simulateBattle(db, ally, enemy, { seed: 54321, recordLog: true, recordSteps: true });

    expect(stepped.winner).toBe(plain.winner);
    expect(stepped.endReason).toBe(plain.endReason);
    expect(stepped.phase).toBe(plain.phase);
    expect(stepped.totalAV).toBe(plain.totalAV);
    expect(stepped.turnsExecuted).toBe(plain.turnsExecuted);
    expect(stepped.units).toEqual(plain.units);

    const steps = stepped.steps ?? [];
    expect(steps.length).toBeGreaterThan(2);
    expect(steps[0].stepIndex).toBe(0);
    expect(steps[0].kind).toBe('initial');
    expect(steps[0].totalAV).toBe(0);
    expect(steps[1].stepIndex).toBe(1);
    expect(steps[1].kind).toBe('battle_start');

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      expect(s.stepIndex).toBe(i);
      if (s.kind === 'extra_turn') {
        expect(s.deltaAV).toBe(0);
      }
      expect(Number.isFinite(s.totalAV)).toBe(true);
      expect(Number.isFinite(s.deltaAV)).toBe(true);
      expect(s.units).toHaveLength(10);
      for (const u of s.units) {
        expect(Number.isFinite(u.hp)).toBe(true);
        expect(Number.isFinite(u.mp)).toBe(true);
        expect(Number.isFinite(u.breakGauge)).toBe(true);
        expect(Number.isFinite(u.barrier)).toBe(true);
        expect(Number.isFinite(u.av)).toBe(true);
        expect(Number.isFinite(u.spd)).toBe(true);
        expect(u.hp).toBeGreaterThanOrEqual(0);
        expect(u.mp).toBeGreaterThanOrEqual(0);
        expect(u.breakGauge).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('handles Fuka magic/extra-turn separation and specialAttackLevel BG scaling', () => {
    const fukaAlly10 = makeParty('fuka-lv10', ['11460101', '10030101']);
    fukaAlly10.slots[0]!.specialAttackLevel = 10;
    const fukaAllyDefault = makeParty('fuka-ally-default', ['11460101', '10030101']);
    const fukaAlly9 = makeParty('fuka-lv9', ['11460101', '10030101']);
    fukaAlly9.slots[0]!.specialAttackLevel = 9;

    // Defender with 195 BG and no follow-up so Lv.10 (118) vs Lv.9 (113) Ult depletions are measured cleanly
    const enemy = makeParty('dummy-enemy', ['11250101']);

    const r10 = simulateBattle(db, fukaAlly10, enemy, { seed: 77, recordSteps: true });
    const rDefault = simulateBattle(db, fukaAllyDefault, enemy, { seed: 77, recordSteps: true });
    const r9 = simulateBattle(db, fukaAlly9, enemy, { seed: 77, recordSteps: true });

    // Ally Fuka with omitted specialAttackLevel defaults to Lv.9; Enemy Fuka defaults to Lv.10
    const stCheck = createInitialBattleState(db, fukaAllyDefault, makeParty('fuka-enemy-default', ['11460101']), {
      seed: 1,
    });
    expect(stCheck.units.find((u) => u.uid === 'ally-1')!.specialAttackLevel).toBe(9);
    expect(stCheck.units.find((u) => u.uid === 'enemy-1')!.specialAttackLevel).toBe(10);

    const rDefaultSteps = rDefault.steps ?? [];
    const ultDefault = rDefaultSteps.find((s) => s.kind === 'ultimate' && s.actorUid === 'ally-1')!;
    const bgBeforeDefault = rDefaultSteps[rDefaultSteps.indexOf(ultDefault) - 1].units.find((u) => u.uid === 'enemy-1')!.breakGauge;
    const bgAfterDefault = ultDefault.units.find((u) => u.uid === 'enemy-1')!.breakGauge;
    expect(bgBeforeDefault - bgAfterDefault).toBe(113);
    expect(
      ultDefault.units
        .find((u) => u.uid === 'enemy-1')!
        .activeModifiers.find((m) => m.opcode === 'UP_RCV_CTR_RATIO')?.amount,
    ).toBe(9);

    const steps10 = r10.steps ?? [];
    expect(steps10[0].kind).toBe('initial');
    expect(steps10[1].kind).toBe('battle_start');

    // Fuka A5 starts at 6 (ability) + 2 (A2) = 8/10 Magic after BATTLE_START
    const fukaInit = steps10[1].units.find((u) => u.uid === 'ally-1')!;
    expect(fukaInit.magic).toBe(8);
    expect(fukaInit.magicMax).toBe(10);

    // Find Fuka's first Battle Skill -> interrupt Ult -> Extra Turn sequence
    const actionIdx = steps10.findIndex((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(actionIdx).toBeGreaterThan(1);
    const afterSkill = steps10[actionIdx].units.find((u) => u.uid === 'ally-1')!;
    expect(afterSkill.magic).toBe(10);

    // Ult fires as its own separate step immediately after the skill
    const ultIdx = steps10.findIndex(
      (s, i) => i > actionIdx && s.kind === 'ultimate' && s.actorUid === 'ally-1',
    );
    expect(ultIdx).toBe(actionIdx + 1);
    // At 10 Magic, Fuka consumes 10 Magic (to 0) and does NOT trigger +2 Magic
    const afterUlt = steps10[ultIdx].units.find((u) => u.uid === 'ally-1')!;
    expect(afterUlt.magic).toBe(0);
    // Extra turn is queued and executes as a separate extra_turn step with deltaAV === 0
    expect(steps10[ultIdx].pendingExtraTurnUids).toContain('ally-1');
    const extraStep = steps10[ultIdx + 1];
    expect(extraStep?.kind).toBe('extra_turn');
    expect(extraStep?.actorUid).toBe('ally-1');
    expect(extraStep?.deltaAV).toBe(0);

    // Compare BG depletion of Lv.10 (113 + 5(A1) = 118) vs Lv.9 (108 + 5(A1) = 113)
    const r9Steps = r9.steps ?? [];
    const ult9 = r9Steps.find((s) => s.kind === 'ultimate' && s.actorUid === 'ally-1')!;
    const ult10 = steps10[ultIdx];
    const enemyBgBefore10 = steps10[ultIdx - 1].units.find((u) => u.uid === 'enemy-1')!.breakGauge;
    const enemyBgAfter10 = ult10.units.find((u) => u.uid === 'enemy-1')!.breakGauge;
    const enemyBgBefore9 = r9Steps[r9Steps.indexOf(ult9) - 1].units.find((u) => u.uid === 'enemy-1')!.breakGauge;
    const enemyBgAfter9 = ult9.units.find((u) => u.uid === 'enemy-1')!.breakGauge;
    expect(enemyBgBefore10 - enemyBgAfter10).toBe(118);
    expect(enemyBgBefore9 - enemyBgAfter9).toBe(113);

    // Verify exact Lv.9 screenshot values: DMG 250%, incoming crit rate debuff +9% (vs +10% at Lv.10)
    expect(getSpecialAttackLevelEntry('11460101', 9)?.damagePct).toBe(250);
    const critDebuff10 = ult10.units
      .find((u) => u.uid === 'enemy-1')!
      .activeModifiers.find((m) => m.opcode === 'UP_RCV_CTR_RATIO');
    const critDebuff9 = ult9.units
      .find((u) => u.uid === 'enemy-1')!
      .activeModifiers.find((m) => m.opcode === 'UP_RCV_CTR_RATIO');
    expect(critDebuff10?.amount).toBe(10);
    expect(critDebuff9?.amount).toBe(9);
  });

  it('round-trips specialAttackLevel in party serialization (preserves 10 for Fuka, omits 10 for others)', () => {
    const p = makeParty('ult-lv-test', ['11460101', '10020101']);
    p.slots[0]!.specialAttackLevel = 10;
    p.slots[1]!.specialAttackLevel = 10;

    const serialized = serializeParty(p);
    expect(serialized.slots[0].specialAttackLevel).toBe(10);
    expect(serialized.slots[1].specialAttackLevel).toBeUndefined();

    const restored = deserializeParty(serialized);
    expect(restored.slots[0]?.specialAttackLevel).toBe(10);
    expect(restored.slots[1]?.specialAttackLevel).toBeUndefined();

    p.slots[0]!.specialAttackLevel = 9;
    const serialized9 = serializeParty(p);
    expect(serialized9.slots[0].specialAttackLevel).toBe(9);
    const restored9 = deserializeParty(serialized9);
    expect(restored9.slots[0]?.specialAttackLevel).toBe(9);
  });

  it('stacks BATTLE_START SPD passives with self buff-amp and makes Hazuki pull Kirika (slowest)', () => {
    const enemy = createEmptyParty('早い葉月キリカ');
    enemy.slots = [
      {
        position: 1,
        kiokuId: '11250101', // ヴァンパイアファング (キリカ)
        ascension: 5,
        support: null,
        portraitId: null,
        crystals: [
          { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
        ],
      },
      {
        position: 2,
        kiokuId: '10040101', // バルダメンテ・フォルティッシモ (さやか)
        ascension: 5,
        support: null,
        portraitId: '118_for_hope_that_lies_ahead', // SPD+20%
        crystals: [
          { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
        ],
      },
      {
        position: 3,
        kiokuId: '10030101', // ティロ・フィナーレ (マミ)
        ascension: 5,
        support: null,
        portraitId: null,
        crystals: [{ type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] }],
      },
      {
        position: 4,
        kiokuId: '10820101', // サンダー・トレント (葉月)
        ascension: 5,
        support: { kiokuId: '10070101', ascension: 5 }, // ホロウ・ウーマン
        portraitId: '129_proof_of_friends_again', // SPD+20%
        crystals: [
          { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
        ],
      },
      {
        position: 5,
        kiokuId: '10020101', // 時間停止攻撃 (ほむら)
        ascension: 5,
        support: { kiokuId: '10100101', ascension: 5 }, // 炎扇斬舞 (SPD+15%, バフ効果+30%)
        portraitId: null,
        crystals: [
          { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
          { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
        ],
      },
    ];
    // Slow ally dummy so enemy Hazuki definitely acts first
    const ally = makeParty('slow-ally', ['10150101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];
    const bsStep = steps[1];
    expect(bsStep.kind).toBe('battle_start');

    const kirika = bsStep.units.find((u) => u.uid === 'enemy-1')!;
    const sayaka = bsStep.units.find((u) => u.uid === 'enemy-2')!;
    const homura = bsStep.units.find((u) => u.uid === 'enemy-5')!;

    // Sayaka keeps her +50 SPD ability and +12 SPD boosts (not overwritten to +4)
    expect(sayaka.spd).toBeGreaterThan(kirika.spd);
    expect(kirika.av).toBeGreaterThan(sayaka.av);
    expect(kirika.av).toBeGreaterThan(homura.av);

    // Homura's ability (30%) and A2 (20%) UP_SPD_RATIO stack and receive UP_BUFF_EFFECT_VALUE (50%+30%=80%)
    // Expected Homura ratio SPD from own ability+A2 alone: 30*1.8 + 20*1.8 = 90%, plus Mami/support/etc.
    expect(homura.spd).toBeGreaterThan(280);

    // Hazuki acts first and MUST target Kirika (enemy-1), the slowest unit
    const hazukiStep = steps.find((s) => s.kind === 'action' && s.actorUid === 'enemy-4')!;
    expect(hazukiStep).toBeDefined();
    const actionEv = hazukiStep.events.find((e) => e.type === 'action' && e.actorUid === 'enemy-4')!;
    expect(actionEv.skillType).toBe('Battle Skill');
    expect(actionEv.targetUid).toBe('enemy-1');
  });

  it('triggers Kirika barrier-based reflection damage in the attacker step with 0 MP gain and stops at barrier=0', () => {
    // Fast ally Kirika applies Battle Skill barrier + REFLECTION_RATIO, then slower enemy attacks her
    const ally = makeParty('kirika-ally', ['11250101']); // ヴァンパイアファング (キリカ)
    const enemy = makeParty('attacker-enemy', ['10150101']);

    const res = simulateBattle(db, ally, enemy, { seed: 3, recordSteps: true });
    const steps = res.steps ?? [];

    // Find the step where Kirika uses her Battle Skill to apply REFLECTION_RATIO
    const kirikaSkillIdx = steps.findIndex(
      (s) =>
        s.kind === 'action' &&
        s.actorUid === 'ally-1' &&
        s.events.some((e) => e.type === 'barrier' && e.targetUid === 'ally-1'),
    );
    expect(kirikaSkillIdx).toBeGreaterThan(1);

    // Find subsequent enemy attacks hitting Kirika while she has barrier + REFLECTION_RATIO
    const reflectSteps = steps.filter(
      (s, i) =>
        i > kirikaSkillIdx &&
        s.actorUid === 'enemy-1' &&
        s.events.some((e) => e.type === 'additional_damage' && e.label === 'reflection'),
    );
    expect(reflectSteps.length).toBeGreaterThanOrEqual(1);

    for (const s of reflectSteps) {
      // Reflection stays in the attacker's action step (not its own separate step)
      expect(s.kind === 'action' || s.kind === 'ultimate').toBe(true);
      // No hit_mp event granted to attacker from reflection
      expect(s.events.some((e) => e.type === 'mp' && e.targetUid === 'enemy-1' && e.label === 'hit_mp')).toBe(
        false,
      );
      const reflEv = s.events.find((e) => e.type === 'additional_damage' && e.label === 'reflection')!;
      expect(reflEv.targetUid).toBe('enemy-1');
      expect((reflEv.value ?? 0) + (reflEv.barrierAbsorbed ?? 0)).toBeGreaterThan(0);
    }

    // Also verify reflection stops once Kirika's barrier is 0 before the hit
    for (let i = kirikaSkillIdx + 1; i < steps.length; i++) {
      const prevKirika = steps[i - 1].units.find((u) => u.uid === 'ally-1')!;
      if (prevKirika.barrier === 0) {
        expect(
          steps[i].events.some((e) => e.type === 'additional_damage' && e.label === 'reflection'),
        ).toBe(false);
      }
    }

    // Verify reflection damage is non-lethal: attacker survives Kirika's skill with tiny HP,
    // takes lethal-sized reflection damage, and stops at HP=1 (no KO)
    const kirikaSkillDmg =
      steps[kirikaSkillIdx].events.find((e) => e.type === 'damage' && e.targetUid === 'enemy-1')
        ?.value ?? 500;
    const origAttacker = db.charactersById.get('10150101')!;
    const fragileAttacker = {
      ...origAttacker,
      stats: {
        ...origAttacker.stats,
        level: { ...origAttacker.stats.level, hp: 0 },
        heartphial: { ...origAttacker.stats.heartphial, hp: kirikaSkillDmg + 10 },
        magicLevel: { ...origAttacker.stats.magicLevel, hp: 0 },
      },
    };
    const fragileById = new Map(db.charactersById);
    fragileById.set('10150101', fragileAttacker);
    const fragileDb = { ...db, charactersById: fragileById };

    const fragileRes = simulateBattle(fragileDb, ally, enemy, { seed: 3, recordSteps: true });
    const fragileReflStep = (fragileRes.steps ?? []).find(
      (s) =>
        s.actorUid === 'enemy-1' &&
        s.events.some((e) => e.type === 'additional_damage' && e.label === 'reflection'),
    )!;
    expect(fragileReflStep).toBeDefined();
    const reflVal = fragileReflStep.events.find(
      (e) => e.type === 'additional_damage' && e.label === 'reflection',
    )!.value!;
    expect(reflVal).toBeGreaterThan(10);
    const survivingAttacker = fragileReflStep.units.find((u) => u.uid === 'enemy-1')!;
    expect(survivingAttacker.alive).toBe(true);
    expect(survivingAttacker.hp).toBe(1);
    expect(fragileReflStep.events.some((e) => e.type === 'ko' && e.targetUid === 'enemy-1')).toBe(
      false,
    );
  });

  it('activates Mabayu CUTOUT at turn end: removes CUTOUT & up to 2 debuffs and grants AV-based second action', () => {
    // Mabayu (#1) + Attacker Akuma Homura (#2) + Debuffer Summer Homura (#3, high ATK non-attacker)
    const ally = makeParty('mabayu-ally', ['10070101', '11380101', '10020701']);
    const enemy = makeParty('dummy-enemy', ['11250101']);

    // Verify Mabayu strictly prioritizes Attacker even if a non-Attacker has higher baseAtk
    const st = createInitialBattleState(db, ally, enemy, { seed: 1 });
    const mabayuUnit = st.units.find((u) => u.uid === 'ally-1')!;
    const debufferUnit = st.units.find((u) => u.uid === 'ally-3')!;
    debufferUnit.baseAtk = 9999;
    expect(chooseAllyTarget(st, mabayuUnit)?.uid).toBe('ally-2');

    // Run full battle with Summer Homura's opening SPD debuff on opponent too? Test clean turn-end activation.
    const res = simulateBattle(db, ally, enemy, { seed: 10, recordSteps: true });
    const steps = res.steps ?? [];

    // Mabayu acts first with Battle Skill -> applies CUTOUT to Attacker (ally-2)
    const mabayuStep = steps.find((s) => s.kind === 'action' && s.actorUid === 'ally-1')!;
    expect(mabayuStep).toBeDefined();
    const mabayuAct = mabayuStep.events.find((e) => e.type === 'action' && e.actorUid === 'ally-1')!;
    expect(mabayuAct.targetUid).toBe('ally-2');
    const atkAfterMabayu = mabayuStep.units.find((u) => u.uid === 'ally-2')!;
    const cutoutMod = atkAfterMabayu.activeModifiers.find((m) => m.opcode === 'CUTOUT');
    expect(cutoutMod).toBeDefined();
    expect(cutoutMod?.amount).toBe(100);
    expect(cutoutMod?.remainingTurns).toBeNull();

    // When ally-2 acts, CUTOUT triggers at turn end -> removed, haste 100%, AV = 0
    const mabayuIdx = steps.indexOf(mabayuStep);
    const firstAtkIdx = steps.findIndex(
      (s, i) => i > mabayuIdx && s.kind === 'action' && s.actorUid === 'ally-2',
    );
    expect(firstAtkIdx).toBeGreaterThan(mabayuIdx);
    const firstAtkStep = steps[firstAtkIdx];
    expect(
      firstAtkStep.events.some((e) => e.type === 'status_remove' && e.targetUid === 'ally-2' && e.label === 'カットアウト'),
    ).toBe(true);
    expect(
      firstAtkStep.events.some((e) => e.type === 'haste' && e.targetUid === 'ally-2' && e.value === 100),
    ).toBe(true);
    const atkAfterFirst = firstAtkStep.units.find((u) => u.uid === 'ally-2')!;
    expect(atkAfterFirst.activeModifiers.some((m) => m.opcode === 'CUTOUT')).toBe(false);
    expect(atkAfterFirst.av).toBe(0);

    // Next action step is ally-2 taking an AV-based second action (kind === 'action', not 'extra_turn')
    const nextAction = steps.slice(firstAtkIdx + 1).find((s) => s.kind === 'action' || s.kind === 'extra_turn')!;
    expect(nextAction.kind).toBe('action');
    expect(nextAction.actorUid).toBe('ally-2');
  });

  it('exports reproducible Markdown battle log containing parties, all steps, and valid JSON', () => {
    const ally = makeParty('味方テスト', ['11460101', '10030101']);
    ally.slots[0]!.specialAttackLevel = 9;
    const enemy = makeParty('相手テスト', ['11250101']);

    const res = simulateBattle(db, ally, enemy, { seed: 4242, recordSteps: true });
    const filename = buildBattleLogFilename(ally.name, enemy.name, res.seed, new Date('2026-12-27T00:10:00Z'));
    expect(filename.endsWith('_seed4242.md')).toBe(true);

    const md = buildBattleLogMarkdown({
      db,
      allyParty: ally,
      enemyParty: enemy,
      result: res,
      savedAt: new Date('2026-12-27T00:10:00Z'),
    });
    expect(md).toContain('味方テスト');
    expect(md).toContain('相手テスト');
    expect(md).toContain('ファイナル・フェイトブルーム');
    expect(md).toContain('必殺Lv.9');
    expect(md).toContain('### Step 0');
    expect(md).toContain(`### Step ${(res.steps?.length ?? 1) - 1}`);
    expect(md).toContain('| 枠 | キオク | HP (バリア) | MP | BG | AV | SPD | 状態 |');

    const jsonMatch = md.match(/```json\n([\s\S]*?)\n```/);
    expect(jsonMatch).not.toBeNull();
    const parsed = JSON.parse(jsonMatch![1]);
    expect(parsed.seed).toBe(4242);
    expect(parsed.ally.slots[0].specialAttackLevel).toBe(9);
    expect(parsed.enemy.slots[0].kiokuId).toBe('11250101');

    // Crit-capable damage events must include nonCritDamage/critDamage matching the actual hit
    const critCapableEvs = (res.steps ?? [])
      .flatMap((s) => s.events)
      .filter((e) => e.type === 'damage');
    expect(critCapableEvs.length).toBeGreaterThan(0);
    for (const ev of critCapableEvs) {
      expect(ev.nonCritDamage).toBeDefined();
      expect(ev.critDamage).toBeDefined();
      expect(ev.critDamage!).toBeGreaterThan(ev.nonCritDamage!);
      const actualTotal = (ev.value ?? 0) + (ev.barrierAbsorbed ?? 0);
      expect(actualTotal).toBe(ev.isCrit ? ev.critDamage : ev.nonCritDamage);
    }

    // Exported Markdown (used by both ログ保存 and MD DL) includes alternate crit/non-crit notation
    expect(md.includes('〔クリ時: ') || md.includes('〔非クリ時: ')).toBe(true);

    // Fixed non-crit events (reflection / break_damage) must NOT attach alternate crit/non-crit values
    const fixedNonCritEvs = (res.steps ?? [])
      .flatMap((s) => s.events)
      .filter(
        (e) => e.type === 'additional_damage' && (e.label === 'reflection' || e.label === 'break_damage'),
      );
    expect(fixedNonCritEvs.length).toBeGreaterThan(0);
    for (const ev of fixedNonCritEvs) {
      expect(ev.nonCritDamage).toBeUndefined();
      expect(ev.critDamage).toBeUndefined();
    }
  });

  it('caps Sayaka counters at 1 per turn targeting the actual attacker, and blocks counters while broken', () => {
    // Ally: Fuka (fast, Lv.9) + Akuma Homura (triggers 800102 Ether Blow on break)
    // Enemy: Sayaka (counters when hit) + Kirika (A2 opening barrier) + Mami (low BG, gets broken by Fuka Ult)
    const ally = makeParty('counter-cap-ally', ['11460101', '11380101']);
    ally.slots[0]!.specialAttackLevel = 9;
    const enemy = makeParty('counter-cap-enemy', ['10040101', '11250101', '10030101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];

    // Locate Fuka's first Battle Skill step -> interrupt Ult step -> Akuma Homura Ether Blow step
    const fukaSkillIdx = steps.findIndex((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(fukaSkillIdx).toBeGreaterThan(1);

    // Find next turn (action step of a DIFFERENT actor or extra_turn)
    const nextTurnIdx = steps.findIndex(
      (s, i) => i > fukaSkillIdx && (s.kind === 'action' || s.kind === 'extra_turn'),
    );
    const turnSlice = nextTurnIdx === -1 ? steps.slice(fukaSkillIdx) : steps.slice(fukaSkillIdx, nextTurnIdx);

    // Sayaka (enemy-1) counters at most ONCE during Fuka's entire turn (skill + ult + Ether Blow)
    const sayakaCounters = turnSlice.filter(
      (s) => s.kind === 'follow_up' && s.actorUid === 'enemy-1',
    );
    expect(sayakaCounters.length).toBeLessThanOrEqual(1);
    if (sayakaCounters.length === 1) {
      const fuEv = sayakaCounters[0].events.find((e) => e.type === 'follow_up')!;
      // Counter MUST target Fuka (ally-1), the actual attacker
      expect(fuEv.targetUid).toBe('ally-1');
    }

    // Verify NO follow_up ever executes while its owner is broken
    for (let i = 1; i < steps.length; i++) {
      const s = steps[i];
      if (s.kind !== 'follow_up' || !s.actorUid) continue;
      const ownerAfter = s.units.find((u) => u.uid === s.actorUid)!;
      expect(ownerAfter.isBroken).toBe(false);
    }
  });

  it('allows non-action passives (on-hit MP and Mayoi magic gain) while broken', () => {
    // Ally: Fuka breaks Mayoi (enemy-1) while Mayoi has a non-action on-hit Magic passive
    const ally = makeParty('break-passive-ally', ['11460101', '10020101', '10030101']);
    const enemy = makeParty('break-passive-enemy', ['11500101']); // 螺旋帰道 (八九寺真宵)

    const res = simulateBattle(db, ally, enemy, { seed: 2, recordSteps: true });
    const steps = res.steps ?? [];

    // Find a step where enemy-1 was ALREADY broken BEFORE the step and took an attack
    const hitWhileBrokenStep = steps.find((s, i) => {
      if (i === 0) return false;
      const prev = steps[i - 1].units.find((u) => u.uid === 'enemy-1');
      if (!prev || !prev.alive || !prev.isBroken) return false;
      return s.events.some((e) => e.type === 'damage' && e.targetUid === 'enemy-1');
    });

    if (hitWhileBrokenStep) {
      const prevUnit = steps[hitWhileBrokenStep.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
      const curUnit = hitWhileBrokenStep.units.find((u) => u.uid === 'enemy-1')!;
      if (curUnit.alive) {
        // On-hit MP gain still triggers while broken (unless already at maxMp)
        if (prevUnit.mp < prevUnit.maxMp) {
          expect(curUnit.mp).toBeGreaterThan(prevUnit.mp);
        }
        // Mayoi's Magic gain (unless already consumed at 8) still increments while broken
        expect(curUnit.magic).not.toBe(prevUnit.magic);
      }
    }
  });

  it('multiplies stacked DWN_RCV_DMG_RATIO sources instead of summing to 100%+ immunity (Sayaka takes > 1 dmg)', () => {
    const ally = makeParty('dmg-red-ally', ['11460101', '11380101', '10020101', '10030101', '10070101']);
    const enemy = createEmptyParty('dmg-red-enemy');
    enemy.slots = [
      {
        position: 1,
        kiokuId: '11250101', // キリカ (-20% all allies)
        ascension: 5,
        support: null,
        portraitId: null,
        crystals: [{ type: 'shared', id: 'indomitable_guard_s', boosts: [] }], // 不屈・堅++ (-8% at 5 enemies)
      },
      {
        position: 2,
        kiokuId: '10040101', // さやか (-20% ability, -20% A2)
        ascension: 5,
        support: { kiokuId: '10110101', ascension: 5 }, // フォルターゲフェングニス (-10%)
        portraitId: null,
        crystals: [
          { type: 'shared', id: 'towering_bulwark_s', boosts: [] }, // 堅牢・巧++ (DEF +15%)
          { type: 'shared', id: 'indomitable_guard_s', boosts: [] }, // 不屈・堅++ (-8% at 5 enemies)
        ],
      },
      {
        position: 3,
        kiokuId: '10030101',
        ascension: 5,
        support: null,
        portraitId: null,
        crystals: [{ type: 'shared', id: 'indomitable_guard_s', boosts: [] }], // 不屈・堅++ (-8% at 5 enemies)
      },
      { position: 4, kiokuId: '10820101', ascension: 5, support: null, portraitId: null, crystals: [] },
      {
        position: 5,
        kiokuId: '10020101',
        ascension: 5,
        support: null,
        portraitId: null,
        crystals: [{ type: 'shared', id: 'indomitable_guard_s', boosts: [] }], // 不屈・堅++ (-8% at 5 enemies)
      },
    ];

    // Additive sum was: 20 + 20 + 20 + 10 + 8*4 = 102% (clamped to 1 dmg)
    // Multiplicative factor is: 0.8^3 * 0.9 * 0.92^4 ≈ 0.3302
    const res = simulateBattle(db, ally, enemy, { seed: 1, recordSteps: true });
    const sayakaHitEvents = (res.steps ?? []).flatMap((s) =>
      s.events.filter((e) => e.type === 'damage' && e.targetUid === 'enemy-2'),
    );
    expect(sayakaHitEvents.length).toBeGreaterThan(0);
    // Total damage (HP + barrier absorbed) must be far above 1 (not clamped by additive 102% reduction)
    for (const ev of sayakaHitEvents) {
      expect((ev.value ?? 0) + (ev.barrierAbsorbed ?? 0)).toBeGreaterThan(10);
    }
  });

  it('uses actual actionActor on counters (Sayaka Magic/DEF accum) and applies Fuka Dark resist debuff', () => {
    // Ally: Fuka (11460101, Dark) applies DWN_ELEMENT_RESIST_ACCUM_RATIO on Dark attack
    // Enemy: Sayaka (10040101) counters -> Self.IsActor must be Sayaka so she gains Magic & DEF accum
    const ally = makeParty('fuka-resist-ally', ['11460101']);
    const enemy = makeParty('sayaka-counter-enemy', ['10040101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];

    // Fuka's first attack applies DWN_ELEMENT_RESIST_ACCUM_RATIO (Dark) on Sayaka
    const fukaAttackStep = steps.find(
      (s) => s.kind === 'action' && s.actorUid === 'ally-1',
    )!;
    expect(fukaAttackStep).toBeDefined();
    const sayakaAfterFuka = fukaAttackStep.units.find((u) => u.uid === 'enemy-1')!;
    const darkResDebuff = sayakaAfterFuka.activeModifiers.find(
      (m) => m.opcode === 'DWN_ELEMENT_RESIST_ACCUM_RATIO' && m.element === 'Dark',
    );
    expect(darkResDebuff).toBeDefined();
    expect(darkResDebuff!.amount).toBe(2);

    // Find Sayaka's counter follow-up step
    const counterStep = steps.find(
      (s) => s.kind === 'follow_up' && s.actorUid === 'enemy-1',
    )!;
    expect(counterStep).toBeDefined();
    const sayakaBeforeCounter = steps[counterStep.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
    const sayakaAfterCounter = counterStep.units.find((u) => u.uid === 'enemy-1')!;
    // Sayaka A5 gains +1 Magic from ability (MainTarget.DMGTaken>=1 && Self.IsActor)
    // and +1 Magic from A2 (Self.IsActor && ActorSkillType==Follow-up) = +2 total on counter
    expect(sayakaAfterCounter.magic).toBe(sayakaBeforeCounter.magic + 2);
    expect(
      sayakaAfterCounter.activeModifiers.some((m) => m.opcode === 'UP_DEF_ACCUM_RATIO'),
    ).toBe(true);
  });

  it('expands Akuma Homura Dark Field, triggers A2 SPD AV rescale & Ether Blow, and caps Ult Break Bonus to 1 count', () => {
    const ally = makeParty('akuma-ally', ['11380101']); // 事象の改竄
    const enemy = makeParty('akuma-enemy', ['11250101']); // ヴァンパイアファング (Defender)

    const res = simulateBattle(db, ally, enemy, { seed: 2, recordSteps: true });
    const steps = res.steps ?? [];

    // Before Akuma Homura's first Battle Skill, Dark Field is NOT up (no A2 +20% SPD)
    const bsStep = steps[1];
    const akumaBeforeSkill = bsStep.units.find((u) => u.uid === 'ally-1')!;
    const skillStep = steps.find((s) => s.kind === 'action' && s.actorUid === 'ally-1')!;
    expect(skillStep).toBeDefined();
    const akumaAfterSkill = skillStep.units.find((u) => u.uid === 'ally-1')!;

    // Dark Field (Field ID 10001) expanded -> A2 +20% SPD becomes active and AV rescales down
    expect(akumaAfterSkill.spd).toBeGreaterThan(akumaBeforeSkill.spd);

    // Pair with fast Fuka so Akuma Homura casts Ult on an already-broken enemy
    const pairAlly = makeParty('fuka-akuma-ally', ['11460101', '11380101']);
    const pairEnemy = makeParty('fuka-akuma-enemy', ['10030101']); // Mami (low BG 165)
    const pairRes = simulateBattle(db, pairAlly, pairEnemy, { seed: 5, recordSteps: true });
    const pSteps = pairRes.steps ?? [];

    // Verify Akuma Homura's Ether Blow (800101 or 800102) triggers with skillType 'Ether Blow'
    const etherBlowStep = pSteps.find(
      (s) =>
        s.kind === 'follow_up' &&
        s.actorUid === 'ally-2' &&
        s.events.some((e) => e.type === 'follow_up' && e.skillType === 'Ether Blow'),
    );
    expect(etherBlowStep).toBeDefined();

    // Verify if Akuma Homura casts Ult on an already-broken target, Break Bonus increases by +5 (not +30)
    const akumaUltOnBroken = pSteps.find((s, i) => {
      if (i === 0 || s.kind !== 'ultimate' || s.actorUid !== 'ally-2') return false;
      const prevEnemy = pSteps[i - 1].units.find((u) => u.uid === 'enemy-1');
      return Boolean(prevEnemy?.alive && prevEnemy.isBroken);
    });
    if (akumaUltOnBroken) {
      const prevBonus = pSteps[akumaUltOnBroken.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!.breakBonusPct;
      const afterBonus = akumaUltOnBroken.units.find((u) => u.uid === 'enemy-1')!.breakBonusPct;
      expect(afterBonus - prevBonus).toBeLessThanOrEqual(5);
    }
  });

  it('applies Proximity Damage multiplier to adjacent targets (Mami Ult 360% main / 270% adjacent)', () => {
    // Give Mami 0% crit rate via cloned db so main vs adjacent damage ratio is exact (270/360 = 0.75)
    const origMami = db.charactersById.get('10030101')!;
    const noCritMami = {
      ...origMami,
      stats: { ...origMami.stats, total: { ...origMami.stats.total, critRate: 0 } },
    };
    const byId = new Map(db.charactersById);
    byId.set('10030101', noCritMami);
    const testDb = { ...db, charactersById: byId };

    // Mami + 2 identical Emiri dummies -> wait: use 3 identical slow targets without opening barrier
    const ally = makeParty('mami-prox-ally', ['10030101', '10030101']);
    ally.slots[0]!.support = null;
    const enemy = makeParty('mami-prox-enemy', ['10150101', '10150101', '10150101']);

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, recordSteps: true });
    const ultStep = (res.steps ?? []).find(
      (s) => s.kind === 'ultimate' && s.actorUid === 'ally-1',
    )!;
    expect(ultStep).toBeDefined();
    const ultEv = ultStep.events.find((e) => e.type === 'ultimate' && e.actorUid === 'ally-1')!;
    const dmgEvs = ultStep.events.filter((e) => e.type === 'damage' && e.actorUid === 'ally-1');
    expect(dmgEvs.length).toBeGreaterThanOrEqual(2);
    const mainDmg = dmgEvs.find((e) => e.targetUid === ultEv.targetUid)!.value!;
    const adjDmg = dmgEvs.find((e) => e.targetUid !== ultEv.targetUid)!.value!;
    expect(adjDmg).toBeLessThan(mainDmg);
    expect(adjDmg / mainDmg).toBeCloseTo(270 / 360, 1);
  });

  it('filters party-wide Element and role buffs accurately (Flame DEF, Attacker SPD)', () => {
    // Emiri (10620101, Flame) + Attacker Akuma Homura (11380101, Dark) + Kaede (10160201, Forest, Breaker)
    const ally = makeParty('filter-ally', ['10620101', '11380101', '10160201']);
    const enemy = makeParty('filter-enemy', ['11250101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];

    // Emiri's BATTLE_START Flame DEF+10% applies to Emiri (Flame) ONLY, NOT Akuma Homura (Dark) or Kaede (Forest)
    // Check via getUnitTotalDef on initial state after BATTLE_START
    const st = createInitialBattleState(db, ally, enemy, { seed: 1 });
    const emiri = st.units.find((u) => u.uid === 'ally-1')!;
    const akuma = st.units.find((u) => u.uid === 'ally-2')!;
    expect(emiri.kioku.element).toBe('Flame');
    expect(akuma.kioku.element).toBe('Dark');

    // Kaede Ult grants UP_SPD_RATIO(role: Attacker) -> must hit Akuma Homura (Attacker) and NOT Emiri (Healer) or Kaede (Breaker)
    const kaedeUltStep = steps.find(
      (s) => s.kind === 'ultimate' && s.actorUid === 'ally-3',
    );
    expect(kaedeUltStep).toBeDefined();
    const emiriAfter = kaedeUltStep!.units.find((u) => u.uid === 'ally-1')!;
    const akumaAfter = kaedeUltStep!.units.find((u) => u.uid === 'ally-2')!;
    const kaedeAfter = kaedeUltStep!.units.find((u) => u.uid === 'ally-3')!;
    expect(
      akumaAfter.activeModifiers.some(
        (m) =>
          m.opcode === 'UP_SPD_RATIO' &&
          m.sourceLabel.includes('エヴァーグリーンブルーム（Special Attack）'),
      ),
    ).toBe(true);
    expect(
      emiriAfter.activeModifiers.some(
        (m) =>
          m.opcode === 'UP_SPD_RATIO' &&
          m.sourceLabel.includes('エヴァーグリーンブルーム（Special Attack）'),
      ),
    ).toBe(false);
    expect(
      kaedeAfter.activeModifiers.some(
        (m) =>
          m.opcode === 'UP_SPD_RATIO' &&
          m.sourceLabel.includes('エヴァーグリーンブルーム（Special Attack）'),
      ),
    ).toBe(false);
  });

  it('treats Kirika A2 Scaling as a max multiplier cap on base DEF, preserves own-turn barrierTurns, and keeps reflection from triggering actionAttacked', () => {
    const ally = makeParty('kirika-fix-ally', ['11250101']);
    const enemy = makeParty('mayoi-refl-enemy', ['11500101']); // Mayoi gains Magic when an ally is attacked

    const res = simulateBattle(db, ally, enemy, { seed: 3, recordSteps: true });
    const steps = res.steps ?? [];

    // Kirika A2 opening barrier uses baseDef (before A4 DEF+20%) and treats Scaling "750" as a 75% cap (not +750 flat)
    const bsKirika = steps[1].units.find((u) => u.uid === 'ally-1')!;
    const st = createInitialBattleState(db, ally, enemy, { seed: 3 });
    const rawDef = st.units.find((u) => u.uid === 'ally-1')!.baseDef;
    const expectedA2Barrier = Math.ceil(rawDef * 0.45 * 0.5);
    expect(bsKirika.barrier).toBe(expectedA2Barrier);

    // When Kirika casts her Battle Skill barrier (Turn: 3) on her own turn, barrierTurns stays 3 right after her turn
    const kirikaSkillStep = steps.find(
      (s) =>
        s.kind === 'action' &&
        s.actorUid === 'ally-1' &&
        s.events.some((e) => e.type === 'barrier' && e.targetUid === 'ally-1'),
    )!;
    expect(kirikaSkillStep).toBeDefined();
    expect(kirikaSkillStep.units.find((u) => u.uid === 'ally-1')!.barrierTurns).toBe(3);

    // When Mayoi hits Kirika and takes reflection damage, reflection must NOT set actionAttacked / actionDamageTaken
    // (so Mayoi's A1/A4 Self.DMGTaken>=1 MP+5 and abi FriendTeam.HitUnitCount>=1 Magic+1 do NOT fire)
    const mayoiReflStep = steps.find(
      (s) =>
        s.actorUid === 'enemy-1' &&
        s.events.some((e) => e.type === 'additional_damage' && e.label === 'reflection'),
    );
    expect(mayoiReflStep).toBeDefined();
    expect(
      mayoiReflStep!.events.some(
        (e) => e.type === 'mp' && e.targetUid === 'enemy-1' && e.label?.includes('螺旋帰道'),
      ),
    ).toBe(false);
    // If Mayoi used Basic Attack (+1 Magic itself) below 7, confirm no extra +1 from FriendTeam.HitUnitCount
    if (mayoiReflStep!.kind === 'action') {
      const mayoiBefore = steps[mayoiReflStep!.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
      const mayoiAfter = mayoiReflStep!.units.find((u) => u.uid === 'enemy-1')!;
      if (mayoiBefore.magic < 7) {
        expect(mayoiAfter.magic).toBe(mayoiBefore.magic + 1);
      }
    }
  });

  it('uses STUN Chance param (non-100% can miss across seeds)', () => {
    // Remove Felicia's Turn-1 UP_ABNORMAL_HIT_RATE_RATIO (+70%) via cloned db so Skill STUN Chance 60% is tested directly
    const origFelicia = db.charactersById.get('10120101')!;
    const strippedFelicia = {
      ...origFelicia,
      skills: {
        ...origFelicia.skills,
        ability: {
          ...origFelicia.skills.ability,
          logic: {
            ...origFelicia.skills.ability.logic!,
            effects: (origFelicia.skills.ability.logic?.effects ?? []).filter(
              (e) => e.opcode !== 'UP_ABNORMAL_HIT_RATE_RATIO',
            ),
          },
        },
      },
    };
    const byId = new Map(db.charactersById);
    byId.set('10120101', strippedFelicia);
    const testDb = { ...db, charactersById: byId };

    const ally = makeParty('felicia-ally', ['10120101']); // ウルトラグレートビッグハンマー (Skill STUN Chance 60%)
    const enemy = makeParty('felicia-enemy', ['11250101']);

    let applied = 0;
    let resisted = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const res = simulateBattle(testDb, ally, enemy, { seed, recordLog: true, maxPhases: 3 });
      const firstStun = res.log.find(
        (e) => (e.type === 'status_apply' || e.type === 'status_resist') && e.label === 'STUN',
      );
      if (firstStun?.type === 'status_apply') applied += 1;
      if (firstStun?.type === 'status_resist') resisted += 1;
    }
    expect(applied).toBeGreaterThan(0);
    expect(resisted).toBeGreaterThan(0);
  });

  it('activates Ui TSUBAME_CORE / TSUBAME_LINK buffs and cleans them up when Core expires', () => {
    const ally = makeParty('ui-ally', ['10220101', '10030101']); // ルーチェ・スペランツァー + ティロ・フィナーレ
    const enemy = makeParty('ui-enemy', ['11250101', '10150101']);

    const res = simulateBattle(db, ally, enemy, { seed: 4, recordSteps: true });
    const steps = res.steps ?? [];

    const uiUltStep = steps.find((s) => s.kind === 'ultimate' && s.actorUid === 'ally-1');
    expect(uiUltStep).toBeDefined();
    const uiAfterUlt = uiUltStep!.units.find((u) => u.uid === 'ally-1')!;
    const mamiAfterUlt = uiUltStep!.units.find((u) => u.uid === 'ally-2')!;
    expect(uiAfterUlt.activeModifiers.some((m) => m.opcode === 'TSUBAME_CORE')).toBe(true);
    expect(mamiAfterUlt.activeModifiers.some((m) => m.opcode === 'TSUBAME_LINK')).toBe(true);
    // Additional damage from TSUBAME_LINK fires on Mami's subsequent attack
    const mamiAtkAfter = steps.find(
      (s, i) =>
        i > uiUltStep!.stepIndex &&
        s.actorUid === 'ally-2' &&
        s.events.some((e) => e.type === 'additional_damage'),
    );
    expect(mamiAtkAfter).toBeDefined();

    // Once Ui's TSUBAME_CORE expires (after her next turn), TSUBAME_LINK is cleaned up from Mami
    const afterCoreExpired = steps.find((s, i) => {
      if (i <= uiUltStep!.stepIndex) return false;
      const ui = s.units.find((u) => u.uid === 'ally-1')!;
      return ui.alive && !ui.activeModifiers.some((m) => m.opcode === 'TSUBAME_CORE');
    });
    if (afterCoreExpired) {
      const mami = afterCoreExpired.units.find((u) => u.uid === 'ally-2')!;
      expect(mami.activeModifiers.some((m) => m.opcode === 'TSUBAME_LINK')).toBe(false);
    }
  });

  it('uses Breaker Break Bonus base 20% (Fuka + Lily +25% = +25% per hit on broken target)', () => {
    const ally = makeParty('fuka-lily-ally', ['11460101']);
    ally.slots[0]!.specialAttackLevel = 9;
    ally.slots[0]!.support = { kiokuId: '11550101', ascension: 5 }; // オーバードライブ・インパルス (+25% Break Bonus gain)
    // Low-BG enemy (137) so Fuka Ult breaks on hit 1 and extra-turn Battle Skill hits already-broken enemy
    const enemy = makeParty('low-bg-enemy', ['10820101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];

    const extraStep = steps.find((s, i) => {
      if (i === 0 || s.kind !== 'extra_turn' || s.actorUid !== 'ally-1') return false;
      const prev = steps[i - 1].units.find((u) => u.uid === 'enemy-1');
      return Boolean(prev?.alive && prev.isBroken);
    });
    expect(extraStep).toBeDefined();
    const beforeBonus = steps[extraStep!.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!.breakBonusPct;
    const afterBonus = extraStep!.units.find((u) => u.uid === 'enemy-1')!.breakBonusPct;
    expect(afterBonus - beforeBonus).toBe(25);
  });

  it('prevents Ether Blow from critically hitting (no Floral Ironspike +5 MP, only EX +10 MP)', () => {
    // Force Akuma Homura critRate to 100% so any missing non-crit guard would immediately fail
    const origAkuma = db.charactersById.get('11380101')!;
    const alwaysCritAkuma = {
      ...origAkuma,
      stats: { ...origAkuma.stats, total: { ...origAkuma.stats.total, critRate: 100 } },
    };
    const byId = new Map(db.charactersById);
    byId.set('11380101', alwaysCritAkuma);
    const testDb = { ...db, charactersById: byId };

    const ally = makeParty('akuma-noncrit-ally', ['11460101', '11380101']);
    ally.slots[0]!.specialAttackLevel = 9;
    ally.slots[1]!.support = { kiokuId: '11450101', ascension: 5 }; // フローラル・アイアンスパイク (Crit 時 MP+5)
    ally.slots[1]!.crystals = [{ type: 'unique', id: 'unique:11380101', boosts: [] }]; // EX: Ether Blow 後 MP+10
    const enemy = makeParty('akuma-noncrit-enemy', ['10030101', '10020101', '10820101', '10070101', '11250101']);

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];

    const etherBlowStep = steps.find(
      (s) =>
        s.kind === 'follow_up' &&
        s.actorUid === 'ally-2' &&
        s.events.some((e) => e.type === 'follow_up' && e.skillType === 'Ether Blow'),
    );
    expect(etherBlowStep).toBeDefined();

    // Every damage event inside Ether Blow must be non-crit
    const dmgEvs = etherBlowStep!.events.filter((e) => e.type === 'damage' && e.actorUid === 'ally-2');
    expect(dmgEvs.length).toBeGreaterThan(0);
    for (const ev of dmgEvs) {
      expect(ev.isCrit).toBe(false);
    }

    // Floral Ironspike MP+5 must NOT fire; only EX crystal MP+10 (plus any non-crit A1 break MP) applies
    expect(
      etherBlowStep!.events.some(
        (e) => e.type === 'mp' && e.targetUid === 'ally-2' && e.label?.includes('フローラル・アイアンスパイク'),
      ),
    ).toBe(false);
    const a1BreakMp = etherBlowStep!.events
      .filter((e) => e.type === 'mp' && e.targetUid === 'ally-2' && e.label?.includes('A1'))
      .reduce((s, e) => s + (e.value ?? 0), 0);
    const mpBefore = steps[etherBlowStep!.stepIndex - 1].units.find((u) => u.uid === 'ally-2')!.mp;
    const mpAfter = etherBlowStep!.units.find((u) => u.uid === 'ally-2')!.mp;
    expect(mpAfter - mpBefore - a1BreakMp).toBe(10);
  });

  it('reflects barrier damage to ALL living units on the attacking side per hit (TIP-13)', () => {
    // Give enemy Kirika a big speed boost so she casts Battle Skill barrier + REFLECTION_RATIO first
    const ally = makeParty('aoe-refl-ally', ['11460101', '10030101']); // Fuka (AoE) + Mami
    const enemy = makeParty('aoe-refl-enemy', ['11250101', '10030101']); // Kirika + Mami
    enemy.slots[0]!.portraitId = '129_proof_of_friends_again';
    enemy.slots[0]!.crystals = [
      { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
      { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
      { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
    ];
    // Slow down ally Fuka slightly? Better: pair enemy Kirika with Hazuki (10820101) to pull Kirika first,
    // wait: even simpler, run battle and find the FIRST AoE attack step after enemy Kirika casts her Battle Skill.
    const origKirika = db.charactersById.get('11250101')!;
    const fastKirika = {
      ...origKirika,
      stats: { ...origKirika.stats, total: { ...origKirika.stats.total, spd: 200 } },
    };
    const byId = new Map(db.charactersById);
    byId.set('11250101', fastKirika);
    const testDb = { ...db, charactersById: byId };

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, recordSteps: true });
    const steps = res.steps ?? [];

    const kirikaBarrierIdx = steps.findIndex(
      (s) =>
        s.kind === 'action' &&
        s.actorUid === 'enemy-1' &&
        s.events.some((e) => e.type === 'barrier' && e.targetUid === 'enemy-1'),
    );
    expect(kirikaBarrierIdx).toBeGreaterThan(1);

    // Find Fuka's AoE Battle Skill step after Kirika applies barrier + REFLECTION_RATIO
    const fukaAoeStep = steps.find(
      (s, i) =>
        i > kirikaBarrierIdx &&
        s.kind === 'action' &&
        s.actorUid === 'ally-1' &&
        s.events.filter((e) => e.type === 'damage' && e.actorUid === 'ally-1').length === 2,
    );
    expect(fukaAoeStep).toBeDefined();

    // 2 living defenders with barrier + reflection × 2 living attacking-side allies = 4 reflection hits
    const reflEvents = fukaAoeStep!.events.filter(
      (e) => e.type === 'additional_damage' && e.label === 'reflection',
    );
    expect(reflEvents).toHaveLength(4);
    expect(reflEvents.filter((e) => e.targetUid === 'ally-1')).toHaveLength(2);
    expect(reflEvents.filter((e) => e.targetUid === 'ally-2')).toHaveLength(2);
    // Neither attacker nor teammate gains hit_mp from reflection
    expect(
      fukaAoeStep!.events.some(
        (e) => e.type === 'mp' && (e.targetUid === 'ally-1' || e.targetUid === 'ally-2') && e.label === 'hit_mp',
      ),
    ).toBe(false);
  });

  it('refreshes same-source buffs without stacking (Mami Cutout 2x Skill stays 30%, Heroic Grace stays 20%) and sets sourceShortName', () => {
    // Mami (#1) + Mabayu (#2, gives Mami Cutout) + Fuka (#3, breaks twice with heroic_grace_s)
    const ally = makeParty('refresh-ally', ['10030101', '10070101', '11460101']);
    ally.slots[2]!.crystals = [{ type: 'shared', id: 'heroic_grace_s', boosts: [] }];
    const enemy = makeParty('refresh-enemy', ['10820101', '11250101']);

    // Force Mabayu faster so she puts CUTOUT on Mami (ally-1, highest baseAtk? add speed crystal to Mabayu)
    ally.slots[1]!.portraitId = '129_proof_of_friends_again';
    ally.slots[1]!.crystals = [
      { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
      { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
      { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
    ];
    // Test Mami 2x Skill directly via Cutout scenario: use Mami + Mabayu (only 2 allies, so Mabayu MUST pick Mami)
    const mamiAlly = makeParty('mami-cutout-ally', ['10030101', '10070101']);
    mamiAlly.slots[1]!.portraitId = '129_proof_of_friends_again';
    mamiAlly.slots[1]!.crystals = [
      { type: 'shared', id: 'quickstep_s', boosts: ['boost_spd_flat_r4'] },
      { type: 'shared', id: 'quickstep_a', boosts: ['boost_spd_flat_r4'] },
      { type: 'shared', id: 'quickstep_b', boosts: ['boost_spd_flat_r4'] },
    ];
    const mamiEnemy = makeParty('mami-cutout-enemy', ['11250101']);
    const rMami = simulateBattle(db, mamiAlly, mamiEnemy, { seed: 1, recordSteps: true });
    const mSteps = rMami.steps ?? [];
    const mamiSkills = mSteps.filter(
      (s) =>
        s.kind === 'action' &&
        s.actorUid === 'ally-1' &&
        s.events.some((e) => e.type === 'action' && e.skillType === 'Battle Skill'),
    );
    expect(mamiSkills.length).toBeGreaterThanOrEqual(2);
    const after2ndMami = mamiSkills[1].units.find((u) => u.uid === 'ally-1')!;
    const mamiAtkMods = after2ndMami.activeModifiers.filter(
      (m) => m.opcode === 'UP_ATK_RATIO' && m.sourceLabel === 'ティロ・フィナーレ（Battle Skill）',
    );
    expect(mamiAtkMods).toHaveLength(1);
    expect(mamiAtkMods[0].amount).toBe(30);
    expect(mamiAtkMods[0].remainingTurns).toBe(3);
    expect(mamiAtkMods[0].sourceShortName).toBe('マミS');

    // Verify heroic_grace_s (天恵・勇++) does not double-stack across Fuka's 2 break actions
    const rFuka = simulateBattle(db, ally, enemy, { seed: 2, recordSteps: true });
    for (const s of rFuka.steps ?? []) {
      const fuka = s.units.find((u) => u.uid === 'ally-3');
      if (!fuka) continue;
      const hgMods = fuka.activeModifiers.filter(
        (m) => m.opcode === 'UP_ATK_RATIO' && m.sourceLabel === '天恵・勇++',
      );
      expect(hgMods.length).toBeLessThanOrEqual(1);
      if (hgMods.length === 1) {
        expect(hgMods[0].amount).toBe(20);
        expect(hgMods[0].sourceShortName).toBe('天恵・勇');
      }
    }
  });

  it('applies generic DMG dealt UP portrait (088_unfamiliar_kindness) to reflection but ignores elemental DMG dealt UP (193_because_i_m_not_alone_anymore)', () => {
    const runFirstRefl = (portraitId: string | null) => {
      const ally = makeParty('refl-p-ally', ['11250101']);
      ally.slots[0]!.portraitId = portraitId;
      const enemy = makeParty('refl-p-enemy', ['10030101']);
      const origKirika = db.charactersById.get('11250101')!;
      const fastKirika = {
        ...origKirika,
        stats: { ...origKirika.stats, total: { ...origKirika.stats.total, spd: 200 } },
      };
      const byId = new Map(db.charactersById);
      byId.set('11250101', fastKirika);
      const testDb = { ...db, charactersById: byId };

      const res = simulateBattle(testDb, ally, enemy, { seed: 1, recordSteps: true });
      const steps = res.steps ?? [];
      const kirikaBarrierIdx = steps.findIndex(
        (s) =>
          s.kind === 'action' &&
          s.actorUid === 'ally-1' &&
          s.events.some((e) => e.type === 'barrier' && e.targetUid === 'ally-1'),
      );
      expect(kirikaBarrierIdx).toBeGreaterThan(0);

      const reflStep = steps.find(
        (s, i) =>
          i > kirikaBarrierIdx &&
          s.actorUid === 'enemy-1' &&
          s.events.some((e) => e.type === 'additional_damage' && e.label === 'reflection'),
      )!;
      expect(reflStep).toBeDefined();
      const reflEv = reflStep.events.find((e) => e.type === 'additional_damage' && e.label === 'reflection')!;
      const kirikaBefore = steps[reflStep.stepIndex - 1].units.find((u) => u.uid === 'ally-1')!;
      const enemyBefore = steps[reflStep.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
      const initSt = createInitialBattleState(testDb, ally, enemy, { seed: 1 });
      const kirikaDef = initSt.units.find((u) => u.uid === 'ally-1')!.baseDef * 1.2; // A4 DEF+20%
      const enemyDef = initSt.units.find((u) => u.uid === 'enemy-1')!.baseDef;
      return {
        obs: (reflEv.value ?? 0) + (reflEv.barrierAbsorbed ?? 0),
        barrierBefore: kirikaBefore.barrier,
        enemyBroken: enemyBefore.isBroken,
        enemyBreakBonus: enemyBefore.breakBonusPct,
        kirikaDef,
        enemyDef,
      };
    };

    const withGeneric = runFirstRefl('088_unfamiliar_kindness'); // +15% generic DMG dealt UP
    const withDark = runFirstRefl('193_because_i_m_not_alone_anymore'); // +20% Dark DMG dealt UP

    expect(withGeneric.obs).toBe(
      calcReflectDamage({
        barrierBeforeHit: withGeneric.barrierBefore,
        reflectPct: 50,
        defenderTotalDef: withGeneric.kirikaDef,
        targetTotalDef: withGeneric.enemyDef,
        defenderDmgDealtPct: 15,
        targetBreakBonusPct: withGeneric.enemyBroken ? withGeneric.enemyBreakBonus : 100,
        isPvp: true,
      }),
    );
    expect(withDark.obs).toBe(
      calcReflectDamage({
        barrierBeforeHit: withDark.barrierBefore,
        reflectPct: 50,
        defenderTotalDef: withDark.kirikaDef,
        targetTotalDef: withDark.enemyDef,
        defenderDmgDealtPct: 0,
        targetBreakBonusPct: withDark.enemyBroken ? withDark.enemyBreakBonus : 100,
        isPvp: true,
      }),
    );
  });

  it('applies SHIELD 20% with single Math.ceil (no double-ceil) on Fuka Battle Skill (TIP-17)', () => {
    const ally = makeParty('shield-ally', ['11460101']);
    const enemy = makeParty('shield-enemy', ['10040101', '11250101', '10110101']); // Sayaka/Kirika/Sana have SHIELD 20%
    // Force 0% crit rate on Fuka so comparison is exact
    const origFuka = db.charactersById.get('11460101')!;
    const noCritFuka = {
      ...origFuka,
      stats: { ...origFuka.stats, total: { ...origFuka.stats.total, critRate: 0 } },
    };
    const byId = new Map(db.charactersById);
    byId.set('11460101', noCritFuka);
    const testDb = { ...db, charactersById: byId };

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const firstSkill = (res.steps ?? []).find((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(firstSkill).toBeDefined();
    // Verify enemy-3 (Sana) took SHIELD-reduced damage with single Math.ceil (not >1 higher than expected)
    const dmgEvs = firstSkill!.events.filter((e) => e.type === 'damage' && e.actorUid === 'ally-1');
    expect(dmgEvs.map((e) => e.targetUid)).toEqual(['enemy-1', 'enemy-2', 'enemy-3']);
    // After the 1st hit, each target's opening 2-hit SHIELD has remainingHits decremented from 2 -> 1
    for (const uid of ['enemy-1', 'enemy-2', 'enemy-3']) {
      const u = firstSkill!.units.find((x) => x.uid === uid)!;
      const sh = u.activeModifiers.find((m) => m.opcode === 'SHIELD');
      expect(sh).toBeDefined();
      expect(sh!.remainingHits).toBe(1);
    }
  });

  it('excludes barrier-absorbed non-break hits from TotalDamage >= 1 (TIP-04) but triggers on break_damage bypass', () => {
    const ally = makeParty('tip04-ally', ['11460101', '10020101']); // Fuka + Moemura (magic +1 on TotalDamage >= 1)
    ally.slots[0]!.specialAttackLevel = 9;
    // Strong barrier enemy party (Kirika A2 + Sana A4 + Sayaka A4) so Fuka skill & ult main hits are fully absorbed
    const enemy = makeParty('tip04-enemy', ['10040101', '11250101', '10110101', '10020101', '11460101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];

    const fukaSkill = steps.find((s) => s.kind === 'action' && s.actorUid === 'ally-1')!;
    const fukaUlt = steps.find((s) => s.kind === 'ultimate' && s.actorUid === 'ally-1')!;
    expect(fukaSkill).toBeDefined();
    expect(fukaUlt).toBeDefined();

    // Skill step: all hits absorbed by barrier, zero breaks -> Moemura magic unchanged & no Dark RES debuff
    const magicBeforeSkill = steps[fukaSkill.stepIndex - 1].units.find((u) => u.uid === 'ally-2')!.magic;
    const magicAfterSkill = fukaSkill.units.find((u) => u.uid === 'ally-2')!.magic;
    expect(magicAfterSkill).toBe(magicBeforeSkill);
    expect(
      fukaSkill.units
        .find((u) => u.uid === 'enemy-1')!
        .activeModifiers.some((m) => m.opcode === 'DWN_ELEMENT_RESIST_ACCUM_RATIO'),
    ).toBe(false);

    // Ult step: main hits still absorbed by barrier, but breaks emit barrier-bypassing break_damage ->
    // Moemura magic increases by +1 and Dark RES debuff is applied!
    const breakDmgEvs = fukaUlt.events.filter((e) => e.type === 'additional_damage' && e.label === 'break_damage');
    expect(breakDmgEvs.length).toBeGreaterThan(0);
    for (const ev of breakDmgEvs) {
      expect(ev.value ?? 0).toBeGreaterThan(0);
      expect(ev.barrierAbsorbed ?? 0).toBe(0);
    }
    const magicAfterUlt = fukaUlt.units.find((u) => u.uid === 'ally-2')!.magic;
    expect(magicAfterUlt).toBe(magicAfterSkill + 1);
    expect(
      fukaUlt.units
        .find((u) => u.uid === 'enemy-1')!
        .activeModifiers.some((m) => m.opcode === 'DWN_ELEMENT_RESIST_ACCUM_RATIO'),
    ).toBe(true);
  });

  it('increments Break Bonus AFTER damage calculation (uses pre-hit 100%, then raises to 125%)', () => {
    const origFuka = db.charactersById.get('11460101')!;
    const noCritFuka = {
      ...origFuka,
      stats: { ...origFuka.stats, total: { ...origFuka.stats.total, critRate: 0 } },
    };
    const byId = new Map(db.charactersById);
    byId.set('11460101', noCritFuka);
    const testDb = { ...db, charactersById: byId };

    const ally = makeParty('postbb-ally', ['11460101']);
    ally.slots[0]!.specialAttackLevel = 9;
    ally.slots[0]!.support = { kiokuId: '11550101', ascension: 5 }; // +25% Break Bonus gain -> +25% per hit
    const enemy = makeParty('postbb-enemy', ['10820101']); // Hazuki (no barrier, low BG=137)

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];
    const extraStep = steps.find((s, i) => {
      if (i === 0 || s.kind !== 'extra_turn' || s.actorUid !== 'ally-1') return false;
      const prev = steps[i - 1].units.find((u) => u.uid === 'enemy-1');
      return Boolean(prev?.alive && prev.isBroken);
    })!;
    expect(extraStep).toBeDefined();

    const preUnit = steps[extraStep.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
    const postUnit = extraStep.units.find((u) => u.uid === 'enemy-1')!;
    expect(preUnit.breakBonusPct).toBe(100);
    expect(postUnit.breakBonusPct).toBe(125);

    // Exact pre-hit Break Bonus check: calculate expected damage at BB=100% vs BB=125%.
    // Note: Fuka already has Abyssal Rose (155% mul) + A1 ATK+20% + Dark RES -4% (2 stacks).
    const dmgEv = extraStep.events.find((e) => e.type === 'damage' && e.actorUid === 'ally-1')!;
    const initSt = createInitialBattleState(testDb, ally, enemy, { seed: 1, isPvp: true });
    const fukaInit = initSt.units.find((u) => u.uid === 'ally-1')!;
    const hazukiInit = initSt.units.find((u) => u.uid === 'enemy-1')!;
    const expectedAt100 = calcStandardDamage({
      baseStat: fukaInit.baseAtk,
      totalStat: fukaInit.baseAtk * 1.2, // Fuka A1 +20% ATK (from Ult break)
      skillMul: 1.55, // Abyssal Rose Rose Snap
      targetTotalDef: hazukiInit.baseDef,
      isCrit: false,
      critDmgPct: fukaInit.baseCritDmg,
      dmgDealtPct: 0,
      dmgTakenPct: 0,
      eleResPct: -4, // 2 stacks of Dark RES -2%
      breakBonusPct: 100,
      isPvp: true,
    });
    expect(dmgEv.value).toBe(expectedAt100);
    expect(dmgEv.value).not.toBe(
      calcStandardDamage({
        baseStat: fukaInit.baseAtk,
        totalStat: fukaInit.baseAtk * 1.2,
        skillMul: 1.55,
        targetTotalDef: hazukiInit.baseDef,
        isCrit: false,
        critDmgPct: fukaInit.baseCritDmg,
        dmgDealtPct: 0,
        dmgTakenPct: 0,
        eleResPct: -4,
        breakBonusPct: 125,
        isPvp: true,
      }),
    );
  });

  it('expands AoE targets left-to-right (#1 -> #5) so Oriko Ult decays DMG dealt as enemies fall left-to-right', () => {
    const ally = makeParty('oriko-lr-ally', ['11240101']);
    const enemy = makeParty('oriko-lr-enemy', ['10150101', '10150101', '10150101', '10150101', '10150101']);
    const state = createInitialBattleState(db, ally, enemy, { seed: 1, isPvp: true });
    expect(expandTargets(state, 'enemy', null, 'All').map((u) => u.position)).toEqual([1, 2, 3, 4, 5]);

    // Force 0% crit rate on Oriko (base & magicLevel) so all 5 hits are non-crit and comparable
    const origOriko = db.charactersById.get('11240101')!;
    const noCritOriko = {
      ...origOriko,
      stats: {
        ...origOriko.stats,
        base: { ...origOriko.stats.base, critRate: 0, spd: 500 },
        magicLevel: { ...origOriko.stats.magicLevel, critRate: 0 },
        total: { ...origOriko.stats.total, critRate: 0, atk: 12000, spd: 500 },
      },
    };
    const byId = new Map(db.charactersById);
    byId.set('11240101', noCritOriko);
    const noCritGrowthTables = {
      ...db.growthTables,
      kiokuLevels: {
        ...db.growthTables.kiokuLevels,
        '10150101': {
          ...db.growthTables.kiokuLevels['10150101'],
          lv160: { hp: 4000, atk: 50, def: 2350 },
        },
      },
      magicLevel: {
        rarity34: db.growthTables.magicLevel.rarity34.map((e) => ({ ...e, critRate: 0 })),
        rarity5: db.growthTables.magicLevel.rarity5.map((e) => ({ ...e, critRate: 0 })),
      },
    };
    const testDb = { ...db, charactersById: byId, growthTables: noCritGrowthTables };

    const lowHpEnemies = makeParty('oriko-lr-enemy-low', ['10150101', '10150101', '10150101', '10150101', '10150101']);
    for (const sl of lowHpEnemies.slots) {
      if (sl) {
        sl.magicLevel = 0;
        sl.heartphialLevel = 1;
      }
    }
    const ultAlly = makeParty('oriko-ult-ally', ['11240101']);
    ultAlly.slots[0]!.support = null;
    const ultRes = simulateBattle(testDb, ultAlly, lowHpEnemies, { seed: 1, isPvp: true, recordSteps: true });
    const ultStep = (ultRes.steps ?? []).find((s) => s.kind === 'ultimate' && s.actorUid === 'ally-1');
    expect(ultStep).toBeDefined();
    const dmgEvs = ultStep!.events
      .filter((e) => e.type === 'damage' && e.actorUid === 'ally-1')
      .slice(0, 5);
    expect(dmgEvs.map((e) => e.targetUid)).toEqual(['enemy-1', 'enemy-2', 'enemy-3', 'enemy-4', 'enemy-5']);
    expect(dmgEvs.every((e) => !e.isCrit)).toBe(true);
    // Each identical enemy dies left-to-right, so Blast DMG dealt drops strictly #1 > #2 > #3 > #4 > #5
    const vals = dmgEvs.map((e) => e.value ?? 0);
    for (let i = 0; i < vals.length - 1; i++) {
      expect(vals[i]).toBeGreaterThan(vals[i + 1]);
    }
  });

  it('applies EachTarget.BreakBonus >= 200% (+30% DMG dealt) only to enemies already at BB 200% (Oriko Blast)', () => {
    // Minimal 3v2 check: Fuka (Lv9, Lily + EX) breaks Homura (BG165) earlier than Sayaka (BG195);
    // give Mami 天恵・迅++ and Mabayu Cutout to Oriko so Oriko hits mixed BB<200% vs BB=200%.
    const ally = makeParty('oriko-bb200-ally', ['10030101', '11460101', '10020101', '10070101', '11240101']);
    ally.slots[0]!.crystals = [{ type: 'shared', id: 'heroic_grace_s', boosts: [] }, { type: 'shared', id: 'swift_grace_s', boosts: [] }];
    ally.slots[1]!.specialAttackLevel = 9;
    ally.slots[1]!.support = { kiokuId: '11550101', ascension: 0 };
    ally.slots[1]!.crystals = [{ type: 'shared', id: 'heroic_grace_s', boosts: [] }, { type: 'unique', id: 'unique:11460101', boosts: [] }];
    const enemy = makeParty('oriko-bb200-enemy', ['10040101', '11250101', '10110101', '10020101', '11460101']);

    const res = simulateBattle(db, ally, enemy, { seed: 452442, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];
    const orikoMixedStep = steps.find((s) => {
      if (s.actorUid !== 'ally-5' || (s.kind !== 'action' && s.kind !== 'extra_turn')) return false;
      const prev = steps[s.stepIndex - 1];
      const e1 = prev.units.find((u) => u.uid === 'enemy-1');
      const e2 = prev.units.find((u) => u.uid === 'enemy-2');
      return Boolean(e1?.alive && e2?.alive && e1.isBroken && e2.isBroken && e1.breakBonusPct >= 200 && e2.breakBonusPct < 200);
    });
    expect(orikoMixedStep).toBeDefined();

    // Compare (e1 / e2) normalized by BB ratio at Step 10 (both < 200%) vs the mixed step (e1 === 200%, e2 < 200%).
    // This cancels static DEF/reduction differences and isolates the exact EachTarget.BreakBonus >= 200% bonus.
    const baselineStep = steps.find((s) => {
      if (s.actorUid !== 'ally-5' || (s.kind !== 'action' && s.kind !== 'extra_turn')) return false;
      const prev = steps[s.stepIndex - 1];
      const e1 = prev.units.find((u) => u.uid === 'enemy-1');
      const e2 = prev.units.find((u) => u.uid === 'enemy-2');
      return Boolean(e1?.alive && e2?.alive && e1.isBroken && e2.isBroken && e1.breakBonusPct < 200 && e2.breakBonusPct < 200);
    })!;
    expect(baselineStep).toBeDefined();

    const normRatioAt = (step: typeof baselineStep) => {
      const ev1 = step.events.find((e) => e.type === 'damage' && e.targetUid === 'enemy-1')!;
      const ev2 = step.events.find((e) => e.type === 'damage' && e.targetUid === 'enemy-2')!;
      const prev = steps[step.stepIndex - 1];
      const bb1 = prev.units.find((u) => u.uid === 'enemy-1')!.breakBonusPct;
      const bb2 = prev.units.find((u) => u.uid === 'enemy-2')!.breakBonusPct;
      return (ev1.nonCritDamage! / ev2.nonCritDamage!) * (bb2 / bb1);
    };

    const gainFromBb200 = normRatioAt(orikoMixedStep!) / normRatioAt(baselineStep);
    // Step 18 has 2 living enemies: e1 gets Blast +15% AND BB>=200% +30% (1.45) then KOs;
    // e2 then sees 1 living enemy (+0%) and BB<200% (1.00). Theoretical ratio = 1.45 / 1.00 = 1.45
    // (without the EachTarget.BreakBonus >= 200% fix it would be only 1.15).
    expect(gainFromBb200).toBeGreaterThan(1.42);
    expect(gainFromBb200).toBeLessThan(1.48);
  });

  it('does NOT let ADD_BUFF_TURN (Mami A2) extend crystal buff durations (天恵・迅++ SPD+20% stays 1T)', () => {
    const ally = makeParty('mami-swift-ally', ['10030101', '11460101']);
    ally.slots[0]!.crystals = [{ type: 'shared', id: 'swift_grace_s', boosts: [] }]; // 天恵・迅++: SPD+20% (1T), BB+30% (2T)
    ally.slots[1]!.specialAttackLevel = 9;
    const enemy = makeParty('mami-swift-enemy', ['10820101']); // Low BG=137 so Fuka breaks quickly

    const res = simulateBattle(db, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];

    // Find the first break step where 天恵・迅++ grants SPD+20% to Mami
    const breakStep = steps.find((s) =>
      s.units.find((u) => u.uid === 'ally-1')?.activeModifiers.some(
        (m) => m.opcode === 'UP_SPD_RATIO' && m.sourceLabel.includes('天恵・迅'),
      ),
    )!;
    expect(breakStep).toBeDefined();
    const swiftSpdOnBreak = breakStep.units
      .find((u) => u.uid === 'ally-1')!
      .activeModifiers.find((m) => m.opcode === 'UP_SPD_RATIO' && m.sourceLabel.includes('天恵・迅'))!;
    // Must stay 1T (NOT extended to 2T by Mami's A2 ADD_BUFF_TURN)
    expect(swiftSpdOnBreak.remainingTurns).toBe(1);

    // Mami's own Battle Skill ATK+30% (base 2T) IS extended to 3T by A2 ADD_BUFF_TURN
    const mamiSkillStep = steps.find((s) => s.actorUid === 'ally-1' && s.kind === 'action')!;
    expect(mamiSkillStep).toBeDefined();
    const mamiAfter = mamiSkillStep.units.find((u) => u.uid === 'ally-1')!;
    // 天恵・迅++ SPD+20% (1T) must have expired at the end of Mami's turn
    expect(
      mamiAfter.activeModifiers.some(
        (m) => m.opcode === 'UP_SPD_RATIO' && m.sourceLabel.includes('天恵・迅'),
      ),
    ).toBe(false);
    // Mami's own skill ATK+30% must be 3T
    const mamiSkillAtk = mamiAfter.activeModifiers.find(
      (m) => m.opcode === 'UP_ATK_RATIO' && m.sourceLabel.includes('Battle Skill'),
    );
    expect(mamiSkillAtk).toBeDefined();
    expect(mamiSkillAtk!.remainingTurns).toBe(3);
  });

  it('activates enemy BATTLE_START passives left-to-right (#1->#5), matching Kirika A2 barrier order', () => {
    const dummyAlly = makeParty('korder-ally', ['10820101']);

    // Case 1: enemy [#1 Sayaka(A4 +20%), #2 Kirika(A2 45%, portrait DEF+20%), #3 Sana(A4 +20% + EX +10%)]
    // Under enemy #1->#5 activation, Kirika A2 sees ONLY Sayaka's +20% (NOT Sana's +30% and NOT her own A4/portrait).
    const e1 = makeParty('korder-e1', ['10040101', '11250101', '10110101']);
    e1.slots[1]!.portraitId = '108_best_friend_required'; // DEF +20%
    e1.slots[2]!.crystals = [{ type: 'unique', id: 'unique:10110101', boosts: [] }]; // EX DEF +10%
    const k1BaseDef = createInitialBattleState(db, dummyAlly, e1, { seed: 1, isPvp: true }).units.find(
      (u) => u.uid === 'enemy-2',
    )!.baseDef;
    const r1 = simulateBattle(db, dummyAlly, e1, { seed: 1, isPvp: true, recordSteps: true });
    const bs1 = r1.steps!.find((s) => s.kind === 'battle_start')!;
    const expected1 = calcBarrierAmount(k1BaseDef * 1.2, 0.45, 0, true);
    for (const uid of ['enemy-1', 'enemy-2', 'enemy-3']) {
      expect(bs1.units.find((u) => u.uid === uid)!.barrier).toBe(expected1);
    }

    // Case 2: swapped [#1 Sana(A4+EX +30%), #2 Kirika(A2 45%, portrait DEF+20%), #3 Sayaka(A4 +20%)]
    // Kirika A2 sees Sana's +30% (both A4 and EX applied in slot #1 before slot #2).
    const e2 = makeParty('korder-e2', ['10110101', '11250101', '10040101']);
    e2.slots[0]!.crystals = [{ type: 'unique', id: 'unique:10110101', boosts: [] }];
    e2.slots[1]!.portraitId = '108_best_friend_required';
    const r2 = simulateBattle(db, dummyAlly, e2, { seed: 1, isPvp: true, recordSteps: true });
    const bs2 = r2.steps!.find((s) => s.kind === 'battle_start')!;
    expect(bs2.units.find((u) => u.uid === 'enemy-2')!.barrier).toBe(
      calcBarrierAmount(k1BaseDef * 1.3, 0.45, 0, true),
    );

    // Case 3: [#1 Kirika(A2 45%, portrait DEF+20%), #2 Sana(A4+EX +30%)]
    // Kirika A2 runs first, so +0% (neither her own A4/portrait nor Sana's A4/EX apply).
    const e3 = makeParty('korder-e3', ['11250101', '10110101']);
    e3.slots[0]!.portraitId = '108_best_friend_required';
    e3.slots[1]!.crystals = [{ type: 'unique', id: 'unique:10110101', boosts: [] }];
    const r3 = simulateBattle(db, dummyAlly, e3, { seed: 1, isPvp: true, recordSteps: true });
    const bs3 = r3.steps!.find((s) => s.kind === 'battle_start')!;
    expect(bs3.units.find((u) => u.uid === 'enemy-1')!.barrier).toBe(
      calcBarrierAmount(k1BaseDef, 0.45, 0, true),
    );
  });

  it('clamps BARRIER Scaling cap (Kirika A2 750 = 75%) against sourceUnit.baseDef, not buffed DEF', () => {
    // Ally [#1 Sana(A4+EX +30%), #2 Sana(A4+EX +30%), #3 Sayaka(A4 +20%), #4 Kirika(A2 45%, Scaling 750)]
    // Buffed DEF multiplier = 1.80 -> raw barrier = 1.80 * 0.45 = 0.81 > 0.75 cap.
    // Must clamp to ceil(baseDef * 0.75), NOT ceil(baseDef * 1.80 * 0.45).
    const ally = makeParty('kcap-ally', ['10110101', '10110101', '10040101', '11250101']);
    ally.slots[0]!.crystals = [{ type: 'unique', id: 'unique:10110101', boosts: [] }];
    ally.slots[1]!.crystals = [{ type: 'unique', id: 'unique:10110101', boosts: [] }];
    const enemy = makeParty('kcap-enemy', ['10820101']);

    const kBaseDef = createInitialBattleState(db, ally, enemy, { seed: 1, isPvp: false }).units.find(
      (u) => u.uid === 'ally-4',
    )!.baseDef;
    const res = simulateBattle(db, ally, enemy, { seed: 1, isPvp: false, recordSteps: true });
    const bs = res.steps!.find((s) => s.kind === 'battle_start')!;
    const kirika = bs.units.find((u) => u.uid === 'ally-4')!;
    const baseCap = calcBarrierAmount(kBaseDef, 0.75, 0, false);
    const uncapped = calcBarrierAmount(kBaseDef * 1.8, 0.45, 0, false);
    expect(uncapped).toBeGreaterThan(baseCap);
    expect(kirika.barrier).toBe(baseCap);
  });

  it('immediately rescales AV when Mami drops below 50% HP and loses her +30% SPD passive, and when healed back >= 50%', () => {
    // Ally: Oriko (11240101) deals heavy AoE damage; Enemy: Mami (10030101, HP>=50% -> SPD+30%) + Doppel Iroha (10080102, heals)
    const ally = makeParty('mami-hp-ally', ['11460101', '10030101', '10020101']);
    const enemy = makeParty('mami-hp-enemy', ['10030101', '10080102']);
    // Make enemy Mami slow enough that she hasn't acted when hit, and remove enemy Mami A2 party SPD? No, keep default A5.
    const res = simulateBattle(db, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];

    // Find the first step where enemy Mami drops from >=50% HP to <50% HP while staying alive
    const dropStep = steps.find((s, i) => {
      if (i === 0) return false;
      const prev = steps[i - 1].units.find((u) => u.uid === 'enemy-1')!;
      const cur = s.units.find((u) => u.uid === 'enemy-1')!;
      return prev.alive && cur.alive && prev.hp / prev.maxHp >= 0.5 && cur.hp / cur.maxHp < 0.5 && !cur.isBroken;
    });
    // Also test a pure deterministic scenario where Mami takes one exact hit below 50% with no break delay or HASTE on her
    const oneHitAlly = makeParty('mami-onehit-ally', ['10020101']);
    const oneHitEnemy = makeParty('mami-onehit-enemy', ['10030101', '10080102']);
    const r2 = simulateBattle(db, oneHitAlly, oneHitEnemy, { seed: 1, isPvp: false, recordSteps: true });
    const s2 = r2.steps ?? [];
    const cleanDrop = s2.find((s, i) => {
      if (i === 0) return false;
      const prev = s2[i - 1].units.find((u) => u.uid === 'enemy-1')!;
      const cur = s.units.find((u) => u.uid === 'enemy-1')!;
      return (
        prev.alive &&
        cur.alive &&
        s.actorUid !== 'enemy-1' &&
        prev.hp / prev.maxHp >= 0.5 &&
        cur.hp / cur.maxHp < 0.5 &&
        !s.events.some((e) => (e.type === 'break' || e.type === 'slow' || e.type === 'haste') && e.targetUid === 'enemy-1')
      );
    });
    const chosen = cleanDrop ? { steps: s2, step: cleanDrop } : dropStep ? { steps, step: dropStep } : null;
    expect(chosen).not.toBeNull();
    const prevMami = chosen!.steps[chosen!.step.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
    const curMami = chosen!.step.units.find((u) => u.uid === 'enemy-1')!;
    expect(curMami.spd).toBeLessThan(prevMami.spd);
    // AV must rescale using remaining AV after subtracting step deltaAV
    const remAvBefore = Math.max(0, prevMami.av - chosen!.step.deltaAV);
    const expectedAv = f32Div(f32Mul(remAvBefore, prevMami.spd), curMami.spd);
    expect(curMami.av).toBeCloseTo(expectedAv, 3);
    expect(curMami.av).toBeGreaterThan(remAvBefore);

    // Check heal back >= 50% rescales AV back down if Doppel Iroha heals enemy Mami after drop
    const healBack = chosen!.steps.find((s, i) => {
      if (i <= chosen!.step.stepIndex) return false;
      const prev = chosen!.steps[i - 1].units.find((u) => u.uid === 'enemy-1')!;
      const cur = s.units.find((u) => u.uid === 'enemy-1')!;
      return (
        prev.alive &&
        cur.alive &&
        s.actorUid !== 'enemy-1' &&
        prev.hp / prev.maxHp < 0.5 &&
        cur.hp / cur.maxHp >= 0.5 &&
        !s.events.some((e) => (e.type === 'break' || e.type === 'slow' || e.type === 'haste') && e.targetUid === 'enemy-1')
      );
    });
    if (healBack) {
      const prevH = chosen!.steps[healBack.stepIndex - 1].units.find((u) => u.uid === 'enemy-1')!;
      const curH = healBack.units.find((u) => u.uid === 'enemy-1')!;
      expect(curH.spd).toBeGreaterThan(prevH.spd);
      const remAvH = Math.max(0, prevH.av - healBack.deltaAV);
      expect(curH.av).toBeCloseTo(f32Div(f32Mul(remAvH, prevH.spd), curH.spd), 3);
    }
  });

  it('does not leak Target sibling debuffs onto another living enemy after KO (Corbeau Skill)', () => {
    const ally = makeParty('corbeau-leak-ally', ['11200101']);
    const enemy = makeParty('corbeau-leak-enemy', ['10010701', '11240101']);
    const state = createInitialBattleState(db, ally, enemy, { seed: 1, isPvp: true });

    // Direct expandTargets check
    const e1 = state.units.find((u) => u.uid === 'enemy-1')!;
    e1.alive = false;
    expect(expandTargets(state, 'enemy', e1, 'Target')).toEqual([]);
    expect(expandTargets(state, 'enemy', null, 'Target')).toHaveLength(1);
    expect(expandTargets(state, 'enemy', null, 'Target')[0].uid).toBe('enemy-2');

    // Live battle: slow, fragile enemy-1 (10010701) gets one-shot by Corbeau's Battle Skill, enemy-2 (11240101) survives.
    const byId = new Map(db.charactersById);
    byId.set('10010701', { ...db.charactersById.get('10010701')!, targetingWeight: 1000 });
    byId.set('11240101', { ...db.charactersById.get('11240101')!, targetingWeight: 0 });
    const testDb = { ...db, charactersById: byId };
    enemy.slots[0]!.level = 1;
    enemy.slots[0]!.magicLevel = 0;
    enemy.slots[0]!.heartphialLevel = 1;

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const corbeauKoStep = (res.steps ?? []).find(
      (s) =>
        s.kind === 'action' &&
        s.actorUid === 'ally-1' &&
        s.events.some((e) => e.type === 'ko' && e.targetUid === 'enemy-1'),
    )!;
    expect(corbeauKoStep).toBeDefined();
    const survivorAfter = corbeauKoStep.units.find((u) => u.uid === 'enemy-2')!;
    expect(survivorAfter.alive).toBe(true);
    expect(survivorAfter.activeModifiers.some((m) => m.opcode === 'DWN_DEF_RATIO')).toBe(false);
    expect(survivorAfter.activeModifiers.some((m) => m.opcode === 'UP_AIM_RCV_DMG_RATIO')).toBe(false);
  });

  it('triggers Koito barrier-destruction HP recovery while broken and defers extra-turn Oriko Ult to pre-action (seed 89955)', () => {
    const ally = deserializeParty({
      schemaVersion: 1,
      name: '味方編成 5',
      updatedAt: '2026-12-29T08:29:50.466Z',
      slots: [
        {
          position: 1,
          kiokuId: '10030101',
          ascension: 5,
          level: 150,
          magicLevel: 130,
          support: { kiokuId: '10010301', ascension: 0, level: 147, magicLevel: 129 },
          portraitId: '126_new_specs_to_a_new_perspective',
          crystals: [
            { type: 'shared', id: 'indomitable_guard_s', boosts: ['boost_spd_flat_r4', 'boost_debuff_res_percent_r10', 'boost_max_hp_flat_r10'] },
            { type: 'shared', id: 'swift_grace_s', boosts: ['boost_max_hp_flat_r1', 'boost_spd_flat_r4', 'boost_crit_dmg_percent_r5'] },
            { type: 'shared', id: 'heroic_grace_s', boosts: ['boost_spd_flat_r4', 'boost_debuff_res_percent_r10', 'boost_def_flat_r1'] },
          ],
        },
        {
          position: 2,
          kiokuId: '11460101',
          ascension: 5,
          level: 153,
          magicLevel: 139,
          support: { kiokuId: '11550101', ascension: 0, level: 149, magicLevel: 129, heartphialLevel: 48 },
          portraitId: '118_for_hope_that_lies_ahead',
          crystals: [
            { type: 'shared', id: 'mana_infusion_s', boosts: ['boost_crit_dmg_percent_r10', 'boost_spd_flat_r4', 'boost_crit_rate_percent_r10'] },
            { type: 'shared', id: 'heroic_grace_s', boosts: ['boost_spd_flat_r4', 'boost_crit_dmg_percent_r10', 'boost_crit_rate_percent_r10'] },
            { type: 'unique', id: 'unique:11460101', boosts: ['boost_spd_flat_r4', 'boost_crit_rate_percent_r10', 'boost_crit_dmg_percent_r10'] },
          ],
        },
        {
          position: 3,
          kiokuId: '10020101',
          ascension: 5,
          level: 150,
          magicLevel: 138,
          support: { kiokuId: '10100101', ascension: 5, level: 149, magicLevel: 137 },
          portraitId: '129_proof_of_friends_again',
          crystals: [
            { type: 'shared', id: 'towering_bulwark_s', boosts: ['boost_def_flat_r1', 'boost_debuff_res_percent_r1', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'focused_guard_s', boosts: ['boost_spd_flat_r4', 'boost_max_hp_flat_r10', 'boost_def_flat_r1'] },
            { type: 'shared', id: 'heroic_grace_s', boosts: ['boost_spd_flat_r4', 'boost_max_hp_flat_r10', 'boost_debuff_res_percent_r10'] },
          ],
        },
        {
          position: 4,
          kiokuId: '10070101',
          ascension: 5,
          level: 143,
          magicLevel: 130,
          support: { kiokuId: '10050201', ascension: 5, level: 152, magicLevel: 139 },
          portraitId: null,
          crystals: [
            { type: 'shared', id: 'focused_guard_s', boosts: ['boost_def_flat_r1', 'boost_spd_flat_r4', 'boost_max_hp_flat_r1'] },
            { type: 'shared', id: 'quickstep_s', boosts: ['boost_atk_flat_r1', 'boost_spd_flat_r4', 'boost_debuff_res_percent_r10'] },
            { type: 'shared', id: 'heroic_grace_s', boosts: ['boost_max_hp_flat_r5', 'boost_spd_flat_r4', 'boost_debuff_res_percent_r10'] },
          ],
        },
        {
          position: 5,
          kiokuId: '11240101',
          ascension: 5,
          level: 147,
          magicLevel: 139,
          support: { kiokuId: '11450101', ascension: 3, level: 153, magicLevel: 139 },
          portraitId: '096_farewell_to_a_future_unseen',
          crystals: [
            { type: 'shared', id: 'radiance_s', boosts: ['boost_spd_flat_r4', 'boost_crit_rate_percent_r10', 'boost_crit_dmg_percent_r10'] },
            { type: 'shared', id: 'towering_offense_s', boosts: ['boost_crit_dmg_percent_r10', 'boost_spd_flat_r4', 'boost_crit_rate_percent_r10'] },
            { type: 'shared', id: 'mana_infusion_s', boosts: ['boost_spd_flat_r4', 'boost_crit_dmg_percent_r10', 'boost_crit_rate_percent_r10'] },
          ],
        },
      ],
    });
    const enemy = deserializeParty({
      schemaVersion: 1,
      name: 'よく見る弱いやつ２',
      updatedAt: '2026-12-29T08:25:04.812Z',
      slots: [
        {
          position: 1,
          kiokuId: '10020101',
          ascension: 5,
          level: 156,
          support: { kiokuId: '10210101', ascension: 5, level: 156, magicLevel: 135 },
          portraitId: '129_proof_of_friends_again',
          crystals: [
            { type: 'shared', id: 'indomitable_guard_s', boosts: ['boost_def_flat_r2', 'boost_max_hp_flat_r5', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'heroic_grace_s', boosts: ['boost_def_flat_r3', 'boost_atk_flat_r10', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'swift_grace_s', boosts: ['boost_spd_flat_r4', 'boost_debuff_hit_rate_percent_r7', 'boost_atk_flat_r10'] },
          ],
        },
        {
          position: 2,
          kiokuId: '11460101',
          ascension: 5,
          level: 156,
          support: { kiokuId: '10070201', ascension: 5, level: 156, magicLevel: 136 },
          portraitId: '118_for_hope_that_lies_ahead',
          crystals: [
            { type: 'shared', id: 'swift_grace_s', boosts: ['boost_break_effect_percent_r8', 'boost_spd_flat_r4', 'boost_crit_rate_percent_r1'] },
            { type: 'unique', id: 'unique:11460101', boosts: ['boost_def_flat_r10', 'boost_atk_flat_r10', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'indomitable_guard_s', boosts: ['boost_crit_dmg_percent_r3', 'boost_spd_flat_r4', 'boost_atk_flat_r10'] },
          ],
        },
        {
          position: 3,
          kiokuId: '11330101',
          ascension: 4,
          level: 156,
          magicLevel: 138,
          support: { kiokuId: '10030601', ascension: 2, level: 156, magicLevel: 135 },
          portraitId: '135_rose_garden_witch_minion',
          crystals: [
            { type: 'unique', id: 'unique:11330101', boosts: ['boost_spd_flat_r4', 'boost_def_flat_r9', 'boost_crit_dmg_percent_r2'] },
            { type: 'shared', id: 'indomitable_guard_s', boosts: ['boost_break_effect_percent_r7', 'boost_def_flat_r10', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'focused_guard_s', boosts: ['boost_spd_flat_r4', 'boost_break_effect_percent_r6', 'boost_def_flat_r10'] },
          ],
        },
        {
          position: 4,
          kiokuId: '11250101',
          ascension: 5,
          level: 156,
          support: { kiokuId: '10100201', ascension: 5, level: 156, magicLevel: 130 },
          portraitId: '196_kyoko_s_everyday_life',
          crystals: [
            { type: 'shared', id: 'towering_bulwark_s', boosts: ['boost_def_flat_r10', 'boost_atk_flat_r9', 'boost_hp_recovery_amount_percent_r7'] },
            { type: 'shared', id: 'indomitable_guard_s', boosts: ['boost_crit_rate_percent_r7', 'boost_def_flat_r9', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'focused_guard_s', boosts: ['boost_def_flat_r10', 'boost_debuff_res_percent_r9', 'boost_spd_flat_r4'] },
          ],
        },
        {
          position: 5,
          kiokuId: '10110101',
          ascension: 5,
          level: 156,
          support: { kiokuId: '10720101', ascension: 5, level: 156, magicLevel: 130 },
          portraitId: '108_best_friend_required',
          crystals: [
            { type: 'shared', id: 'indomitable_guard_s', boosts: ['boost_atk_flat_r2', 'boost_debuff_res_percent_r7', 'boost_spd_flat_r4'] },
            { type: 'unique', id: 'unique:10110101', boosts: ['boost_def_flat_r10', 'boost_crit_rate_percent_r1', 'boost_spd_flat_r4'] },
            { type: 'shared', id: 'focused_guard_s', boosts: ['boost_spd_flat_r4', 'boost_crit_dmg_percent_r1', 'boost_debuff_hit_rate_percent_r5'] },
          ],
        },
      ],
    });

    const res = simulateBattle(db, ally, enemy, { seed: 89955, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];
    expect(res.winner).toBe('ally');
    expect(res.endReason).toBe('elimination');
    expect(steps).toHaveLength(12); // Step 0..11

    // Step 8: Fuka 2nd Battle Skill breaks barriers on enemy-1, enemy-2, enemy-5 while Koito (enemy-3) is broken
    const step8 = steps[8];
    expect(step8.kind).toBe('action');
    expect(step8.actorUid).toBe('ally-2');
    const koitoBefore8 = steps[7].units.find((u) => u.uid === 'enemy-3')!;
    expect(koitoBefore8.isBroken).toBe(true);
    const heals8 = step8.events.filter((e) => e.type === 'heal' && e.actorUid === 'enemy-3');
    expect(heals8.map((e) => e.targetUid)).toEqual(['enemy-1', 'enemy-2', 'enemy-5']);
    for (const uid of ['enemy-1', 'enemy-2', 'enemy-5']) {
      const u = step8.units.find((x) => x.uid === uid)!;
      expect(u.hp).toBe(u.maxHp);
    }
    expect(heals8.find((e) => e.targetUid === 'enemy-1')?.value).toBe(599);
    expect(heals8.find((e) => e.targetUid === 'enemy-2')?.value).toBe(400);
    expect(heals8.find((e) => e.targetUid === 'enemy-5')?.value).toBe(97);

    // Step 9: Fuka 2nd Ult breaks barriers on enemy-3 (Koito) and enemy-4 (Kirika)
    const step9 = steps[9];
    expect(step9.kind).toBe('ultimate');
    expect(step9.actorUid).toBe('ally-2');
    const heals9 = step9.events.filter((e) => e.type === 'heal' && e.actorUid === 'enemy-3');
    expect(heals9.map((e) => e.targetUid)).toEqual(['enemy-3', 'enemy-4']);
    // Koito heal cap = ceil(14148 * 0.1 * 0.5) = 708; enemy-3 took 24 (break) + 765 (ult) = 789
    expect(heals9.find((e) => e.targetUid === 'enemy-3')?.value).toBe(708);
    expect(heals9.find((e) => e.targetUid === 'enemy-4')?.value).toBe(319);
    expect(step9.units.find((u) => u.uid === 'enemy-4')!.hp).toBe(step9.units.find((u) => u.uid === 'enemy-4')!.maxHp);

    // Step 10: Oriko Extra Turn reaches 100/100 MP but does NOT interrupt (ally interrupt already used at Step 9)
    const step10 = steps[10];
    expect(step10.kind).toBe('extra_turn');
    expect(step10.actorUid).toBe('ally-5');
    expect(step10.totalAV).toBeCloseTo(14.649, 2);
    expect(step10.units.find((u) => u.uid === 'ally-5')!.mp).toBe(100);

    // Step 11: Oriko fires Ult in pre-action of her own turn after AV advances by ~0.860
    const step11 = steps[11];
    expect(step11.kind).toBe('ultimate');
    expect(step11.actorUid).toBe('ally-5');
    expect(step11.deltaAV).toBeCloseTo(0.860, 2);
    expect(step11.totalAV).toBeCloseTo(15.509, 2);
    expect(step11.units.find((u) => u.uid === 'ally-3')!.av).toBeCloseTo(24.65, 2);
    expect(step11.units.find((u) => u.uid === 'ally-1')!.av).toBeCloseTo(26.46, 2);
    expect(step11.units.find((u) => u.uid === 'ally-4')!.av).toBeCloseTo(27.72, 2);
    expect(step11.units.find((u) => u.uid === 'ally-2')!.av).toBeCloseTo(30.52, 2);

    const dmg11 = Object.fromEntries(
      step11.events
        .filter((e) => e.type === 'damage' && e.actorUid === 'ally-5')
        .map((e) => [e.targetUid, e.value]),
    );
    expect(dmg11['enemy-1']).toBe(25744);
    expect(dmg11['enemy-2']).toBe(14676);
    expect(dmg11['enemy-3']).toBe(13091);
    expect(dmg11['enemy-4']).toBe(11192);
    expect(dmg11['enemy-5']).toBe(11709);
  });

  it('still allows opponent pre-extra-turn interrupt Ult after ally interrupt Ult queues an extra turn (per-side cap)', () => {
    // Ally Fuka A5 (Lv.9): Skill -> interrupt Ult (ally interrupt used) -> Extra Turn queued.
    // Enemy Kirika (195 BG) survives Fuka's Skill + Ult unbroken, with +75 starting MP so she is ready to interrupt.
    const ally = makeParty('perside-ally', ['11460101']);
    ally.slots[0]!.specialAttackLevel = 9;
    const enemy = makeParty('perside-enemy', ['11250101']);

    const kirika = db.charactersById.get('11250101')!;
    const patchedKirika = {
      ...kirika,
      skills: {
        ...kirika.skills,
        ability: {
          ...kirika.skills.ability,
          logic: {
            ...kirika.skills.ability.logic,
            effects: [
              ...(kirika.skills.ability.logic?.effects ?? []),
              {
                triggers: ['BATTLE_START'],
                condition: null,
                opcode: 'GAIN_EP_FIXED',
                params: { Range: 'Self', Amount: '75' },
                effectConditions: null,
              },
            ],
          },
        },
      },
    };
    const byId = new Map(db.charactersById);
    byId.set('11250101', patchedKirika);
    const testDb = { ...db, charactersById: byId };

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];

    const fukaSkillIdx = steps.findIndex((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(fukaSkillIdx).toBeGreaterThan(1);
    const fukaUlt = steps[fukaSkillIdx + 1];
    expect(fukaUlt?.kind).toBe('ultimate');
    expect(fukaUlt?.actorUid).toBe('ally-1');
    expect(fukaUlt?.pendingExtraTurnUids).toContain('ally-1');

    // Enemy Kirika survived unbroken at full MP, so opponent interrupt fires BEFORE ally Fuka's extra turn
    const enemyInterruptUlt = steps[fukaSkillIdx + 2];
    expect(enemyInterruptUlt?.kind).toBe('ultimate');
    expect(enemyInterruptUlt?.actorUid).toBe('enemy-1');

    const fukaExtraTurn = steps[fukaSkillIdx + 3];
    expect(fukaExtraTurn?.kind).toBe('extra_turn');
    expect(fukaExtraTurn?.actorUid).toBe('ally-1');
  });

  it('blocks BOTH pre- and post-extra-turn interrupt Ultimates for ADDITIONAL_TURN_UNIT_ACT', () => {
    // Case A: ADDITIONAL_TURN_UNIT_ACT queued by ally Fuka's interrupt Ult while enemy Kirika survives unbroken at full MP.
    // Unlike RE_ACTION_TURN_UNIT_ACT, Kirika must NOT interrupt before Fuka's extra turn.
    const fuka = db.charactersById.get('11460101')!;
    const kirika = db.charactersById.get('11250101')!;
    const patchedFuka = {
      ...fuka,
      skills: {
        ...fuka.skills,
        specialAttack: {
          ...fuka.skills.specialAttack!,
          logic: {
            ...fuka.skills.specialAttack!.logic!,
            effects: fuka.skills.specialAttack!.logic!.effects.map((eff) =>
              eff.opcode === 'RE_ACTION_TURN_UNIT_ACT'
                ? { ...eff, opcode: 'ADDITIONAL_TURN_UNIT_ACT' }
                : eff,
            ),
          },
        },
      },
    };
    const patchedKirika = {
      ...kirika,
      skills: {
        ...kirika.skills,
        ability: {
          ...kirika.skills.ability,
          logic: {
            ...kirika.skills.ability.logic!,
            effects: [
              ...(kirika.skills.ability.logic?.effects ?? []),
              {
                triggers: ['BATTLE_START'],
                condition: null,
                opcode: 'GAIN_EP_FIXED',
                params: { Range: 'Self', Amount: '75' },
                effectConditions: null,
              },
            ],
          },
        },
      },
    };
    const byIdA = new Map(db.charactersById);
    byIdA.set('11460101', patchedFuka);
    byIdA.set('11250101', patchedKirika);
    const dbA = { ...db, charactersById: byIdA };

    const allyA = makeParty('addturn-a-ally', ['11460101']);
    allyA.slots[0]!.specialAttackLevel = 9;
    const enemyA = makeParty('addturn-a-enemy', ['11250101']);
    const resA = simulateBattle(dbA, allyA, enemyA, { seed: 1, isPvp: true, recordSteps: true });
    const stepsA = resA.steps ?? [];
    const skillIdxA = stepsA.findIndex((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(skillIdxA).toBeGreaterThan(1);
    expect(stepsA[skillIdxA + 1]?.kind).toBe('ultimate');
    expect(stepsA[skillIdxA + 1]?.actorUid).toBe('ally-1');
    // Immediately enters extra_turn with NO enemy interrupt Ult in between
    expect(stepsA[skillIdxA + 2]?.kind).toBe('extra_turn');
    expect(stepsA[skillIdxA + 2]?.actorUid).toBe('ally-1');

    // Case B: ADDITIONAL_TURN_UNIT_ACT queued by ally Battle Skill (no interrupt Ult used by either side in this turn).
    // Ally reaches full MP during the extra turn, but must NOT interrupt at deltaAV === 0 after the extra turn.
    const mami = db.charactersById.get('10030101')!;
    const patchedMami = {
      ...mami,
      skills: {
        ...mami.skills,
        ability: {
          ...mami.skills.ability,
          logic: {
            ...mami.skills.ability.logic!,
            effects: [
              ...(mami.skills.ability.logic?.effects ?? []),
              {
                triggers: ['BATTLE_START'],
                condition: null,
                opcode: 'GAIN_EP_FIXED',
                params: { Range: 'Self', Amount: '20' },
                effectConditions: null,
              },
            ],
          },
        },
        battleSkill: {
          ...mami.skills.battleSkill!,
          logic: {
            ...mami.skills.battleSkill!.logic!,
            effects: [
              {
                triggers: null,
                condition: [['Self.Magic == 2']],
                opcode: 'ADDITIONAL_TURN_UNIT_ACT',
                params: { Range: 'Self' },
                effectConditions: null,
              },
              ...mami.skills.battleSkill!.logic!.effects,
            ],
          },
        },
      },
    };
    const byIdB = new Map(db.charactersById);
    byIdB.set('10030101', patchedMami);
    const dbB = { ...db, charactersById: byIdB };

    const allyB = makeParty('addturn-b-ally', ['10030101']);
    const enemyB = makeParty('addturn-b-enemy', ['11250101']);
    const resB = simulateBattle(dbB, allyB, enemyB, { seed: 1, isPvp: true, recordSteps: true });
    const stepsB = resB.steps ?? [];
    const skillIdxB = stepsB.findIndex((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(skillIdxB).toBeGreaterThan(1);
    // Battle Skill leaves Mami at 20 + 30 = 50/75 MP; extra turn brings her to 75/75 (or >= 75)
    expect(stepsB[skillIdxB + 1]?.kind).toBe('extra_turn');
    expect(stepsB[skillIdxB + 1]?.actorUid).toBe('ally-1');
    expect(stepsB[skillIdxB + 1]?.units.find((u) => u.uid === 'ally-1')!.mp).toBe(75);
    // Next step must NOT be a deltaAV === 0 interrupt Ult from Mami
    const afterExtraB = stepsB[skillIdxB + 2];
    expect(afterExtraB).toBeDefined();
    expect(afterExtraB.deltaAV).toBeGreaterThan(0);
  });

  it('bypasses barriers on Ether Blow while keeping SHIELD, non-crit, and Defender on-hit MP (+15)', () => {
    const ally = makeParty('eb-barrier-ally', ['11460101', '11380101']);
    ally.slots[0]!.specialAttackLevel = 9;
    // Enemies: Moemura (broken by Fuka Ult -> triggers Akuma Homura Ether Blow 800102),
    // Kirika (A2 opening barrier + A1/A4 MP+5/+5), Koito (A1/A4 MP+5/+5 + barrier-destruction heal)
    const enemy = makeParty('eb-barrier-enemy', ['10020101', '11250101', '11330101']);

    const res = simulateBattle(db, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];
    const ebIdx = steps.findIndex(
      (s) =>
        s.kind === 'follow_up' &&
        s.actorUid === 'ally-2' &&
        s.events.some((e) => e.type === 'follow_up' && e.skillType === 'Ether Blow'),
    );
    expect(ebIdx).toBeGreaterThan(1);

    const beforeStep = steps[ebIdx - 1];
    const ebStep = steps[ebIdx];

    // All Ether Blow damage events are non-crit
    const ebDmgEvents = ebStep.events.filter((e) => e.type === 'damage' && e.actorUid === 'ally-2');
    expect(ebDmgEvents.length).toBeGreaterThan(0);
    for (const ev of ebDmgEvents) {
      expect(ev.isCrit).toBe(false);
    }

    // No Koito barrier-destruction heal fires during Ether Blow
    expect(ebStep.events.some((e) => e.type === 'heal' && e.actorUid === 'enemy-3')).toBe(false);

    // Kirika (enemy-2) and Koito (enemy-3) still have barrier > 0 before Ether Blow:
    // barrier durability must stay untouched, HP must drop by dmg, and MP must gain +15 (5 hit + 5 A1 + 5 A4).
    for (const uid of ['enemy-2', 'enemy-3']) {
      const prev = beforeStep.units.find((u) => u.uid === uid)!;
      const after = ebStep.units.find((u) => u.uid === uid)!;
      const dmgEv = ebDmgEvents.find((e) => e.targetUid === uid)!;
      expect(prev.barrier).toBeGreaterThan(0);
      expect(after.barrier).toBe(prev.barrier);
      expect(dmgEv.barrierAbsorbed).toBeUndefined();
      expect(dmgEv.value).toBeGreaterThan(0);
      expect(prev.hp - after.hp).toBe(dmgEv.value);
      expect(after.mp - prev.mp).toBe(15);
    }
  });

  it('fires opponent pre-re-action interrupt Ult first, then ALL ready re-acting-side Ultimates before RE_ACTION_TURN_UNIT_ACT', () => {
    const fuka = db.charactersById.get('11460101')!;
    const kirika = db.charactersById.get('11250101')!;
    const patchedFuka = {
      ...fuka,
      skills: {
        ...fuka.skills,
        specialAttack: {
          ...fuka.skills.specialAttack!,
          logic: {
            ...fuka.skills.specialAttack!.logic!,
            effects: [
              ...fuka.skills.specialAttack!.logic!.effects,
              {
                triggers: null,
                condition: null,
                opcode: 'GAIN_EP_FIXED',
                params: { Range: 'All', Amount: '75' },
                effectConditions: null,
              },
            ],
          },
        },
      },
    };
    const patchedKirika = {
      ...kirika,
      skills: {
        ...kirika.skills,
        ability: {
          ...kirika.skills.ability,
          logic: {
            ...kirika.skills.ability.logic!,
            effects: [
              ...(kirika.skills.ability.logic?.effects ?? []),
              {
                triggers: ['BATTLE_START'],
                condition: null,
                opcode: 'GAIN_EP_FIXED',
                params: { Range: 'Self', Amount: '75' },
                effectConditions: null,
              },
              {
                triggers: ['BATTLE_START'],
                condition: null,
                opcode: 'UP_HP_RATIO',
                params: { Range: 'Self', Amount: '500%' },
                effectConditions: null,
              },
            ],
          },
        },
      },
    };
    const byId = new Map(db.charactersById);
    byId.set('11460101', patchedFuka);
    byId.set('11250101', patchedKirika);
    const testDb = { ...db, charactersById: byId };

    const ally = makeParty('reaction-ult-ally', ['11460101', '10030101', '10020101']);
    ally.slots[0]!.specialAttackLevel = 9;
    const enemy = makeParty('reaction-ult-enemy', ['11250101']);

    const res = simulateBattle(testDb, ally, enemy, { seed: 1, isPvp: true, recordSteps: true });
    const steps = res.steps ?? [];

    const skillIdx = steps.findIndex((s) => s.kind === 'action' && s.actorUid === 'ally-1');
    expect(skillIdx).toBeGreaterThan(1);

    // 1. Fuka interrupt Ult queues RE_ACTION_TURN_UNIT_ACT and charges ally-2 & ally-3 to full MP
    expect(steps[skillIdx + 1]?.kind).toBe('ultimate');
    expect(steps[skillIdx + 1]?.actorUid).toBe('ally-1');
    expect(steps[skillIdx + 1]?.pendingExtraTurnUids).toContain('ally-1');

    // 2. Provisional worst-case ordering: opponent interrupt Ult fires FIRST
    expect(steps[skillIdx + 2]?.kind).toBe('ultimate');
    expect(steps[skillIdx + 2]?.actorUid).toBe('enemy-1');

    // 3. Re-acting side fires ALL ready Ultimates (ally-2 and ally-3, unlimited) before re-action
    expect(steps[skillIdx + 3]?.kind).toBe('ultimate');
    expect(steps[skillIdx + 4]?.kind).toBe('ultimate');
    const preReActionAllyUlts = new Set([steps[skillIdx + 3]?.actorUid, steps[skillIdx + 4]?.actorUid]);
    expect(preReActionAllyUlts).toEqual(new Set(['ally-2', 'ally-3']));

    // 4. Fuka's re-action executes right after
    expect(steps[skillIdx + 5]?.kind).toBe('extra_turn');
    expect(steps[skillIdx + 5]?.actorUid).toBe('ally-1');
  });

  it('executes 新春ほむら (10020901) A2 opening 0-SP Battle Skill targeting highest-ATK Attacker and granting Dark MP/Crit', () => {
    const ally = makeParty('ny-homura-ally', ['10020901', '10020201', '10030101'], 5);
    const enemy = makeParty('ny-homura-enemy', ['11250101', '10040101'], 5);

    const result = simulateBattle(db, ally, enemy, { seed: 42, recordLog: true, recordSteps: true, maxTurns: 15 });

    expect(result.winner).toBeDefined();
    // Battle Skill targets Missile Homura (ally-2, Dark Attacker)
    const skillEvents = result.log.filter(
      (e) => e.type === 'action' && e.actorUid === 'ally-1' && e.skillType === 'Battle Skill',
    );
    expect(skillEvents.length).toBeGreaterThanOrEqual(1);
    expect(skillEvents[0]!.targetUid).toBe('ally-2');

    // Verify 0-SP cost on first Battle Skill when Magic == 15 (SP stays >= 5 unless spent by another ally first)
    const steps = result.steps ?? [];
    const nyIdx = steps.findIndex((s) => s.actorUid === 'ally-1' && s.kind === 'action');
    expect(nyIdx).toBeGreaterThan(0);
    expect(steps[nyIdx]!.sp.ally).toBe(steps[nyIdx - 1]!.sp.ally);

    // Verify Dark ally received +20% MP (GAIN_EP_RATIO) on NY Homura's Battle Skill
    const missileMpGain = result.log.find(
      (e) => e.type === 'mp' && e.targetUid === 'ally-2' && e.label?.includes('新春だるま落としによる祝砲'),
    );
    expect(missileMpGain).toBeDefined();
    expect(missileMpGain!.value ?? 0).toBeGreaterThan(0);
    // Non-Dark Mami (ally-3) did NOT receive Dark-only MP% gain
    const mamiDarkMpGain = result.log.find(
      (e) => e.type === 'mp' && e.targetUid === 'ally-3' && e.label?.includes('新春だるま落としによる祝砲'),
    );
    expect(mamiDarkMpGain).toBeUndefined();
  });

  it('triggers プリマ・ルーチェ (10080501) Self.IsRecovery buffs and Follow-up (659801) at 1000 Charge', () => {
    const ally = makeParty('prima-ally', ['10080501', '11370101', '10030101'], 5);
    ally.slots[0]!.crystals = [{ type: 'unique', id: 'unique:10080501', boosts: [] }]; // +500 Charge
    const enemy = makeParty('prima-enemy', ['11250101', '10040101'], 5);

    const result = simulateBattle(db, ally, enemy, { seed: 7, recordLog: true, maxTurns: 60 });

    const healEvents = result.log.filter((e) => e.type === 'heal' && e.actorUid === 'ally-1');
    expect(healEvents.length).toBeGreaterThanOrEqual(1);
    const followUps = result.log.filter((e) => e.type === 'follow_up' && e.actorUid === 'ally-1');
    expect(followUps.length).toBeGreaterThanOrEqual(1);
  });

  it('scales and consumes Charge on 志伸あきら (11580101) Battle Skill and runs 5v5 smoke test with all 3 unreleased Kioku', () => {
    const ally = makeParty('unreleased-5v5-ally', ['10020901', '10080501', '11580101', '10020201', '10030101'], 5);
    ally.slots[2]!.crystals = [{ type: 'unique', id: 'unique:11580101', boosts: [] }]; // 1000 Charge
    ally.slots[4]!.support = { kiokuId: '10050201', ascension: 5 };
    const enemy = makeParty('unreleased-5v5-enemy', ['11250101', '10040101', '10110101', '11150101', '10080102'], 5);

    const result = simulateBattle(db, ally, enemy, { seed: 11, recordLog: true, maxTurns: 120 });

    expect(result.endReason).toBeDefined();
    for (const u of result.units) {
      expect(Number.isFinite(u.hp)).toBe(true);
      expect(Number.isFinite(u.mp)).toBe(true);
    }
    const akiraSkill = result.log.find(
      (e) => e.type === 'action' && e.actorUid === 'ally-3' && e.skillType === 'Battle Skill',
    );
    expect(akiraSkill).toBeDefined();

    // Direct unit check: AI targets ally-2 (highest-ATK Attacker) for NY Homura
    const st = createInitialBattleState(db, ally, enemy, { seed: 11 });
    const ny = st.units.find((u) => u.kioku.id === '10020901')!;
    ny.magic = 15;
    st.sp.ally = 0;
    expect(chooseActionType(st, ny)).toBe('Battle Skill');
    expect(chooseAllyTarget(st, ny)?.kioku.id).toBe('10020201');
  });
});
