// The flat surface a part's old connectors stand on (DESIGN §8.3): the wall under a picked triangle, fitted so that a
// cut on its plane shaves none of it, and the card's list of walls with something sticking out of them. Pure and
// paced, no manifold-3d. Not detection: what runs unasked is analysis/detectMount.ts (§8.1; asked for the part the
// seat card shows by app/foundMount.ts), which shares the list's binning (`wallLevels`) and fits what it finds with
// `surfaceAt`. Every answer is previewed before a cut. What the fits are made from can be kept for one model
// (`SurfaceCache`): one cache belongs to one mesh and one set of included triangles, and changes no answer.
import { adjacency } from '../geom/adjacency';
import { triNormal } from '../geom/contact';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { BEHIND_DIST, MIN_WALL_AREA, SURFACE_LEVEL, SURFACE_MIN_DEPTH, SURFACE_NORMALS, SURFACES, WALL_DEG, WALL_DIST } from '../geom/tolerances';
import { triData, type TriData } from '../geom/triData';
import type { MarkedSurface, TriMesh, Vec3 } from '../geom/types';

type Soup = Pick<TriMesh, 'positions' | 'indices' | 'bodyOfTri'>;

const DEG = Math.PI / 180;
const WALL_COS = Math.cos(WALL_DEG * DEG);
/** §8.3 the list's repeats: two fits are one surface when their normals are within this (degrees) and their offsets
 *  within WALL_DIST. */
const SAME_DEG = 1;
/** A surface with more than this share of the included area past it is a section through the part. It bounds two
 *  different quantities: for the list (§8.3), the area of the triangles whose centroid is beyond the surface; for the
 *  scan (§8.1), the area of the triangles whose highest vertex is past the wall. */
export const MAX_BEYOND = 0.5;
/** §8.3 the list's normal cells: 1° wide on each face of the cube map, −45° to 45°. */
const CELLS = 91;

/** What every fit on one model state shares: the triangles' normals and areas, their edge neighbours, and which are included. */
interface Basis {
  mesh: Soup;
  tris: Uint32Array;
  data: TriData;
  neighbors: Int32Array;
  included: Uint8Array;
}

async function basisOf(mesh: Soup, tris: Uint32Array, pace: Pace): Promise<Basis> {
  const data = await triData(mesh, pace);
  const { neighbors } = await adjacency(mesh.indices, mesh.positions.length / 3, mesh.bodyOfTri ?? null, pace);
  const included = new Uint8Array(mesh.indices.length / 3);
  for (let k = 0; k < tris.length; k++) included[tris[k] ?? 0] = 1;
  return { mesh, tris, data, neighbors, included };
}

/**
 * What a session keeps of one model object for §8.3's fits, so that they are worked out once: the basis, the list's
 * levels, each fit by its seed triangle, and the list. Every entry is a pure function of the mesh and the included
 * triangles the cache was first read with, so an answer is the same with it and without; a model that changes is a new
 * object and gets a new cache (workers/session.ts). At most 33 bytes per triangle of the mesh (the normals and areas
 * 16, the edge neighbours 12, the included flags 1, the included triangles' ids 4), held while the model is.
 */
export interface SurfaceCache {
  /** The mesh and the number of included triangles the cache was first read with: it answers for no other. */
  of: { mesh: Soup; count: number } | null;
  /** Built by the first fit asked for. */
  basis: Basis | null;
  /** `wallLevels`' rows and total, as the list reads them; set by the list or by analysis/existing.ts, whichever is first. */
  levels: Pick<WallLevels, 'levels' | 'total'> | null;
  /** `fit`'s answer by seed triangle. */
  fits: Map<number, MarkedSurface | null>;
  /** `surfaces`' answer. */
  list: MarkedSurface[] | null;
}

export const surfaceCache = (): SurfaceCache => ({ of: null, basis: null, levels: null, fits: new Map(), list: null });

/** `cache`, for `mesh` and `tris`: a cache read with another mesh or another count of included triangles is a bug. */
export function cacheFor(cache: SurfaceCache, mesh: Soup, tris: Uint32Array): SurfaceCache {
  cache.of ??= { mesh, count: tris.length };
  if (cache.of.mesh !== mesh || cache.of.count !== tris.length) throw new Error('A surface cache was read with another model.');
  return cache;
}

