// Convex hulls (DESIGN §6.6): the 3D hull's support planes, which give a curved back or a part resting on feet a
// back-face candidate, and in 2D the minimum-area bounding rectangle that Lp, cd and the fit probe's axes read. The 2D
// hull of all vertices projected on a plane is the projection of the 3D hull's vertices, so Lp reads those.
import { manifold } from './manifoldBridge';
import { PACE_EVERY, type Pace } from './pace';
import type { TriData } from './triData';
import { BACK_PREFERENCE, HULL_AREA_TIE, HULL_CLUSTER_DEG, HULL_EXACT_MAX, HULL_PLANES, HULL_WHOLE_AREA, preferred, RECT_AREA_TIE } from './tolerances';
import type { Plane, TriMesh, Vec3 } from './types';
import { unit } from './vec';

export interface HullPlane {
  plane: Plane;
  /** The cluster's hull area, mm². */
  area: number;
}

export interface Hull {
  /** At most HULL_PLANES, the largest hull area first. */
  planes: HullPlane[];
  /** The hull's vertices, xyz. */
  points: Float64Array;
}

/**
 * The hull of `n` points of `xyz` (Manifold.hull: one WASM call, not paced), as its vertices and triangles; none when
 * the points span no volume. manifold-3d 4.0.0's glue reads the points with for…of, so a generator feeds them one at a
 * time instead of an array of every point.
 */
async function hullMesh(xyz: Float64Array, n: number): Promise<{ positions: Float64Array; indices: Uint32Array }> {
  const { Manifold } = await manifold();
  function* points(): Generator<Vec3> {
    for (let i = 0; i < n; i++) yield [xyz[3 * i] ?? 0, xyz[3 * i + 1] ?? 0, xyz[3 * i + 2] ?? 0];
  }
  const handle = Manifold.hull(points() as unknown as Vec3[]);
  try {
    const mesh = handle.getMesh();
    const positions = new Float64Array(3 * mesh.numVert);
    for (let v = 0; v < mesh.numVert; v++) {
      for (let k = 0; k < 3; k++) positions[3 * v + k] = mesh.vertProperties[mesh.numProp * v + k] ?? 0;
    }
    return { positions, indices: Uint32Array.from(mesh.triVerts) };
  } finally {
    handle.delete();
  }
}

/**
 * The hull support planes of triangles `tris` (§6.6). Up to `exactMax` used vertices the hull is exact. Above it they
 * are thinned first, by vertex id, so the same points are kept in any pose: every vertex of a triangle with at least
 * HULL_WHOLE_AREA of the included area is "whole" (the corners of a coarse flat face stay exact); of the whole ones every
 * ceil(whole / exactMax)-th is kept, and of the others every ceil(others / exactMax)-th, so at most 2 · exactMax points
 * and about exactMax on a smooth part (Manifold.hull takes 6 to 13 µs per hull vertex, 0.7 to 1 µs per point inside
 * the hull). The kept points are hulled in one Manifold.hull call, not paced. The hull's triangles are clustered
 * greedily, the largest first: each unclustered triangle within HULL_CLUSTER_DEG of the seed's normal joins. A
 * cluster's plane is its area-weighted normal n and d = the largest n·v over every used vertex, so it is a support
 * plane of the model even when the hull was thinned. The HULL_PLANES clusters of largest area are kept; areas within
 * HULL_AREA_TIE of each other are a tie, broken by the preference order `axes` (the 48 equal sides of a prism).
 * `exactMax` is for tests.
 */
