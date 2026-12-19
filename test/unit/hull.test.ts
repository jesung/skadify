import { describe, expect, it, vi } from 'vitest';
import { convexHull2, distanceToRect, hullOf, minAreaRect, prefiltered, sortedBy } from '../../src/geom/hull';
import { manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { triData } from '../../src/geom/triData';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import { BACK_PREFERENCE, RECT_AREA_TIE } from '../../src/geom/tolerances';
import { bigMesh, binOnPlate, gridCube, meshOf, mulberry32, slab } from '../fixtures/gen';
import { moved, rigid, rot } from './rigid';

const all = (m: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: m.indices.length / 3 }, (_, i) => i);
const hull = async (m: Pick<TriMesh, 'positions' | 'indices'>, exactMax?: number) =>
  hullOf(m, all(m), await triData(m, NO_PACE), NO_PACE, undefined, exactMax);

/** The smallest area over every hull edge's direction, each extent found by a scan of every point. */
async function bruteRect(xy: number[]): Promise<number> {
  const h = await convexHull2(xy, NO_PACE);
  const m = h.length / 2;
  let best = Infinity;
  for (let i = 0; i < m; i++) {
    const [ex, ey] = [(h[(2 * i + 2) % (2 * m)] ?? 0) - (h[2 * i] ?? 0), (h[(2 * i + 3) % (2 * m)] ?? 0) - (h[2 * i + 1] ?? 0)];
    const len = Math.hypot(ex, ey);
    const [ax, ay] = [ex / len, ey / len];
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < xy.length; k += 2) {
      const [x, y] = [xy[k] ?? 0, xy[k + 1] ?? 0];
      [a0, a1] = [Math.min(a0, x * ax + y * ay), Math.max(a1, x * ax + y * ay)];
      [b0, b1] = [Math.min(b0, y * ax - x * ay), Math.max(b1, y * ax - x * ay)];
    }
    best = Math.min(best, (a1 - a0) * (b1 - b0));
  }
  return best;
}

