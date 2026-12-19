// Loop pacing (DESIGN §4.4): a long loop awaits a pace point now and then, so that a cancel
// message can arrive while it runs.

/** Awaited by `loadModel` before and after the parse; the parsers await a `Pace` built from it (§4.4). */
export type Tick = () => Promise<void>;
export type Pace = () => Promise<void>;

/** Loops call `await pace()` when (i & (PACE_EVERY − 1)) === 0. */
export const PACE_EVERY = 4096;

/** Loop iterations between pace points in the text parsers: an ASCII STL facet parses in about 6 µs. */
export const TEXT_PACE_EVERY = 1024;

/** Awaits `tick` when at least `budgetMs` has passed since its last tick; otherwise resolves at once. */
export function pacer(tick: Tick, budgetMs = 25, now: () => number = () => performance.now()): Pace {
  let last = now();
  return async () => {
    if (now() - last < budgetMs) return;
    await tick();
    last = now();
  };
}

/** Resolves at once; for tests and replay. */
export const NO_PACE: Pace = async () => {};
