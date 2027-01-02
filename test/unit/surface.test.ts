// The marked surface and the card's list (DESIGN §8.3, §11.2): the wall under a click, not the connectors' tips; a wall
// flat only to tolerance; a tilted wall; a wall the connectors cut in two; no answer off a flat surface; and the list
// that finds the hooked wall and no bare side. The numbers in the names are the R1a1 plan's acceptance items.
import { describe, expect, it } from 'vitest';
import { planeAt } from '../../src/analysis/backFace';
import { surfaceAt, surfaces, wallLevels } from '../../src/analysis/surface';
import { triNormal } from '../../src/geom/contact';
import { NO_PACE } from '../../src/geom/pace';
import { MIN_WALL_AREA, SURFACE_LEVEL, SURFACE_MIN_DEPTH, SURFACE_NORMALS, SURFACES } from '../../src/geom/tolerances';
import { triData } from '../../src/geom/triData';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import { createSession } from '../../src/workers/session';
import {
  bigWithPegs,
  binOnPlate,
  boundsOf,
  join,
  meshOf,
  oldHooksBridging,
  slab,
  slotWallThird,
  translated,
  withOldHooks,
  withOldHooksLip,
  withOldHooksRough,
  withOldHooksShells,
  withOldHooksTwoBodies,
  withRidge,
  withThirdPartyPegs,
} from '../fixtures/gen';
import { withSkadisHooks } from './mountFixtures';

type Soup = Pick<TriMesh, 'positions' | 'indices'>;
const all = (m: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: m.indices.length / 3 }, (_, i) => i);
const DEG = Math.PI / 180;
const angle = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;

/** The first triangle of `mesh` facing `n` (within 1°) whose three vertices have n·v within `eps` of `d`. */
function triOn(mesh: Soup, n: Vec3, d: number, eps = 1e-3): number {
  const { positions: P, indices: I } = mesh;
  for (let t = 0; t < I.length / 3; t++) {
    const m = triNormal(mesh, t);
    if (!m || angle(m, n) > 1) continue;
    const on = [0, 1, 2].every((j) => {
      const q = 3 * (I[3 * t + j] ?? 0);
      return Math.abs(n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0) - d) <= eps;
    });
    if (on) return t;
  }
  throw new Error(`no triangle on ${n} at ${d}`);
}

/** manifold's rotate([x, y, z]) of a vector: about X, then Y, then Z, degrees. */
function rotated([x, y, z]: Vec3, [rx, ry, rz]: Vec3): Vec3 {
  [y, z] = [y * Math.cos(rx * DEG) - z * Math.sin(rx * DEG), y * Math.sin(rx * DEG) + z * Math.cos(rx * DEG)];
  [x, z] = [x * Math.cos(ry * DEG) + z * Math.sin(ry * DEG), -x * Math.sin(ry * DEG) + z * Math.cos(ry * DEG)];
  [x, y] = [x * Math.cos(rz * DEG) - y * Math.sin(rz * DEG), x * Math.sin(rz * DEG) + y * Math.cos(rz * DEG)];
  return [x, y, z];
}

const BACK: Vec3 = [0, -1, 0];

/** `binOnPlate` with four pegs 4.6 × 12 on the plate's back (y = −4) at (±40, ±40), reaching 10 past it. */
const binWithPegs = (): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => {
    const box = (min: Vec3, max: Vec3) => keep(keep(Manifold.cube([max[0] - min[0], max[1] - min[1], max[2] - min[2]])).translate(min));
    const bin = keep(box([-60, -4, -60], [60, 0, 60]).add(keep(box([-40, -2, -50], [40, 60, 20]).subtract(box([-37, 3, -47], [37, 57, 21])))));
    return [[-40, 40], [40, 40], [-40, -40], [40, -40]].reduce((b, [x = 0, z = 0]) => keep(b.add(box([x - 2.3, -14, z - 6], [x + 2.3, -3.4, z + 6]))), bin);
  });

