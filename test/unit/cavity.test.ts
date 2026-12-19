import { describe, expect, it } from 'vitest';
import { cavityOf, dirIndex, type Cavity } from '../../src/analysis/cavity';
import { buildBvh } from '../../src/geom/bvh';
import { hullOf } from '../../src/geom/hull';
import { NO_PACE, type Pace } from '../../src/geom/pace';
import { CAVITY_CLOSED, CAVITY_K_MIN, CAVITY_PACE, CAVITY_SAMPLES, OPEN_MIN } from '../../src/geom/tolerances';
import { triData } from '../../src/geom/triData';
import type { Vec3 } from '../../src/geom/types';
import { dot } from '../../src/geom/vec';
import { binOnPlate, hollowCube, notchSlab, slab, tray, trayDrafted } from '../fixtures/gen';
import { all, motions, type Soup } from './openingFixtures';
import { rot } from './rigid';

/** §6.6 on a bare mesh: its hull plane normals, a BVH over every triangle, the cavity. */
async function cavity(mesh: Soup, pace: Pace = NO_PACE): Promise<Cavity> {
  const tris = all(mesh);
  const data = await triData(mesh, NO_PACE);
  const hull = await hullOf(mesh, tris, data, NO_PACE);
  return cavityOf(mesh, tris, await buildBvh(mesh, NO_PACE, tris), hull.planes.map(({ plane }) => plane.n), data, pace);
}
const at = (c: Cavity, d: Vec3): number => dirIndex(c.dirs, d);
const Z: Vec3 = [0, 0, 1];
const neg = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];

