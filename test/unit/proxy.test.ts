import { describe, expect, it } from 'vitest';
import { PROXY_ABOVE, PROXY_GRID, PROXY_MAX_VERTICES, renderProxy } from '../../src/geom/proxy';
import type { Proxy, TriMesh } from '../../src/geom/types';
import { bigMesh, boundsOf, gridCube, join, translated } from '../fixtures/gen';

const NO = async (): Promise<void> => {};
type Runs = { triStart: number; triCount: number }[];
const whole = (mesh: TriMesh): Runs => [{ triStart: 0, triCount: mesh.indices.length / 3 }];

/** What every proxy keeps: indices in range, three distinct corners, and no corner triple twice within a range. */
function problems({ positions, indices, ranges }: Proxy): string[] {
  const out: string[] = [];
  const vertices = positions.length / 3;
  for (const { triStart, triCount } of ranges) {
    const seen = new Set<string>();
    for (let t = triStart; t < triStart + triCount; t++) {
      const c = [indices[3 * t] ?? -1, indices[3 * t + 1] ?? -1, indices[3 * t + 2] ?? -1];
      if (c.some((v) => v < 0 || v >= vertices)) out.push(`triangle ${t} out of range`);
      if (new Set(c).size < 3) out.push(`triangle ${t} repeats a corner`);
      const key = c.sort((a, b) => a - b).join();
      if (seen.has(key)) out.push(`triangle ${t} repeats a triple`);
      seen.add(key);
    }
  }
  return out;
}

type Drawn = { triangles: string[]; ranges: Runs };

/** Where `proxy` differs from `want`: its triangle count, its ranges, and its first three triangles that differ. */
function differences({ positions, indices, ranges }: Proxy, want: Drawn): string[] {
  const out: string[] = [];
  const corner = (i: number): string => [...positions.subarray(3 * i, 3 * i + 3)].join();
  const count = indices.length / 3;
  if (count !== want.triangles.length) out.push(`${count} triangles, not ${want.triangles.length}`);
  if (JSON.stringify(ranges) !== JSON.stringify(want.ranges)) out.push('ranges differ');
  for (let t = 0; t < count && out.length < 5; t++) {
    const got = [0, 1, 2].map((k) => corner(indices[3 * t + k] ?? 0)).join(' ');
    if (got !== want.triangles[t]) out.push(`triangle ${t}: ${got}, not ${want.triangles[t]}`);
  }
  return out;
}

/**
 * The proxy by its definition, naively: cells keyed by string at `grid` cells per bbox diagonal, each the float64
 * mean of its vertices rounded to float32; a triangle over fewer than three cells, or over three its body has, dropped.
 */
function reference({ positions: P, indices: I }: TriMesh, bodies: Runs, grid: number): Drawn {
  const { min, max } = boundsOf({ positions: P, indices: I });
  const cell = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / grid || 1;
  const keyOf = (v: number): string =>
    [0, 1, 2].map((k) => Math.min(grid, Math.max(0, Math.floor(((P[3 * v + k] ?? 0) - (min[k] ?? 0)) / cell)))).join();
  const sums = new Map<string, [number, number, number, number]>();
  for (let v = 0; v < P.length / 3; v++) {
    const [x, y, z, n] = sums.get(keyOf(v)) ?? [0, 0, 0, 0];
    sums.set(keyOf(v), [x + (P[3 * v] ?? 0), y + (P[3 * v + 1] ?? 0), z + (P[3 * v + 2] ?? 0), n + 1]);
  }
  const mean = (key: string): string => {
    const [x, y, z, n] = sums.get(key) ?? [0, 0, 0, 0];
    return [x / n, y / n, z / n].map(Math.fround).join();
  };
  const triangles: string[] = [];
  const ranges: Runs = [];
  for (const { triStart, triCount } of bodies) {
    const seen = new Set<string>();
    const start = triangles.length;
    for (let t = triStart; t < triStart + triCount; t++) {
      const keys = [0, 1, 2].map((k) => keyOf(I[3 * t + k] ?? 0));
      const triple = [...keys].sort().join('|');
      if (new Set(keys).size < 3 || seen.has(triple)) continue;
      seen.add(triple);
      triangles.push(keys.map(mean).join(' '));
    }
    ranges.push({ triStart: start, triCount: triangles.length - start });
  }
  return { triangles, ranges };
}

/** m³ cubes of 6 mm on a 10 mm pitch, one body each: no two cubes share a cell at grid 400. */
function lattice(m: number): { mesh: TriMesh; bodies: Runs } {
  const unit = gridCube(1, 6);
  let mesh = unit;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      for (let k = 0; k < m; k++) if (i || j || k) mesh = join(mesh, translated(unit, [10 * i, 10 * j, 10 * k]));
    }
  }
  return { mesh, bodies: Array.from({ length: m ** 3 }, (_, c) => ({ triStart: 12 * c, triCount: 12 })) };
}

