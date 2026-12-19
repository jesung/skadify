import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TriMesh } from '../../src/geom/types';
import { createSession } from '../../src/workers/session';
import { big, bigMesh, binOnPlate, box, boundsOf, cubby, cup, gridCube, gussetShelf, inches, notchSlab, open, roundDish, shelfLip, slab, solidOf, soup, topHeavy, tray, trayDrafted, trayShallow, traySquare, twoBodies } from '../fixtures/gen';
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

  it.each([702, 703, 705, 704.5])('refuses bigMesh(%s)', async (n) => {
    await expect(bigMesh(n)).rejects.toThrow('bigMesh: n must be even and at least 704');
  });
});