describe('analysis/cavity (§6.6)', () => {
  it('tray: every cavity sample sees out along +Z and along nothing else', async () => {
    const c = await cavity(await tray());
    expect(c.dirs.map((d) => d.map((x) => x + 0))).toEqual([[0, 0, -1], [0, 0, 1], [0, -1, 0], [0, 1, 0], [-1, 0, 0], [1, 0, 0]]);
    expect(c.K).toBeGreaterThan(0.1);
    expect(c.K).toBeCloseTo(0.1865, 4);
    // Enclosed: no direction sideways to the opening is above CAVITY_CLOSED; here none sees out at all.
    expect(c.E).toEqual([0, 1, 0, 0, 0, 0]);
    expect(c.open.map((x) => x + 0)).toEqual([-1, 1, 0, 0, 0, 0]);
    expect(c.open[at(c, Z)]).toBeGreaterThanOrEqual(0.9);
    expect(Math.max(...c.dirs.map((d, i) => (Math.abs(dot(d, Z)) < 0.5 ? (c.E[i] ?? 1) : 0)))).toBeLessThanOrEqual(CAVITY_CLOSED);
  });

  it('slab: nothing overhangs any point, K is 0 and so is every E and open', async () => {
    const c = await cavity(await slab());
    expect(c.K).toBe(0);
    expect(c.dirs).toHaveLength(6);
    expect([...c.E, ...c.open].every((x) => x === 0)).toBe(true);
    expect(await c.openAt(Z, NO_PACE)).toBe(0);
    expect(await c.openAt([0, 0.6, 0.8], NO_PACE)).toBe(0);
  });

  it('a part sheltered by less than CAVITY_K_MIN has no cavity: notchSlab keeps its K, every E is 0', async () => {
    const c = await cavity(await notchSlab());
    expect(c.K).toBeGreaterThan(0);
    expect(c.K).toBeLessThan(CAVITY_K_MIN);
    expect([...c.E, ...c.open].every((x) => x === 0)).toBe(true);
    expect(await c.openAt([0, 0.6, 0.8], NO_PACE)).toBe(0);
  });

  it('binOnPlate: the opening is within 5° of +Z, over a plate three times the bin’s back', async () => {
    const c = await cavity(await binOnPlate());
    expect(c.dirs).toHaveLength(14);
    const best = c.open.indexOf(Math.max(...c.open));
    expect(dot(c.dirs[best] as Vec3, Z)).toBeGreaterThan(Math.cos((5 * Math.PI) / 180));
    expect(c.open[best]).toBeCloseTo(0.904, 3);
    expect(c.open[best]).toBeGreaterThanOrEqual(OPEN_MIN);
    // Nothing sideways sees out by a tenth, and nothing at all through the plate.
    expect(c.E[at(c, [1, 0, 0])]).toBeLessThan(0.1);
    expect(c.E[at(c, [0, 1, 0])]).toBeLessThan(0.1);
    expect(c.E[at(c, [0, -1, 0])]).toBe(0);
  });

  it('hollowCube: a sealed void is sheltered and opens nowhere', async () => {
    const c = await cavity(hollowCube());
    expect(c.K).toBeGreaterThan(0.1);
    expect([...c.E, ...c.open].every((x) => x === 0)).toBe(true);
  });

  it('a tray with drafted walls has a cavity (K 0 by "the own-normal ray hits": no wall is over the floor)', async () => {
    const c = await cavity(await trayDrafted());
    expect(c.K).toBeGreaterThan(0.1);
    expect(c.K).toBeCloseTo(0.2244, 4);
    expect(c.open[at(c, Z)]).toBe(1);
    // Each leaning wall's own normal sees out past the rim for some samples, never by half.
    for (const [i, d] of c.dirs.entries()) if (Math.abs(d[2]) < 0.5) expect(Math.abs(c.open[i] ?? 1), `direction ${i}`).toBeLessThan(OPEN_MIN);
  });

  it('answers open(u) for any direction: one of D from the table, another from the kept samples', async () => {
    const c = await cavity(await tray());
    expect(await c.openAt(Z, NO_PACE)).toBe(1);
    expect(await c.openAt(neg(Z), NO_PACE)).toBe(-1);
    // 10° off the opening: the wall it leans to starts into its own material, and the floor under that wall is blocked.
    const u: Vec3 = [0, Math.sin(Math.PI / 18), Math.cos(Math.PI / 18)];
    const open = await c.openAt(u, NO_PACE);
    expect(open).toBeGreaterThan(OPEN_MIN);
    expect(open).toBeLessThan(1);
    expect(await c.openAt(neg(u), NO_PACE)).toBe(-open);
    expect(await c.openAt([Math.SQRT1_2, Math.SQRT1_2, 0], NO_PACE)).toBe(0);
  });

  it('is deterministic: the same points and the same answer on every run', async () => {
    const mesh = await binOnPlate();
    const [a, b] = [await cavity(mesh), await cavity(mesh)];
    expect({ K: a.K, dirs: a.dirs, E: a.E, open: a.open }).toEqual({ K: b.K, dirs: b.dirs, E: b.E, open: b.open });
  });

  it('paces every CAVITY_PACE samples and stops at any pace point (§4.4)', async () => {
    const mesh = await tray();
    let paces = 0;
    const c = await cavity(mesh, async () => void paces++);
    // The area pass 1; the samples ⌈2000 / 32⌉.
    expect(paces).toBe(1 + Math.ceil(CAVITY_SAMPLES / CAVITY_PACE));
    for (let k = 1; k <= paces; k++) {
      let n = 0;
      const stop: Pace = async () => {
        if (++n >= k) throw new Error('stopped');
      };
      await expect(cavity(mesh, stop), `pace ${k}`).rejects.toThrow('stopped');
    }
    // A direction outside D casts from the kept samples, paced; one of D reads the table.
    let asked = 0;
    await c.openAt([0, 0.6, 0.8], async () => void asked++);
    expect(asked).toBeGreaterThan(0);
    await expect(c.openAt([0, 0.6, 0.8], async () => Promise.reject(new Error('stopped')))).rejects.toThrow('stopped');
    asked = 0;
    await c.openAt(Z, async () => void asked++);
    expect(asked).toBe(0);
  });

  it('reads no file axis: E moves with the part, within 0.02, under 20 rigid motions', async () => {
    for (const mesh of [await tray(), await binOnPlate(), await trayDrafted()]) {
      const base = await cavity(mesh);
      for (const [k, m] of motions(mesh).entries()) {
        const got = await cavity(m.mesh);
        expect(Math.abs(got.K - base.K), `motion ${k}`).toBeLessThanOrEqual(0.02);
        expect(got.dirs.length, `motion ${k}`).toBe(base.dirs.length);
        for (const [i, d] of base.dirs.entries()) {
          const r = rot(m.R, d);
          const j = got.dirs.findIndex((e) => dot(e, r) > 1 - 1e-6);
          expect(j, `motion ${k} direction ${i}`).toBeGreaterThanOrEqual(0);
          expect(Math.abs((got.E[j] ?? NaN) - (base.E[i] ?? NaN)), `motion ${k} direction ${i}`).toBeLessThanOrEqual(0.02);
        }
      }
    }
  });
});