describe('analysis/surface: surfaceAt (§8.3)', () => {
  it('1. a click on the hooked back gives that back, not the tips', async () => {
    const mesh = await withOldHooks();
    const tri = triOn(mesh, BACK, 10);
    const found = await surfaceAt(mesh, all(mesh), tri, NO_PACE);
    found?.plane.n.forEach((x, k) => expect(Math.abs(x - (BACK[k] ?? 0)), `n ${k}`).toBeLessThan(1e-6));
    expect(found?.plane.n).toEqual([0, -1, 0]); // exactly, with no −0
    expect(Math.abs((found?.plane.d ?? NaN) - 10)).toBeLessThan(1e-4);
    expect(Math.abs((found?.area ?? NaN) - 5816)).toBeLessThan(1);
    expect(Math.abs((found?.depth ?? NaN) - 10.6)).toBeLessThan(0.01);
    // analyze.planeAt on the same triangle still answers the support plane, through the pegs' tips (acceptance 36).
    const support = await planeAt(mesh, all(mesh), [0, 0, 0], tri, NO_PACE);
    expect(support?.plane.n.map((x) => x + 0)).toEqual([0, -1, 0]);
    expect(support?.plane.d).toBeCloseTo(20.6, 5);
    // Every triangle of the wall gives the same surface; a peg's tip gives the tips, with nothing standing out.
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const n = triNormal(mesh, t);
      const ys = [0, 1, 2].map((j) => mesh.positions[3 * (mesh.indices[3 * t + j] ?? 0) + 1]);
      if (n && n[1] === -1 && ys.every((y) => y === -10)) expect(await surfaceAt(mesh, all(mesh), t, NO_PACE), `triangle ${t}`).toEqual(found);
    }
    const tips = await surfaceAt(mesh, all(mesh), triOn(mesh, BACK, 20.6), NO_PACE);
    expect(tips?.plane.d).toBeCloseTo(20.6, 5);
    expect(tips?.area).toBeCloseTo(2 * 4.6 * 12, 3);
    expect(tips?.depth).toBe(0);
  });

  it('2a. a rough wall is not shaved: the plane is through its highest vertex', async () => {
    const mesh = withOldHooksRough();
    // Whichever wall triangle is clicked: each is tilted up to 0.51° and lies up to 0.03 off the mean plane.
    const seeds = [triOn(mesh, BACK, 10, 0.04), ...all(mesh)].filter((t) => {
      const ys = [0, 1, 2].map((j) => mesh.positions[3 * (mesh.indices[3 * t + j] ?? 0) + 1] ?? 0);
      return ys.every((y) => Math.abs(y + 10) < 0.04);
    });
    expect(seeds.length).toBe(137); // the first, then all 136
    let tilted = 0;
    for (const tri of seeds) {
      const found = await surfaceAt(mesh, all(mesh), tri, NO_PACE);
      expect(Math.abs((found?.plane.d ?? NaN) - 10.03), `triangle ${tri}`).toBeLessThan(1e-4);
      expect(angle(found?.plane.n ?? [0, 0, 1], BACK), `triangle ${tri}`).toBeLessThan(1e-4);
      expect(Math.abs((found?.area ?? NaN) - 5816), `triangle ${tri}`).toBeLessThan(1);
      expect(Math.abs((found?.depth ?? NaN) - 10.57), `triangle ${tri}`).toBeLessThan(0.01);
      if (angle(triNormal(mesh, tri) ?? BACK, BACK) > 0.3) tilted++;
    }
    // One triangle's own plane would not span the wall: most are tilted more than 0.3°, 0.5 mm over 100.
    expect(tilted).toBeGreaterThan(60);
    // No wall vertex is past the plane, so a cut there shaves none of it.
    const d = (await surfaceAt(mesh, all(mesh), seeds[0] ?? 0, NO_PACE))?.plane.d ?? NaN;
    for (const tri of seeds) for (let j = 0; j < 3; j++) expect(-(mesh.positions[3 * (mesh.indices[3 * tri + j] ?? 0) + 1] ?? NaN)).toBeLessThanOrEqual(d);
  });

  it('2. a tilted wall is fitted', async () => {
    const turn: Vec3 = [17, 23, 5];
    const mesh = await withOldHooks(turn);
    const n = rotated(BACK, turn);
    const found = await surfaceAt(mesh, all(mesh), triOn(mesh, n, 10, 1e-3), NO_PACE);
    expect(angle(found?.plane.n ?? [0, 0, 1], n)).toBeLessThan(0.01);
    expect(Math.abs((found?.plane.d ?? NaN) - 10)).toBeLessThan(1e-4);
    expect(Math.abs((found?.area ?? NaN) - 5816)).toBeLessThan(1);
    expect(Math.abs((found?.depth ?? NaN) - 10.6)).toBeLessThan(0.01);
  });

  it('3. no flat surface, no answer', async () => {
    // A 48-segment sphere of radius 20: its facets are 2.6 mm across, under MIN_WALL_AREA, and each neighbour is more
    // than WALL_DEG off.
    const ball = await meshOf(({ Manifold }, keep) => keep(Manifold.sphere(20, 48)));
    for (const tri of [0, 7, 100, ball.indices.length / 3 - 1]) expect(await surfaceAt(ball, all(ball), tri, NO_PACE), `triangle ${tri}`).toBeNull();
    // A triangle of no area, and a wall under MIN_WALL_AREA.
    const needle: Soup = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0), indices: Uint32Array.of(0, 1, 2) };
    expect(await surfaceAt(needle, all(needle), 0, NO_PACE)).toBeNull();
    const small = await meshOf(({ Manifold }, keep) => keep(Manifold.cube([2.9, 2.9, 2.9], true)));
    expect(2.9 * 2.9).toBeLessThan(MIN_WALL_AREA);
    expect(await surfaceAt(small, all(small), 0, NO_PACE)).toBeNull();
    const enough = await meshOf(({ Manifold }, keep) => keep(Manifold.cube([3.1, 3.1, 3.1], true)));
    expect((await surfaceAt(enough, all(enough), 0, NO_PACE))?.area).toBeCloseTo(3.1 * 3.1, 4);
  });

  it('a wall the connectors cut in two is one wall; a connector’s side face is its own surface', async () => {
    // The two blocks' common back, joined by no edge: 2 × 40 × 60 less the bar's two feet.
    const blocks = await oldHooksBridging();
    const back = await surfaceAt(blocks, all(blocks), triOn(blocks, BACK, 10), NO_PACE);
    expect(back?.area).toBeCloseTo(2 * 40 * 60 - 2 * 18 * 10, 3);
    expect(back?.depth).toBeCloseTo(6, 5);
    // The +X faces of the right peg and tab at x = 42.3: 12 × 10.6 + 8 × 5 (acceptance 8's wall of 167.2 mm²).
    const mesh = await withOldHooks();
    const side = await surfaceAt(mesh, all(mesh), triOn(mesh, [1, 0, 0], 42.3, 1e-3), NO_PACE);
    expect(side?.plane.n).toEqual([1, 0, 0]);
    expect(side?.plane.d).toBeCloseTo(42.3, 5);
    expect(side?.area).toBeCloseTo(167.2, 3);
    expect(side?.depth).toBeCloseTo(7.7, 5);
  });

  it('reads the included triangles only, is deterministic, and stops at any pace point', async () => {
    // The cube beside the slab, coplanar with its back: included it is part of the wall, left out it is not.
    const { mesh, bodies } = await withOldHooksTwoBodies();
    const cube = bodies[1] as { triStart: number; triCount: number };
    const tri = triOn(mesh, BACK, 10);
    const both = await surfaceAt(mesh, all(mesh), tri, NO_PACE);
    const slabOnly = await surfaceAt(mesh, all(mesh).subarray(0, cube.triStart), tri, NO_PACE);
    expect(both?.area).toBeCloseTo(5816 + 400, 3);
    expect(slabOnly?.area).toBeCloseTo(5816, 3);
    expect(await surfaceAt(mesh, all(mesh), tri, NO_PACE)).toEqual(both);
    let paces = 0;
    await surfaceAt(mesh, all(mesh), tri, async () => void paces++);
    expect(paces).toBeGreaterThan(5);
    for (let k = 1; k <= paces; k++) {
      let calls = 0;
      const pace = async (): Promise<void> => {
        if (++calls === k) throw new Error('cancelled');
      };
      await expect(surfaceAt(mesh, all(mesh), tri, pace), `pace ${k}`).rejects.toThrow('cancelled');
    }
  });
});

