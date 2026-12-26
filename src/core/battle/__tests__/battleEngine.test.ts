import { describe, expect, it } from 'vitest';
import { createEmptyParty, deserializeParty, serializeParty } from '../../serialization';
import { getSpecialAttackLevelEntry } from '../../specialAttackLevels';
import { buildBattleLogFilename, buildBattleLogMarkdown } from '../../../components/battleLogExporter';
import { PVP_KIOKU_BY_ID } from '../../kiokuTiers';
import type { AscensionLevel, PartyPreset, PartySlot } from '../../types';
import { loadDatabaseFromDisk } from '../../__tests__/testDb';
import {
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
    const fukaAlly9 = makeParty('fuka-lv9', ['11460101', '10030101']);
    fukaAlly9.slots[0]!.specialAttackLevel = 9;

    // Defender with 195 BG and no follow-up so Lv.10 (118) vs Lv.9 (113) Ult depletions are measured cleanly
    const enemy = makeParty('dummy-enemy', ['11250101']);

    const r10 = simulateBattle(db, fukaAlly10, enemy, { seed: 77, recordSteps: true });
    const r9 = simulateBattle(db, fukaAlly9, enemy, { seed: 77, recordSteps: true });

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

  it('round-trips specialAttackLevel in party serialization (omits default 10)', () => {
    const p = makeParty('ult-lv-test', ['11460101', '10020101']);
    p.slots[0]!.specialAttackLevel = 9;
    p.slots[1]!.specialAttackLevel = 10;

    const serialized = serializeParty(p);
    expect(serialized.slots[0].specialAttackLevel).toBe(9);
    expect(serialized.slots[1].specialAttackLevel).toBeUndefined();

    const restored = deserializeParty(serialized);
    expect(restored.slots[0]?.specialAttackLevel).toBe(9);
    expect(restored.slots[1]?.specialAttackLevel).toBeUndefined();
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
        level: { ...origAttacker.stats.level, hp: kirikaSkillDmg + 10 },
        heartphial: { ...origAttacker.stats.heartphial, hp: 0 },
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
});