export async function hullOf(
  mesh: Pick<TriMesh, 'positions' | 'indices'>,
  tris: Uint32Array,
  data: TriData,
  pace: Pace,
  axes: readonly Vec3[] = BACK_PREFERENCE,
  exactMax = HULL_EXACT_MAX,
): Promise<Hull> {
  const { positions: P, indices: I } = mesh;
  const V = P.length / 3;
  const used = new Uint8Array(V);
  let total = 0;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    used[I[3 * t] ?? 0] = used[I[3 * t + 1] ?? 0] = used[I[3 * t + 2] ?? 0] = 1;
    total += data[4 * t + 3] ?? 0;
  }
  let count = 0;
  for (let v = 0; v < V; v++) {
    if ((v & (PACE_EVERY - 1)) === 0) await pace();
    count += used[v] ?? 0;
  }
  // The vertices hulled: every used one, or the thinned ones.
  let keep = used;
  if (count > exactMax) {
    const whole = new Uint8Array(V);
    const min = total * HULL_WHOLE_AREA;
    let wholes = 0;
    for (let k = 0; k < tris.length; k++) {
      if ((k & (PACE_EVERY - 1)) === 0) await pace();
      const t = tris[k] ?? 0;
      const area = data[4 * t + 3] ?? 0;
      if (!(area > 0 && area >= min)) continue;
      for (let j = 0; j < 3; j++) {
        const v = I[3 * t + j] ?? 0;
        if (!whole[v]) [whole[v], wholes] = [1, wholes + 1];
      }
    }
    const kWhole = Math.max(1, Math.ceil(wholes / exactMax));
    const kOther = Math.max(1, Math.ceil((count - wholes) / exactMax));
    keep = new Uint8Array(V);
    let [iWhole, iOther] = [0, 0];
    for (let v = 0; v < V; v++) {
      if ((v & (PACE_EVERY - 1)) === 0) await pace();
      if (!used[v]) continue;
      if (whole[v] ? iWhole++ % kWhole === 0 : iOther++ % kOther === 0) keep[v] = 1;
    }
  }
  const points = new Float64Array(3 * count); // the kept ones fill the first n
  let n = 0;
  for (let v = 0; v < V; v++) {
    if ((v & (PACE_EVERY - 1)) === 0) await pace();
    if (!keep[v]) continue;
    points[3 * n] = P[3 * v] ?? 0;
    points[3 * n + 1] = P[3 * v + 1] ?? 0;
    points[3 * n + 2] = P[3 * v + 2] ?? 0;
    n++;
  }
  const hull = await hullMesh(points, n);
  await pace();
  const planes: HullPlane[] = [];
  for (const { n: normal, area } of await clustered(hull, pace, axes)) {
    // Over every used vertex, thinned or not.
    const [nx, ny, nz] = normal;
    let d = -Infinity;
    for (let v = 0; v < V; v++) {
      if ((v & (PACE_EVERY - 1)) === 0) await pace();
      if (!used[v]) continue;
      const s = nx * (P[3 * v] ?? 0) + ny * (P[3 * v + 1] ?? 0) + nz * (P[3 * v + 2] ?? 0);
      if (s > d) d = s;
    }
    planes.push({ plane: { n: normal, d }, area });
  }
  return { planes, points: hull.positions };
}

/**
 * The indices 0…n−1 merged by `before`: a stable bottom-up merge sort, paced every PACE_EVERY moves (§4.4), where
 * Array.prototype.sort is one unpaced call (112 k hull triangles: 45–78 ms). A strict weak order gives the sorted
 * order; a comparator that is not transitive (`preferred` within PREFERENCE_EPS) still gives a permutation, fixed
 * by its answers.
 */
