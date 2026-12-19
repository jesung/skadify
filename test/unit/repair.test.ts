import { describe, expect, it } from 'vitest';
import { adjacency } from '../../src/geom/adjacency';
import { isSolid } from '../../src/geom/manifoldBridge';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE, PACE_EVERY } from '../../src/geom/pace';
import { repairMesh, type Repaired } from '../../src/geom/repair';
import { degArea, degHeight, extentOf } from '../../src/geom/tolerances';
import type { Body, RepairReport, TriMesh, Vec3 } from '../../src/geom/types';
import { weld } from '../../src/geom/weld';
import {
  asSoup,
  binOnPlate,
  bufferProblems,
  gridCube,
  hollowCube,
  join,
  meshOf,
  mulberry32,
  open,
  reversed,
  scaled,
  slab,
  soup,
  sphere,
  translated,
  TWO_BODIES,
  twoBodies,
} from '../fixtures/gen';

const bodiesOf = (parts: readonly Pick<Body, 'name' | 'triStart' | 'triCount'>[]): Body[] =>
  parts.map((p) => ({ ...p, solid: false, included: true }));
const oneBody = (mesh: TriMesh): Body[] => bodiesOf([{ name: 'Body 1', triStart: 0, triCount: mesh.indices.length / 3 }]);
const triangleCount = (r: Repaired): number => r.mesh.indices.length / 3;
const vertexCount = (r: Repaired): number => r.mesh.positions.length / 3;
const ZERO_REPORT = { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0 };

/** Triangle t's (b − a) × (c − a) and longest edge, in Float64. */
function shape({ positions: P, indices: I }: TriMesh, t: number): { normal: number[]; longest: number } {
  const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => P[3 * (I[3 * t + k] ?? 0) + j] ?? 0));
  const [a = [], b = [], c = []] = p;
  const u = b.map((x, j) => x - (a[j] ?? 0));
  const v = c.map((x, j) => x - (a[j] ?? 0));
  const normal = [0, 1, 2].map((j) => (u[(j + 1) % 3] ?? 0) * (v[(j + 2) % 3] ?? 0) - (u[(j + 2) % 3] ?? 0) * (v[(j + 1) % 3] ?? 0));
  const length = (x: number[], y: number[]): number => Math.hypot(...x.map((xi, j) => xi - (y[j] ?? 0)));
  return { normal, longest: Math.max(length(a, b), length(b, c), length(c, a)) };
}

/** repairMesh, with the checks every case makes: the output invariant, owned buffers, bodyOfTri in range. */
async function repaired(mesh: TriMesh, bodies: Body[] = oneBody(mesh)): Promise<Repaired> {
  const { diag, maxAbs } = await extentOf(mesh, NO_PACE);
  const result = await repairMesh(mesh, bodies, NO_PACE);
  for (let t = 0; t < triangleCount(result); t++) {
    const { normal, longest } = shape(result.mesh, t);
    const area = Math.hypot(...normal) / 2;
    const sound = area >= degArea(diag) && (2 * area) / longest >= degHeight(maxAbs) && normal.every((x) => Number.isFinite(x / (2 * area)));
    // Otherwise only a needle that step 3 kept, every edge of it paired; it may have area 0.
    const paired = [0, 1, 2].every((k) => (result.neighbors[3 * t + k] ?? -1) >= 0);
    expect(sound || paired, `triangle ${t}`).toBe(true);
  }
  expect(bufferProblems(result.mesh)).toEqual([]);
  expect([...(result.mesh.bodyOfTri ?? [])].every((b) => b < result.bodies.length)).toBe(true);
  return result;
}

const solid = async (r: Repaired): Promise<boolean[]> => Promise.all(r.bodies.map((b) => isSolid(r.mesh, b)));
const volumeOf = async (r: Repaired, i = 0) => bodyProps(r.mesh, { ...(r.bodies[i] as Body), solid: true }, NO_PACE);

/** The mesh without the triangles `drop` selects. */
function without(mesh: TriMesh, drop: (t: number) => boolean): TriMesh {
  const kept = [...mesh.indices].filter((_, i) => !drop(Math.floor(i / 3)));
  return { positions: mesh.positions, indices: Uint32Array.from(kept) };
}

/** The first triangle in index order with the largest area. */
function largestTriangle(mesh: TriMesh): number {
  const areas = Array.from({ length: mesh.indices.length / 3 }, (_, t) => Math.hypot(...shape(mesh, t).normal));
  return areas.indexOf(Math.max(...areas));
}

/** The triangles whose three vertices all satisfy `test`. */
const trianglesWhere = (mesh: TriMesh, test: (p: number[]) => boolean) => (t: number): boolean =>
  [0, 1, 2].every((k) => test([...mesh.positions.subarray(3 * (mesh.indices[3 * t + k] ?? 0), 3 * (mesh.indices[3 * t + k] ?? 0) + 3)]));

/** x (float32, not 0) moved by `steps` float32 steps, away from zero when positive. */
function step(x: number, steps: number): number {
  const bits = new Uint32Array(Float32Array.of(x).buffer);
  bits[0] = (bits[0] ?? 0) + steps;
  return new Float32Array(bits.buffer)[0] ?? x;
}

/** The mesh with each coordinate moved by 0, +ulps or −ulps float32 steps (each 1/3, mulberry32 seed 1). */
function nudged({ positions, indices }: TriMesh, ulps: number): TriMesh {
  const rnd = mulberry32(1);
  return {
    positions: positions.map((x) => {
      const r = rnd();
      return step(x, r < 1 / 3 ? 0 : r < 2 / 3 ? ulps : -ulps);
    }),
    indices,
  };
}

/** `gridCube(1, 10)` with triangle 0 (a, b, c) split at the midpoint M of ab into (a, M, c) and (M, b, c): a
 *  T-junction across ab. With `needle`, the zero-area (a, b, M) closes it; `offset` moves M's z one float32 step
 *  away from zero. */
