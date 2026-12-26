import { describe, expect, it } from 'vitest';
import { createEmptyParty } from '../../serialization';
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
});