export async function sortedBy(n: number, before: (a: number, b: number) => boolean, pace: Pace): Promise<Uint32Array> {
  let from = Uint32Array.from({ length: n }, (_, i) => i);
  let to = new Uint32Array(n);
  let moves = 0;
  for (let width = 1; width < n; width *= 2) {
    for (let lo = 0; lo < n; lo += 2 * width) {
      const mid = Math.min(lo + width, n);
      const hi = Math.min(lo + 2 * width, n);
      let [i, j] = [lo, mid];
      for (let k = lo; k < hi; k++) {
        if ((++moves & (PACE_EVERY - 1)) === 0) await pace();
        const [a, b] = [from[i] ?? 0, from[j] ?? 0];
        if (j >= hi || (i < mid && !before(b, a))) {
          to[k] = a;
          i++;
        } else {
          to[k] = b;
          j++;
        }
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

/** The hull's triangles clustered by normal: the HULL_PLANES largest clusters (ties by `axes`), each n and area. */
async function clustered({ positions: P, indices: I }: { positions: Float64Array; indices: Uint32Array }, pace: Pace, axes: readonly Vec3[]): Promise<{ n: Vec3; area: number }[]> {
  const T = I.length / 3;
  const N = new Float64Array(3 * T);
  const normal: Vec3[] = [];
  const area = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    const a = 3 * (I[3 * t] ?? 0);
    const b = 3 * (I[3 * t + 1] ?? 0);
    const c = 3 * (I[3 * t + 2] ?? 0);
    const ux = (P[b] ?? 0) - (P[a] ?? 0);
    const uy = (P[b + 1] ?? 0) - (P[a + 1] ?? 0);
    const uz = (P[b + 2] ?? 0) - (P[a + 2] ?? 0);
    const vx = (P[c] ?? 0) - (P[a] ?? 0);
    const vy = (P[c + 1] ?? 0) - (P[a + 1] ?? 0);
    const vz = (P[c + 2] ?? 0) - (P[a + 2] ?? 0);
    const cr: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const n = unit(cr);
    N.set(n, 3 * t);
    normal.push(n);
    area[t] = Math.hypot(cr[0], cr[1], cr[2]) / 2;
  }
  const largest = await sortedBy(T, (s, t) => (area[s] ?? 0) > (area[t] ?? 0) || ((area[s] ?? 0) === (area[t] ?? 0) && s < t), pace);
  // Normals binned in a grid of cells one 2° chord wide: a normal within 2° of a seed's lies in one of the 27 cells
  // around the seed's, so each seed scans those, not every triangle. The same pass numbers the runs of areas within
  // HULL_AREA_TIE of a run's first.
  const cosMax = Math.cos((HULL_CLUSTER_DEG * Math.PI) / 180);
  const g = 2 * Math.sin((HULL_CLUSTER_DEG * Math.PI) / 360);
  const G = Math.ceil(2 / g) + 1;
  const cellOf = (x: number, y: number, z: number): number => Math.floor((x + 1) / g) + G * (Math.floor((y + 1) / g) + G * Math.floor((z + 1) / g));
  const cells = new Map<number, number[]>();
  const run = new Uint32Array(T);
  let first = area[largest[0] ?? 0] ?? 0;
  for (let k = 0, r = 0; k < T; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = largest[k] ?? 0;
    if ((area[t] ?? 0) < first * (1 - HULL_AREA_TIE)) [first, r] = [area[t] ?? 0, r + 1];
    run[t] = r;
    const key = cellOf(N[3 * t] ?? 0, N[3 * t + 1] ?? 0, N[3 * t + 2] ?? 0);
    const list = cells.get(key);
    if (list) list.push(t);
    else cells.set(key, [t]);
  }
  // Seeds go largest first, and a run in the preference order, then by index. A seed takes the triangles it shares with
  // its neighbours' 2° cones, so the order decides the clusters; a symmetric part's congruent triangles differ in area
  // only by rounding, which the pose decides (a sphere's winner turned by up to 107° under rigid motion).
  const order = await sortedBy(T, (s, t) => (run[s] ?? 0) < (run[t] ?? 0) || ((run[s] ?? 0) === (run[t] ?? 0) && (preferred(normal[s] ?? [0, 0, 0], normal[t] ?? [0, 0, 0], axes) || s - t) < 0), pace);
  const taken = new Uint8Array(T);
  const clusters: { n: Vec3; area: number }[] = [];
  for (let k = 0; k < T; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const s = order[k] ?? 0;
    if (taken[s] || (area[s] ?? 0) === 0) continue;
    const [sx, sy, sz] = [N[3 * s] ?? 0, N[3 * s + 1] ?? 0, N[3 * s + 2] ?? 0];
    const [ix, iy, iz] = [Math.floor((sx + 1) / g), Math.floor((sy + 1) / g), Math.floor((sz + 1) / g)];
    const sum: Vec3 = [0, 0, 0];
    let total = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const key = ix + dx + G * (iy + dy + G * (iz + dz));
          const list = cells.get(key);
          if (!list) continue;
          for (const t of list) {
            const [nx, ny, nz] = [N[3 * t] ?? 0, N[3 * t + 1] ?? 0, N[3 * t + 2] ?? 0];
            if (taken[t] || nx * sx + ny * sy + nz * sz < cosMax) continue;
            taken[t] = 1;
            const w = area[t] ?? 0;
            [sum[0], sum[1], sum[2]] = [sum[0] + w * nx, sum[1] + w * ny, sum[2] + w * nz];
            total += w;
          }
          cells.set(key, list.filter((t) => !taken[t]));
        }
      }
    }
    clusters.push({ n: unit(sum), area: total });
  }
  // The largest first; runs of areas within HULL_AREA_TIE of the run's first are ordered by preference, then as found.
  const byArea = clusters.map((c, i) => ({ ...c, i })).sort((a, b) => b.area - a.area || a.i - b.i);
  const ranked: typeof byArea = [];
  for (let i = 0; i < byArea.length && ranked.length < HULL_PLANES; ) {
    let j = i + 1;
    while (j < byArea.length && (byArea[j]?.area ?? 0) >= (byArea[i]?.area ?? 0) * (1 - HULL_AREA_TIE)) j++;
    ranked.push(...byArea.slice(i, j).sort((a, b) => preferred(a.n, b.n, axes) || a.i - b.i));
    i = j;
  }
  return ranked.slice(0, HULL_PLANES).map(({ n, area: a }) => ({ n, area: a }));
}

