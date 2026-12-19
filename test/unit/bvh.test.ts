import { describe, expect, it } from 'vitest';
import { BVH_LEAF, buildBvh, containing, intersect, rayAnyHit, rayFirstHit, traverse, type Bvh, type RayHit } from '../../src/geom/bvh';
import { NO_PACE } from '../../src/geom/pace';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import { gridCube, join, meshOf, mulberry32 } from '../fixtures/gen';

/** n triangles of up to 12 mm at random places in a 100 mm box: overlapping, crossing, open. */
function randomSoup(n: number, rnd: () => number): TriMesh {
  const positions = new Float32Array(9 * n);
  for (let t = 0; t < n; t++) {
    const c = [rnd() * 100 - 50, rnd() * 100 - 50, rnd() * 100 - 50];
    for (let k = 0; k < 9; k++) positions[9 * t + k] = (c[k % 3] ?? 0) + (rnd() - 0.5) * 12;
  }
  return { positions, indices: Uint32Array.from({ length: 3 * n }, (_, i) => i) };
}

/** Every hit of the ray with t in [tMin, tMax], over the triangles `tris` (all when omitted). */
function brute({ positions, indices }: TriMesh, o: Vec3, d: Vec3, tMin: number, tMax: number, tris?: Iterable<number>): RayHit[] {
  const hits: RayHit[] = [];
  for (const t of tris ?? Array.from({ length: indices.length / 3 }, (_, i) => i)) {
    const hit = intersect(positions, indices, t, o, d);
    if (hit && hit.t >= tMin && hit.t <= tMax) hits.push(hit);
  }
  return hits;
}

const nearest = (hits: RayHit[]): RayHit | null =>
  hits.reduce<RayHit | null>((b, h) => (!b || h.t < b.t || (h.t === b.t && h.tri < b.tri) ? h : b), null);
const visited = (bvh: Bvh, mesh: TriMesh, o: Vec3, d: Vec3, tMax: number): number[] => {
  const seen: number[] = [];
  traverse(bvh, mesh, o, d, 0, tMax, (hit) => {
    seen.push(hit.tri);
    return tMax;
  });
  return seen.sort((a, b) => a - b);
};

/**
 * Ray i: from a random point in a 160 mm box toward a random point in the 100 mm one. Every 10th runs along an axis
 * from a point whose two other coordinates are a random vertex's, so it lies in the planes of node boxes' faces;
 * every 13th aims through a random vertex. Every 7th stops at t 0.5.
 */
function ray(rnd: () => number, i: number, P: Float32Array): { o: Vec3; d: Vec3; tMax: number } {
  const o: Vec3 = [rnd() * 160 - 80, rnd() * 160 - 80, rnd() * 160 - 80];
  const target = [rnd() * 100 - 50, rnd() * 100 - 50, rnd() * 100 - 50];
  const v = 3 * Math.floor(rnd() * (P.length / 3));
  let d: Vec3 = [(target[0] ?? 0) - o[0], (target[1] ?? 0) - o[1], (target[2] ?? 0) - o[2]];
  if (i % 10 === 0) {
    const axis = i % 3;
    d = [0, 0, 0];
    d[axis] = i % 20 === 0 ? 1 : -1;
    for (let k = 0; k < 3; k++) if (k !== axis) o[k] = P[v + k] ?? 0;
  } else if (i % 13 === 0) {
    d = [(P[v] ?? 0) - o[0], (P[v + 1] ?? 0) - o[1], (P[v + 2] ?? 0) - o[2]];
  }
  return { o, d, tMax: i % 7 === 0 ? 0.5 : Infinity };
}