/** An answer of its own: what is handed out is never the object the cache keeps. */
const copyOf = ({ plane: { n, d }, area, depth }: MarkedSurface): MarkedSurface => ({ plane: { n: [n[0], n[1], n[2]], d }, area, depth });

/** `fit` from `seed` on the basis of `mesh` and `tris`, through `cache`: the basis is built once and a seed fitted once. */
async function fitted(cache: SurfaceCache, mesh: Soup, tris: Uint32Array, seed: number, pace: Pace): Promise<MarkedSurface | null> {
  let found = cacheFor(cache, mesh, tris).fits.get(seed);
  if (found === undefined) {
    cache.basis ??= await basisOf(mesh, tris, pace);
    found = await fit(cache.basis, seed, pace);
    cache.fits.set(seed, found);
  }
  return found && copyOf(found);
}

/** Sums of triangles in float64: Σ area · normal (the vector area), Σ area · centroid, Σ area. */
class Sums {
  readonly normal: Vec3 = [0, 0, 0];
  readonly centre: Vec3 = [0, 0, 0];
  area = 0;

  add({ positions: P, indices: I }: Soup, t: number): void {
    const [a, b, c] = [3 * (I[3 * t] ?? 0), 3 * (I[3 * t + 1] ?? 0), 3 * (I[3 * t + 2] ?? 0)];
    const [ax, ay, az] = [P[a] ?? 0, P[a + 1] ?? 0, P[a + 2] ?? 0];
    const [bx, by, bz] = [P[b] ?? 0, P[b + 1] ?? 0, P[b + 2] ?? 0];
    const [cx, cy, cz] = [P[c] ?? 0, P[c + 1] ?? 0, P[c + 2] ?? 0];
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const [x, y, z] = [(uy * vz - uz * vy) / 2, (uz * vx - ux * vz) / 2, (ux * vy - uy * vx) / 2];
    const area = Math.hypot(x, y, z);
    this.normal[0] += x;
    this.normal[1] += y;
    this.normal[2] += z;
    this.centre[0] += (area * (ax + bx + cx)) / 3;
    this.centre[1] += (area * (ay + by + cy)) / 3;
    this.centre[2] += (area * (az + bz + cz)) / 3;
    this.area += area;
  }

  /** The area-weighted mean normal, unit; null when the sum has no direction. */
  mean(): Vec3 | null {
    const len = Math.hypot(...this.normal);
    // + 0: a −0 component reads as 0, so a wall square to an axis gives that axis exactly.
    return len > 0 ? [this.normal[0] / len + 0, this.normal[1] / len + 0, this.normal[2] / len + 0] : null;
  }
}

/**
 * §8.3's fit from triangle `seed`. Grow: from the seed over edge neighbours whose normal is within WALL_DEG of the
 * running area-weighted mean normal (one triangle's plane does not span a wall that is flat only to tolerance).
 * Gather: every included triangle, adjacent or not, within WALL_DEG of the grown region's normal and with its three
 * vertices within WALL_DIST of its mean plane (a wall the connectors cut in two is one wall). Refit: the normal is the
 * group's area-weighted mean and d the largest n·v over the group's vertices, so the wall lies wholly on the kept side
 * of the plane and a cut there shaves none of it. Null when the seed has no area or the group is under MIN_WALL_AREA.
 */
