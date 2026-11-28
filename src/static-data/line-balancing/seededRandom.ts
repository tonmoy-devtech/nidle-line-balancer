// Deterministic pseudo-random generator (mulberry32). The simulated dataset is
// generated from fixed seeds so it is identical on every load and in every test.

export type Random = () => number;

export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform number in [min, max). */
export const between = (rand: Random, min: number, max: number): number => min + rand() * (max - min);

/** Uniform integer in [min, max]. */
export const intBetween = (rand: Random, min: number, max: number): number => Math.floor(between(rand, min, max + 1));

/** Rounds a generated value to a fixed number of decimals (data generation only — never used by the engine). */
export const roundTo = (value: number, decimals: number): number => {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
};
