// The bridge's build conversions (DESIGN §6.2, §6.11): a body's own mesh, the arena's accounting, not-solid and the
// boolean status mapping.
import { describe, expect, it } from 'vitest';
import { Arena, bodyMesh, checkStatus, liveHandles, manifold, toManifold } from '../../src/geom/manifoldBridge';
import { open, twoBodies, TWO_BODIES } from '../fixtures/gen';

describe('geom/manifoldBridge: conversions for the build', () => {
  it('bodyMesh keeps a body’s own vertices, numbered by first use, and toManifold reads it as a solid', async () => {
    const mesh = await twoBodies();
    const own = bodyMesh(mesh, TWO_BODIES[1] as (typeof TWO_BODIES)[number]);
    expect(own.positions.length).toBe(3 * 8);
    expect(own.indices.length).toBe(36);
    expect(Math.max(...own.indices)).toBe(7);
    expect(bodyMesh(mesh, { triStart: 0, triCount: 24 })).toEqual(mesh);
    const arena = new Arena();
    try {
      expect(toManifold(arena, await manifold(), own).volume()).toBeCloseTo(8000, 6);
      expect(liveHandles()).toBe(1);
    } finally {
      arena.dispose();
    }
    expect(liveHandles()).toBe(0);
  });

  it('the arena frees one handle at once, the rest on dispose, each once', async () => {
    const { Manifold } = await manifold();
    const arena = new Arena();
    const a = arena.add(Manifold.cube([1, 1, 1]));
    arena.add(Manifold.cube([2, 2, 2]));
    expect(liveHandles()).toBe(2);
    arena.free(a);
    arena.free(a);
    expect(liveHandles()).toBe(1);
    arena.dispose();
    arena.dispose();
    expect(liveHandles()).toBe(0);
  });

  it('an open mesh is not-solid; a status other than NoError is boolean-failed with the status', async () => {
    const arena = new Arena();
    await expect(Promise.resolve().then(async () => toManifold(arena, await manifold(), await open()))).rejects.toMatchObject({ code: 'not-solid' });
    arena.dispose();
    expect(liveHandles()).toBe(0);
    expect(() => checkStatus({ status: () => 'NonFiniteVertex' }, 'add')).toThrow(
      expect.objectContaining({ code: 'boolean-failed', detail: { status: 'NonFiniteVertex', what: 'add' } }),
    );
    expect(() => checkStatus({ status: () => 'NoError' }, 'add')).not.toThrow();
  });
});