describe('geom/bvh (DESIGN §6.4, §11.2)', () => {
  it.each([
    ['a random soup of 3 000 triangles', async () => randomSoup(3000, mulberry32(5))],
    ['a sphere of 2 048 triangles', () => meshOf(({ Manifold }, keep) => keep(Manifold.sphere(40, 64)))],
    ['two grid cubes, one inside the other, on the axes', async () => join(gridCube(8), gridCube(3, 20))],
  ])('answers 1 000 seeded rays as brute force does: %s', async (_, make) => {
    const mesh = await make();
    const bvh = await buildBvh(mesh, NO_PACE);
    const rnd = mulberry32(1);
    let withHit = 0;
    for (let i = 0; i < 1000; i++) {
      const { o, d, tMax } = ray(rnd, i, mesh.positions);
      const all = brute(mesh, o, d, 0, tMax);
      const expected = nearest(all);
      const first = rayFirstHit(bvh, mesh, o, d, 0, tMax);
      expect([first?.tri, first?.t], `ray ${i}`).toEqual([expected?.tri, expected?.t]);
      expect(rayAnyHit(bvh, mesh, o, d, 0, tMax), `ray ${i}`).toBe(all.length > 0);
      expect(visited(bvh, mesh, o, d, tMax), `ray ${i}`).toEqual(all.map((h) => h.tri).sort((a, b) => a - b));
      if (all.length > 0) withHit++;
    }
    expect(withHit).toBeGreaterThan(100);
  });

  it('holds every triangle once, in leaves of at most BVH_LEAF, inside their nodes’ bounds', async () => {
    const mesh = randomSoup(3000, mulberry32(9));
    const bvh = await buildBvh(mesh, NO_PACE);
    expect([...bvh.order].sort((a, b) => a - b)).toEqual(Array.from({ length: 3000 }, (_, i) => i));
    const { nodes, links } = bvh;
    const box = (n: number): number[] => Array.from(nodes.subarray(8 * n, 8 * n + 6));
    const inside = (inner: number[], outer: number[]): boolean => [0, 1, 2].every((k) => (outer[k] ?? 0) <= (inner[k] ?? 0) && (inner[k + 3] ?? 0) <= (outer[k + 3] ?? 0));
    let [leaves, entries] = [0, 0];
    const walk = (n: number): void => {
      const link = links[8 * n + 7] ?? 0;
      if (link & 0x80000000) {
        const [first, count] = [links[8 * n + 6] ?? 0, link & 0x7fffffff];
        expect(count).toBeGreaterThan(0);
        expect(count).toBeLessThanOrEqual(BVH_LEAF);
        leaves++;
        entries += count;
        for (let i = first; i < first + count; i++) {
          for (let j = 0; j < 3; j++) {
            const v = mesh.indices[3 * (bvh.order[i] ?? 0) + j] ?? 0;
            const p = Array.from(mesh.positions.subarray(3 * v, 3 * v + 3));
            expect(inside([...p, ...p], box(n)), `node ${n}`).toBe(true);
          }
        }
        return;
      }
      for (const child of [n + 1, links[8 * n + 6] ?? 0]) {
        expect(inside(box(child), box(n)), `node ${n}`).toBe(true);
        walk(child);
      }
    };
    walk(0);
    expect(entries).toBe(3000);
    expect(leaves).toBeGreaterThanOrEqual(3000 / BVH_LEAF);
    expect(bvh.nodeCount).toBe(2 * leaves - 1);
  });

  it('indexes only the triangles it is given', async () => {
    const mesh = randomSoup(2000, mulberry32(11));
    const tris = Uint32Array.from({ length: 1000 }, (_, i) => 2 * i + 1);
    const bvh = await buildBvh(mesh, NO_PACE, tris);
    expect([...bvh.order].sort((a, b) => a - b)).toEqual([...tris]);
    const rnd = mulberry32(2);
    for (let i = 0; i < 300; i++) {
      const { o, d, tMax } = ray(rnd, i, mesh.positions);
      expect(visited(bvh, mesh, o, d, tMax), `ray ${i}`).toEqual(brute(mesh, o, d, 0, tMax, tris).map((h) => h.tri).sort((a, b) => a - b));
    }
  });

  it('answers no hit on an empty set, and the lower triangle of two at the same t, whatever the visit order', async () => {
    const mesh = join(gridCube(1, 10), gridCube(1, 10));
    expect(rayFirstHit(await buildBvh(mesh, NO_PACE, new Uint32Array()), mesh, [0, 0, -20], [0, 0, 1])).toBeNull();
    // The copy (12…23) first: equal codes keep this order, so its triangles are visited first.
    const copyFirst = await buildBvh(mesh, NO_PACE, Uint32Array.from([...Array.from({ length: 12 }, (_, i) => 12 + i), ...Array.from({ length: 12 }, (_, i) => i)]));
    const at = (t: number): number => copyFirst.order.indexOf(t);
    expect(Array.from({ length: 12 }, (_, i) => at(12 + i) < at(i))).toEqual(Array(12).fill(true));
    const hit = rayFirstHit(copyFirst, mesh, [0.5, 0.25, -20], [0, 0, 1]);
    const copy = intersect(mesh.positions, mesh.indices, (hit?.tri ?? 0) + 12, [0.5, 0.25, -20], [0, 0, 1]);
    expect(hit?.tri).toBeLessThan(12);
    expect(copy?.t).toBe(hit?.t);
  });

  it('finds every box that contains a query box', async () => {
    // One degenerate triangle per box, (min, max, max), whose bounds are the box.
    const rnd = mulberry32(13);
    const boxes = Array.from({ length: 2000 }, () => {
      const c = [0, 1, 2].map(() => rnd() * 100 - 50);
      const h = [0, 1, 2].map(() => rnd() * (rnd() < 0.1 ? 40 : 4));
      return [...c.map((x, k) => Math.fround(x - (h[k] ?? 0))), ...c.map((x, k) => Math.fround(x + (h[k] ?? 0)))];
    });
    const mesh = { positions: Float32Array.from(boxes.flat()), indices: Uint32Array.from(boxes.flatMap((_, b) => [2 * b, 2 * b + 1, 2 * b + 1])) };
    const bvh = await buildBvh(mesh, NO_PACE);
    let found = 0;
    for (const query of boxes) {
      const lo = query.slice(0, 3) as Vec3;
      const hi = query.slice(3) as Vec3;
      const seen = new Set<number>();
      containing(bvh, lo, hi, (b) => seen.add(b));
      const around = boxes.flatMap((box, b) => ([0, 1, 2].every((k) => (box[k] ?? 0) <= (lo[k] ?? 0) && (hi[k] ?? 0) <= (box[k + 3] ?? 0)) ? [b] : []));
      for (const b of around) expect(seen.has(b), `box ${b}`).toBe(true);
      found += around.length - 1;
    }
    expect(found).toBeGreaterThan(100);
  });

  it('awaits pace while it builds', async () => {
    let paces = 0;
    await buildBvh(randomSoup(10_000, mulberry32(3)), async () => {
      paces++;
    });
    expect(paces).toBeGreaterThanOrEqual(8);
  });
});
