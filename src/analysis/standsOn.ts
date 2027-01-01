// The surface a slotted wall's plate stands on (DESIGN §8.1): the nearest flat level behind the wall slots were found
// in, kept only when the existing cut (build/removeMount.ts, §8.3) would not refuse to take off what is in front of
// it. The cut's refusals are restated here for the raw triangles, by its own formulas, so that the answer can be given
// without a manifold call: a rule changed there is changed here. Pure and paced, no manifold-3d and nothing of
// src/build, so it may run unasked on a part of any size and stop softly at any pace point (§4.4).
import { PACE_EVERY, type Pace } from '../geom/pace';
import { BEHIND_DIST, FLAT_EPS, HULL_CONTACT_DIST, MAX_REMOVED_FRACTION, MIN_WALL_AREA, REMOVE_MIN_VOLUME, SURFACE_LEVEL, WALL_DEG, WALL_DIST } from '../geom/tolerances';
import type { TriData } from '../geom/triData';
import type { Body, MarkedSurface, Plane, TriMesh } from '../geom/types';
import type { RemovalBlock } from '../rpc/protocol';
import { surfaceAt, type SurfaceCache } from './surface';

type Soup = Pick<TriMesh, 'positions' | 'indices' | 'bodyOfTri'>;

/** How far under the wall's area the cap must stay, as a share of that area. The cut measures its cap on the halves
 *  manifold-3d returns (the signed area of their triangles in the plane, `offPlane`) and the gate on the raw
 *  triangles: the same area, summed two ways, so where it equals the wall's each sum rounds its own way. Within this
 *  share the gate refuses, and the cut may then pass where nothing was offered, never the reverse. */
const CAP_MARGIN = 1e-5;

/** What the gate reads of the model: `ModelData.volume`, and each body's run with whether it is included and solid. */
export interface CutBasis {
  volume: number | null;
  bodies: readonly Pick<Body, 'triStart' | 'triCount' | 'included' | 'solid'>[];
}

/** The seed of the nearest level behind `wall`: among the included triangles within WALL_DEG of `wall.n`, binned by
 *  the height of their centre under the wall in steps of SURFACE_LEVEL, the bin nearest the wall that lies more than
 *  `behind` under it and holds MIN_WALL_AREA or more; its largest triangle, the lowest index on a tie. Null when
 *  there is none. Only that one level is tried: a deeper one is never looked at. */
export async function levelBehind(mesh: Soup, tris: Uint32Array, N: TriData, wall: Plane, behind: number, pace: Pace): Promise<number | null> {
  const { positions: P, indices: I } = mesh;
  const [nx, ny, nz] = wall.n;
  const cos = Math.cos((WALL_DEG * Math.PI) / 180);
  const s = (q: number): number => nx * (P[3 * q] ?? 0) + ny * (P[3 * q + 1] ?? 0) + nz * (P[3 * q + 2] ?? 0) - wall.d;
  /** Per bin (the level's height under the wall over SURFACE_LEVEL, rounded): its area, and its largest triangle. */
  const levels = new Map<number, { area: number; tri: number; most: number }>();
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    const area = N[4 * t + 3] ?? 0;
    if (area === 0 || (N[4 * t] ?? 0) * nx + (N[4 * t + 1] ?? 0) * ny + (N[4 * t + 2] ?? 0) * nz < cos) continue;
    const at = Math.round((s(I[3 * t] ?? 0) + s(I[3 * t + 1] ?? 0) + s(I[3 * t + 2] ?? 0)) / 3 / SURFACE_LEVEL);
    if (-at * SURFACE_LEVEL <= behind) continue;
    const level = levels.get(at);
    if (!level) levels.set(at, { area, tri: t, most: area });
    else {
      level.area += area;
      if (area > level.most || (area === level.most && t < level.tri)) [level.tri, level.most] = [t, area];
    }
  }
  let [nearest, seed]: [number, number | null] = [-Infinity, null];
  for (const [at, { area, tri }] of levels) if (area >= MIN_WALL_AREA && at > nearest) [nearest, seed] = [at, tri];
  return seed;
}

/** Why `cutAt` would refuse a cut of `cut`'s included bodies at `plane`, by its own rules and formulas (§8.3) on the
 *  raw triangles; null when none of them refuses. Never 'splits', and no status of the solid: those stay the cut's. */
