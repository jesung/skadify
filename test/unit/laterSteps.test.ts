// The later steps' chunk as the first load asks for it (ui/LaterSteps.tsx; DESIGN §3.4), and the one word its status
// gives the guided cards: with a chunk that failed no scan for old connectors will come, so the seat card waits for
// none (app/guided.ts's `scanHeld`; §8.4). The chunk itself is replaced here by a module that fails or arrives.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flowView } from '../../src/app/flow';
import { guidedFlags, guidedScreen, scanHeld, setGuidedFlags, watchGuided } from '../../src/app/guided';
import { initialState, type AppState } from '../../src/app/store';
import type { BackCandidate, ModelData, MountContext } from '../../src/geom/types';
import { laterSteps, laterStepsFailed, requestLaterSteps } from '../../src/ui/LaterSteps';

const CHUNK = '../../src/ui/steps/steps';
/** The import has been answered: `ended` holds. Its promise settles some turns of the loop later, not at a known one. */
const settled = async (ended: () => boolean): Promise<void> => {
  const started = Date.now();
  while (!ended() && Date.now() - started < 20_000) await new Promise((resolve) => setImmediate(resolve));
  expect(ended()).toBe(true);
};

describe('ui/LaterSteps: the chunk’s status and the scan nobody will make', () => {
  afterEach(() => {
    vi.doUnmock(CHUNK);
    setGuidedFlags({ unscanned: false });
  });

  it('a chunk that failed and then arrived: unscanned goes with the failure', async () => {
    const SIDE = { plane: { n: [0, -1, 0], d: 0 }, contactArea: 9600 } as BackCandidate;
    // The seat card's state on Hangs, the scan of its part not ended.
    const state: AppState = {
      ...initialState,
      phase: 'ready',
      model: {
        mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
        bodies: [{ name: 'Part', triStart: 0, triCount: 1, solid: true, included: true }],
        unit: { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null },
        bbox: { min: [-60, 0, -40], max: [60, 30, 40] },
        proxy: null,
      } as unknown as ModelData,
      back: { candidates: [SIDE], confidence: 1, chosen: 0, picked: null, confirmed: false },
      mount: {} as MountContext,
      flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null },
    };
    const screen = (): string => guidedScreen(state, flowView(state));
    let told = 0;
    const stop = watchGuided(() => told++);

    // Before the chunk is asked for, and while it is on its way: the wait card holds the seat card.
    expect([laterSteps(), laterStepsFailed(), guidedFlags().unscanned ?? false]).toEqual([null, false, false]);
    expect(screen()).toBe('wait');
    vi.doMock(CHUNK, () => {
      throw new Error('the chunk did not load');
    });
    requestLaterSteps();
    expect([laterStepsFailed(), guidedFlags().unscanned ?? false, told]).toEqual([false, false, 0]);
    expect(screen()).toBe('wait');

    // Failed: no scan will come. The flag is written with the status, the cards are told, and the seat card shows.
    await settled(laterStepsFailed);
    expect([laterSteps(), laterStepsFailed(), guidedFlags().unscanned]).toEqual([null, true, true]);
    expect(told).toBe(1);
    expect(scanHeld(state)).toBe(false);
    expect(screen()).toBe('seat');

    // Asked again (App asks when a model starts loading and when the shown step changes): on its way, the wait is back.
    const arrived = { SeatNote: () => null };
    vi.doMock(CHUNK, () => arrived);
    requestLaterSteps();
    expect([laterStepsFailed(), guidedFlags().unscanned, told]).toEqual([false, false, 2]);
    expect(screen()).toBe('wait');
    // Arrived: the scan can be asked, and the seat card waits for its answer.
    await settled(() => laterSteps() !== null);
    expect(laterSteps()?.SeatNote).toBe(arrived.SeatNote);
    expect([laterStepsFailed(), guidedFlags().unscanned, told]).toEqual([false, false, 2]);
    expect(scanHeld(state)).toBe(true);
    expect(screen()).toBe('wait');
    // Once there it is not asked for again, and nothing changes.
    requestLaterSteps();
    expect([laterStepsFailed(), guidedFlags().unscanned, told]).toEqual([false, false, 2]);
    stop();
  });
});
