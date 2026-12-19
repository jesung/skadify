// Raster masks in a plane (DESIGN §6.6 fit probe; §6.7 adds the mount frame's): triangles scan-converted by cell
// centre, a summed-area table for O(1) rectangle counts, and the fit probe's sliding window. A hole, slot or cut-out is
// simply unset cells, so an open or non-manifold mesh rasterises as well as a solid.
import { PACE_EVERY, type Pace } from './pace';
import type { Mask2D, Rect, TriMesh, Vec3 } from './types';

/** A 2D frame in a plane: p ↦ ((p − o)·u, (p − o)·v), with u and v unit and orthogonal. */
export interface Basis2D {
  o: Vec3;
  u: Vec3;
  v: Vec3;
}

/** The empty mask of `cell` over [lo, hi], with one unset cell of margin on each side. */
export function maskOver(lo: readonly [number, number], hi: readonly [number, number], cell: number): Mask2D {
  const w = Math.max(1, Math.ceil((hi[0] - lo[0]) / cell)) + 2;
  const h = Math.max(1, Math.ceil((hi[1] - lo[1]) / cell)) + 2;
  return { x0: lo[0] - cell, z0: lo[1] - cell, cell, w, h, data: new Uint8Array(w * h) };
}

/** Cells rasterise tests between pace points within triangles: one triangle of a 2,000 mm face tests millions. */
export const PACE_CELLS = 1 << 18;

/**
 * A cell centre this fraction of a cell outside an edge counts as on it. A contact side of m + 0.5 cells puts a row of
 * centres exactly on its far edge, and the rounding of rigidly moved positions would otherwise decide that row (§6).
 */
export const EDGE_EPS = 1e-3;

/**
 * Sets each cell whose centre lies inside or on an edge (within EDGE_EPS of a cell) of one of triangles `tris` of the
 * mesh, projected by `basis`. Edge functions in Float64; a triangle whose projection has no area sets nothing. Row by
 * row, only the cells from one before the triangle's span to one after are tested, so a long sliver costs its own
 * cells, not its bounding box. Paces every PACE_EVERY triangles and every PACE_CELLS cells tested (each row adds its
 * cells tested plus one).
 */
export async function rasterise(
  mask: Mask2D,
  { positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>,
  tris: ArrayLike<number>,
  { o, u, v }: Basis2D,
  pace: Pace,
): Promise<void> {
  const { x0, z0, cell, w, h, data } = mask;
  const eps = EDGE_EPS * cell;
  const xy = new Float64Array(6);
  const span = new Float64Array(2);
  let cells = 0;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      const [x, y, z] = [(P[q] ?? 0) - o[0], (P[q + 1] ?? 0) - o[1], (P[q + 2] ?? 0) - o[2]];
      xy[2 * j] = x * u[0] + y * u[1] + z * u[2];
      xy[2 * j + 1] = x * v[0] + y * v[1] + z * v[2];
    }
    const [ax = 0, az = 0, bx = 0, bz = 0, cx = 0, cz = 0] = xy;
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (area === 0) continue;
    const s = area > 0 ? 1 : -1;
    // An edge function is the edge's length times the signed distance, so each edge's tolerance scales with it.
    const [eAB, eBC, eCA] = [-eps * Math.hypot(bx - ax, bz - az), -eps * Math.hypot(cx - bx, cz - bz), -eps * Math.hypot(ax - cx, az - cz)];
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - eps - x0) / cell - 0.5));
    const i1 = Math.min(w - 1, Math.floor((Math.max(ax, bx, cx) + eps - x0) / cell - 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - eps - z0) / cell - 0.5));
    const j1 = Math.min(h - 1, Math.floor((Math.max(az, bz, cz) + eps - z0) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const pz = z0 + (j + 0.5) * cell;
      // The triangle's span on this row: where its edges cross z = pz, each crossing clamped to its edge. In place: a
      // fan of slivers costs a few rows each, and an array per row doubled that.
      span[0] = Infinity;
      span[1] = -Infinity;
      widen(span, ax, az, bx, bz, pz, eps);
      widen(span, bx, bz, cx, cz, pz, eps);
      widen(span, cx, cz, ax, az, pz, eps);
      const xl = span[0] ?? 0;
      const xr = span[1] ?? 0;
      const lo = Math.max(i0, Math.ceil((xl - x0) / cell - 0.5) - 1);
      const hi = Math.min(i1, Math.floor((xr - x0) / cell - 0.5) + 1);
      cells += Math.max(0, hi - lo + 1) + 1;
      if (cells >= PACE_CELLS) {
        cells = 0;
        await pace();
      }
      for (let i = lo; i <= hi; i++) {
        const px = x0 + (i + 0.5) * cell;
        if (
          s * ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) >= eAB &&
          s * ((cx - bx) * (pz - bz) - (cz - bz) * (px - bx)) >= eBC &&
          s * ((ax - cx) * (pz - cz) - (az - cz) * (px - cx)) >= eCA
        ) {
          data[j * w + i] = 1;
        }
      }
    }
  }
}

