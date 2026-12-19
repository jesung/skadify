import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as bvh from '../../src/geom/bvh';
import { NO_PACE } from '../../src/geom/pace';
import { PARITY_DIRECTIONS, repairMesh } from '../../src/geom/repair';
import type { Body, TriMesh, Vec3 } from '../../src/geom/types';
import { gridCube, join, reversed, translated } from '../fixtures/gen';

// Spies on the BVH calls repair makes; each passes through to the real function.
vi.mock('../../src/geom/bvh', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/geom/bvh')>();
  return { ...real, buildBvh: vi.fn(real.buildBvh), containing: vi.fn(real.containing), traverse: vi.fn(real.traverse) };
});
const buildBvh = vi.mocked(bvh.buildBvh);
const containing = vi.mocked(bvh.containing);
const traverse = vi.mocked(bvh.traverse);

const oneBody = (mesh: TriMesh): Body[] => [{ name: 'B', triStart: 0, triCount: mesh.indices.length / 3, solid: false, included: true }];
/** 1,000 cubes of 4 mm on a 6 mm pitch, filling (0, 0, 0)–(58, 58, 58). */
function cubes(): TriMesh {
  const cube = translated(gridCube(1, 4), [2, 2, 2]);
  const positions = new Float32Array(1000 * cube.positions.length);
  const indices = new Uint32Array(1000 * 36);
  for (let i = 0; i < 1000; i++) {
    const at = translated(cube, [6 * (i % 10), 6 * (Math.floor(i / 10) % 10), 6 * Math.floor(i / 100)]);
    positions.set(at.positions, i * cube.positions.length);
    indices.set(at.indices.map((v) => v + (i * cube.positions.length) / 3), 36 * i);
  }
  return { positions, indices };
}

describe('geom/repair: nested shells (DESIGN §6.2 step 4)', () => {
  beforeEach(() => {
    buildBvh.mockClear();
    containing.mockClear();
    traverse.mockClear();
  });

  it('casts no ray when no shell’s box lies inside another’s', async () => {
    const mesh = cubes();
    const r = await repairMesh(mesh, oneBody(mesh), NO_PACE);
    expect(r.report.flipped).toBe(0);
    expect(traverse.mock.calls.length).toBe(0);
    expect(buildBvh.mock.calls.length).toBe(1); // over the shells' boxes
  });

  // A ray can cross most of the mesh (a fan's triangles all hold its centre), so each one is paced.
  it('casts from each shell inside the box, over the box’s triangles only, pacing before every ray', async () => {
    const mesh = join(translated(gridCube(1, 80), [29, 29, 29]), cubes());
    const pace = vi.fn(async () => {});
    const r = await repairMesh(mesh, oneBody(mesh), pace);
    expect(r.report.flipped).toBe(12_000); // every cube is a void
    expect(buildBvh.mock.calls.length).toBe(2);
    expect(buildBvh.mock.calls[1]?.[2]).toEqual(Uint32Array.from({ length: 12 }, (_, i) => i));
    expect(traverse.mock.calls.length).toBeGreaterThanOrEqual(7_000); // seven origins each
    const order = [...traverse.mock.invocationCallOrder.map((n) => [n, 1]), ...pace.mock.invocationCallOrder.map((n) => [n, 0])].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    let [run, longest] = [0, 0];
    for (const [, ray] of order) longest = Math.max(longest, (run = ray ? run + 1 : 0));
    expect(longest).toBe(1);
  });

  // 200 concentric cubes: each box lies inside every outer one, so the search for enclosing boxes meets 19,900.
  it('paces the search for enclosing boxes by the boxes it meets', async () => {
    const mesh = Array.from({ length: 200 }, (_, i) => gridCube(1, 10 + i)).reduce(join);
    const pace = vi.fn(async () => {});
    await repairMesh(mesh, oneBody(mesh), pace);
    const calls = containing.mock.invocationCallOrder;
    const [first, last] = [calls[0] ?? 0, calls.at(-1) ?? 0];
    expect(pace.mock.invocationCallOrder.filter((n) => n > first && n < last).length).toBeGreaterThanOrEqual(4);
  });

  it('casts the next direction when a ray meets a vertex', async () => {
    // An octahedron of radius 60 about the centroid o of gridCube(1, 10)'s first triangle, vertex 0 on o's first ray.
    const inner = gridCube(1, 10);
    const [P, I] = [inner.positions, inner.indices];
    const o = [0, 1, 2].map((k) => [0, 1, 2].reduce((s, j) => s + (P[3 * (I[j] ?? 0) + k] ?? 0), 0) / 3) as Vec3;
    const e1 = PARITY_DIRECTIONS[0] as Vec3;
    const c = Math.hypot(e1[1], e1[0]);
    const e2: Vec3 = [e1[1] / c, -e1[0] / c, 0];
    const e3: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const axes = [e1, e2, e3, e1.map((x) => -x), e2.map((x) => -x), e3.map((x) => -x)];
    const octahedron = {
      positions: Float32Array.from(axes.flatMap((e) => o.map((x, k) => x + 60 * (e[k] ?? 0)))),
      indices: Uint32Array.from([0, 1, 2, 1, 3, 2, 3, 4, 2, 4, 0, 2, 1, 0, 5, 3, 1, 5, 4, 3, 5, 0, 4, 5]),
    };
    for (const [cube, flipped] of [[reversed(inner), 0], [inner, 12]] as const) {
      traverse.mockClear();
      const mesh = join(octahedron, cube);
      const r = await repairMesh(mesh, oneBody(mesh), NO_PACE);
      expect(r.report.flipped).toBe(flipped);
      const from = traverse.mock.calls.filter(([, , origin]) => origin.every((x, k) => x === o[k])).map(([, , , d]) => d);
      expect(from.slice(0, 2)).toEqual([PARITY_DIRECTIONS[0], PARITY_DIRECTIONS[1]]);
    }
  });
});