describe('analysis/surface: surfaces, the card’s list (§8.3)', () => {
  it('4. the list finds the hooked wall and no bare side', async () => {
    for (const [name, mesh] of [['withOldHooks', await withOldHooks()], ['withSkadisHooks', await withSkadisHooks()]] as const) {
      const list = await surfaces(mesh, all(mesh), NO_PACE);
      // One surface: no connector's side face, tip or top is listed.
      expect(list, name).toHaveLength(1);
      expect(list[0]?.plane.n, name).toEqual([0, -1, 0]);
      expect(Math.abs((list[0]?.plane.d ?? NaN) - 10), name).toBeLessThan(0.05);
      // What the list gives is what a click on the wall gives.
      expect(await surfaceAt(mesh, all(mesh), triOn(mesh, BACK, 10), NO_PACE), name).toEqual(list[0]);
    }
    const old = await withOldHooks();
    expect((await surfaces(old, all(old), NO_PACE))[0]).toMatchObject({ area: expect.closeTo(5816, 3), depth: expect.closeTo(10.6, 5) });
    const ours = await withSkadisHooks();
    // The hook's bbox in S reaches y 9.8 (§7.2.1); the wall is 6000 less the four roots.
    expect((await surfaces(ours, all(ours), NO_PACE))[0]).toMatchObject({ area: expect.closeTo(5889.18, 2), depth: expect.closeTo(9.8, 5) });

    const bare = await slab();
    expect(await surfaces(bare, all(bare), NO_PACE)).toEqual([]);

    // binOnPlate with four pegs on the plate's back: the hooked back is Surface A. The rows after it are the bin's own
    // steps (its bottom and sides, with the plate standing past them): a heuristic's, and each is previewed.
    const bin = await binWithPegs();
    const rows = await surfaces(bin, all(bin), NO_PACE);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.length).toBeLessThanOrEqual(SURFACES);
    expect(rows[0]?.plane).toEqual({ n: [0, -1, 0], d: 4 });
    expect(rows[0]?.area).toBeCloseTo(120 * 120 - 4 * 4.6 * 12, 3);
    expect(rows[0]?.depth).toBeCloseTo(10, 5);
    expect(rows.map((r) => [r.plane.n, r.plane.d])).toEqual([[[0, -1, 0], 4], [[0, 0, -1], 50], [[1, 0, 0], 40], [[-1, 0, 0], 40]]);
  });

  it('finds the wall tilted, rough and under separate shells, and is deterministic', async () => {
    const turn: Vec3 = [17, 23, 5];
    const tilted = await withOldHooks(turn);
    const list = await surfaces(tilted, all(tilted), NO_PACE);
    expect(list).toHaveLength(1);
    expect(angle(list[0]?.plane.n ?? [0, 0, 1], rotated(BACK, turn))).toBeLessThan(0.01);
    expect(Math.abs((list[0]?.plane.d ?? NaN) - 10)).toBeLessThan(1e-4);
    expect(await surfaces(tilted, all(tilted), NO_PACE)).toEqual(list);

    const rough = withOldHooksRough();
    const one = await surfaces(rough, all(rough), NO_PACE);
    expect(one).toHaveLength(1);
    expect(Math.abs((one[0]?.plane.d ?? NaN) - 10.03)).toBeLessThan(1e-4);

    // Five closed shells in one body: the slab shell's whole back is the wall, the connectors' roots inside it.
    const shells = await withOldHooksShells();
    const whole = await surfaces(shells, all(shells), NO_PACE);
    expect(whole.map((r) => [r.plane.n, r.plane.d, Math.round(r.area)])).toEqual([[[0, -1, 0], 10, 6000]]);
  });

  it('known limit: a lip’s own face is listed ahead of the wall it stands on', async () => {
    // Less of the part lies beyond the lip's face (the pegs' tips) than beyond the wall, and the order is by that
    // share. The preview of row A shows two pieces 2.6 mm deep; the wall is row B (DESIGN §8.3, known limits).
    const mesh = await withOldHooksLip();
    const list = await surfaces(mesh, all(mesh), NO_PACE);
    expect(list.map((r) => [r.plane.n, r.plane.d, Math.round(r.area)])).toEqual([[[0, -1, 0], 18, 600], [[0, -1, 0], 10, 5216]]);
    expect(list[0]?.depth).toBeCloseTo(2.6, 5);
  });

  it('known limit: a part’s own steps are listed; a part with no wall gives nothing; excluded bodies are left out', async () => {
    const rows = async (mesh: Soup): Promise<unknown[]> => (await surfaces(mesh, all(mesh), NO_PACE)).map((r) => [r.plane.n, r.plane.d, Math.round(r.area), Math.round(r.depth)]);
    // No connectors anywhere, and still rows: the bin's bottom and sides, with the plate standing past them (DESIGN
    // §8.3, known limits). Each is an offer, previewed before anything is cut.
    expect(await rows(await binOnPlate())).toEqual([[[0, 0, -1], 50, 4800, 10], [[1, 0, 0], 40, 4200, 20], [[-1, 0, 0], 40, 4200, 20]]);
    expect(await rows(await meshOf(({ Manifold }, keep) => keep(Manifold.sphere(20, 48))))).toEqual([]);
    // A second body standing past the slab's back, left out: the slab alone has no hooked wall.
    const part = join(await slab(), translated(await meshOf(({ Manifold }, keep) => keep(Manifold.cube([20, 20, 20], true))), [0, -20, 0]));
    expect(boundsOf(part).min[1]).toBe(-30);
    expect((await surfaces(part, all(part), NO_PACE)).map((r) => r.plane.d)).toContain(10);
    expect(await surfaces(part, all(part).subarray(0, 12), NO_PACE)).toEqual([]);
  });

  it('a surface with nothing standing wholly beyond it is not listed; a click still finds it', async () => {
    // `slab` with a ridge through its back as a shell of its own [by hand]: the ridge stands 6 past the wall, and
    // every one of its triangles has a vertex 5 behind it. The part crosses the wall; nothing stands on it.
    const ridge = withRidge();
    expect(ridge.indices.length / 3).toBe(20);
    expect(boundsOf(ridge).min[1]).toBe(-16);
    expect(await surfaces(ridge, all(ridge), NO_PACE)).toEqual([]);
    // A click marks the wall all the same, with the ridge's 6 mm past it: deep enough for the list (it was listed
    // until R1b3 asked that something stands wholly beyond).
    const wall = await surfaceAt(ridge, all(ridge), triOn(ridge, BACK, 10), NO_PACE);
    expect(wall?.plane).toEqual({ n: [0, -1, 0], d: 10 });
    expect(wall?.area).toBeCloseTo(6000, 3);
    expect(wall?.depth).toBeCloseTo(6, 5);
    expect(wall?.depth).toBeGreaterThanOrEqual(SURFACE_MIN_DEPTH);

    // The parts with connectors list what they listed before the rule, row for row (pinned from the list as it was).
    const rows = async (mesh: Soup): Promise<unknown[]> => (await surfaces(mesh, all(mesh), NO_PACE)).map((r) => [r.plane.n.map((x) => Math.round(1e4 * x) / 1e4 + 0), Math.round(1e3 * r.plane.d) / 1e3, Math.round(1e3 * r.area) / 1e3]);
    expect(await rows(await withOldHooks())).toEqual([[[0, -1, 0], 10, 5816]]);
    expect(await rows(await withOldHooksLip())).toEqual([[[0, -1, 0], 18, 600], [[0, -1, 0], 10, 5216]]);
    // The third-party pegs' round ends give three facets of a few mm² beside the wall: a known limit of the list.
    expect(await rows(await withThirdPartyPegs())).toEqual([[[-0.1951, 0, 0.9808], 34.481, 9.513], [[0.1951, 0, 0.9808], 34.481, 9.513], [[0, -1, 0], 10, 5877.45], [[0.9808, 0, 0.1951], 46.345, 9.513]]);
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const big = await createSession().load({ file: (await bigWithPegs(752)).slice().buffer, name: 'big.stl' }, ctx);
    expect(await rows(big.mesh)).toEqual([[[0, 0, -1], 50, 4800], [[0, -1, 0], 4, 14400], [[-1, 0, 0], 40, 4200], [[1, 0, 0], 40, 4200]]);
  });

  it('stops at any pace point', async () => {
    const mesh = await withOldHooks();
    let paces = 0;
    await surfaces(mesh, all(mesh), async () => void paces++);
    expect(paces).toBeGreaterThan(20);
    for (let k = 1; k <= paces; k++) {
      let calls = 0;
      const pace = async (): Promise<void> => {
        if (++calls === k) throw new Error('cancelled');
      };
      await expect(surfaces(mesh, all(mesh), pace), `pace ${k}`).rejects.toThrow('cancelled');
    }
  });
});