async function fit({ mesh, tris, data: N, neighbors, included }: Basis, seed: number, pace: Pace): Promise<MarkedSurface | null> {
  const { positions: P, indices: I } = mesh;
  if ((N[4 * seed + 3] ?? 0) === 0) return null;
  const within = (t: number, n: Vec3, len: number): boolean => (N[4 * t] ?? 0) * n[0] + (N[4 * t + 1] ?? 0) * n[1] + (N[4 * t + 2] ?? 0) * n[2] >= WALL_COS * len;

  const grown = new Sums();
  const seen = new Uint8Array(I.length / 3);
  const queue = [seed];
  seen[seed] = 1;
  grown.add(mesh, seed);
  for (let head = 0; head < queue.length; head++) {
    if ((head & (PACE_EVERY - 1)) === 0) await pace();
    const t = queue[head] ?? 0;
    for (let k = 0; k < 3; k++) {
      const u = neighbors[3 * t + k] ?? -1;
      // A triangle refused now stays unseen: the mean it is tried against again, from another edge, has moved on.
      if (u < 0 || seen[u] || !included[u] || !within(u, grown.normal, Math.hypot(...grown.normal))) continue;
      seen[u] = 1;
      grown.add(mesh, u);
      queue.push(u);
    }
  }
  const n0 = grown.mean();
  if (!n0) return null;
  const dMean = (n0[0] * grown.centre[0] + n0[1] * grown.centre[1] + n0[2] * grown.centre[2]) / grown.area;

  const off = (q: number, n: Vec3): number => n[0] * (P[3 * q] ?? 0) + n[1] * (P[3 * q + 1] ?? 0) + n[2] * (P[3 * q + 2] ?? 0);
  const group = new Sums();
  const members: number[] = [];
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    if ((N[4 * t + 3] ?? 0) === 0 || !within(t, n0, 1)) continue;
    if (Math.abs(off(I[3 * t] ?? 0, n0) - dMean) > WALL_DIST || Math.abs(off(I[3 * t + 1] ?? 0, n0) - dMean) > WALL_DIST) continue;
    if (Math.abs(off(I[3 * t + 2] ?? 0, n0) - dMean) > WALL_DIST) continue;
    group.add(mesh, t);
    members.push(t);
  }
  const n = group.mean();
  if (!n || group.area < MIN_WALL_AREA) return null;
  let d = -Infinity;
  for (let k = 0; k < members.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = members[k] ?? 0;
    d = Math.max(d, off(I[3 * t] ?? 0, n), off(I[3 * t + 1] ?? 0, n), off(I[3 * t + 2] ?? 0, n));
  }
  let top = d;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    top = Math.max(top, off(I[3 * t] ?? 0, n), off(I[3 * t + 1] ?? 0, n), off(I[3 * t + 2] ?? 0, n));
  }
  return { plane: { n, d }, area: group.area, depth: top - d };
}

/**
 * The flat surface picked triangle `tri` (one of the included triangles `tris`) lies on, for a cut that takes off what
 * stands out of it (§8.3): not the triangle's own plane and not its normal's support plane (analyze.planeAt's answer,
 * the connectors' tips). Null when the triangle has no area or its wall is under MIN_WALL_AREA: the spot is not on a
 * flat surface. With `cache` (one mesh and one set of included triangles: `SurfaceCache`) the basis is built once and
 * the seed's fit is kept; without one, one basis and one fit, and nothing kept. The answer is the same.
 */
export async function surfaceAt(mesh: Soup, tris: Uint32Array, tri: number, pace: Pace, cache?: SurfaceCache): Promise<MarkedSurface | null> {
  if (!triNormal(mesh, tri)) return null;
  return fitted(cache ?? surfaceCache(), mesh, tris, tri, pace);
}

/** The cell of a unit normal: the cube-map face of its largest component and, on it, the two other components' angles
 *  in whole degrees, so an axis direction is the centre of its cell and no cell has a pole. */
function cellOf(x: number, y: number, z: number): number {
  const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)];
  let face: number;
  let [m, a, b] = [ax, y, z];
  if (ax >= ay && ax >= az) face = x > 0 ? 0 : 1;
  else if (ay >= az) [face, m, a, b] = [y > 0 ? 2 : 3, ay, z, x];
  else [face, m, a, b] = [z > 0 ? 4 : 5, az, x, y];
  const i = Math.round(Math.atan2(a, m) / DEG) + (CELLS - 1) / 2;
  const j = Math.round(Math.atan2(b, m) / DEG) + (CELLS - 1) / 2;
  return (face * CELLS + i) * CELLS + j;
}

/** One level of one normal cell (§8.3 the list, §8.1 the scan's candidate walls). */
export interface WallLevel {
  /** The level's number among every level made, the value `levelOfTri` holds for its triangles. */
  id: number;
  area: number;
  /** The level's largest triangle, the lowest id among equals. */
  tri: number;
  triArea: number;
  /** Σ area · normal over the level's triangles: its area-weighted mean normal, not yet unit. */
  normal: Vec3;
}

