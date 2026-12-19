import { describe, expect, it } from 'vitest';
import { adjacency, NON_MANIFOLD, OPEN } from '../../src/geom/adjacency';
import { NO_PACE } from '../../src/geom/pace';
import type { TriMesh } from '../../src/geom/types';
import { edgeSharingCubes, open, slab } from '../fixtures/gen';

const adjacencyOf = ({ positions, indices }: TriMesh, bodyOfTri: Uint16Array | null = null) =>
  adjacency(indices, positions.length / 3, bodyOfTri, NO_PACE);

describe('geom/adjacency (DESIGN §6.2 step 3)', () => {
  it('pairs every edge of a closed mesh both ways', async () => {
    const adj = await adjacencyOf(await slab());
    expect(adj).toMatchObject({ openEdges: 0, nonManifoldEdges: 0 });
    adj.neighbors.forEach((u, h) => {
      expect(u).toBeGreaterThanOrEqual(0);
      expect([...adj.neighbors.subarray(3 * u, 3 * u + 3)]).toContain(Math.floor(h / 3));
    });
    expect(adj.uses.every((n) => n === 2)).toBe(true);
  });

  it('marks the half-edges of a missing face open, with one use each', async () => {
    const adj = await adjacencyOf(await open());
    expect(adj.openEdges).toBe(4);
    const openHalfEdges = [...adj.neighbors.keys()].filter((h) => adj.neighbors[h] === OPEN);
    expect(openHalfEdges).toHaveLength(4);
    expect([...adj.uses.keys()].filter((h) => adj.uses[h] === 1)).toEqual(openHalfEdges);
  });

  it('marks an edge of four half-edges non-manifold, not open', async () => {
    const adj = await adjacencyOf(edgeSharingCubes());
    expect(adj).toMatchObject({ openEdges: 0, nonManifoldEdges: 1 });
    const shared = [...adj.neighbors.keys()].filter((h) => adj.neighbors[h] === NON_MANIFOLD);
    expect(shared).toHaveLength(4);
    expect(shared.map((h) => adj.uses[h])).toEqual([4, 4, 4, 4]);
  });

  it('never pairs triangles of different bodies', async () => {
    const pair = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0), indices: Uint32Array.of(0, 1, 2, 2, 1, 3) };
    expect((await adjacencyOf(pair)).neighbors[1]).toBe(1);
    const apart = await adjacencyOf(pair, Uint16Array.of(0, 1));
    expect(apart.neighbors[1]).toBe(OPEN);
    expect(apart.neighbors[3]).toBe(OPEN);
  });

  it('pairs an inconsistently wound pair', async () => {
    const pair = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0), indices: Uint32Array.of(0, 1, 2, 0, 1, 3) };
    const adj = await adjacencyOf(pair);
    expect([adj.neighbors[0], adj.neighbors[3]]).toEqual([1, 0]);
    expect(adj.openEdges).toBe(4);
  });
});