// The levels the card's list, the scan for what stands out and the find of what is cut in share (DESIGN §8.1, §8.3).
// The number in the name is the R1c1 plan's acceptance item.
describe('analysis/surface: wallLevels (§8.1, §8.3)', () => {
  const unit = (v: Vec3): Vec3 => [v[0] / Math.hypot(...v), v[1] / Math.hypot(...v), v[2] / Math.hypot(...v)];

  it('12. `outer` is each direction’s outermost level of 9 mm² or more, the true face when that is third by area; `levels` and `levelOfTri` are as before', async () => {
    const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
    const big = await createSession().load({ file: (await bigWithPegs(752)).slice().buffer, name: 'big.stl' }, ctx);
    // Every part of this file, with how many levels the list is given, their summed area, and how many are outermost.
    const parts: [name: string, mesh: Soup, levels: number, area: number, outer: number][] = [
      ['slab', await slab(), 6, 18400, 6],
      ['binOnPlate', await binOnPlate(), 12, 59474, 6],
      ['binWithPegs', await binWithPegs(), 12, 59253, 6],
      ['withOldHooks', await withOldHooks(), 11, 18856, 6],
      ['withOldHooks tilted', await withOldHooks([17, 23, 5]), 11, 18856, 6],
      ['withOldHooksLip', await withOldHooksLip(), 11, 20298, 6],
      ['withOldHooksRough', withOldHooksRough(), 11, 18854, 6],
      ['withOldHooksShells', await withOldHooksShells(), 12, 19259, 6],
      ['withOldHooksTwoBodies', (await withOldHooksTwoBodies()).mesh, 11, 20726, 6],
      ['oldHooksBridging', await oldHooksBridging(), 12, 18752, 6],
      ['withRidge', withRidge(), 11, 19273, 8],
      ['withThirdPartyPegs', await withThirdPartyPegs(), 22, 18838, 10],
      ['withSkadisHooks', await withSkadisHooks(), 23, 18796, 8],
      ['bigWithPegs(752)', big.mesh, 12, 59474, 6],
      ['slotWallThird', await slotWallThird(), 15, 24532, 8],
    ];
    for (const [name, mesh, count, area, outermost] of parts) {
      const tris = all(mesh);
      const N = await triData(mesh, NO_PACE);
      const { levels, outer, levelOfTri, total } = await wallLevels(mesh, tris, N, NO_PACE);
      expect([levels.length, Math.round(levels.reduce((sum, level) => sum + level.area, 0)), outer.length], name).toEqual([count, area, outermost]);

      // Every level, kept or not, summed again from `levelOfTri`: its area, its vector area, where its first triangle's
      // centre lies along its own direction, and its largest triangle.
      const { positions: P, indices: I } = mesh;
      const again = new Map<number, { area: number; normal: Vec3; tris: number[]; largest: number }>();
      let included = 0;
      tris.forEach((t, k) => {
        const a = N[4 * t + 3] ?? 0;
        included += a;
        const id = levelOfTri[k] ?? -1;
        if (id < 0) return;
        const level = again.get(id) ?? { area: 0, normal: [0, 0, 0] as Vec3, tris: [], largest: 0 };
        again.set(id, level);
        level.area += a;
        for (let j = 0; j < 3; j++) level.normal[j as 0 | 1 | 2] += a * (N[4 * t + j] ?? 0);
        level.tris.push(t);
        level.largest = Math.max(level.largest, a);
      });
      expect(total, name).toBeCloseTo(included, 6);
      const offsetOf = (t: number, n: Vec3): number => [0, 1, 2].reduce((sum, j) => sum + (n[0] * (P[3 * (I[3 * t + j] ?? 0)] ?? 0) + n[1] * (P[3 * (I[3 * t + j] ?? 0) + 1] ?? 0) + n[2] * (P[3 * (I[3 * t + j] ?? 0) + 2] ?? 0)) / 3, 0);
      for (const level of [...levels, ...outer]) {
        const own = again.get(level.id);
        expect(own, name).toBeDefined();
        if (!own) continue;
        expect(level.area, name).toBeCloseTo(own.area, 6);
        expect(angle(unit(level.normal), unit(own.normal)), name).toBeLessThan(1e-3);
        expect(own.tris, name).toContain(level.tri);
        expect(level.triArea, name).toBe(own.largest);
      }
      // `levels` is as it was: at most two a direction, the heavier first, of at most SURFACE_NORMALS directions; no id twice.
      expect(levels.length, name).toBeLessThanOrEqual(2 * SURFACE_NORMALS);
      expect(new Set(levels.map((level) => level.id)).size, name).toBe(levels.length);

      // `outer`: at most one a direction, each of MIN_WALL_AREA or more; no level of that area facing the same way
      // lies further out, and every level of that area has an outermost one within its cell's width of its direction.
      expect(outer.length, name).toBeLessThanOrEqual(SURFACE_NORMALS);
      expect(new Set(outer.map((level) => level.id)).size, name).toBe(outer.length);
      for (const level of outer) {
        expect(level.area, name).toBeGreaterThanOrEqual(MIN_WALL_AREA);
        const n = unit(level.normal);
        for (const other of again.values()) {
          if (other.area < MIN_WALL_AREA || angle(unit(other.normal), n) > 0.01) continue;
          expect(offsetOf(other.tris[0] ?? 0, n), name).toBeLessThanOrEqual(offsetOf(level.tri, n) + SURFACE_LEVEL);
        }
      }
      for (const other of again.values()) {
        if (other.area >= MIN_WALL_AREA) expect(outer.some((level) => angle(unit(level.normal), unit(other.normal)) < 1.5), name).toBe(true);
      }
    }

    const rows = async (mesh: Soup): Promise<{ levels: unknown[]; outer: unknown[] }> => {
      const { levels, outer } = await wallLevels(mesh, all(mesh), await triData(mesh, NO_PACE), NO_PACE);
      const backs = (list: typeof levels): unknown[] => list.filter((level) => angle(unit(level.normal), BACK) < 0.1).map((level) => [Math.round(-1e3 * (mesh.positions[3 * (mesh.indices[3 * level.tri] ?? 0) + 1] ?? 0)) / 1e3, Math.round(10 * level.area) / 10]);
      return { levels: backs(levels), outer: backs(outer) };
    };
    // A box: each face is its direction's only level, and so its outermost.
    const bare = await slab();
    const box = await wallLevels(bare, all(bare), await triData(bare, NO_PACE), NO_PACE);
    expect(box.outer).toEqual(box.levels);
    // What faces −Y, as [offset, area]. The hooked wall and the tips of the two hooks that reach furthest: the tips are
    // the outermost.
    expect(await rows(await withOldHooks())).toEqual({ levels: [[10, 5816], [20.6, 110.4]], outer: [[20.6, 110.4]] });
    // A slot’s wall that is the smallest of three faces the same way round (1 800 mm² less the mouth): not among the
    // two heaviest, and the outermost.
    expect(await rows(await slotWallThird())).toEqual({ levels: [[-2, 4200], [1, 3600]], outer: [[4, 1096.7]] });
  });
});