/** `wallLevels`' answer. */
export interface WallLevels {
  /** For each of the SURFACE_NORMALS heaviest cells in turn, heaviest first, its two heaviest levels, heavier first. */
  levels: WallLevel[];
  /** For each of the heaviest cells in turn, its outermost level of at least MIN_WALL_AREA; none for a cell without one. */
  outer: WallLevel[];
  /** Per included triangle (by its place in `tris`): the `id` of its level, kept or not; −1 for a triangle of no area
   *  or of a cell that is not among the heaviest. */
  levelOfTri: Int32Array;
  /** The included area. */
  total: number;
}

/** What the finds of §8.1 read of a part before anything else, built once when both are asked for
 *  (analysis/existing.ts): the mesh's `triData` and the included triangles' `wallLevels`. Read only. */
export interface WallBasis {
  N: TriData;
  levels: WallLevels;
  /** The session's cache of the model's fits, when it keeps one: the finds fit their walls through it. */
  fits?: SurfaceCache;
}

/**
 * The binning and levelling §8.3's list and §8.1's scan share. The included area is binned by normal (`cellOf`); in
 * each of the SURFACE_NORMALS heaviest cells the triangles are levelled by their centroid's offset along the cell's
 * mean normal in steps of SURFACE_LEVEL, and the two heaviest levels are kept. No level of `levels` is refused for its
 * area here: the list's fit and the scan each apply MIN_WALL_AREA themselves. `outer` is each cell's level furthest
 * along its normal among those of MIN_WALL_AREA or more: the face a recess is cut into may be lighter than the
 * recess's floor and than the face behind it (§8.1, analysis/recess.ts). `N` is the mesh's `triData`.
 */
export async function wallLevels({ positions: P, indices: I }: Soup, tris: Uint32Array, N: TriData, pace: Pace): Promise<WallLevels> {
  const cells = new Map<number, { key: number; area: number; sum: Vec3; levels: Map<number, WallLevel> }>();
  const cellOfTri = new Uint32Array(tris.length);
  let total = 0;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    const area = N[4 * t + 3] ?? 0;
    if (area === 0) continue;
    const [x, y, z] = [N[4 * t] ?? 0, N[4 * t + 1] ?? 0, N[4 * t + 2] ?? 0];
    const key = cellOf(x, y, z);
    cellOfTri[k] = key + 1; // 0: a triangle of no area
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { key, area: 0, sum: [0, 0, 0], levels: new Map() }));
    cell.area += area;
    cell.sum[0] += area * x;
    cell.sum[1] += area * y;
    cell.sum[2] += area * z;
    total += area;
  }
  // At most 6 · 91² cells, whatever the mesh: a plain sort.
  const heaviest = [...cells.values()].sort((a, b) => b.area - a.area || a.key - b.key).slice(0, SURFACE_NORMALS);
  const chosen = new Map(heaviest.map((cell) => [cell.key, cell]));
  for (const cell of heaviest) {
    const len = Math.hypot(...cell.sum);
    cell.sum = [cell.sum[0] / len, cell.sum[1] / len, cell.sum[2] / len];
  }
  const levelOfTri = new Int32Array(tris.length).fill(-1);
  let made = 0;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const cell = chosen.get((cellOfTri[k] ?? 0) - 1);
    if (!cell) continue;
    const t = tris[k] ?? 0;
    const [nx, ny, nz] = cell.sum;
    let offset = 0;
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      offset += (nx * (P[q] ?? 0) + ny * (P[q + 1] ?? 0) + nz * (P[q + 2] ?? 0)) / 3;
    }
    const at = Math.round(offset / SURFACE_LEVEL);
    const area = N[4 * t + 3] ?? 0;
    const [x, y, z] = [area * (N[4 * t] ?? 0), area * (N[4 * t + 1] ?? 0), area * (N[4 * t + 2] ?? 0)];
    let level = cell.levels.get(at);
    if (!level) cell.levels.set(at, (level = { id: made++, area, tri: t, triArea: area, normal: [x, y, z] }));
    else {
      level.area += area;
      level.normal[0] += x;
      level.normal[1] += y;
      level.normal[2] += z;
      if (area > level.triArea) [level.tri, level.triArea] = [t, area];
    }
    levelOfTri[k] = level.id;
  }
  const levels = heaviest.flatMap((cell) =>
    [...cell.levels.entries()]
      .sort((a, b) => b[1].area - a[1].area || a[0] - b[0])
      .slice(0, 2)
      .map(([, level]) => level),
  );
  const outer = heaviest.flatMap((cell) => {
    let [top, found]: [number, WallLevel | null] = [-Infinity, null];
    for (const [at, level] of cell.levels) if (level.area >= MIN_WALL_AREA && at > top) [top, found] = [at, level];
    return found ? [found] : [];
  });
  return { levels, outer, levelOfTri, total };
}