/** Widens `span` by where edge p–q crosses z = pz, clamped to the edge (both ends when it lies along the row); not at all when the row misses it by more than eps. */
function widen(span: Float64Array, px: number, pz0: number, qx: number, qz: number, pz: number, eps: number): void {
  if (pz < Math.min(pz0, qz) - eps || pz > Math.max(pz0, qz) + eps) return;
  const x = qz === pz0 ? px : px + Math.min(1, Math.max(0, (pz - pz0) / (qz - pz0))) * (qx - px);
  const y = qz === pz0 ? qx : x;
  span[0] = Math.min(span[0] ?? 0, x, y);
  span[1] = Math.max(span[1] ?? 0, x, y);
}

/** The summed-area table of a mask: entry j·(w + 1) + i counts the set cells in columns below i and rows below j. */
export async function summedArea({ w, h, data }: Mask2D, pace: Pace): Promise<Uint32Array> {
  const sat = new Uint32Array((w + 1) * (h + 1));
  for (let j = 0; j < h; j++) {
    await pace(); // a row is at most FIT_MAX_CELLS + 2 cells
    let row = 0;
    for (let i = 0; i < w; i++) {
      row += data[j * w + i] ?? 0;
      sat[(j + 1) * (w + 1) + i + 1] = (sat[j * (w + 1) + i + 1] ?? 0) + row;
    }
  }
  return sat;
}

/** The set cells in columns [i0, i1) and rows [j0, j1), from the mask's summed-area table and width. */
export function countIn(sat: Uint32Array, w: number, i0: number, j0: number, i1: number, j1: number): number {
  const W = w + 1;
  return (sat[j1 * W + i1] ?? 0) - (sat[j0 * W + i1] ?? 0) - (sat[j1 * W + i0] ?? 0) + (sat[j0 * W + i0] ?? 0);
}

/**
 * Whether a rw × rh mm rectangle, axis-aligned in the mask, in either orientation, has a cell-aligned position whose
 * window holds at least `fill` of the rectangle's own area in set cells (§6.6 fit probe). A side of s mm covers
 * ceil(s / cell) cells, so the window can be up to a cell longer than the rectangle; the count needed is
 * ceil(fill · rw · rh / cell²), from the rectangle, not the window, or the rounding would use up the tolerance (a
 * 48.6 mm side on a 48 mm back is 98.8 % in contact). The 1e-9 keeps a product that rounding puts a hair above an
 * integer (0.98 · 50) from asking for one cell more. A window longer than the mask counts the mask's whole length, as
 * the cells beyond it are unset: a contact's mask has one cell of margin, so a 46 mm contact's is 48 cells, one short
 * of 48.6 mm's 49, and a skip there would make the fit hang on whether rounding put the side a hair above 46.
 */