export async function cutRefusal(mesh: Soup, plane: Plane, cut: CutBasis, pace: Pace): Promise<Exclude<RemovalBlock, 'splits'> | null> {
  const { positions: P, indices: I } = mesh;
  const [nx, ny, nz] = plane.n;
  const s = (q: number): number => nx * (P[3 * q] ?? 0) + ny * (P[3 * q + 1] ?? 0) + nz * (P[3 * q + 2] ?? 0) - plane.d;
  // A height within FLAT_EPS of the plane is in it: a face lying in the cut plane adds nothing to the cap, as the cut
  // measures its cap by the removed half's triangles within FLAT_EPS of the plane, signed by the plane's normal. The
  // sum below is signed by that normal too, and over a closed shell it is that cap's area: what the shell has past the
  // plane, seen along the normal, less what faces back.
  const flat = (h: number): number => (Math.abs(h) <= FLAT_EPS ? 0 : h);
  // The corners are taken from a point of the plane, so the cap itself adds no volume.
  const [ox, oy, oz] = [nx * plane.d, ny * plane.d, nz * plane.d];
  const wallCos = Math.cos((WALL_DEG * Math.PI) / 180);
  /** A triangle's corners from a point of the plane, and after them the corners of what is past the plane. */
  const X = new Float64Array(21);
  const H = new Float64Array(3);
  let [depth, wallArea, cap, removed] = [0, 0, 0, 0];
  let [open, whole] = [false, false];
  for (const body of cut.bodies) {
    if (!body.included) continue;
    let [reach, low, bodyCap, bodyRemoved] = [-Infinity, Infinity, 0, 0];
    for (let t = body.triStart; t < body.triStart + body.triCount; t++) {
      if ((t & (PACE_EVERY - 1)) === 0) await pace();
      const [a, b, c] = [I[3 * t] ?? 0, I[3 * t + 1] ?? 0, I[3 * t + 2] ?? 0];
      const [s0, s1, s2] = [s(a), s(b), s(c)];
      const [hi, lo] = [Math.max(s0, s1, s2), Math.min(s0, s1, s2)];
      if (hi > reach) reach = hi;
      if (lo < low) low = lo;
      for (const [j, q] of [a, b, c].entries()) [X[3 * j], X[3 * j + 1], X[3 * j + 2]] = [(P[3 * q] ?? 0) - ox, (P[3 * q + 1] ?? 0) - oy, (P[3 * q + 2] ?? 0) - oz];
      if (hi <= FLAT_EPS && lo >= -2 * WALL_DIST) {
        // The cut's own `facing`: the triangle's area when its normal is within WALL_DEG of n, float64.
        const [ux, uy, uz] = [(X[3] ?? 0) - (X[0] ?? 0), (X[4] ?? 0) - (X[1] ?? 0), (X[5] ?? 0) - (X[2] ?? 0)];
        const [vx, vy, vz] = [(X[6] ?? 0) - (X[0] ?? 0), (X[7] ?? 0) - (X[1] ?? 0), (X[8] ?? 0) - (X[2] ?? 0)];
        const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const len = Math.hypot(x, y, z);
        if (len > 0 && x * nx + y * ny + z * nz >= wallCos * len) wallArea += len / 2;
      }
      [H[0], H[1], H[2]] = [flat(s0), flat(s1), flat(s2)];
      if (Math.max(H[0] ?? 0, H[1] ?? 0, H[2] ?? 0) <= 0) continue;
      // The triangle clipped to the side that comes off: at most four corners, from 9 on in `X`, summed as a fan.
      let corners = 0;
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3;
        const [h0, h1] = [H[j] ?? 0, H[k] ?? 0];
        const [x0, y0, z0] = [X[3 * j] ?? 0, X[3 * j + 1] ?? 0, X[3 * j + 2] ?? 0];
        if (h0 >= 0) [X[9 + 3 * corners], X[10 + 3 * corners], X[11 + 3 * corners++]] = [x0, y0, z0];
        if ((h0 > 0 && h1 < 0) || (h0 < 0 && h1 > 0)) {
          const f = h0 / (h0 - h1);
          [X[9 + 3 * corners], X[10 + 3 * corners], X[11 + 3 * corners++]] = [x0 + f * ((X[3 * k] ?? 0) - x0), y0 + f * ((X[3 * k + 1] ?? 0) - y0), z0 + f * ((X[3 * k + 2] ?? 0) - z0)];
        }
      }
      const [qx, qy, qz] = [X[9] ?? 0, X[10] ?? 0, X[11] ?? 0];
      for (let j = 1; j + 1 < corners; j++) {
        const [ux, uy, uz] = [(X[9 + 3 * j] ?? 0) - qx, (X[10 + 3 * j] ?? 0) - qy, (X[11 + 3 * j] ?? 0) - qz];
        const [vx, vy, vz] = [(X[12 + 3 * j] ?? 0) - qx, (X[13 + 3 * j] ?? 0) - qy, (X[14 + 3 * j] ?? 0) - qz];
        const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        bodyCap += (x * nx + y * ny + z * nz) / 2;
        bodyRemoved += (qx * x + qy * y + qz * z) / 6;
      }
    }
    depth = Math.max(depth, reach);
    // The cut splits only a body that crosses, so only such a body adds to the cap and to what is removed.
    if (!(reach > BEHIND_DIST)) continue;
    if (!body.solid) open = true;
    // The cut's rule for what is kept: a half of which nothing stands more than FLAT_EPS under the plane is no half.
    if (low >= -FLAT_EPS) whole = true;
    cap += bodyCap;
    removed += bodyRemoved;
  }
  if (depth <= HULL_CONTACT_DIST) return 'nothing';
  if (open) return 'not-solid';
  if (whole) return 'removes-body';
  if (removed < REMOVE_MIN_VOLUME) return 'nothing';
  if (cut.volume === null || cap > wallArea * (1 - CAP_MARGIN) || removed > MAX_REMOVED_FRACTION * cut.volume) return 'too-much';
  return null;
}

/** The surface behind `wall` a cut at which is not refused by `cutRefusal`, as `surfaceAt` fits it; else null. */
export async function plateBack(mesh: Soup, tris: Uint32Array, N: TriData, wall: Plane, behind: number, cut: CutBasis, pace: Pace, fits?: SurfaceCache): Promise<MarkedSurface | null> {
  const seed = await levelBehind(mesh, tris, N, wall, behind, pace);
  if (seed === null) return null;
  const surface = await surfaceAt(mesh, tris, seed, pace, fits);
  return surface && (await cutRefusal(mesh, surface.plane, cut, pace)) === null ? surface : null;
}