describe('geom/hull (§6.6 hull support planes)', () => {
  it("gives slab's six faces with exact d, the larger first, ties in the preference order", async () => {
    const { planes } = await hull(await slab());
    expect(planes.map(({ plane: { n, d }, area }) => [...n.map((x) => x + 0), d, area])).toEqual([
      [0, -1, 0, 10, 6000],
      [0, 1, 0, 10, 6000],
      [0, 0, -1, 30, 2000],
      [0, 0, 1, 30, 2000],
      [-1, 0, 0, 50, 1200],
      [1, 0, 0, 50, 1200],
    ]);
  });

  it('keeps the caps and the 10 sides nearest −Y of a 48-sided prism: equal areas are a tie that the preference order breaks', async () => {
    const { planes } = await hull(await meshOf(({ Manifold }, keep) => keep(Manifold.cylinder(120, 30, 30, 48, true))));
    expect(planes.slice(0, 2).map(({ plane: { n } }) => n[2])).toEqual([-1, 1]);
    const third = planes[2]?.plane.n ?? [0, 0, 0];
    [-0.0654, -0.9979, 0].forEach((x, k) => expect(third[k]).toBeCloseTo(x, 3));
    expect(planes).toHaveLength(12);
    expect(planes.slice(2).every(({ plane: { n } }) => n[1] < -0.8)).toBe(true);
  });

  it("keeps a sphere's planes, in order, in any pose: congruent triangles seed clusters in the preference order", async () => {
    // A seed takes the triangles its neighbours' 2° cones share. Congruent triangles' areas differ only by rounding, so
    // seeded by area and index alone, each pose clustered other facets (moved 10 of 10).
    const s = await meshOf(({ Manifold }, keep) => keep(Manifold.sphere(50, 160)));
    const base = (await hull(s)).planes;
    expect(base).toHaveLength(12);
    const r = mulberry32(1);
    for (let k = 0; k < 10; k++) {
      const { R, t } = rigid(r);
      const positions = new Float32Array(s.positions.length);
      for (let i = 0; i < positions.length; i += 3) positions.set(moved(R, t, [s.positions[i] ?? 0, s.positions[i + 1] ?? 0, s.positions[i + 2] ?? 0]), i);
      const m = { positions, indices: s.indices };
      const { planes } = await hullOf(m, all(m), await triData(m, NO_PACE), NO_PACE, BACK_PREFERENCE.map((a) => rot(R, a)));
      expect(planes.length, `motion ${k}`).toBe(12);
      planes.forEach(({ plane: { n } }, i) => {
        const want = rot(R, base[i]?.plane.n ?? [0, 0, 0]);
        want.forEach((x, c) => expect(Math.abs((n[c] ?? NaN) - x), `motion ${k} plane ${i}`).toBeLessThan(1e-5));
      });
    }
  });

  it('finds no plane for a flat sheet, which spans no volume', async () => {
    const sheet = { positions: Float32Array.of(0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 10), indices: Uint32Array.of(0, 1, 2, 0, 2, 3) };
    expect((await hull(sheet)).planes).toEqual([]);
  });

  it("thinned above exactMax, d is still the model's support: every vertex on or behind each plane", async () => {
    // 22,502 vertices, none on a triangle of 2⁻¹⁴ of the area: every 23rd by id is hulled.
    const m = await meshOf(({ Manifold }, keep) => keep(Manifold.sphere(20, 300)));
    const thin = await hull(m, 1000);
    expect(thin.points.length / 3).toBeLessThan(m.positions.length / 3);
    for (const { plane: { n, d } } of thin.planes) {
      let most = -Infinity;
      for (let v = 0; v < m.positions.length; v += 3) most = Math.max(most, n[0] * (m.positions[v] ?? 0) + n[1] * (m.positions[v + 1] ?? 0) + n[2] * (m.positions[v + 2] ?? 0));
      expect(most).toBe(d);
    }
  });

  it("thinned, keeps a coarse face's corners whatever their place in the id order", async () => {
    // A 0.02 mm² sliver inside slab's (−50, −10, −30) corner, numbered first: 11 vertices against exactMax 8. Slab's
    // triangles are whole (each at least 2⁻¹⁴ of the area), so its 8 corners are kept; by id alone, every 2nd would be.
    const s = await slab();
    const sliver = [-49.9, -9.7, -29.9, -49.7, -9.7, -29.9, -49.9, -9.7, -29.7];
    const m = { positions: Float32Array.from([...sliver, ...s.positions]), indices: Uint32Array.from([0, 1, 2, ...Array.from(s.indices, (i) => i + 3)]) };
    expect((await hull(m, 8)).planes).toEqual((await hull(s)).planes);
    // A refined plate, 60,002 vertices thinned to every 3rd: bigMesh's back stays the first plane, exact.
    expect((await hull(await bigMesh(120_000))).planes[0]?.plane).toEqual({ n: [0, -1, 0], d: 4 });
  });

  it('thinned, keeps the same vertices in any pose: the hull turns with the part', async () => {
    // Against exactMax 1000, two thinnings by id. An ellipsoid of 2,502 vertices, 2,424 of them whole: every 3rd whole
    // one and all 78 others, 886 points. Sphere(20, 300), 22,502 vertices, none whole (a smooth part): every 23rd, 979.
    // A thinning that depends on the axes or the positions keeps other vertices once the part turns.
    for (const [mesh, count] of [
      [await meshOf(({ Manifold }, keep) => keep(Manifold.sphere(1, 100).scale([100, 15, 60]))), 886],
      [await meshOf(({ Manifold }, keep) => keep(Manifold.sphere(20, 300))), 979],
    ] as const) {
      const base = (await hull(mesh, 1000)).points;
      expect(base.length / 3).toBe(count);
      const r = mulberry32(3);
      for (let k = 0; k < 10; k++) {
        const { R, t } = rigid(r);
        const positions = new Float32Array(mesh.positions.length);
        for (let i = 0; i < positions.length; i += 3) positions.set(moved(R, t, [mesh.positions[i] ?? 0, mesh.positions[i + 1] ?? 0, mesh.positions[i + 2] ?? 0]), i);
        const got = (await hull({ positions, indices: mesh.indices }, 1000)).points;
        expect(got.length, `${count}: motion ${k}`).toBe(base.length);
        // Each hull vertex, moved back, is one of the unmoved hull's.
        const Rt = [0, 1, 2].map((c) => [R[0][c], R[1][c], R[2][c]] as Vec3) as typeof R;
        let worst = 0;
        for (let i = 0; i < got.length; i += 3) {
          const p = rot(Rt, [(got[i] ?? 0) - t[0], (got[i + 1] ?? 0) - t[1], (got[i + 2] ?? 0) - t[2]]);
          let near = Infinity;
          for (let j = 0; j < base.length; j += 3) near = Math.min(near, Math.hypot(p[0] - (base[j] ?? 0), p[1] - (base[j + 1] ?? 0), p[2] - (base[j + 2] ?? 0)));
          worst = Math.max(worst, near);
        }
        expect(worst, `${count}: motion ${k}`).toBeLessThan(1e-3);
      }
    }
  });

  it('thinned, passes at most 2 · exactMax points to Manifold.hull, however many triangles are large', async () => {
    // 10³ separate cubes of side 1.9 on a 2 mm pitch: 8,000 vertices, and every triangle whole (12,000 equal ones, each
    // over 2⁻¹⁴ of the area), so the whole vertices are thinned too. A cell² test kept all 8,000 (the first prototype).
    const positions: number[] = [];
    const indices: number[] = [];
    const cube = gridCube(1, 1.9);
    for (let i = 0; i < 10 ** 3; i++) {
      const base = positions.length / 3;
      const [x, y, z] = [2 * (i % 10), 2 * (Math.floor(i / 10) % 10), 2 * Math.floor(i / 100)];
      for (let v = 0; v < cube.positions.length; v += 3) positions.push((cube.positions[v] ?? 0) + x, (cube.positions[v + 1] ?? 0) + y, (cube.positions[v + 2] ?? 0) + z);
      for (const q of cube.indices) indices.push(base + q);
    }
    const { Manifold } = await manifold();
    const hullOfPoints = Manifold.hull.bind(Manifold);
    let points = 0;
    const calls = vi.spyOn(Manifold, 'hull').mockImplementation((pts) => {
      const list = [...pts];
      points = list.length;
      return hullOfPoints(list);
    });
    try {
      const { planes } = await hull({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }, 1000);
      expect(points).toBeGreaterThan(0);
      expect(points).toBeLessThanOrEqual(2000);
      expect(planes[0]?.plane.d).toBeCloseTo(0.95, 5); // still a support plane of every vertex
    } finally {
      calls.mockRestore();
    }
  });

  it('finds the minimum-area rectangle of 100 seeded point sets, to RECT_AREA_TIE, as a scan of every edge direction does', async () => {
    const r = mulberry32(1);
    for (let k = 0; k < 100; k++) {
      const xy = Array.from({ length: 2 * (3 + Math.floor(r() * 200)) }, () => (r() - 0.5) * 100);
      const rect = await minAreaRect(xy, NO_PACE);
      const [area, brute] = [4 * rect.ha * rect.hb, await bruteRect(xy)];
      expect(area / brute, `set ${k}`).toBeGreaterThan(1 - 1e-12);
      expect(area / brute, `set ${k}`).toBeLessThanOrEqual(1 + RECT_AREA_TIE);
      for (let i = 0; i < xy.length; i += 2) expect(distanceToRect(rect, [xy[i] ?? 0, xy[i + 1] ?? 0])).toBeLessThan(1e-9);
    }
  });

  it("drops the points strictly inside the extremes' octagon, even where two extremes are one corner, and no other", async () => {
    // A 101 × 101 grid: the extremes along x and x + y are the same corner, so four of the octagon's edges have no length.
    const grid = Array.from({ length: 101 * 101 }, (_, i) => [i % 101, Math.floor(i / 101)]).flat();
    expect((await prefiltered(grid, NO_PACE)).length / 2).toBe(400); // the boundary only
    // Turned by 0.5 rad and moved: the boundary at most, and the same 100 × 100 rectangle around it.
    const [c, s] = [Math.cos(0.5), Math.sin(0.5)];
    const turned = Array.from({ length: 101 * 101 }, (_, i) => [i % 101, Math.floor(i / 101)]).flatMap(([x = 0, y = 0]) => [
      7 + c * x - s * y,
      -3 + s * x + c * y,
    ]);
    expect((await prefiltered(turned, NO_PACE)).length / 2).toBeLessThanOrEqual(400);
    const rect = await minAreaRect(turned, NO_PACE);
    expect(rect.ha).toBeCloseTo(50, 9);
    expect(rect.hb).toBeCloseTo(50, 9);
    expect(Math.abs(rect.a[0] * c + rect.a[1] * s) + Math.abs(rect.a[1] * c - rect.a[0] * s)).toBeCloseTo(1, 9);
    // 70 copies of one point span no area: nothing is inside, so nothing is dropped.
    const same = Array.from({ length: 140 }, (_, i) => (i % 2 === 0 ? 3 : 4));
    expect((await prefiltered(same, NO_PACE)).length).toBe(140);
  });

  it('sorts as Array.prototype.sort does, ties by index, pacing every 4096 moves (§4.4)', async () => {
    const r = mulberry32(2);
    for (let k = 0; k < 50; k++) {
      const key = Array.from({ length: Math.floor(r() * 300) }, () => Math.floor(r() * 20)); // many ties
      const before = (a: number, b: number): boolean => (key[a] ?? 0) > (key[b] ?? 0) || ((key[a] ?? 0) === (key[b] ?? 0) && a < b);
      const expected = key.map((_, i) => i).sort((a, b) => (key[b] ?? 0) - (key[a] ?? 0) || a - b);
      expect(Array.from(await sortedBy(key.length, before, NO_PACE)), `set ${k}`).toEqual(expected);
    }
    // 20,000 indices: 15 passes of 20,000 moves, so a pace every 4096 of the 300,000.
    let paces = 0;
    await sortedBy(20_000, (a, b) => a < b, async () => void paces++);
    expect(paces).toBe(73);
  });

  it('paces the monotone chains and the calipers every 4096 moves (§4.4): a round rim keeps every point', async () => {
    // 10,000 points on a circle, all past the prefilter and all on the hull: the prefilter 6, the sort 34, the chains'
    // 20,000 pushes 4, the calipers' 10,000 edges and about 30,000 pointer moves 9.
    const xy: number[] = [];
    for (let i = 0; i < 10_000; i++) xy.push(1000 * Math.cos((2 * Math.PI * i) / 10_000), 1000 * Math.sin((2 * Math.PI * i) / 10_000));
    let paces = 0;
    expect((await convexHull2(xy, async () => void paces++)).length).toBe(20_000);
    expect(paces).toBe(44);
    paces = 0;
    await minAreaRect(xy, async () => void paces++);
    expect(paces).toBe(53);
  });

  it('breaks a tie of equal areas by the smaller perimeter: two squares touching at a corner give their box', async () => {
    const xy = [0, 0, 10, 0, 10, 10, 0, 10, 10, 10, 20, 10, 20, 20, 10, 20];
    const rect = await minAreaRect(xy, NO_PACE);
    expect([rect.ha, rect.hb]).toEqual([10, 10]);
  });

  it('measures the distance to a rectangle, 0 inside', () => {
    const rect = { c: [0, 0] as [number, number], a: [1, 0] as [number, number], ha: 2, hb: 1 };
    expect(distanceToRect(rect, [1, 0.5])).toBe(0);
    expect(distanceToRect(rect, [5, 5])).toBe(5);
  });

  it('runs the hull in one Manifold.hull call and deletes its handle', async () => {
    const { Manifold } = await manifold();
    const calls = vi.spyOn(Manifold, 'hull');
    try {
      await hull(await binOnPlate([0, 0, 30] as Vec3));
      expect(calls).toHaveBeenCalledTimes(1);
      // An embind handle answers isDeleted().
      expect((calls.mock.results[0]?.value as { isDeleted(): boolean }).isDeleted()).toBe(true);
    } finally {
      calls.mockRestore();
    }
  });
});
