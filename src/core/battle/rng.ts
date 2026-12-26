/**
 * Deterministic Mulberry32 PRNG for reproducible PvP simulations and Monte Carlo runs.
 */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Returns a pseudo-random float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an integer in [0, max). */
  nextInt(max: number): number {
    if (max <= 0) return 0;
    return Math.floor(this.next() * max);
  }

  /** Returns true with probability `prob` (0..1). */
  chance(prob: number): boolean {
    if (prob <= 0) return false;
    if (prob >= 1) return true;
    return this.next() < prob;
  }

  pickOne<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRng.pickOne called with empty array');
    }
    if (items.length === 1) return items[0];
    return items[this.nextInt(items.length)];
  }

  pickWeighted<T>(items: readonly T[], weightFn: (item: T) => number): T {
    if (items.length === 0) {
      throw new Error('SeededRng.pickWeighted called with empty array');
    }
    if (items.length === 1) return items[0];
    let total = 0;
    const weights = items.map((item) => {
      const w = Math.max(0, weightFn(item));
      total += w;
      return w;
    });
    if (total <= 0) {
      return this.pickOne(items);
    }
    let roll = this.next() * total;
    for (let i = 0; i < items.length; i++) {
      roll -= weights[i];
      if (roll < 0) return items[i];
    }
    return items[items.length - 1];
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.nextInt(i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }
}
