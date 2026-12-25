/**
 * IEEE 754 32-bit single-precision floating-point (C# / Unity `float`) helpers.
 * Used for speed, action value (AV), and sequential haste subtraction so that
 * tie-breaks and residual precision (~1e-7) match the actual game behavior.
 */

export function f32(x: number): number {
  return Math.fround(x);
}

export function f32Add(a: number, b: number): number {
  return Math.fround(Math.fround(a) + Math.fround(b));
}

export function f32Sub(a: number, b: number): number {
  return Math.fround(Math.fround(a) - Math.fround(b));
}

export function f32Mul(a: number, b: number): number {
  return Math.fround(Math.fround(a) * Math.fround(b));
}

export function f32Div(a: number, b: number): number {
  return Math.fround(Math.fround(a) / Math.fround(b));
}

export function calcBaseAV(spd: number): number {
  const s = f32(spd);
  return s > 0 ? f32Div(10000, s) : Infinity;
}

/**
 * Applies one or more action-order advance (HASTE) percentages sequentially
 * using 32-bit float subtraction: av = f32(av - f32(baseAV * f32(pct / 100))).
 * When clampZero is true (default), negative residuals are clamped to 0.
 */
export function applyHasteSequential(
  currentAV: number,
  baseAV: number,
  hastePcts: readonly number[],
  clampZero = true,
): number {
  let av = f32(currentAV);
  const base = f32(baseAV);
  for (const pct of hastePcts) {
    const delta = f32Mul(base, f32Div(pct, 100));
    av = f32Sub(av, delta);
  }
  if (clampZero && av < 0) return 0;
  return av;
}
