// Point lattices (DESIGN §5, §6.8 step 1): sites s = t + i·a + j·b in W's (x, z), the offset t reduced to the
// fundamental domain. Every v1 point lattice has a.z = 0: rows are the multiples of b.z.
import { OFFSET_STEP } from '../geom/tolerances';
import type { Rect, Vec2 } from '../geom/types';
import type { Lattice } from './types';

export type Points = Extract<Lattice, { kind: 'points' }>;
export interface Site {
  i: number;
  j: number;
  x: number;
  z: number;
}

const EPS = 1e-9;

/** `v` modulo `d` in [0, d): within EPS of d becomes 0, and −0 becomes 0, so reducing twice changes nothing. */
function mod(v: number, d: number): number {
  let r = v - Math.floor(v / d) * d;
  if (r >= d - EPS || r < 0) r = 0;
  return r + 0;
}

/** `t` reduced to the lattice's fundamental domain. */
export function reduce(t: Vec2, L: Points): Vec2 {
  return [mod(t[0], L.domain[0]), mod(t[1], L.domain[1])];
}

export function siteAt(L: Points, t: Vec2, [i, j]: Vec2): Vec2 {
  return [t[0] + i * L.a[0] + j * L.b[0] + 0, t[1] + i * L.a[1] + j * L.b[1] + 0];
}

/** The indices (i, j) of the site at (x, z), rounded. */
export function indicesOf(L: Points, t: Vec2, [x, z]: Vec2): Vec2 {
  const j = Math.round((z - t[1]) / L.b[1]);
  return [Math.round((x - t[0] - j * L.b[0]) / L.a[0]) + 0, j + 0];
}

function assertRows(L: Points): void {
  if (L.a[1] !== 0 || L.b[1] <= 0 || L.a[0] <= 0) throw new Error('lattice: a.z must be 0, and a.x and b.z positive');
}

/** The row indices j whose z lies in [z0, z1]. */
function rowRange(L: Points, t: Vec2, z0: number, z1: number): [number, number] {
  return [Math.ceil((z0 - t[1]) / L.b[1] - EPS), Math.floor((z1 - t[1]) / L.b[1] + EPS)];
}

/** Every site in `rect` (closed, EPS-tolerant), by z descending, then x ascending. */
export function sitesIn(L: Points, t: Vec2, rect: Rect): Site[] {
  assertRows(L);
  const out: Site[] = [];
  const [j0, j1] = rowRange(L, t, rect.z0, rect.z1);
  for (let j = j1; j >= j0; j--) {
    const x0 = t[0] + j * L.b[0];
    const i0 = Math.ceil((rect.x0 - x0) / L.a[0] - EPS);
    const i1 = Math.floor((rect.x1 - x0) / L.a[0] + EPS);
    for (let i = i0; i <= i1; i++) out.push({ i, j, x: x0 + i * L.a[0], z: t[1] + j * L.b[1] });
  }
  return out;
}

/** The z of every row through `rect`, descending. */
export function rowsIn(L: Points, t: Vec2, rect: Rect): number[] {
  assertRows(L);
  const [j0, j1] = rowRange(L, t, rect.z0, rect.z1);
  const out: number[] = [];
  for (let j = j1; j >= j0; j--) out.push(t[1] + j * L.b[1]);
  return out;
}

/**
 * §6.8 step 1: the OFFSET_STEP grid over the domain (x-major), then the alignment offsets: for each anchor X,
 * t.x = X − k·h reduced for every k < a.x / h, with h half the column pitch across rows (b.x / 2, or a.x / 2 when the
 * rows are not staggered): a site column, or the midpoint between two, on X. Crossed with the grid's z values. Offsets
 * within EPS of one already listed are dropped. Skadis: 3,200 + at most 2 × 4 × 40.
 */
export function offsets(L: Points, anchorsX: readonly number[]): Vec2[] {
  const nx = Math.round(L.domain[0] / OFFSET_STEP);
  const nz = Math.round(L.domain[1] / OFFSET_STEP);
  const out: Vec2[] = [];
  const seen = new Set<string>();
  const key = (x: number, z: number): string => `${Math.round(x / EPS)},${Math.round(z / EPS)}`;
  const push = (t: Vec2): void => {
    const k = key(t[0], t[1]);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) push([a * OFFSET_STEP, b * OFFSET_STEP]);
  for (const X of anchorsX) {
    const h = (L.b[0] > 0 ? L.b[0] : L.a[0]) / 2;
    for (let k = 0; k < Math.round(L.a[0] / h); k++) {
      const tx = reduce([X - k * h, 0], L)[0];
      for (let b = 0; b < nz; b++) push([tx, b * OFFSET_STEP]);
    }
  }
  return out;
}
