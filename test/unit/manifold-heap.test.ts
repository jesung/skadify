import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Body, TriMesh } from '../../src/geom/types';
import type { OpContext } from '../../src/rpc/server';
import { binaryStl, edgeSharingCubes, gridCube, join, open, slab } from '../fixtures/gen';

// Every WebAssembly instance's exported memory, in the order the instances are made. Patched before the bridge's
// manifold-3d initialises, so that its heap can be read: the toplevel exports no heap size.
const memories: WebAssembly.Memory[] = [];
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = (async (...args: Parameters<typeof instantiate>) => {
  const result: unknown = await instantiate(...args);
  const instance = result instanceof WebAssembly.Instance ? result : (result as WebAssembly.WebAssemblyInstantiatedSource).instance;
  memories.push(...Object.values(instance.exports).filter((x) => x instanceof WebAssembly.Memory));
  return result;
}) as typeof instantiate;

let bridge: typeof import('../../src/geom/manifoldBridge');
let heap: WebAssembly.Memory;

beforeAll(async () => {
  bridge = await import('../../src/geom/manifoldBridge');
  const before = memories.length;
  await bridge.manifold();
  expect(memories).toHaveLength(before + 1);
  heap = memories[before] as WebAssembly.Memory;
});

afterAll(() => {
  WebAssembly.instantiate = instantiate;
});

const whole = (mesh: TriMesh): Pick<Body, 'triStart' | 'triCount'> => ({ triStart: 0, triCount: mesh.indices.length / 3 });

/** The heap's size after each of 12 runs: a handle left undeleted would grow it by about 2 MB a run. */
async function heapSizes(run: () => Promise<unknown>): Promise<number[]> {
  const sizes: number[] = [];
  for (let i = 0; i < 12; i++) {
    await run();
    sizes.push(heap.buffer.byteLength);
  }
  return sizes;
}

const context = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });

describe('geom/manifoldBridge: no handle outlives its call (DESIGN §6.2)', () => {
  it('keeps the WASM heap and the live handles flat over repeated solid checks', async () => {
    const mesh = gridCube(29);
    const sizes = await heapSizes(async () => expect(await bridge.isSolid(mesh, whole(mesh))).toBe(true));
    expect(sizes[11]).toBe(sizes[1]);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('keeps them flat over repeated session loads', async () => {
    const { createSession } = await import('../../src/workers/session');
    const session = createSession();
    const file = binaryStl(gridCube(29));
    const sizes = await heapSizes(async () => {
      const model = await session.load({ file: file.slice().buffer, name: 'grid.stl' }, context());
      expect(model.bodies[0]?.solid).toBe(true);
    });
    expect(sizes[11]).toBe(sizes[1]);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('answers false for an open or inconsistently wound body, and true for cubes sharing an edge', async () => {
    const openMesh = await open();
    expect(await bridge.isSolid(openMesh, whole(openMesh))).toBe(false);
    const { positions, indices } = await slab();
    const flipped = Uint32Array.from(indices);
    flipped.set([indices[0] ?? 0, indices[2] ?? 0, indices[1] ?? 0], 0);
    expect(await bridge.isSolid({ positions, indices: flipped }, whole({ positions, indices }))).toBe(false);
    const cubes = edgeSharingCubes();
    expect(await bridge.isSolid(cubes, whole(cubes))).toBe(true);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('checks one body of several on its own vertices', async () => {
    const mesh = join(await open(), gridCube(2));
    expect(await bridge.isSolid(mesh, { triStart: 10, triCount: 48 })).toBe(true);
    expect(await bridge.isSolid(mesh, { triStart: 0, triCount: 10 })).toBe(false);
  });
});
