// Seeded random numbers (DESIGN §6: no Math.random, so an analysis gives the same answer every time it runs).

/** A seeded generator of numbers in [0, 1): the opening analysis's sample points (§6.6), and sampling in tests. */
export function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
