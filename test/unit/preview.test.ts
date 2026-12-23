// build.preview (DESIGN §4.6): the slab golden placement's pieces in M, and no WASM heap left behind.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { NO_PACE } from '../../src/geom/pace';
import type { MountContext } from '../../src/geom/types';
import type { Placement } from '../../src/systems/types';
import { slab } from '../fixtures/gen';
import { boardSpec } from '../../src/app/board';
import { initialState, type PlaceState } from '../../src/app/store';
import type { Suggestion } from '../../src/systems/types';
import { seatedInUsed } from '../../src/viewer/seat';

// Every WebAssembly instance's memory, patched before the bridge initialises (as manifold-heap.test).
const memories: WebAssembly.Memory[] = [];
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = (async (...args: Parameters<typeof instantiate>) => {
  const result: unknown = await instantiate(...args);
  const instance = result instanceof WebAssembly.Instance ? result : (result as WebAssembly.WebAssemblyInstantiatedSource).instance;
  memories.push(...Object.values(instance.exports).filter((x) => x instanceof WebAssembly.Memory));
  return result;
}) as typeof instantiate;

let bridge: typeof import('../../src/geom/manifoldBridge');
let preview: typeof import('../../src/build/preview');
let heap: WebAssembly.Memory;
let mount: MountContext;

beforeAll(async () => {
  bridge = await import('../../src/geom/manifoldBridge');
  preview = await import('../../src/build/preview');
  const before = memories.length;
  await bridge.manifold();
  heap = memories[before] as WebAssembly.Memory;
  const s = await slab();
  mount = await mountContext(s, Uint32Array.from({ length: 12 }, (_, i) => i), { n: [0, -1, 0], d: 10 }, [0, 0, 1], [0, 0, 0], 120_000, NO_PACE);
});
afterAll(() => {
  WebAssembly.instantiate = instantiate;
});

/** search.test's golden: hooks at W (±40, 20), tabs at (±40, −20), t = (20, 0). */
const GOLDEN: Placement = {
  kind: 'points',
  systemId: 'skadis',
  connectorId: 'skadis.hook',
  attach: 'fused',
  params: {},
  standoff: 0,
  t: [20, 0],
  items: [
    { site: [-2, 1], role: 'primary' },
    { site: [0, 1], role: 'primary' },
    { site: [-1, -1], role: 'secondary' },
    { site: [1, -1], role: 'secondary' },
  ],
};

describe('build/preview', () => {
  it('previews the slab golden: four pieces behind the back, in M', async () => {
    const m = await bridge.manifold();
    const mesh = preview.previewMesh(m, GOLDEN, mount);
    expect(mesh.indices.length % 3).toBe(0);
    expect(Math.max(...mesh.indices)).toBe(mesh.positions.length / 3 - 1);
    const ys = mesh.positions.filter((_, k) => k % 3 === 1);
    const xs = mesh.positions.filter((_, k) => k % 3 === 0);
    const zs = mesh.positions.filter((_, k) => k % 3 === 2);
    // y_W ∈ [−0.6, 9.8] is y_M = −10 − y_W ∈ [−19.8, −9.4]; x_W = −x_M.
    expect(Math.min(...ys)).toBeCloseTo(-19.8, 4);
    expect(Math.max(...ys)).toBeCloseTo(-9.4, 4);
    expect(Math.min(...xs)).toBeCloseTo(-42.3, 4);
    expect(Math.max(...xs)).toBeCloseTo(42.3, 4);
    expect(Math.max(...zs)).toBeCloseTo(20.3202, 4);
    expect(Math.min(...zs)).toBeCloseTo(-25.4798, 4);
    // Four pieces: as many triangles as two hooks and two tabs.
    const one = (items: Placement['items']) => preview.previewMesh(m, { ...GOLDEN, items }, mount).indices.length;
    expect(mesh.indices.length).toBe(2 * one([{ site: [0, 1], role: 'primary' }]) + 2 * one([{ site: [0, 1], role: 'secondary' }]));
  });

  it("every piece passes through the board in one of the drawn board's used slots, at the layout's offset only (§9.2 F)", async () => {
    const m = await bridge.manifold();
    const mesh = preview.previewMesh(m, GOLDEN, mount);
    const boardFor = (t: [number, number]) => {
      const suggestion = { id: 'g', placement: { ...GOLDEN, t } } as unknown as Suggestion;
      const place: PlaceState = { result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: [suggestion], failure: null }, selected: 0, preview: null, build: null };
      return boardSpec({ mount, place, choice: initialState.choice });
    };
    expect(seatedInUsed(boardFor([20, 0]), mesh)).toBe(true);
    // The board drawn at another offset: its used slots miss the pieces.
    expect(seatedInUsed(boardFor([23, 0]), mesh)).toBe(false);
  });

  // L4c1: hooks and tabs built for a 3.0 mm board cross the slab drawn at 3.0 in its used slots.
  it('a hook-and-tab layout built for a 3.0 mm board is seated in the board drawn for it', async () => {
    const m = await bridge.manifold();
    const thin: Placement = { ...GOLDEN, params: { boardT: 3 } };
    const mesh = preview.previewMesh(m, thin, mount);
    // The lip stands behind a thinner board: 3.0 + clearT 0.3 + lipT 4.5 = 7.8 behind the front, where 5.0 gives 9.8.
    const ys = mesh.positions.filter((_, k) => k % 3 === 1);
    expect(Math.min(...ys)).toBeCloseTo(-17.8, 4);
    const suggestion = { id: 'g', placement: thin } as unknown as Suggestion;
    const place: PlaceState = { result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: [suggestion], failure: null }, selected: 0, preview: null, build: null };
    const spec = boardSpec({ mount, place, choice: initialState.choice });
    expect(spec?.thickness).toBe(3);
    expect(spec?.used.length).toBe(8);
    expect(seatedInUsed(spec, mesh)).toBe(true);
  });

  it('leaves the WASM heap where the second preview left it', async () => {
    const m = await bridge.manifold();
    const sizes: number[] = [];
    for (let i = 0; i < 12; i++) {
      preview.previewMesh(m, GOLDEN, mount);
      sizes.push(heap.buffer.byteLength);
    }
    expect(sizes.slice(2)).toEqual(sizes.slice(2).map(() => sizes[1]));
  });

  it('refuses an unknown connector', async () => {
    const m = await bridge.manifold();
    expect(() => preview.previewMesh(m, { ...GOLDEN, connectorId: 'skadis.nope' }, mount)).toThrow(/Unknown connector/);
  });
});
