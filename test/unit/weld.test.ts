import { describe, expect, it } from 'vitest';
import { OPEN } from '../../src/geom/adjacency';
import { NO_PACE } from '../../src/geom/pace';
import { extentOf, weldQ } from '../../src/geom/tolerances';
import type { TriMesh } from '../../src/geom/types';
import { mix32, seam, weld } from '../../src/geom/weld';
import { asSoup, gridCube, scaled, slab } from '../fixtures/gen';

/** The weld with the repair's own min and q. */
async function weldAsRepair(mesh: TriMesh, hash?: (lo: number, hi: number) => number) {
  const { min, diag, maxAbs } = await extentOf(mesh, NO_PACE);
  return weld(mesh, min, weldQ(diag, maxAbs), NO_PACE, hash);
}

/** The xyz of each triangle corner in order. */
const corners = ({ positions, indices }: TriMesh): number[] => [...indices].flatMap((v) => [...positions.subarray(3 * v, 3 * v + 3)]);

describe('geom/weld (DESIGN §6.2 step 1)', () => {
  it('welds a cube soup of 36 vertices to 8, keeping every corner where it was', async () => {
    const cube = asSoup(gridCube(1, 10));
    const welded = await weldAsRepair(cube);
    expect(welded.positions.length / 3).toBe(8);
    expect(welded.merged).toBe(28);
    expect(corners(welded)).toEqual(corners(cube));
    // First occurrence wins: vertex 0 is the soup's first corner.
    expect([...welded.indices.subarray(0, 3)]).toEqual([0, 1, 2]);
  });

  it('takes a slot collision for a probe, never for a merge', async () => {
    const cube = asSoup(gridCube(1, 10));
    expect(await weldAsRepair(cube, () => 0)).toEqual(await weldAsRepair(cube));
    expect(mix32(1, 2)).not.toBe(mix32(2, 1));
  });

  it('merges within a cell and not across cells', async () => {
    const positions = Float32Array.of(10, 0, 0, 10.4, 0, 0, 20, 0, 0, 23, 0, 0);
    const welded = await weld({ positions, indices: Uint32Array.of(0, 2, 3, 1, 3, 2) }, [0, 0, 0], 1, NO_PACE);
    expect([...welded.positions]).toEqual([10, 0, 0, 20, 0, 0, 23, 0, 0]);
    expect([...welded.indices]).toEqual([0, 1, 2, 0, 2, 1]);
    expect(welded.merged).toBe(1);
  });

  it.each([0.001, 10])('welds the slab soup scaled by %s to 8 vertices', async (s) => {
    const welded = await weldAsRepair(asSoup(scaled(await slab(), s)));
    expect(welded.positions.length / 3).toBe(8);
  });

  it('drops a vertex no triangle uses', async () => {
    const welded = await weld({ positions: Float32Array.of(9, 9, 9, 0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(1, 2, 3) }, [0, 0, 0], 1e-3, NO_PACE);
    expect([...welded.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(welded.merged).toBe(0);
  });
});

describe('geom/weld seam', () => {
  // x = 0.49 and 0.51 round to cells 0 and 1 with q = 1, yet lie within q of each other.
  const positions = Float32Array.of(0.49, 0, 0, 10, 0, 0, 10, 10, 0, 0.51, 0, 0, -10, 0, 0, -10, -10, 0);
  const run = async (neighbors: number, bodies: { triStart: number; triCount: number }[]) => {
    const indices = Uint32Array.of(0, 1, 2, 3, 4, 5);
    const merges = await seam(positions, indices, new Int32Array(6).fill(neighbors), bodies, [0, 0, 0], 1, NO_PACE);
    return { merges, indices: [...indices] };
  };

  it('merges two open-edge vertices of one body across a cell boundary, the smaller index winning', async () => {
    expect(await run(OPEN, [{ triStart: 0, triCount: 2 }])).toEqual({ merges: 1, indices: [0, 1, 2, 0, 4, 5] });
  });

  it('never merges across bodies', async () => {
    expect((await run(OPEN, [{ triStart: 0, triCount: 1 }, { triStart: 1, triCount: 1 }])).merges).toBe(0);
  });

  it('leaves vertices on closed edges alone', async () => {
    expect((await run(1, [{ triStart: 0, triCount: 2 }])).merges).toBe(0);
  });
});