describe('geom/proxy', () => {
  it('draws big(2_000_002) with 591,780 triangles over 293,075 vertices at diag / 400', async () => {
    expect([PROXY_ABOVE, PROXY_GRID, PROXY_MAX_VERTICES]).toEqual([2_000_000, 400, 500_000]);
    const mesh = await bigMesh(2_000_002);
    const proxy = await renderProxy(mesh, whole(mesh), boundsOf(mesh), NO);
    expect(proxy.indices.length / 3).toBe(591_780);
    expect(proxy.positions.length / 3).toBe(293_075);
    expect(proxy.ranges).toEqual([{ triStart: 0, triCount: 591_780 }]);
    expect(problems(proxy)).toEqual([]);
  }, 30_000);

  it('places each proxy triangle on the means of its corners’ cells, in input order', async () => {
    const mesh = await bigMesh(10_002);
    const proxy = await renderProxy(mesh, whole(mesh), boundsOf(mesh), NO, 40);
    expect([proxy.indices.length / 3, proxy.positions.length / 3]).toEqual([4_853, 2_237]);
    expect(differences(proxy, reference(mesh, whole(mesh), 40))).toEqual([]);
  });

  it('keeps each body its own run, in body order', async () => {
    const cube = gridCube(8);
    const apart = join(cube, translated(cube, [300, 0, 0]));
    const bodies = [
      { triStart: 0, triCount: 768 },
      { triStart: 768, triCount: 768 },
    ];
    const proxy = await renderProxy(apart, bodies, boundsOf(apart), NO, 40);
    // Two bodies in the same place keep both runs whole: a triple is dropped only within its body.
    const same = join(cube, cube);
    const twice = await renderProxy(same, bodies, boundsOf(same), NO, 40);
    expect(proxy.ranges).toEqual(bodies);
    expect(proxy.positions.length / 3).toBe(772);
    expect(twice.ranges).toEqual(bodies);
    expect(twice.positions.length / 3).toBe(386);
    expect(problems(proxy)).toEqual([]);
    expect(problems(twice)).toEqual([]);
    // Two 0.3 mm cubes 1 m apart, each within one cell of 2.5 mm: neither keeps a triangle (session.test's guard).
    const tiny = gridCube(1, 0.3);
    const far = join(tiny, translated(tiny, [1000, 0, 0]));
    const none = await renderProxy(far, [{ triStart: 0, triCount: 12 }, { triStart: 12, triCount: 12 }], boundsOf(far), NO);
    expect([none.indices.length, none.positions.length]).toEqual([0, 0]);
    expect(none.ranges).toEqual([{ triStart: 0, triCount: 0 }, { triStart: 0, triCount: 0 }]);
  });

  it('halves the grid while more than maxVertices cells are occupied', async () => {
    const { mesh, bodies } = lattice(10);
    const full = await renderProxy(mesh, bodies, boundsOf(mesh), NO);
    expect(differences(full, reference(mesh, bodies, 400))).toEqual([]);
    expect([full.indices.length / 3, full.positions.length / 3]).toEqual([12_000, 8_000]);
    // The cap is inclusive: a cap of 8,000 keeps grid 400, and 7,999 halves it down to 25, the first with fewer cells.
    const at = await renderProxy(mesh, bodies, boundsOf(mesh), NO, PROXY_GRID, 8_000);
    expect(differences(at, reference(mesh, bodies, 400))).toEqual([]);
    const under = await renderProxy(mesh, bodies, boundsOf(mesh), NO, PROXY_GRID, 7_999);
    expect(differences(under, reference(mesh, bodies, 25))).toEqual([]);
    expect([under.indices.length / 3, under.positions.length / 3]).toEqual([2_250, 2_500]);
    let paces = 0;
    const capped = await renderProxy(mesh, bodies, boundsOf(mesh), async () => void paces++, PROXY_GRID, 400);
    // 8,000 cells at grids 400 to 50 and 3,375 at 25; 343 at 12. Each pass stops at its 401st cell, after one pace.
    expect(differences(capped, reference(mesh, bodies, 12))).toEqual([]);
    expect([capped.indices.length / 3, capped.positions.length / 3]).toEqual([1_344, 343]);
    expect(capped.ranges.filter((r) => r.triCount === 0)).toHaveLength(648);
    // Five stopped passes, then 2 (8,000 vertices) + 3 (12,000 triangles) + 1 (343 vertices out).
    expect(paces).toBe(11);
  });

  it('grows its tables past 32,768 cells and triangles', async () => {
    // The same 65,712 triangles twice in one body, every vertex a cell of its own.
    const cube = gridCube(74);
    const mesh = join(cube, cube);
    let paces = 0;
    const proxy = await renderProxy(mesh, whole(mesh), boundsOf(mesh), async () => void paces++, 1000);
    // 17 (65,716 vertices) + 16 (the cell table's rehash of 65,536 slots) + 33 (131,424 triangles) + 16 + 32 (the
    // triangle table's rehashes of 65,536 and 131,072 slots) + 9 (32,858 vertices out): every loop paces.
    expect(paces).toBe(123);
    expect(proxy.indices.length / 3).toBe(65_712);
    expect(proxy.positions.length / 3).toBe(32_858);
    expect(problems(proxy)).toEqual([]);
  });
});
