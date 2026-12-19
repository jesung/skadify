// Point lattices (DESIGN §5, §6.8 step 1, §11.2).
import { describe, expect, it } from 'vitest';
import { indicesOf, offsets, type Points, reduce, rowsIn, siteAt, sitesIn } from '../../src/systems/lattice';
import { SKADIS } from '../../src/systems/skadis';
import type { Vec2 } from '../../src/geom/types';
import { mulberry32 } from '../fixtures/gen';

const L = SKADIS.lattice as Points;
const RECT = { x0: -100, z0: -70, x1: 90, z1: 80 };
const key = (s: { x: number; z: number }): string => `${(s.x + 0).toFixed(9)},${(s.z + 0).toFixed(9)}`;

describe('systems/lattice (§5, §6.8)', () => {
  it('Skadis sites lie where (x − t.x)/20 + (z − t.z)/20 is even', () => {
    const t: Vec2 = [13.5, 7];
    const sites = sitesIn(L, t, RECT);
    expect(sites.length).toBeGreaterThan(30);
    for (const s of sites) {
      const k = (s.x - t[0]) / 20 + (s.z - t[1]) / 20;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);
      expect(Math.abs(Math.round(k) % 2)).toBe(0);
      expect(siteAt(L, t, [s.i, s.j])).toEqual([s.x, s.z]);
      expect(indicesOf(L, t, [s.x, s.z])).toEqual([s.i, s.j]);
    }
  });

  it('reduce is idempotent and lands in the domain', () => {
    const r = mulberry32(3);
    const ts: Vec2[] = [[-1e-12, 20 - 1e-12], [40 - 1e-12, -0], [-0, -40], [80, 20]];
    for (let k = 0; k < 196; k++) ts.push([(r() - 0.5) * 400, (r() - 0.5) * 400]);
    for (const t of ts) {
      const u = reduce(t, L);
      expect(reduce(u, L)).toEqual(u);
      expect(u[0]).toBeGreaterThanOrEqual(0);
      expect(u[0]).toBeLessThan(40);
      expect(u[1]).toBeGreaterThanOrEqual(0);
      expect(u[1]).toBeLessThan(20);
      expect(Object.is(u[0], -0) || Object.is(u[1], -0)).toBe(false);
    }
  });

  it('periodicity: the site set of t is that of t reduced', () => {
    for (const t of [[57.5, -33] as Vec2, [-12, 41.5] as Vec2]) {
      const a = sitesIn(L, t, RECT).map(key).sort();
      const b = sitesIn(L, reduce(t, L), RECT).map(key).sort();
      expect(a).toEqual(b);
    }
  });

  it('offsets: the 80 × 40 grid, then the alignment offsets, no duplicates', () => {
    // The anchor 0 puts columns and midpoints at 0, 10, 20 and 30, all on the 0.5 grid already.
    expect(offsets(L, [0])).toHaveLength(3200);
    const off = offsets(L, [0, 3.3]);
    expect(off.length).toBeLessThanOrEqual(3360);
    expect(off.length).toBe(3200 + 4 * 40);
    expect(new Set(off.map(([x, z]) => `${x},${z}`)).size).toBe(off.length);
    expect(off).toContainEqual([20, 0]);
    expect(off.slice(3200).every(([x]) => [3.3, 33.3, 23.3, 13.3].some((v) => Math.abs(x - v) < 1e-9))).toBe(true);
  });

  it('sitesIn orders by z descending, then x ascending; rowsIn lists the rows', () => {
    const t: Vec2 = [20, 0];
    const sites = sitesIn(L, t, { x0: -50, z0: -30, x1: 50, z1: 30 });
    expect(sites.map((s) => [s.x, s.z])).toEqual([
      [-40, 20], [0, 20], [40, 20],
      [-20, 0], [20, 0],
      [-40, -20], [0, -20], [40, -20],
    ]);
    expect(rowsIn(L, t, { x0: -50, z0: -30, x1: 50, z1: 30 })).toEqual([20, 0, -20]);
  });
});
