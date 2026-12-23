import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TriMesh } from '../../src/geom/types';
import { createSession } from '../../src/workers/session';
import {
  big,
  bigMesh,
  bigWithPegs,
  binOnPlate,
  box,
  boundsOf,
  cubby,
  cup,
  gridCube,
  gussetShelf,
  inches,
  notchSlab,
  oldHooksBridging,
  oldHooksBridgingLoose,
  open,
  roundDish,
  shelfLip,
  slab,
  solidOf,
  soup,
  topHeavy,
  tray,
  trayDrafted,
  trayShallow,
  traySquare,
  twoBodies,
  withOldHooks,
  withOldHooksAndOpen,
  withOldHooksLip,
  withOldHooksRough,
  withOldHooksShells,
  withOldHooksTwoBodies,
} from '../fixtures/gen';
import { withSkadisHooks } from './mountFixtures';
import { holdOutParts, zooParts } from '../fixtures/zoo';

/** Edges used other than exactly once in each direction: none for a closed, consistently wound mesh. */
function unpairedEdges({ indices }: TriMesh): string[] {
  const directed = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    corners.forEach((a, k) => {
      const key = `${a}>${corners[(k + 1) % 3]}`;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    });
  }
  return [...directed].filter(([key, count]) => count !== 1 || directed.get(key.split('>').reverse().join('>')) !== 1).map(([key]) => key);
}