export async function fitsIn(mask: Mask2D, sat: Uint32Array, [rw, rh]: readonly [number, number], fill: number, pace: Pace): Promise<boolean> {
  const { w, h, cell } = mask;
  const need = Math.ceil((fill * rw * rh) / (cell * cell) - 1e-9);
  for (const [a, b] of [[rw, rh], [rh, rw]] as const) {
    const cw = Math.min(w, Math.ceil(a / cell - 1e-9));
    const ch = Math.min(h, Math.ceil(b / cell - 1e-9));
    if (cw * ch < need) continue;
    for (let j = 0; j + ch <= h; j++) {
      await pace();
      for (let i = 0; i + cw <= w; i++) if (countIn(sat, w, i, j, i + cw, j + ch) >= need) return true;
    }
  }
  return false;
}

/**
 * The chamfer distance transform of a mask (§6.7 distanceToEdge): 0 on unset cells; on a set cell, the distance from its
 * centre to the nearest unset cell's centre as a two-pass (1, √2)·cell chamfer gives it, which never underestimates the
 * Euclidean distance and overestimates it by under 8.25 %. Cells outside the mask count as unset (a contact mask has a
 * cell of unset margin). Paced per row.
 */
export async function distanceToEdge({ w, h, cell, data }: Mask2D, pace: Pace): Promise<Float32Array> {
  const dt = new Float32Array(w * h);
  const a = cell;
  const b = cell * Math.SQRT2;
  const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= w || j >= h ? 0 : (dt[j * w + i] ?? 0));
  for (let k = 0; k < w * h; k++) dt[k] = data[k] ? Infinity : 0;
  for (let j = 0; j < h; j++) {
    await pace();
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!data[k]) continue;
      dt[k] = Math.min(dt[k] ?? 0, at(i - 1, j) + a, at(i, j - 1) + a, at(i - 1, j - 1) + b, at(i + 1, j - 1) + b);
    }
  }
  for (let j = h - 1; j >= 0; j--) {
    await pace();
    for (let i = w - 1; i >= 0; i--) {
      const k = j * w + i;
      if (!data[k]) continue;
      dt[k] = Math.min(dt[k] ?? 0, at(i + 1, j) + a, at(i, j + 1) + a, at(i + 1, j + 1) + b, at(i - 1, j + 1) + b);
    }
  }
  return dt;
}

/** The cells whose centres lie in `rect` (closed), as columns [i0, i1) and rows [j0, j1); not clipped to the mask. */
export function rectCells({ x0, z0, cell }: Mask2D, rect: Rect): { i0: number; j0: number; i1: number; j1: number } {
  return {
    i0: Math.ceil((rect.x0 - x0) / cell - 0.5),
    i1: Math.floor((rect.x1 - x0) / cell - 0.5) + 1,
    j0: Math.ceil((rect.z0 - z0) / cell - 0.5),
    j1: Math.floor((rect.z1 - z0) / cell - 0.5) + 1,
  };
}

/** The cells whose centres lie in `rect`, and how many of them are set; cells outside the mask count, unset. */
export function rectFill(mask: Mask2D, sat: Uint32Array, rect: Rect): { set: number; total: number } {
  const { i0, j0, i1, j1 } = rectCells(mask, rect);
  const total = Math.max(0, i1 - i0) * Math.max(0, j1 - j0);
  if (total === 0) return { set: 0, total };
  const ci0 = Math.max(0, i0);
  const cj0 = Math.max(0, j0);
  const ci1 = Math.min(mask.w, i1);
  const cj1 = Math.min(mask.h, j1);
  const set = ci1 > ci0 && cj1 > cj0 ? countIn(sat, mask.w, ci0, cj0, ci1, cj1) : 0;
  return { set, total };
}

/** The smallest `dt` over the perimeter cells of `rect`'s cells (§6.8 margin); cells outside the mask count 0. */
export function perimeterMin(dt: Float32Array, mask: Mask2D, rect: Rect): number {
  const { i0, j0, i1, j1 } = rectCells(mask, rect);
  if (i1 <= i0 || j1 <= j0) return 0;
  const { w, h } = mask;
  const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= w || j >= h ? 0 : (dt[j * w + i] ?? 0));
  let min = Infinity;
  for (let i = i0; i < i1; i++) min = Math.min(min, at(i, j0), at(i, j1 - 1));
  for (let j = j0; j < j1; j++) min = Math.min(min, at(i0, j), at(i1 - 1, j));
  return min;
}
