import { describe, expect, it } from 'vitest';
import { applyHasteSequential, calcBaseAV, f32 } from '../float32';

describe('float32 action value arithmetic', () => {
  it('reproduces SPD 310.6 sequential 20% x5 leaving positive 32-bit residual (~9.54e-7)', () => {
    const baseAV = calcBaseAV(310.6);
    const avAfter5 = applyHasteSequential(baseAV, baseAV, [20, 20, 20, 20, 20], false);

    expect(baseAV).toBe(f32(10000 / f32(310.6)));
    expect(avAfter5).toBeGreaterThan(0);
    expect(avAfter5).toBe(9.5367431640625e-7);
  });

  it('orders slower SPD 200 (exact 0) ahead of faster SPD 310.6 (+9.54e-7) after 20% x5', () => {
    const fastBase = calcBaseAV(310.6);
    const fastAV = applyHasteSequential(fastBase, fastBase, [20, 20, 20, 20, 20], true);

    const slowBase = calcBaseAV(200);
    const slowAV = applyHasteSequential(slowBase, slowBase, [20, 20, 20, 20, 20], true);

    expect(slowAV).toBe(0);
    expect(fastAV).toBeGreaterThan(0);
    // Strict comparison (no epsilon) puts slower unit strictly first
    expect(slowAV < fastAV).toBe(true);
  });

  it('handles negative 32-bit float residuals with clampZero option', () => {
    // Search a concrete SPD in 100..400 where sequential 20% x5 yields < 0 in 32-bit float
    let negativeSpd: number | null = null;
    for (let i = 1000; i <= 4000; i++) {
      const spd = i / 10;
      const base = calcBaseAV(spd);
      const raw = applyHasteSequential(base, base, [20, 20, 20, 20, 20], false);
      if (raw < 0) {
        negativeSpd = spd;
        break;
      }
    }
    expect(negativeSpd).not.toBeNull();
    const base = calcBaseAV(negativeSpd!);
    expect(applyHasteSequential(base, base, [20, 20, 20, 20, 20], false)).toBeLessThan(0);
    expect(applyHasteSequential(base, base, [20, 20, 20, 20, 20], true)).toBe(0);
  });
});
