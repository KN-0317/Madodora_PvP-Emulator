import { f32Sub } from './float32';
import type { SlotComputedStats, SpeedDebuffSource } from './types';

export interface CombinedTurnOrderEntry {
  side: 'ally' | 'enemy';
  position: 1 | 2 | 3 | 4 | 5;
  kiokuId: string;
  initialAV: number;
  baseAV: number;
  deltaFromFirstAV: number;
  inGameDisplayAV: number;
  buffedSpd: number;
  spd: number;
  spdDebuffRatioPct: number;
  spdDebuffFlat: number;
  spdDebuffSources: SpeedDebuffSource[];
  hastePct: number;
  rank: number;
}

/**
 * Merges ally and enemy computed slot stats into a single timeline sorted by
 * initial action value (AV) ascending (left = acts first).
 * Exact AV tie-break (PVP_SPEC Q1-1): defense (enemy) before offense (ally),
 * then sideSlotOrder (ally #1→#5, enemy #5→#1).
 */
export function buildCombinedTurnOrder(
  allyStats: Array<SlotComputedStats | null>,
  enemyStats: Array<SlotComputedStats | null>,
): CombinedTurnOrderEntry[] {
  const entries: Array<Omit<CombinedTurnOrderEntry, 'rank' | 'deltaFromFirstAV' | 'inGameDisplayAV'>> = [];

  for (const s of allyStats) {
    if (!s) continue;
    entries.push({
      side: 'ally',
      position: s.position,
      kiokuId: s.kiokuId,
      initialAV: s.initialAV,
      baseAV: s.baseAV,
      buffedSpd: s.buffedSpd,
      spd: s.finalSpdAfterDebuff,
      spdDebuffRatioPct: s.spdDebuffRatioPct,
      spdDebuffFlat: s.spdDebuffFlat,
      spdDebuffSources: s.spdDebuffSources,
      hastePct: s.hastePct,
    });
  }

  for (const s of enemyStats) {
    if (!s) continue;
    entries.push({
      side: 'enemy',
      position: s.position,
      kiokuId: s.kiokuId,
      initialAV: s.initialAV,
      baseAV: s.baseAV,
      buffedSpd: s.buffedSpd,
      spd: s.finalSpdAfterDebuff,
      spdDebuffRatioPct: s.spdDebuffRatioPct,
      spdDebuffFlat: s.spdDebuffFlat,
      spdDebuffSources: s.spdDebuffSources,
      hastePct: s.hastePct,
    });
  }

  entries.sort((a, b) => {
    // Exact 32-bit float comparison (no epsilon) to mirror Unity/C# float ordering
    if (a.initialAV !== b.initialAV) {
      return a.initialAV - b.initialAV;
    }
    if (a.side !== b.side) {
      return a.side === 'enemy' ? -1 : 1;
    }
    const orderA = a.side === 'ally' ? a.position - 1 : 5 - a.position;
    const orderB = b.side === 'ally' ? b.position - 1 : 5 - b.position;
    return orderA - orderB;
  });

  const firstAV = entries.length > 0 ? entries[0].initialAV : 0;

  return entries.map((e, idx) => {
    const deltaFromFirstAV = f32Sub(e.initialAV, firstAV);
    return {
      ...e,
      deltaFromFirstAV,
      inGameDisplayAV: Math.trunc(deltaFromFirstAV),
      rank: idx + 1,
    };
  });
}