/** A rectangle in a plane's 2D frame: centre c, unit axis a (b is a turned +90°), half extents along a and b. */
export interface Rect2 {
  c: [number, number];
  a: [number, number];
  ha: number;
  hb: number;
}

/**
 * Drops the points strictly inside the octagon of the extreme points along x, y, x + y and x − y, either sign
 * (Akl–Toussaint): the hull is unchanged, and the interior of a large flat face never reaches the sort. Two directions
 * often share their extreme point (a rectangle's corner); the edge between them has no length and bounds nothing.
 */
export async function prefiltered(xy: ArrayLike<number>, pace: Pace): Promise<ArrayLike<number>> {
  const n = xy.length / 2;
  if (n < 64) return xy;
  const DX = [1, 1, 0, -1, -1, -1, 0, 1];
  const DY = [0, 1, 1, 1, 0, -1, -1, -1];
  const arg = new Uint32Array(8);
  const best = new Float64Array(8).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    const x = xy[2 * i] ?? 0;
    const y = xy[2 * i + 1] ?? 0;
    for (let k = 0; k < 8; k++) {
      const s = (DX[k] ?? 0) * x + (DY[k] ?? 0) * y;
      if (s > (best[k] ?? 0)) {
        best[k] = s;
        arg[k] = i;
      }
    }
  }
  // The octagon's corners, counter-clockwise; a point strictly left of every edge is inside.
  const cx = Array.from(arg, (i) => xy[2 * i] ?? 0);
  const cy = Array.from(arg, (i) => xy[2 * i + 1] ?? 0);
  let twice = 0;
  for (let k = 0; k < 8; k++) twice += (cx[k] ?? 0) * (cy[(k + 1) % 8] ?? 0) - (cx[(k + 1) % 8] ?? 0) * (cy[k] ?? 0);
  if (!(twice > 0)) return xy; // the extremes span no area: no point is strictly inside
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    const x = xy[2 * i] ?? 0;
    const y = xy[2 * i + 1] ?? 0;
    let inside = true;
    for (let k = 0; k < 8 && inside; k++) {
      const [ax, ay, bx, by] = [cx[k] ?? 0, cy[k] ?? 0, cx[(k + 1) % 8] ?? 0, cy[(k + 1) % 8] ?? 0];
      inside = (ax === bx && ay === by) || (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0;
    }
    if (!inside) out.push(x, y);
  }
  return out;
}

/**
 * The convex hull of xy pairs, counter-clockwise from the lowest x (then y), without collinear points (monotone chain).
 * The chains pace every PACE_EVERY points pushed, each popped at most once: a finely tessellated round contact keeps
 * its whole rim past the prefilter (200 k points: 50–80 ms unpaced).
 */