function tJunction({ needle = false, offset = false } = {}): TriMesh {
  const { positions, indices } = gridCube(1, 10);
  const [a = 0, b = 0, c = 0] = indices;
  const mid = [0, 1, 2].map((k) => ((positions[3 * a + k] ?? 0) + (positions[3 * b + k] ?? 0)) / 2);
  if (offset) mid[2] = step(mid[2] ?? 0, 1);
  const m = positions.length / 3;
  return {
    positions: Float32Array.from([...positions, ...mid]),
    indices: Uint32Array.from([a, m, c, m, b, c, ...indices.subarray(3), ...(needle ? [a, b, m] : [])]),
  };
}

/** The mesh with triangle t's edge ab, from its corner e, cut at the fractions `at` into a fan to its third corner: a
 *  crack [a, M1, …, Mk, b], closed by the zero-area triangles `closing`, each three indices into the crack. */
function cracked({ positions, indices }: TriMesh, t: number, e: number, at: readonly number[], closing: readonly number[][]): TriMesh {
  const [a = 0, b = 0, c = 0] = [0, 1, 2].map((k) => indices[3 * t + ((e + k) % 3)]);
  const crack = [a, ...at.map((_, i) => positions.length / 3 + i), b];
  const fan = crack.slice(1).flatMap((w, i) => [crack[i] ?? 0, w, c]);
  const out = Uint32Array.from([...indices, ...fan.slice(3), ...closing.flatMap((z) => z.map((i) => crack[i] ?? 0))]);
  out.set(fan.slice(0, 3), 3 * t);
  const points = at.flatMap((f) => [0, 1, 2].map((j) => (positions[3 * a + j] ?? 0) + f * ((positions[3 * b + j] ?? 0) - (positions[3 * a + j] ?? 0))));
  return { positions: Float32Array.from([...positions, ...points]), indices: out };
}

/** A random triangulation of the crack from lo to hi, wound against its fan. */
function closingOf(lo: number, hi: number, rnd: () => number): number[][] {
  if (hi - lo < 2) return [];
  const m = lo + 1 + Math.floor(rnd() * (hi - lo - 1));
  return [...closingOf(lo, m, rnd), [m, lo, hi], ...closingOf(m, hi, rnd)];
}

/** The mesh rotated by the given angles about x, then y, then z (float32-rounded after each). */
function rotated({ positions, indices }: TriMesh, angles: readonly number[]): TriMesh {
  const p = Float32Array.from(positions);
  angles.forEach((angle, axis) => {
    const [cos, sin, i, j] = [Math.cos(angle), Math.sin(angle), (axis + 1) % 3, (axis + 2) % 3];
    for (let v = 0; v < p.length; v += 3) {
      const [x, y] = [p[v + i] ?? 0, p[v + j] ?? 0];
      [p[v + i], p[v + j]] = [cos * x - sin * y, sin * x + cos * y];
    }
  });
  return { positions: p, indices };
}

const cylinder = (segments: number): Promise<TriMesh> => meshOf(({ Manifold }, keep) => keep(Manifold.cylinder(1000, 1, 1, segments)));
/** The mesh without its triangles at the top height. */
const withoutTop = (mesh: TriMesh, top: number): TriMesh => without(mesh, trianglesWhere(mesh, (p) => p[2] === top));
/** A closed double cone of 2n triangles in shuffled order (mulberry32 seed 3): each apex is in n of them and
 *  comes first in each. */
function bicone(n: number): TriMesh {
  const rim = Array.from({ length: n }, (_, i) => [50 * Math.cos((2 * Math.PI * i) / n), 50 * Math.sin((2 * Math.PI * i) / n), 0]);
  const triangles = rim.flatMap((_, i) => [[n, i, (i + 1) % n], [n + 1, (i + 1) % n, i]]);
  const rnd = mulberry32(3);
  for (let i = triangles.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [triangles[i], triangles[j]] = [triangles[j] ?? [], triangles[i] ?? []];
  }
  return { positions: Float32Array.from([...rim.flat(), 0, 0, 50, 0, 0, -50]), indices: Uint32Array.from(triangles.flat()) };
}
const sphereOf = (r: number, segments: number): Promise<TriMesh> => meshOf(({ Manifold }, keep) => keep(Manifold.sphere(r, segments)));
const box = (x: number, y: number, z: number): Promise<TriMesh> => meshOf(({ Manifold }, keep) => keep(Manifold.cube([x, y, z], true)));
const pin = (height: number, r: number, segments: number): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => keep(Manifold.cylinder(height, r, r, segments)));
/** The 100 × 100 × 10 plate, centred, with a pin of height 20 standing at its centre: one solid. */
const pinOnPlate = (r: number, segments: number): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 100, 10], true)).add(keep(Manifold.cylinder(20, r, r, segments)))));
const sentinel = (): TriMesh => ({ positions: Float32Array.of(0, 0, 0, 123.456, 0, 0, 0, 10, 0), indices: Uint32Array.of(0, 1, 2) });