describe('test fixtures (DESIGN §11.1)', () => {
  it('make-static.mjs reproduces the committed archives', () => {
    const script = fileURLToPath(new URL('../fixtures/static/make-static.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it.each([
    ['slab', slab, 12, { min: [-50, -10, -30], max: [50, 10, 30] }],
    ['binOnPlate', binOnPlate, 44, { min: [-60, -4, -60], max: [60, 60, 60] }],
    ['twoBodies', twoBodies, 24, { min: [-50, -10, -30], max: [100, 10, 30] }],
    ['gridCube(2)', async () => gridCube(2), 48, { min: [-50, -50, -50], max: [50, 50, 50] }],
    ['box(44, 12, 34)', () => box(44, 12, 34), 12, { min: [-22, -6, -17], max: [22, 6, 17] }],
    ['notchSlab', notchSlab, 28, { min: [-50, -10, -30], max: [50, 10, 30] }],
    ['topHeavy', topHeavy, 28, { min: [-50, -5, -30], max: [50, 65, 80] }],
  ])('%s has its bounds and is closed', async (_, make, triangles, bounds) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    expect(boundsOf(mesh)).toEqual(bounds);
    expect(unpairedEdges(mesh)).toEqual([]);
  });

  // The parts with an opening (§6.6).
  it.each([
    ['tray', tray, 28, { min: [0, 0, 0], max: [200, 150, 30] }, 98752],
    ['trayShallow', trayShallow, 28, { min: [0, 0, 0], max: [300, 200, 20] }, 155712],
    ['traySquare', traySquare, 28, { min: [0, 0, 0], max: [100, 100, 15] }, 30192],
    ['trayDrafted', trayDrafted, 28, { min: [-90, -64.9, 0], max: [90, 64.9, 35] }, 83410.96],
    ['shelfLip', shelfLip, 28, { min: [0, 0, 0], max: [150, 60, 25] }, 51300],
    ['cubby', cubby, 28, { min: [0, 0, 0], max: [150, 100, 120] }, 207648],
    ['roundDish', roundDish, 508, { min: [-60, -60, 0], max: [60, 60, 25] }, 39608.33],
    ['cup', cup, 508, { min: [-35, -35, 0], max: [35, 35, 90] }, 66375.65],
    ['gussetShelf', gussetShelf, 36, { min: [0, 0, 0], max: [40, 90, 50] }, 35558.76],
  ])('%s has its bounds and is one closed solid', async (_, make, triangles, bounds, volume) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume).toBeCloseTo(volume, 2);
  });

  // The parts that already have connectors (§8.3). `past` is the volume past the wall n = −Y, d = 10.
  it.each([
    ['withOldHooks', withOldHooks, 76, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 121538.24, 1538.24],
    ['withOldHooksLip', withOldHooksLip, 84, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 126338.24, 6338.24],
    ['oldHooksBridging', oldHooksBridging, 60, { min: [-50, -16, -30], max: [50, 10, 30] }, 99360, 3360],
    ['withOldHooksRough', async () => withOldHooksRough(), 218, { min: [-50, -20.6, -30], max: [50, 10, 30] }, 121524.38, 1524.38],
    ['withSkadisHooks', withSkadisHooks, 868, { min: [-50, -19.8, -30], max: [50, 10, 30] }, 120969.42, 969.42],
  ])('%s has its bounds and is one closed solid', async (name, make, triangles, bounds, volume, past) => {
    const mesh = await make();
    expect(mesh.indices.length / 3).toBe(triangles);
    const got = boundsOf(mesh);
    for (const k of [0, 1, 2]) {
      expect(got.min[k]).toBeCloseTo(bounds.min[k] ?? NaN, 4);
      expect(got.max[k]).toBeCloseTo(bounds.max[k] ?? NaN, 4);
    }
    expect(unpairedEdges(mesh)).toEqual([]);
    const solid = await solidOf(mesh);
    expect(solid).toMatchObject({ status: 'NoError', components: 1 });
    expect(solid.volume).toBeCloseTo(volume, 2);
    // What stands past the wall: the part less its 100 × 20 × 60 slab (the bridging blocks: two of 40 × 20 × 60).
    expect(solid.volume - (name === 'oldHooksBridging' ? 96_000 : 120_000)).toBeCloseTo(past, 2);
  });

  it('the old-connector fixtures of several shells or bodies', async () => {
    // One body of two components, the loose cube wholly past the wall (y ≤ −30).
    const loose = await oldHooksBridgingLoose();
    expect(loose.indices.length / 3).toBe(72);
    expect(boundsOf(loose)).toEqual({ min: [-50, -40, -30], max: [50, 10, 30] });
    expect(await solidOf(loose)).toMatchObject({ status: 'NoError', components: 2, volume: expect.closeTo(100_360, 2) });
    // Five closed shells, the connectors' 0.6 mm into the slab: their volumes add to the union's and the overlaps.
    const shells = await withOldHooksShells();
    expect(shells.indices.length / 3).toBe(60);
    expect(unpairedEdges(shells)).toEqual([]);
    expect(boundsOf(shells)).toEqual(boundsOf(await withOldHooks()));
    const overlap = 0.6 * 4.6 * (12 + 12 + 8 + 8);
    expect(await solidOf(shells)).toMatchObject({ status: 'NoError', components: 5, volume: expect.closeTo(121_538.24 + overlap, 2) });
    // withOldHooks's triangles, then the cube: twoBodies' cube by default, `gap` beside the slab when given.
    const two = await withOldHooksTwoBodies();
    expect(two.bodies).toEqual([{ name: 'Slab', triStart: 0, triCount: 76 }, { name: 'Box', triStart: 76, triCount: 12 }]);
    expect(two.mesh.indices.subarray(0, 3 * 76)).toEqual((await withOldHooks()).indices);
    /** The coordinates of the triangles from `from` on, nine per triangle. */
    const coords = ({ positions, indices }: TriMesh, from: number): number[] => [...indices.subarray(3 * from)].flatMap((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
    expect(coords(two.mesh, 76)).toEqual(coords(await twoBodies(), 12));
    const near = await withOldHooksTwoBodies(0.01);
    const xs = coords(near.mesh, 76).filter((_, k) => k % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(50.01, 5);
    expect(Math.max(...xs)).toBeCloseTo(70.01, 5);
  });

  it('withOldHooksRough: a wall flat only to tolerance, made without manifold-3d', async () => {
    const mesh = withOldHooksRough();
    const { positions: P, indices: I } = mesh;
    // The wall: the triangles whose vertices all lie within 0.03 of y = −10.
    const sum = [0, 0, 0];
    let [worst, highest, lowest, wall] = [0, -Infinity, Infinity, 0];
    const moved = new Set<number>();
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => [...P.subarray(3 * (I[t + j] ?? 0), 3 * (I[t + j] ?? 0) + 3)]) as [number[], number[], number[]];
      if (![a, b, c].every((v) => Math.abs((v[1] ?? 0) + 10) < 0.031)) continue;
      const [u, v] = [b.map((x, k) => x - (a[k] ?? 0)), c.map((x, k) => x - (a[k] ?? 0))];
      const n = [0, 1, 2].map((k) => ((u[(k + 1) % 3] ?? 0) * (v[(k + 2) % 3] ?? 0) - (u[(k + 2) % 3] ?? 0) * (v[(k + 1) % 3] ?? 0)) / 2);
      n.forEach((x, k) => (sum[k] = (sum[k] ?? 0) + x));
      worst = Math.max(worst, (Math.acos(-(n[1] ?? 0) / Math.hypot(...n)) * 180) / Math.PI);
      for (const p of [a, b, c]) {
        highest = Math.max(highest, -(p[1] ?? 0));
        lowest = Math.min(lowest, -(p[1] ?? 0));
        moved.add(p[1] ?? 0);
      }
      wall++;
    }
    expect(wall).toBe(136);
    // Every wall triangle within 0.7° of −Y (the plan's bound; 0.51° as built), no two vertices of it level.
    expect(worst).toBeLessThan(0.7);
    expect(worst).toBeCloseTo(0.5095, 3);
    expect([...moved].sort()).toEqual([Math.fround(-10.03), Math.fround(-9.97)].sort());
    expect(highest).toBeCloseTo(10.03, 5);
    expect(lowest).toBeCloseTo(9.97, 5);
    // The wall's mean normal is −Y: 5816 mm² of it, nothing sideways.
    expect(sum[0]).toBeCloseTo(0, 4);
    expect(sum[2]).toBeCloseTo(0, 4);
    expect(-(sum[1] ?? 0)).toBeCloseTo(5816, 3);
    // The connectors' roots: the left peg and tab on the wall's highest vertices, the right ones on a low spot.
    const rootYs = (side: number): number[] => {
      const ys = new Set<number>();
      for (let q = 0; q < P.length; q += 3) {
        const [x, y, z] = [P[q] ?? 0, P[q + 1] ?? 0, P[q + 2] ?? 0];
        if (Math.abs(Math.abs(x - side * 40) - 2.3) < 1e-4 && [14, 26, -24, -16].includes(z) && Math.abs(y + 10) < 0.031) ys.add(y);
      }
      return [...ys];
    };
    expect(rootYs(-1)).toEqual([Math.fround(-10.03)]);
    expect(rootYs(1)).toEqual([Math.fround(-9.97)]);
  });

  it('gen.ts builds the old connectors itself: it imports nothing of src/systems', () => {
    const source = readFileSync(new URL('../fixtures/gen.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^(?:import|export)\b[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1] ?? '');
    expect(imports.length).toBeGreaterThan(2);
    expect(imports.filter((from) => from.includes('/systems'))).toEqual([]);
  });

  it('the orientation zoo: 19 parts and 6 held out, each one closed solid', async () => {
    const parts = [...(await zooParts()), ...(await holdOutParts())];
    expect(parts).toHaveLength(25);
    expect(new Set(parts.map((p) => p.name)).size).toBe(25);
    for (const { name, mesh } of parts) {
      expect(unpairedEdges(mesh), name).toEqual([]);
      expect(await solidOf(mesh), name).toMatchObject({ status: 'NoError', components: 1 });
    }
  });

  // soup removes binOnPlate's triangles 20 and 43: a change of manifold-3d's triangle order fails here.
  it('has the two 81 mm² rim triangles soup removes at 20 and 43, at any rotation', async () => {
    const corners = ({ positions, indices }: TriMesh, t: number): number[][] =>
      [...indices.subarray(3 * t, 3 * t + 3)].map((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
    const mesh = await binOnPlate();
    expect(corners(mesh, 20)).toEqual([[-37, 3, 20], [-37, 57, 20], [-40, 60, 20]]);
    expect(corners(mesh, 43)).toEqual([[37, 3, 20], [40, 60, 20], [37, 57, 20]]);
    const rotated = await binOnPlate([17, 29, 41]);
    for (const t of [20, 43]) {
      const [a = [], b = [], c = []] = corners(rotated, t);
      const u = b.map((x, k) => x - (a[k] ?? 0));
      const v = c.map((x, k) => x - (a[k] ?? 0));
      const cross = [0, 1, 2].map((k) => (u[(k + 1) % 3] ?? 0) * (v[(k + 2) % 3] ?? 0) - (u[(k + 2) % 3] ?? 0) * (v[(k + 1) % 3] ?? 0));
      expect(Math.hypot(...cross) / 2).toBeCloseTo(81, 3);
    }
  });

  it('builds inches as slab divided by 25.4, to float32', async () => {
    const [mm, inch] = [await slab(), await inches()];
    expect([...inch.positions]).toEqual([...mm.positions].map((x) => Math.fround(x / 25.4)));
    expect(inch.indices).toEqual(mm.indices);
  });

  it('builds soup from 52 triangles as a soup, and open from 10', async () => {
    const broken = await soup();
    expect([broken.indices.length / 3, broken.positions.length / 3]).toEqual([52, 156]);
    expect((await open()).indices.length / 3).toBe(10);
  });

  it.each([704, 706, 10_002])('bigMesh(%i) is binOnPlate refined to exactly that many triangles, closed', async (n) => {
    const mesh = await bigMesh(n);
    expect(mesh.indices.length / 3).toBe(n);
    expect(boundsOf(mesh)).toEqual(boundsOf(await binOnPlate()));
    expect(unpairedEdges(mesh)).toEqual([]);
  });

  it('writes big(n) as a binary STL of 84 + 50n bytes that loads as one solid body', async () => {
    const bytes = await big(10_002);
    expect(bytes.byteLength).toBe(84 + 50 * 10_002);
    expect(new DataView(bytes.buffer).getUint32(80, true)).toBe(10_002);
    const ctx = { check: () => {}, progress: () => {}, yield: async () => {} };
    const model = await createSession().load({ file: bytes.slice().buffer, name: 'big.stl' }, ctx);
    expect(model.mesh.indices.length / 3).toBe(10_002);
    expect(model.mesh.positions.length / 3).toBe(5_003);
    expect(model.bodies.map((b) => b.solid)).toEqual([true]);
    expect(model.volume).toBeCloseTo(125_868, 3);
    expect(model.report).toEqual({ welded: 25_003, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 });
  });

  it('bigWithPegs(n): big(n − 48) and four pegs on the plate’s back, exactly n triangles, a list of four surfaces', async () => {
    const bytes = await bigWithPegs(752);
    expect(bytes.byteLength).toBe(84 + 50 * 752);
    expect(new DataView(bytes.buffer).getUint32(80, true)).toBe(752);
    const ctx = { check: () => {}, progress: () => {}, yield: async () => {} };
    const session = createSession();
    const model = await session.load({ file: bytes.slice().buffer, name: 'pegs.stl' }, ctx);
    expect(model.mesh.indices.length / 3).toBe(752);
    expect(model.bodies.map((b) => [b.solid, b.triCount])).toEqual([[true, 752]]);
    expect(model.bbox).toEqual({ min: [-60, -14, -60], max: [60, 60, 60] });
    // Four surfaces at this size: the hooked back and the bin's own steps (surface.test's binWithPegs). The list is a
    // heuristic, and on this coarse grid the bin's bottom, with the plate's edge past it, comes before the back.
    const listed = await session.surfaces({}, ctx);
    expect(listed.map((r) => [r.plane.n, r.plane.d])).toEqual([[[0, 0, -1], 50], [[0, -1, 0], 4], [[-1, 0, 0], 40], [[1, 0, 0], 40]]);
    const previews = [];
    for (const { plane } of listed) previews.push(await session.removal({ plane }, ctx));
    expect(previews.map((p) => [p.pieces, p.blocked])).toEqual([[1, null], [4, null], [1, null], [1, null]]);
    expect(previews[1]?.depth).toBeCloseTo(10, 5);
  });

  it('withOldHooksAndOpen: the hooked slab and, clear of its wall, a body with gaps', async () => {
    const { mesh, bodies } = await withOldHooksAndOpen();
    expect(bodies).toEqual([{ name: 'Slab', triStart: 0, triCount: 76 }, { name: 'Open', triStart: 76, triCount: 10 }]);
    expect(mesh.indices.subarray(0, 3 * 76)).toEqual((await withOldHooks()).indices);
    const zs = [...mesh.indices.subarray(3 * 76)].map((v) => mesh.positions[3 * v + 2] ?? NaN);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([70, 130]);
    // Nothing of the open body stands past the slab's wall (y = −10).
    const ys = [...mesh.indices.subarray(3 * 76)].map((v) => mesh.positions[3 * v + 1] ?? NaN);
    expect(Math.min(...ys)).toBe(-10);
  });

  it.each([702, 703, 705, 704.5])('refuses bigMesh(%s)', async (n) => {
    await expect(bigMesh(n)).rejects.toThrow('bigMesh: n must be even and at least 704');
  });
});