export async function convexHull2(all: ArrayLike<number>, pace: Pace): Promise<Float64Array> {
  const xy = await prefiltered(all, pace);
  const n = xy.length / 2;
  const x = (i: number): number => xy[2 * i] ?? 0;
  const y = (i: number): number => xy[2 * i + 1] ?? 0;
  const order = await sortedBy(n, (p, q) => x(p) < x(q) || (x(p) === x(q) && (y(p) < y(q) || (y(p) === y(q) && p < q))), pace);
  const turn = (o: number, a: number, b: number): number => (x(a) - x(o)) * (y(b) - y(o)) - (y(a) - y(o)) * (x(b) - x(o));
  let moves = 0;
  const chain = async (from: number, step: number): Promise<number[]> => {
    const out: number[] = [];
    for (let k = from; k >= 0 && k < n; k += step) {
      if ((++moves & (PACE_EVERY - 1)) === 0) await pace();
      const p = order[k] ?? 0;
      while (out.length >= 2 && turn(out[out.length - 2] ?? 0, out[out.length - 1] ?? 0, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = n < 3 ? Array.from(order) : [...(await chain(0, 1)), ...(await chain(n - 1, -1))];
  return Float64Array.from(hull.flatMap((i) => [x(i), y(i)]));
}

/**
 * The minimum-area rectangle around xy pairs: rotating calipers over the hull's edges, O(hull) after the hull, paced
 * every PACE_EVERY edges and pointer moves. Areas within RECT_AREA_TIE relative are a tie, which the smaller perimeter
 * breaks (two squares touching at a corner: the box, not the diagonal one, in any frame), and then the first edge in
 * hull order. One point, or points on a line, give a rectangle with no width.
 */
export async function minAreaRect(xy: ArrayLike<number>, pace: Pace): Promise<Rect2> {
  const hull = await convexHull2(xy, pace);
  const m = hull.length / 2;
  const px = (i: number): number => hull[2 * (i % m)] ?? 0;
  const py = (i: number): number => hull[2 * (i % m) + 1] ?? 0;
  if (m === 0) return { c: [0, 0], a: [1, 0], ha: 0, hb: 0 };
  let best: Rect2 = { c: [px(0), py(0)], a: [1, 0], ha: 0, hb: 0 };
  let bestArea = Infinity;
  let bestPerimeter = Infinity;
  // j: furthest along the edge, k: furthest from it, l: least along it. Each moves forward only (§6.6).
  let [j, k, l] = [0, 0, 0];
  let moves = 0;
  for (let i = 0; i < Math.max(m, 1); i++) {
    if (++moves >= PACE_EVERY) {
      moves = 0;
      await pace();
    }
    const [ex, ey] = [px(i + 1) - px(i), py(i + 1) - py(i)];
    const len = Math.hypot(ex, ey);
    const [ax, ay] = len > 0 ? [ex / len, ey / len] : [1, 0];
    const along = (q: number): number => px(q) * ax + py(q) * ay;
    const across = (q: number): number => py(q) * ax - px(q) * ay;
    if (i === 0) {
      for (let q = 1; q < m; q++) {
        if (along(q) > along(j)) j = q;
        if (across(q) > across(k)) k = q;
        if (along(q) < along(l)) l = q;
      }
    } else {
      for (let s = 0; s < m && along(j + 1) >= along(j); s++, moves++) j = (j + 1) % m;
      for (let s = 0; s < m && across(k + 1) >= across(k); s++, moves++) k = (k + 1) % m;
      for (let s = 0; s < m && along(l + 1) <= along(l); s++, moves++) l = (l + 1) % m;
    }
    const [lo, hi, lo2, hi2] = [along(l), along(j), across(i), across(k)];
    const area = (hi - lo) * (hi2 - lo2);
    const perimeter = hi - lo + hi2 - lo2;
    const tie = Math.abs(area - bestArea) <= RECT_AREA_TIE * bestArea;
    if (tie ? perimeter < bestPerimeter * (1 - RECT_AREA_TIE) : area < bestArea) {
      [bestArea, bestPerimeter] = [area, perimeter];
      const [s, t] = [(lo + hi) / 2, (lo2 + hi2) / 2];
      best = { c: [s * ax - t * ay, s * ay + t * ax], a: [ax, ay], ha: (hi - lo) / 2, hb: (hi2 - lo2) / 2 };
    }
  }
  return best;
}

/** The distance from p to the rectangle, 0 inside. */
export function distanceToRect({ c, a, ha, hb }: Rect2, p: readonly [number, number]): number {
  const [dx, dy] = [p[0] - c[0], p[1] - c[1]];
  const s = Math.abs(dx * a[0] + dy * a[1]) - ha;
  const t = Math.abs(dy * a[0] - dx * a[1]) - hb;
  return Math.hypot(Math.max(s, 0), Math.max(t, 0));
}