/**
 * The card's list (§8.3): the flat surfaces of the included triangles `tris` with something sticking out of them, the
 * likeliest first, at most SURFACES. The included area is binned by normal; in each of the SURFACE_NORMALS heaviest
 * cells the triangles are levelled by their offset along the cell's mean normal, and the two heaviest levels are
 * fitted as `surfaceAt` fits a pick (`wallLevels`). A fit is listed when the part stands at least SURFACE_MIN_DEPTH
 * out of it, at most half of the included area lies beyond it, something stands wholly beyond it, and its own area is
 * at least that of the triangles standing wholly beyond it: a connector's side face has the part's bulk beyond it, a
 * wall only its connectors' skin, and a face that the part only crosses has nothing standing on it. A wall smaller
 * than its connectors' skin is not listed, nor one whose only feature has no vertex at the wall (a ridge or a cone
 * sunk into it as its own shell); the user clicks it. Ordered by the smallest share of area
 * beyond, then the largest area. A convenience, run only when the card opens. With `cache` (one mesh and one set of
 * included triangles: `SurfaceCache`) the basis, the levels and the fits are read from it where it has them, and the
 * list is kept; the answer is the same, and a copy.
 */
export async function surfaces(mesh: Soup, tris: Uint32Array, pace: Pace, cache: SurfaceCache = surfaceCache()): Promise<MarkedSurface[]> {
  const kept = cacheFor(cache, mesh, tris).list;
  if (kept) return kept.map(copyOf);
  const { data: N } = (cache.basis ??= await basisOf(mesh, tris, pace));
  const { positions: P, indices: I } = mesh;
  if (!cache.levels) {
    const made = await wallLevels(mesh, tris, N, pace);
    cache.levels = { levels: made.levels, total: made.total };
  }
  const { levels, total } = cache.levels;

  const sameCos = Math.cos(SAME_DEG * DEG);
  const fits: MarkedSurface[] = [];
  for (const level of levels) {
    const found = await fitted(cache, mesh, tris, level.tri, pace);
    if (!found || found.depth < SURFACE_MIN_DEPTH) continue;
    const { n, d } = found.plane;
    const repeat = fits.some(({ plane: p }) => p.n[0] * n[0] + p.n[1] * n[1] + p.n[2] * n[2] >= sameCos && Math.abs(p.d - d) <= WALL_DIST);
    if (!repeat) fits.push(found);
  }

  const listed: { surface: MarkedSurface; share: number }[] = [];
  for (const surface of fits) {
    const { n, d } = surface.plane;
    let beyond = 0;
    let standing = 0;
    for (let k = 0; k < tris.length; k++) {
      if ((k & (PACE_EVERY - 1)) === 0) await pace();
      const t = tris[k] ?? 0;
      const area = N[4 * t + 3] ?? 0;
      if (area === 0) continue;
      let [lo, hi, sum] = [Infinity, -Infinity, 0];
      for (let j = 0; j < 3; j++) {
        const q = 3 * (I[3 * t + j] ?? 0);
        const s = n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0) - d;
        [lo, hi, sum] = [Math.min(lo, s), Math.max(hi, s), sum + s];
      }
      // Beyond as §6.6's b counts it, by the centroid; standing wholly beyond: no vertex on the kept side of the wall
      // (whose own vertices reach 2 · WALL_DIST under the plane), and not the wall itself.
      if (sum > 3 * BEHIND_DIST) beyond += area;
      if (lo >= -2 * WALL_DIST && hi > BEHIND_DIST) standing += area;
    }
    if (beyond <= MAX_BEYOND * total && standing > 0 && surface.area >= standing) listed.push({ surface, share: beyond / total });
  }
  const list = listed
    .sort((a, b) => a.share - b.share || b.surface.area - a.surface.area)
    .slice(0, SURFACES)
    .map(({ surface }) => surface);
  cache.list = list.map(copyOf);
  return list;
}