describe('geom/repair (DESIGN §6.2)', () => {
  it('repairs soup to the exact report', async () => {
    const r = await repaired(await soup());
    expect([triangleCount(r), vertexCount(r)]).toEqual([48, 26]);
    expect(r.report).toEqual({ welded: 127, degenerate: 10, duplicate: 0, flipped: 2, openEdges: 0, nonManifoldEdges: 0, holesFilled: 2 });
    expect(await solid(r)).toEqual([true]);
  });

  it('repairs soup rotated by (17°, 29°, 41°) the same: its needles fail the height test', async () => {
    const r = await repaired(await soup([17, 29, 41]));
    expect(triangleCount(r)).toBe(48);
    expect(r.report).toEqual({ welded: 127, degenerate: 10, duplicate: 0, flipped: 2, openEdges: 0, nonManifoldEdges: 0, holesFilled: 2 });
    expect(await solid(r)).toEqual([true]);
  });

  it.each([
    ['soup', async () => ({ mesh: await soup(), bodies: undefined })],
    ['open', async () => ({ mesh: await open(), bodies: undefined })],
    ['twoBodies', async () => ({ mesh: await twoBodies(), bodies: bodiesOf(TWO_BODIES) })],
    ['the ±1 ulp noisy sphere soup', async () => ({ mesh: nudged(asSoup(await sphere()), 1), bodies: undefined })],
  ])('is idempotent on the fixtures: %s', async (name, make) => {
    const { mesh, bodies } = await make();
    const first = await repaired(mesh, bodies);
    const second = await repaired(first.mesh, first.bodies);
    expect(second.mesh).toEqual(first.mesh);
    expect(second.bodies).toEqual(first.bodies);
    expect(second.neighbors).toEqual(first.neighbors);
    expect(second.report).toEqual({ ...ZERO_REPORT, openEdges: name === 'open' ? 4 : 0 });
  });

  it('turns a wholly reversed slab outward', async () => {
    const r = await repaired(reversed(await slab()));
    expect(r.report.flipped).toBe(12);
    expect((await volumeOf(r)).volume).toBeCloseTo(120_000, 6);
  });

  it('leaves open its missing face: 2 000 of 16 400 mm² is over 1 %', async () => {
    expect((await repaired(await open())).report).toMatchObject({ openEdges: 4, holesFilled: 0 });
  });

  it('fills a small missing rim triangle of binOnPlate', async () => {
    const r = await repaired(without(await binOnPlate(), (t) => t === 20));
    expect(r.report).toMatchObject({ holesFilled: 1, openEdges: 0 });
  });

  it.each([
    ['slab', slab],
    ['gridCube(2)', async () => gridCube(2)],
    ['binOnPlate', binOnPlate],
  ])('fills %s missing its largest triangle (a 3-edge loop under 50 %)', async (_, make) => {
    const mesh = await make();
    const largest = largestTriangle(mesh);
    const r = await repaired(without(mesh, (t) => t === largest));
    expect(r.report).toMatchObject({ holesFilled: 1, openEdges: 0 });
    expect(await solid(r)).toEqual([true]);
  });

  it('leaves the sentinel triangle open: its loop is all of its component', async () => {
    expect((await repaired(sentinel())).report).toMatchObject({ holesFilled: 0, openEdges: 3 });
  });

  it.each([1, 1 / 25.4, 1 / 1000])('leaves a hole bent 90° across a cube edge open at scale %s', async (s) => {
    const mesh = gridCube(29);
    // The first two triangles (in index order of their edge) that meet across the x = y = 50 edge.
    const onEdge = (v: number): boolean => mesh.positions[3 * v] === 50 && mesh.positions[3 * v + 1] === 50;
    const byEdge = new Map<string, number[]>();
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const edge = [...mesh.indices.subarray(3 * t, 3 * t + 3)].filter(onEdge).sort((x, y) => x - y);
      if (edge.length === 2) byEdge.set(edge.join(), [...(byEdge.get(edge.join()) ?? []), t]);
    }
    const pair = [...byEdge.values()].find((ts) => ts.length === 2) ?? [];
    const r = await repaired(scaled(without(mesh, (t) => pair.includes(t)), s));
    expect(r.report).toMatchObject({ holesFilled: 0, openEdges: 4 });
  });

  it.each([
    [64, 1, 1],
    [65, 1, 0],
    [64, 1 / 25.4, 1],
  ])('fills a %s-segment cylinder cap at scale %s: holesFilled %s', async (segments, s, holes) => {
    const mesh = scaled(await cylinder(segments), s);
    const r = await repaired(withoutTop(mesh, Math.fround(1000 * s)));
    expect(r.report.holesFilled).toBe(holes);
  });

  // Removing a long fillet strip and a corner triangle leaves a 4-edge loop 0.014 mm off its plane whose fan bends
  // up to 50°, its areas 1.44 % over the loop's Newell area. Every fan triangle faces n: a bend, not a fold. An excess
  // bound of 1 % left it open (openEdges 4).
  it("fills a hole across a rounded box's fillet", async () => {
    const corners = [-10, 10].flatMap((x) => [-10, 10].flatMap((y) => [-10, 10].map((z) => [x, y, z] as const)));
    const mesh = await meshOf(({ Manifold }, keep) => keep(Manifold.hull(corners.map((c) => keep(keep(Manifold.sphere(1.5, 32)).translate([...c]))))));
    const r = await repaired(without(mesh, (t) => t === 487 || t === 453));
    expect(r.report).toMatchObject({ holesFilled: 1, openEdges: 0 });
    expect(await solid(r)).toEqual([true]);
    expect(Math.abs(((await volumeOf(r)).volume ?? 0) - 12_035.2)).toBeLessThan(0.1);
  });

  it('leaves a non-convex hole open: a centroid fan would fold over the surface', async () => {
    const mesh = gridCube(10);
    const u = new Set(['3,3', '4,3', '5,3', '3,4', '5,4']);
    const inU = (t: number): boolean => {
      const corners = [0, 1, 2].map((k) => mesh.indices[3 * t + k] ?? 0);
      if (!corners.every((v) => mesh.positions[3 * v + 2] === 50)) return false;
      const centre = [0, 1].map((j) => corners.reduce((sum, v) => sum + (mesh.positions[3 * v + j] ?? 0), 0) / 3);
      return u.has(centre.map((x) => Math.floor((x + 50) / 10)).join());
    };
    const r = await repaired(without(mesh, inU));
    expect(r.report).toMatchObject({ holesFilled: 0, openEdges: 12 });
  });

  it('splits the triangle across a T-junction needle', async () => {
    const r = await repaired(tJunction({ needle: true }));
    expect(r.report).toMatchObject({ degenerate: 1, openEdges: 0 });
    expect([triangleCount(r), vertexCount(r)]).toEqual([14, 9]);
    expect(await solid(r)).toEqual([true]);
    expect((await volumeOf(r)).volume).toBeCloseTo(1000, 9);
  });

  it.each([false, true])('leaves a T-junction crack open (M one step off: %s)', async (offset) => {
    expect((await repaired(tJunction({ offset }))).report).toMatchObject({ holesFilled: 0, openEdges: 3 });
  });

  // (M3, a, b) splits the triangle across ab. (M1, a, M2) and (M2, a, M3) each lie across the other, so neither
  // splits; kept one at a time, each waited on the other and both were dropped (openEdges 4).
  it('keeps the zero-area fan that closes a crack with three T-vertices', async () => {
    const r = await repaired(cracked(gridCube(1, 10), 0, 0, [0.25, 0.5, 0.75], [[1, 0, 2], [2, 0, 3], [3, 0, 4]]));
    expect(r.report).toMatchObject({ degenerate: 1, openEdges: 0 });
    expect(await solid(r)).toEqual([true]);
    expect((await volumeOf(r)).volume).toBeCloseTo(1000, 9);
  });

  // 60 cubes of 2 to 4 segments a side, each with 1 to 3 cracks of 1 to 4 T-vertices closed by a random zero-area
  // triangulation, then rotated or not, scaled by 1, 1/10 or 1/100 and moved up to (300, 249, 0) (mulberry32 seed 2026).
  it('keeps the zero-area triangles closing random cracks, as manifold-3d does', async () => {
    const rnd = mulberry32(2026);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    for (let i = 0; i < 60; i++) {
      let mesh = gridCube(pick([2, 3, 4]), 100);
      const cube = mesh.indices.length / 3;
      const used = new Set<string>(); // the triangles and edges cracked
      for (let n = pick([1, 2, 3]); n > 0; n--) {
        const [t, e, k] = [Math.floor(rnd() * cube), pick([0, 1, 2]), pick([1, 2, 3, 4])];
        const edge = [mesh.indices[3 * t + e] ?? 0, mesh.indices[3 * t + ((e + 1) % 3)] ?? 0].sort((x, y) => x - y).join();
        if (used.has(`${t}`) || used.has(edge)) continue;
        used.add(`${t}`).add(edge);
        const exact = rnd() < 0.5;
        const at = Array.from({ length: k }, (_, j) => (exact ? (j + 1) / 8 : (j + 1 + (rnd() - 0.5) / 10) / (k + 1)));
        mesh = cracked(mesh, t, e, at, closingOf(0, k + 1, rnd));
      }
      if (rnd() < 0.5) mesh = rotated(mesh, [rnd() * 6, rnd() * 6, rnd() * 6]);
      mesh = translated(scaled(mesh, pick([1, 0.1, 0.01])), pick<Vec3>([[0, 0, 0], [64, 53, 0], [128, 128, 5], [300, 249, 0]]));
      expect(await isSolid(mesh, { triStart: 0, triCount: mesh.indices.length / 3 }), `input ${i}`).toBe(true);
      const r = await repaired(mesh);
      expect(await solid(r), `cube ${i}`).toEqual([true]);
    }
  });

  // In the plane y = 0 this loop crosses itself and its two lobes cancel, so its Newell vector n is what the ±e in y
  // leave, 4e-12 long at e = 1e-12. Every fan triangle faces n, though two face +y and two −y: the fan stands
  // edge-on to n, folded onto itself, and manifold-3d calls it a solid of volume 0. Only the fan's excess over n
  // refuses it; a Newell-area bound (degArea, 5e-12) refused it only for e under about 2.5e-12.
  it.each([1e-12, 1e-10, 1e-8, 1e-6])('leaves open a loop that crosses itself, its lobes cancelling (e = %s)', async (e) => {
    const h = 0.002; // each vertex is h/2 from the plane z = h/2, within holePlane (2.2e-3)
    const loop = [[-1, 0, 0], [-0.5, e, h], [1, 0, 0], [0.5, -e, h]];
    // Bounded by a cone from (0, 1, h/2): triangles (apex, loop[i + 1], loop[i]).
    const mesh = { positions: Float32Array.from([...loop.flat(), 0, 1, h / 2]), indices: Uint32Array.of(4, 1, 0, 4, 2, 1, 4, 3, 2, 4, 0, 3) };
    expect((await repaired(mesh)).report).toMatchObject({ holesFilled: 0, openEdges: 4 });
  });

  // hMin = degHeight(50) = 2.38e-5; q = 2e-4 keeps the three vertices apart.
  it.each([
    [degHeight(50) / 2, 1, 0],
    [2 * degHeight(50), 0, 1],
  ])('drops a triangle of height %s below hMin, area alone notwithstanding', async (h, degenerate, kept) => {
    const r = await repaired({ positions: Float32Array.of(-50, 0, 0, 50, 0, 0, 0, h, 0), indices: Uint32Array.of(0, 1, 2) });
    expect(r.report.degenerate).toBe(degenerate);
    expect(triangleCount(r)).toBe(kept);
    if (kept) expect(r.report.openEdges).toBe(3);
  });

  // Each cap sliver is only the arc's sagitta high (2π²r/N², 1.5e-4 here). At the origin hMin is 2.4e-5 and none is
  // touched; a bound relative to the diagonal (2.9e-4) split 90. At (400, 400, 0) hMin is 2.1e-4, so all 180 fail
  // it: 90 split their neighbour, and the 90 whose neighbour another split already took stay. Dropping those left
  // 270 open edges.
  it.each([
    [0, 0],
    [400, 90],
  ])('keeps the thin cap triangles of a 2 mm pin at 360 segments on a 100 mm plate moved by %s in x and y: degenerate %s', async (d, degenerate) => {
    const mesh = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 100, 10], true)).add(keep(Manifold.cylinder(20, 1, 1, 360)))));
    const r = await repaired(translated(mesh, [d, d, 0]));
    expect(r.report).toEqual({ ...ZERO_REPORT, degenerate });
    expect(triangleCount(r)).toBe(1452);
    expect(await solid(r)).toEqual([true]);
  });

  // At 1000 segments the slivers chain, each one's neighbour the next, and float32 rounding flattens some to area 0
  // (degArea 2.1e-8). Dropping those left 249 open edges at r = 0.5. At r = 0.25 two of them often share an edge:
  // kept one at a time, each waited on the other (openEdges 337).
  it.each([
    [1, 100_011.78],
    [0.5, 100_002.95],
  ])('keeps the zero-area cap slivers of a %s mm pin at 1000 segments on a plate at (128, 128, 5)', async (d, volume) => {
    const mesh = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 100, 10], true)).add(keep(Manifold.cylinder(20, d / 2, d / 2, 1000)))));
    const r = await repaired(translated(mesh, [128, 128, 5]));
    expect(r.report.openEdges).toBe(0);
    expect(await solid(r)).toEqual([true]);
    expect((await volumeOf(r)).volume).toBeCloseTo(volume, 1);
  });

  // A face written once per side carries four half-edges on each edge, though only two faces meet there: its needles
  // were dropped and the cap opened (openEdges 528). Written twice with one winding, both copies of a needle chose
  // the same U, and the second stayed across the split (openEdges 90). Far from the origin a weld cell of 8 float32
  // ulps (1.96e-3 at 2000) merged the rim vertices of a 0.25 mm cap of 1000 segments, 1.57e-3 apart (openEdges 555,
  // 15, 95).
  const capAt128 = async (): Promise<TriMesh> => translated(await pinOnPlate(0.5, 360), [128, 128, 5]);
  it.each<[string, () => Promise<TriMesh>, Partial<RepairReport>, number, number]>([
    ['written double-sided at (128, 128, 5)', async () => {
      const mesh = await capAt128();
      return join(mesh, reversed(mesh));
    }, { welded: 728, degenerate: 180, duplicate: 1362 }, 1452, 100_011.7803866],
    ['written twice with one winding', async () => {
      const mesh = await capAt128();
      return join(mesh, mesh);
    }, { welded: 728, degenerate: 180, duplicate: 1362 }, 1452, 100_011.7803866],
    ['written double-sided and once more', async () => {
      const mesh = await capAt128();
      return join(join(mesh, reversed(mesh)), mesh);
    }, { welded: 1456, degenerate: 270, duplicate: 2724 }, 1452, 100_011.7803866],
    ['at (2000, 1660, 0), 1000 segments', async () => translated(await pinOnPlate(0.25, 1000), [2000, 1660, 0]), {}, 4012, 100_002.9452559],
    ['at (2000, 1660, 0), 720 segments', async () => translated(await pinOnPlate(0.25, 720), [2000, 1660, 0]), { degenerate: 23 }, 2892, 100_002.9453266],
    ['at (10000, 10000, 0)', async () => translated(await pinOnPlate(0.5, 360), [10_000, 10_000, 0]), { degenerate: 6 }, 1452, 100_011.7776299],
  ])('keeps a fine cap: %s', async (_, make, report, triangles, volume) => {
    const r = await repaired(await make());
    expect(r.report).toEqual({ ...ZERO_REPORT, ...report });
    expect(triangleCount(r)).toBe(triangles);
    expect(await solid(r)).toEqual([true]);
    expect((await volumeOf(r)).volume).toBeCloseTo(volume, 6);
  });

  it("keeps a small model's thin cap triangles and fills its open cap", async () => {
    const r = await repaired(withoutTop(scaled(await cylinder(64), 1 / 1000), Math.fround(1)));
    expect(r.report).toMatchObject({ degenerate: 0, holesFilled: 1, openEdges: 0 });
  });

  it.each([
    ['a copy', [0, 1, 2]],
    ['a reversed copy', [0, 2, 1]],
  ])('drops %s of a triangle', async (_, order) => {
    const { positions, indices } = await slab();
    const r = await repaired({ positions, indices: Uint32Array.from([...indices, ...order.map((k) => indices[k] ?? 0)]) });
    expect(r.report.duplicate).toBe(1);
    expect(await solid(r)).toEqual([true]);
  });

  // Keeping one copy of the wall leaves a fin (duplicate 2, nonManifoldEdges 4); dropping both copies of every
  // pair whose edges carry four half-edges leaves nothing of the double-sided cube (duplicate 24, no triangle).
  // A double-sided cube has no rim: a cube touching it along an edge deleted it when any edge with a kept triangle
  // in no pair made a wall (duplicate 24, volume 1000). One stacked on it shares a face written three times.
  const cube = gridCube(1, 10);
  const above = translated(cube, [0, 0, 10]);
  const stacked = join(cube, above);
  const twoSided = join(cube, reversed(cube));
  const firstFace = { positions: cube.positions, indices: cube.indices.subarray(0, 6) };
  it.each([
    ['drops both sides of an internal wall between two stacked cubes', stacked, 4, 0, 2000],
    ['keeps one side of a closed cube written once per side', twoSided, 12, 0, 1000],
    ['tells the wall from the double-sided cube in one body', join(stacked, translated(twoSided, [50, 0, 0])), 16, 0, 3000],
    ['keeps a double-sided cube that a cube touches along an edge', join(twoSided, translated(cube, [10, 10, 0])), 12, 1, 2000],
    ['drops the face a double-sided cube shares with a cube stacked on it', join(twoSided, above), 16, 0, 2000],
    ['drops the same face with the stacked cube first', join(above, twoSided), 16, 0, 2000],
    ['drops the face two stacked double-sided cubes share', join(stacked, reversed(stacked)), 28, 0, 2000],
    ['keeps a double-sided face written a third time', join(twoSided, firstFace), 14, 0, 1000],
  ])('%s', async (_, mesh, duplicate, nonManifoldEdges, volume) => {
    const r = await repaired(asSoup(mesh));
    expect(r.report).toMatchObject({ duplicate, openEdges: 0, nonManifoldEdges });
    expect(await solid(r)).toEqual([true]);
    expect((await volumeOf(r)).volume).toBeCloseTo(volume, 9);
  });

  // q ends each fin's open chain and has no open half-edge out of it. A walk that marked it left it marked for the
  // cube's body; in one body, a walk from a fin ran on round the hole and stopped at q. Either way the hole never
  // closed (holesFilled 0, openEdges 9).
  const holed = gridCube(2);
  const q = [...holed.positions.subarray(3 * (holed.indices[0] ?? 0), 3 * (holed.indices[0] ?? 0) + 3)];
  const tips = [[-30, -10, -40], [-10, -40, -30], [-40, -30, -10]].map((d) => q.map((x, k) => x + (d[k] ?? 0)));
  const fins = { positions: Float32Array.from([...q.map((x) => x - 30), ...q, ...tips.flat()]), indices: Uint32Array.of(0, 1, 2, 0, 1, 3, 0, 1, 4) };
  const cubeWithHole = without(holed, (t) => t === 0);
  it.each([
    ['in a later body', join(fins, cubeWithHole), bodiesOf([{ name: 'Fins', triStart: 0, triCount: 3 }, { name: 'Cube', triStart: 3, triCount: 47 }])],
    ['in one body, fins first', join(fins, cubeWithHole), undefined],
    ['in one body, cube first', join(cubeWithHole, fins), undefined],
  ])('fills a hole at a vertex where fins end, %s', async (_, mesh, bodies) => {
    expect((await repaired(mesh, bodies)).report).toMatchObject({ holesFilled: 1, openEdges: 6, nonManifoldEdges: 1 });
  });

  it('places each body’s fill triangles after its own', async () => {
    const r = await repaired(join(await soup(), await slab()), bodiesOf([{ name: 'Soup', triStart: 0, triCount: 52 }, { name: 'Slab', triStart: 52, triCount: 12 }]));
    expect(r.bodies.map(({ name, triStart, triCount }) => [name, triStart, triCount])).toEqual([['Soup', 0, 48], ['Slab', 48, 12]]);
    expect([...(r.mesh.bodyOfTri ?? [])]).toEqual([...Array<number>(48).fill(0), ...Array<number>(12).fill(1)]);
  });

  const marker = (): TriMesh => ({ positions: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0), indices: Uint32Array.of(0, 1, 2, 2, 1, 0) });

  it('removes a body left with no triangle and renumbers the rest', async () => {
    const mesh = join(join(await slab(), marker()), translated(gridCube(1, 20), [90, 0, 0]));
    const r = await repaired(mesh, bodiesOf([{ name: 'Slab', triStart: 0, triCount: 12 }, { name: 'Marker', triStart: 12, triCount: 2 }, { name: 'Box', triStart: 14, triCount: 12 }]));
    expect(r.report.degenerate).toBe(2);
    expect(r.bodies.map(({ name, triStart, triCount }) => [name, triStart, triCount])).toEqual([['Slab', 0, 12], ['Box', 12, 12]]);
    expect([...(r.mesh.bodyOfTri ?? [])]).toEqual([...Array<number>(12).fill(0), ...Array<number>(12).fill(1)]);
  });

  it('returns no bodyOfTri when one body remains', async () => {
    const r = await repaired(join(await slab(), marker()), bodiesOf([{ name: 'Slab', triStart: 0, triCount: 12 }, { name: 'Marker', triStart: 12, triCount: 2 }]));
    expect(r.bodies.map((b) => b.name)).toEqual(['Slab']);
    expect('bodyOfTri' in r.mesh).toBe(false);
  });

  it('returns no triangle when every triangle is degenerate', async () => {
    const r = await repaired({ positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 0, 1, 1, 2, 2, 2, 0, 2) });
    expect([triangleCount(r), r.report.degenerate, r.bodies.length]).toEqual([0, 3, 0]);
  });

  // A closed shell inside an odd number of its body's other closed shells faces inward. Shells that overlap, touch
  // or rest on one another stay outward and their overlap counts twice (R11).
  const voidCube = translated(gridCube(1, 10), [4, 0, 0]); // hollowCube's void, wound outward
  const touching = join(gridCube(1, 10), translated(gridCube(2, 10), [10, 0, 0]));
  const resting = join(join(gridCube(1, 40), reversed(gridCube(1, 30))), translated(gridCube(2, 10), [0, 0, -10]));
  const onWall = (x: number): TriMesh => join(gridCube(1, 20), translated(gridCube(1, 10), [x, 0, 0]));
  const plate = (): Promise<TriMesh> => box(100, 100, 10);
  // The pin's caps on the box's floor and ceiling.
  const pinInBox = async (): Promise<TriMesh> =>
    join(await box(40, 40, 20), await meshOf(({ Manifold }, keep) => keep(Manifold.cylinder(20, 3, 3, 32, true))));
  // Each row: the mesh, the report fields pinned, the volume to `digits` decimals, the COM where pinned (6 decimals)
  // and the triangle count where pinned.
  it.each<[string, () => TriMesh | Promise<TriMesh>, Partial<RepairReport>, number, number, Vec3?, number?]>([
    ['a hollow cube', hollowCube, ZERO_REPORT, 7000, 6, [-0.571429, 0, 0]],
    ['its void wound outward', () => join(gridCube(1, 20), voidCube), { flipped: 12 }, 7000, 6],
    ['both shells reversed', () => join(reversed(gridCube(1, 20)), voidCube), { flipped: 24 }, 7000, 6],
    ['three nested cubes, only the middle inward', () => join(join(gridCube(1, 30), gridCube(1, 20)), gridCube(1, 10)), { flipped: 12 }, 20_000, 6],
    ['two voids', () => join(join(gridCube(2, 40), translated(gridCube(1, 10), [-10, 0, 0])), translated(gridCube(1, 10), [10, 0, 0])), { flipped: 24 }, 62_000, 6],
    ["a void on the outer shell's grid", () => join(gridCube(4, 40), gridCube(2, 10)), { flipped: 48 }, 63_000, 6],
    ['two separate cubes', () => join(gridCube(1, 10), translated(gridCube(1, 10), [30, 0, 0])), { flipped: 0 }, 2000, 6, [15, 0, 0]],
    ['a cube beside a hollow cube', () => join(hollowCube(), translated(gridCube(1, 10), [40, 0, 0])), { flipped: 0 }, 8000, 6, [4.5, 0, 0]],
    ['nested spheres', async () => join(await sphereOf(50, 128), translated(await sphereOf(30, 96), [5, 0, 0])), { flipped: 4608 }, 410_044.629, 3, undefined, 12_800],
    ['two overlapping cubes', () => join(gridCube(1, 20), translated(gridCube(1, 20), [10, 5, 3])), { flipped: 0 }, 16_000, 6, [5, 2.5, 1.5]],
    ['two cubes overlapping along x', () => join(gridCube(1, 20), translated(gridCube(1, 20), [-2, 0, 0])), { flipped: 0 }, 16_000, 6, [-1, 0, 0]],
    ['a bump on a sphere', async () => join(await sphereOf(50, 64), translated(await sphereOf(10, 32), [35, 35, 0])), { flipped: 0 }, 524_737.292, 3, [0.273151, 0.273151, 0]],
    ['two overlapping spheres', async () => {
      const ball = await sphereOf(30, 64);
      return join(ball, translated(ball, [30, 0, 0]));
    }, { flipped: 0 }, 224_917.37, 3, [15, 0, 0]],
    ['a post through a plate', async () => join(await plate(), translated(await box(20, 20, 20), [0, 0, 5])), { flipped: 0 }, 108_000, 6, [0, 0, 0.37037]],
    ['a pin poking through a plate', async () => join(await plate(), translated(await pin(30, 5, 32), [0, 0, -2])), { flipped: 0 }, 102_341.084, 3, [0, 0, 0.297379]],
    ['a pin in a box', async () => join(await box(40, 40, 20), await pin(20, 3, 32)), { flipped: 0 }, 32_561.86, 3, [0, 0, 0.172552]],
    ['a hollow cube sharing an edge with a cube', () => join(hollowCube(), translated(gridCube(1, 20), [20, 20, 0])), { ...ZERO_REPORT, welded: 2, nonManifoldEdges: 1 }, 15_000, 6, [10.4, 10.666667, 0]],
    ['a void cut by another shell', () => join(join(join(gridCube(1, 100), translated(gridCube(1, 30), [-20, 0, 0])), translated(gridCube(1, 10), [-20, 0, 0])), gridCube(1, 20)), { flipped: 24 }, 966_000, 6, [0.538302, 0, 0]],
    ['two cubes face to face', () => touching, { flipped: 0 }, 2000, 6, [5, 0, 0]],
    ["a part resting on its cavity's floor", () => resting, { flipped: 0 }, 38_000, 6, [0, 0, -0.263158]],
    // A mirrored pair: an origin on the wall counts the same whichever side of the model the wall is on.
    ['a cube inside a cube, on its −x wall', () => onWall(-5), { flipped: 0 }, 9000, 6, [-0.555556, 0, 0]],
    ['a cube inside a cube, on its +x wall', () => onWall(5), { flipped: 0 }, 9000, 6, [0.555556, 0, 0]],
    ["a pin from a box's floor to its ceiling", pinInBox, { flipped: 0 }, 32_561.86, 3, [0, 0, 0]],
  ])('orients nested shells: %s', async (_, make, report, volume, digits, com, triangles) => {
    const r = await repaired(await make());
    expect(r.report).toMatchObject(report);
    expect(await solid(r)).toEqual([true]);
    const props = await volumeOf(r);
    expect(props.volume).toBeCloseTo(volume, digits);
    com?.forEach((x, k) => expect(props.com?.[k], `COM ${k}`).toBeCloseTo(x, 6));
    if (triangles !== undefined) expect(triangleCount(r)).toBe(triangles);
  });

  // Rotated, float32 rounding moves the touching faces apart or into each other, and rays from a shell's extreme
  // vertices run along its neighbour's faces: each stays outward.
  it('keeps touching and resting shells outward at any rotation', async () => {
    const rows: [TriMesh, number][] = [[touching, 2000], [resting, 38_000], [await pinInBox(), 32_561.86], [onWall(5), 9000]];
    for (const [mesh, volume] of rows) {
      const rnd = mulberry32(7);
      for (let i = 0; i < 200; i++) {
        const r = await repaired(rotated(mesh, [rnd() * 6.3, rnd() * 6.3, rnd() * 6.3]));
        expect(await solid(r), `rotation ${i}`).toEqual([true]);
        expect(Math.abs(((await volumeOf(r)).volume ?? 0) - volume), `rotation ${i}`).toBeLessThan(volume / 1000);
      }
    }
  });

  it('counts only its own body’s shells', async () => {
    const r = await repaired(join(gridCube(1, 20), gridCube(1, 10)), bodiesOf([{ name: 'Outer', triStart: 0, triCount: 12 }, { name: 'Inner', triStart: 12, triCount: 12 }]));
    expect(r.report.flipped).toBe(0);
    expect((await volumeOf(r, 0)).volume).toBeCloseTo(8000, 6);
    expect((await volumeOf(r, 1)).volume).toBeCloseTo(1000, 6);
  });

  // Each edge is found through its smaller vertex star, else every edge at an apex scans all n triangles there.
  it('repairs a 200 000-triangle double cone without scanning an apex star per edge', async () => {
    const mesh = bicone(100_000);
    const r = await repairMesh(mesh, oneBody(mesh), NO_PACE);
    expect(r.report).toEqual(ZERO_REPORT);
    expect([triangleCount(r), vertexCount(r)]).toEqual([200_000, 100_002]);
  });

  // k fins (A, B, X_i) on one spine AB, and m needles (A, B, M_j) along it. Each needle's spine has k + m faces, told
  // apart in one pass over a star; comparing each with the faces found before it took O(k²) a needle (7 s at k = 2000,
  // m = 50).
  it('counts the faces on a needle’s edge in one pass, however many share it', async () => {
    const [k, m] = [3000, 50];
    const P = [0, 0, 0, 10, 0, 0];
    const I: number[] = [];
    for (let i = 0; i < k + m; i++) {
      const a = (2 * Math.PI * i) / k;
      P.push(...(i < k ? [5, 5 * Math.cos(a), 5 * Math.sin(a)] : [1 + (8 * (i - k)) / m, 0, 0]));
      I.push(0, 1, i + 2);
    }
    const r = await repairMesh({ positions: Float32Array.from(P), indices: Uint32Array.from(I) }, oneBody({ positions: new Float32Array(), indices: Uint32Array.from(I) }), NO_PACE);
    expect(r.report).toMatchObject({ degenerate: m, openEdges: 2 * k, nonManifoldEdges: 1 });
  });

  // n copies of a needle t = (A, B, M), of the triangle U across AB that it splits, and of the two across its other
  // edges: each copy of t scans three stars of 3n entries, 9n² in all, and the loop paces once PACE_EVERY of them
  // have passed (unpaced, a few dozen paces in all). The copies of t go with the split, those of the others as
  // duplicates.
  it('paces the needle test by the star entries it scans', async () => {
    const n = 400;
    const one = [0, 1, 2, 1, 0, 3, 2, 1, 4, 0, 2, 4]; // t, U, (M, B, Y), (A, M, Y) over A, B, M, X, Y
    const mesh = { positions: Float32Array.of(0, 0, 0, 10, 0, 0, 5, 0, 0, 5, -5, 0, 5, 5, 1), indices: Uint32Array.from({ length: 12 * n }, (_, i) => one[i % 12] ?? 0) };
    let paces = 0;
    const r = await repairMesh(mesh, oneBody(mesh), async () => {
      paces++;
    });
    expect(r.report).toMatchObject({ degenerate: n, duplicate: 3 * (n - 1), nonManifoldEdges: 0 });
    expect(triangleCount(r) - r.report.holesFilled * 2).toBe(4);
    expect(paces).toBeGreaterThan((9 * n * n) / (PACE_EVERY + 9 * n));
  });

  // §4.4: a cancel arrives only at a pace point. Every edge of a lone triangle is open, so the seam pass and the hole
  // walk visit every vertex; unpaced, each held the thread for 7 to 10 % of the repair (190 ms at 300 000 triangles).
  it('paces every pass: no stretch between pace points is 2.5 % of the repair', async () => {
    const n = 150_000;
    const side = Math.ceil(Math.cbrt(n));
    const positions = new Float32Array(9 * n);
    for (let t = 0; t < n; t++) {
      const [x, y, z] = [t % side, Math.floor(t / side) % side, Math.floor(t / side / side)].map((i) => 10 * i) as [number, number, number];
      positions.set([x, y, z, x + 1, y, z, x, y + 1, z], 9 * t);
    }
    const mesh = { positions, indices: Uint32Array.from({ length: 3 * n }, (_, i) => i) };
    const start = performance.now();
    let [last, longest] = [start, 0];
    await repairMesh(mesh, oneBody(mesh), async () => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    });
    const end = performance.now();
    expect(Math.max(longest, end - last) / (end - start)).toBeLessThan(0.025);
  });

  describe('float noise', () => {
    it('leaves the ±1 ulp sphere soup open under a plain grid weld', async () => {
      const mesh = nudged(asSoup(await sphere()), 1);
      const { min, diag } = await extentOf(mesh, NO_PACE);
      const welded = await weld(mesh, min, Math.max(2e-6 * diag, 1e-5), NO_PACE);
      expect((await adjacency(welded.indices, welded.positions.length / 3, null, NO_PACE)).openEdges).toBeGreaterThan(1000);
    });

    it('closes the ±1 ulp sphere soup with the seam pass', async () => {
      const r = await repaired(nudged(asSoup(await sphere()), 1));
      expect(r.report).toMatchObject({ openEdges: 0, welded: 49_998 });
      expect(vertexCount(r)).toBe(10_002);
      expect(await solid(r)).toEqual([true]);
    });

    it('drops 200 needles on its edges', async () => {
      const mesh = nudged(asSoup(await sphere()), 1);
      const rnd = mulberry32(7);
      const needles = Array.from({ length: 200 }, () => {
        const t = Math.floor(rnd() * 20_000);
        const [a, b] = [0, 1].map((k) => [...mesh.positions.subarray(9 * t + 3 * k, 9 * t + 3 * k + 3)]);
        return [...(a ?? []), ...(b ?? []), ...(a ?? []).map((x, j) => Math.fround((x + (b?.[j] ?? 0)) / 2))];
      });
      const r = await repaired({ positions: Float32Array.from([...mesh.positions, ...needles.flat()]), indices: Uint32Array.from({ length: 60_600 }, (_, i) => i) });
      expect(r.report).toMatchObject({ degenerate: 200, openEdges: 0 });
      expect(await solid(r)).toEqual([true]);
    });

    // The seam pass merges within 8 ulps (seamQ), twice the weld cell: on weldQ ±3 kept 3 940 open edges, ±4 1 570.
    it.each([2, 3, 4])('closes a ±%i ulp sphere soup 1000 mm from the origin', async (ulps) => {
      const r = await repaired(nudged(asSoup(translated(await sphere(), [1000, 0, 0])), ulps));
      expect(await solid(r)).toEqual([true]);
    });
  });
});
