// Mesh repair (DESIGN §6.2): weld and seam, drop degenerate and duplicate triangles, make the
// winding consistent, fill small holes, turn each component outward, compact the vertices.
// Geometric tests read the float32 positions and compute in Float64. After the weld, every step
// stays within one body.
import { adjacency, NON_MANIFOLD, OPEN, starSize, vertexStars, type Adjacency } from './adjacency';
import { buildBvh, containing, traverse } from './bvh';
import { PACE_EVERY, type Pace } from './pace';
import { degArea, degHeight, extentOf, HOLE_AREA_FRAC, HOLE_FAN_EXCESS, HOLE_MAX_EDGES, HOLE_TRI_AREA_FRAC, holePlane, seamQ, weldQ } from './tolerances';
import type { Body, RepairReport, TriMesh, Vec3 } from './types';
import { seam, weld } from './weld';

export interface Repaired {
  /** bodyOfTri[t] is the index of t's body in `bodies` below; absent when one body is returned (meshWithBodies'
   *  convention). faceOfTri is not carried (L6, queued). */
  mesh: TriMesh;
  bodies: Body[]; // input bodies with new triStart/triCount; a body left with no triangle is removed
  neighbors: Int32Array; // as adjacency(), for the returned mesh
  report: Omit<RepairReport, 'nanDropped'>;
}

/** What a kept triangle meets: an area of at least `area` and a height (2·area / longest edge) of at least `height`. */
interface Bounds {
  area: number;
  height: number;
}

/** The triangles being reworked, with each one's input body and its state bits below. */
interface Tris {
  indices: Uint32Array;
  body: Uint16Array;
  state: Uint8Array;
}
/** Set while the winding differs from the input triangle's. */
const FLIPPED = 1;
/** Set on a fill triangle and on a split triangle's second half: neither counts towards `flipped`. */
const UNCOUNTED = 2;

const due = (i: number): boolean => (i & (PACE_EVERY - 1)) === 0;

export async function repairMesh(
  mesh: TriMesh,
  bodies: readonly Body[],
  pace: Pace,
  onStage: (stage: 'weld' | 'repair') => void = () => {},
): Promise<Repaired> {
  onStage('weld');
  const extent = await extentOf(mesh, pace);
  const q = weldQ(extent.diag, extent.maxAbs);
  const bounds: Bounds = { area: degArea(extent.diag), height: degHeight(extent.maxAbs) };
  const welded = await weld(mesh, extent.min, q, pace);
  let positions = welded.positions;
  const body = new Uint16Array(welded.indices.length / 3);
  bodies.forEach((b, i) => body.fill(i, b.triStart, b.triStart + b.triCount));
  let tris: Tris = { indices: welded.indices, body, state: new Uint8Array(body.length) };
  const adjacencyOf = (t: Tris): Promise<Adjacency> => adjacency(t.indices, positions.length / 3, bodies.length > 1 ? t.body : null, pace);
  let adj = await adjacencyOf(tris);
  const seamMerges = await seam(positions, tris.indices, adj.neighbors, bodies, extent.min, seamQ(extent.diag, extent.maxAbs), pace);
  if (seamMerges > 0) adj = await adjacencyOf(tris);

  onStage('repair');
  const dropped = await dropTriangles(positions, tris, adj, bounds, pace);
  if (dropped.degenerate + dropped.duplicate > 0) {
    tris = dropped.tris;
    adj = await adjacencyOf(tris);
  }
  let { comp, count } = await components(tris, adj.neighbors, true, pace);
  const filled = await fillHoles(positions, tris, adj.neighbors, comp, count, bodies.length, extent.diag, bounds, pace);
  if (filled.holes > 0) {
    ({ positions, tris } = filled);
    adj = await adjacencyOf(tris);
    ({ comp, count } = await components(tris, adj.neighbors, false, pace));
  }
  const flipped = await orientOutward(positions, tris, adj.neighbors, comp, count, bodies.length, q, pace);
  return {
    ...(await compact(positions, tris, bodies, pace)),
    neighbors: adj.neighbors,
    report: {
      welded: welded.merged + seamMerges,
      degenerate: dropped.degenerate,
      duplicate: dropped.duplicate,
      flipped,
      openEdges: adj.openEdges,
      nonManifoldEdges: adj.nonManifoldEdges,
      holesFilled: filled.holes,
    },
  };
}

/** (b − a) × (c − a) for vertices a, b, c of P, in Float64. */
function normalOf(P: ArrayLike<number>, a: number, b: number, c: number): [number, number, number] {
  const [ax, ay, az] = [P[3 * a] ?? 0, P[3 * a + 1] ?? 0, P[3 * a + 2] ?? 0];
  const [ux, uy, uz] = [(P[3 * b] ?? 0) - ax, (P[3 * b + 1] ?? 0) - ay, (P[3 * b + 2] ?? 0) - az];
  const [vx, vy, vz] = [(P[3 * c] ?? 0) - ax, (P[3 * c + 1] ?? 0) - ay, (P[3 * c + 2] ?? 0) - az];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

const distance = (P: ArrayLike<number>, a: number, b: number): number =>
  Math.hypot((P[3 * a] ?? 0) - (P[3 * b] ?? 0), (P[3 * a + 1] ?? 0) - (P[3 * b + 1] ?? 0), (P[3 * a + 2] ?? 0) - (P[3 * b + 2] ?? 0));

const areaOf = (P: ArrayLike<number>, a: number, b: number, c: number): number => Math.hypot(...normalOf(P, a, b, c)) / 2;

/** A repeated index, an area below bounds.area or a height below bounds.height. Area alone is not enough: a needle
 *  whose apex float32 rounding put off its base has an area far above degArea. */
function degenerate(P: ArrayLike<number>, a: number, b: number, c: number, bounds: Bounds): boolean {
  if (a === b || b === c || c === a) return true;
  const area = areaOf(P, a, b, c);
  const longest = Math.max(distance(P, a, b), distance(P, b, c), distance(P, c, a));
  return area < bounds.area || (2 * area) / longest < bounds.height;
}

const corner = (indices: Uint32Array, t: number, k: number): number => indices[3 * t + (k % 3)] ?? 0;

/** live[t] of a needle kept below; 1 is any other kept triangle. */
const KEPT_NEEDLE = 2;
/** needle[t] below: a needle that split its U; one under degArea that splits nothing; such a one once grouped. */
const SPLIT = 1;
const WAITING = 2;
const GROUPED = 3;

/** Triangles t and u have the same vertex set: copies of one face, whatever their winding. */
const sameFace = (indices: Uint32Array, t: number, u: number): boolean =>
  [0, 1, 2].every((k) => [0, 1, 2].some((j) => corner(indices, u, j) === corner(indices, t, k)));

/** An edge of a triangle seen as faces: how many distinct faces carry it (copies of one face count once), up to 3,
 *  and the triangle across it when that is 2: the other face's copy running against t, else its first. */
interface Across {
  faces: number;
  partner: number;
}

/** Step 3's view of a triangle's edges, and the star entries it has scanned so far (work between pace points). */
interface FacesAcross {
  of(t: number, k: number): Across;
  scanned: number;
}

/**
 * Step 3's view of t's edge k. A face written once per side, or shared by two stacked shells, gives its edges four
 * half-edges, yet the edge joins only two faces: a needle on it still closes the surface. An edge with two
 * half-edges is read from the adjacency; vertex stars over every triangle are built only when a degenerate
 * triangle has an edge with more. On edge (a, b) a face is its third vertex, so copies of one face share it; the
 * scan stops at a third distinct one.
 */
async function facesAcross(
  { indices, body }: Pick<Tris, 'indices' | 'body'>,
  live: Uint8Array,
  { neighbors, uses }: Pick<Adjacency, 'neighbors' | 'uses'>,
  vertexCount: number,
  pace: Pace,
): Promise<FacesAcross> {
  const triangles = indices.length / 3;
  let stars: { start: Uint32Array; list: Uint32Array } | null = null;
  for (let t = 0; t < triangles && !stars; t++) {
    if (due(t)) await pace();
    if (!live[t] && [0, 1, 2].some((k) => (uses[3 * t + k] ?? 0) > 2)) stars = await vertexStars(indices, vertexCount, pace);
  }
  const view: FacesAcross = {
    scanned: 0,
    of(t, k) {
      if (uses[3 * t + k] === 2 || !stars) return { faces: uses[3 * t + k] ?? 0, partner: neighbors[3 * t + k] ?? OPEN };
      const { start, list } = stars;
      const [a, b, c] = [corner(indices, t, k), corner(indices, t, k + 1), corner(indices, t, k + 2)];
      const v = starSize(start, a) <= starSize(start, b) ? a : b;
      let [other, partner, against] = [-1, -1, false];
      for (let i = start[v] ?? 0; i < (start[v + 1] ?? 0); i++) {
        view.scanned++;
        const u = list[i] ?? 0;
        if (body[u] !== body[t]) continue;
        let j = 0; // u's half-edge on (a, b), either way, starts at its corner j
        for (; j < 3; j++) {
          const x = corner(indices, u, j);
          const y = corner(indices, u, j + 1);
          if ((x === a && y === b) || (x === b && y === a)) break;
        }
        const w = corner(indices, u, j + 2);
        if (j === 3 || w === c) continue; // not on the edge, or a copy of t
        if (other === -1) other = w;
        else if (w !== other) return { faces: 3, partner: NON_MANIFOLD };
        const runsBack = corner(indices, u, j) === b;
        if (partner < 0 || (runsBack && !against)) [partner, against] = [u, runsBack];
      }
      return other === -1 ? { faces: 1, partner: NON_MANIFOLD } : { faces: 2, partner };
    },
  };
  return view;
}

/** Step 3: degenerate triangles (T-junction needles split their neighbour), then duplicates; compacted in order. */
async function dropTriangles(
  P: Float32Array,
  { indices, body }: Tris,
  { neighbors, uses }: Adjacency,
  bounds: Bounds,
  pace: Pace,
): Promise<{ tris: Tris; degenerate: number; duplicate: number }> {
  const triangles = indices.length / 3;
  const live = new Uint8Array(triangles);
  let degenerateCount = 0;
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    if (degenerate(P, corner(indices, t, 0), corner(indices, t, 1), corner(indices, t, 2), bounds)) degenerateCount++;
    else live[t] = 1;
  }

  // A needle (A, B, M) each of whose edges joins exactly two distinct faces lies inside a closed surface, so it is
  // dropped only when its edges can be re-stitched: the triangle U = (u0, u1, X) across its longest edge is replaced
  // in place by (u0, M, X) and (M, u1, X). Dropping any other would open the surface. A copy of the needle that split
  // U goes with it, as U's copies go as duplicates. One that fails only the height test stays: away from the origin a
  // fine cap's valid slivers fail it, and two of them often lie across one U.
  const halves = new Map<number, number[]>();
  const splitBy = new Map<number, number>(); // U → the needle that split it
  const needle = new Uint8Array(triangles);
  const waiting: number[] = [];
  const across = await facesAcross({ indices, body }, live, { neighbors, uses }, P.length / 3, pace);
  // Paced every PACE_EVERY triangles, and every PACE_EVERY star entries `across` scans: an edge many faces share
  // has a long star.
  let scanned = 0;
  const dueAcross = (i: number): boolean => {
    if (!due(i) && across.scanned - scanned < PACE_EVERY) return false;
    scanned = across.scanned;
    return true;
  };
  for (let t = 0; t < triangles; t++) {
    if (dueAcross(t)) await pace();
    const v = (k: number): number => corner(indices, t, k);
    if (live[t] || v(0) === v(1) || v(1) === v(2) || v(2) === v(0)) continue;
    const sides = [0, 1, 2].map((k) => across.of(t, k));
    if (!sides.every((side) => side.faces === 2)) continue;
    let long = 0;
    for (let k = 1; k < 3; k++) if (distance(P, v(k), v(k + 1)) > distance(P, v(long), v(long + 1))) long = k;
    const u = sides[long]?.partner ?? 0;
    // U rotated so that its half-edge on the needle's long edge comes first.
    const onEdge = (w: number): boolean => w === v(long) || w === v(long + 1);
    const j = [0, 1, 2].find((i) => onEdge(corner(indices, u, i)) && onEdge(corner(indices, u, i + 1))) ?? 0;
    const [u0, u1, x, m] = [corner(indices, u, j), corner(indices, u, j + 1), corner(indices, u, j + 2), v(long + 2)];
    const by = splitBy.get(u);
    if (live[u] === 1 && by === undefined && !degenerate(P, u0, m, x, bounds) && !degenerate(P, m, u1, x, bounds)) {
      halves.set(u, [u0, m, x, m, u1, x]);
      splitBy.set(u, t);
      needle[t] = SPLIT;
    } else if (by !== undefined && sameFace(indices, by, t)) {
      needle[t] = SPLIT;
    } else if (areaOf(P, v(0), v(1), v(2)) >= bounds.area) {
      live[t] = KEPT_NEEDLE;
      degenerateCount--;
    } else {
      needle[t] = WAITING;
      waiting.push(t);
    }
  }
  // In a fine cap the slivers chain, each one's U the next, so none of them splits, and float32 rounding flattens some
  // under degArea; the zero-area triangles that close a crack with several T-vertices lie across each other too. So
  // the waiting needles joined through shared edges stay as a group when every triangle across the group's rim is
  // kept, or is a needle that split its U, whose halves carry that edge on. A group with no rim, a body made only of
  // them like a zero-area marker, is dropped.
  const group = new Int32Array(waiting.length); // the groups one after another, each in breadth-first order
  let [head, tail] = [0, 0];
  for (let i = 0; i < waiting.length; i++) {
    if (due(i)) await pace();
    const seed = waiting[i] ?? 0;
    if (needle[seed] !== WAITING) continue;
    needle[seed] = GROUPED;
    const first = tail;
    group[tail++] = seed;
    let [rim, closed] = [false, true];
    for (; head < tail; head++) {
      if (dueAcross(head)) await pace();
      const t = group[head] ?? 0;
      for (let k = 0; k < 3; k++) {
        const u = across.of(t, k).partner; // never OPEN: each edge has two distinct faces
        if (needle[u] === WAITING) {
          needle[u] = GROUPED;
          group[tail++] = u;
        } else if (live[u] || needle[u] === SPLIT) rim = true;
        else if (needle[u] !== GROUPED) closed = false;
      }
    }
    if (!rim || !closed) continue;
    for (let j = first; j < tail; j++) {
      if (due(j)) await pace();
      live[group[j] ?? 0] = KEPT_NEEDLE;
    }
    degenerateCount -= tail - first;
  }

  // A copy of an earlier kept triangle of the same body is dropped. Opposite-wound pairs are noted for dropWalls.
  const stars = await vertexStars(indices, P.length / 3, pace, live);
  const { start, list } = stars;
  const pairOf = new Int32Array(triangles).fill(-1);
  const pairs: number[] = []; // per opposite-wound pair, its earlier copy, still kept
  const copies = new Uint8Array(triangles);
  let duplicate = 0;
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    if (!live[t]) continue;
    // Through the corner with the smallest star: a copy uses all three, and a fan's centre is in every fan triangle.
    let s = 0;
    for (let k = 1; k < 3; k++) if (starSize(start, corner(indices, t, k)) < starSize(start, corner(indices, t, s))) s = k;
    const [a, b, c] = [corner(indices, t, s), corner(indices, t, s + 1), corner(indices, t, s + 2)];
    for (let i = start[a] ?? 0; i < (start[a + 1] ?? 0); i++) {
      const u = list[i] ?? 0;
      if (u >= t) break;
      const k = [0, 1, 2].find((j) => corner(indices, u, j) === a) ?? 0;
      const rest = [corner(indices, u, k + 1), corner(indices, u, k + 2)];
      if (!live[u] || body[u] !== body[t] || !rest.includes(b) || !rest.includes(c)) continue;
      live[t] = 0;
      duplicate++;
      copies[u] = Math.min((copies[u] ?? 0) + 1, 2);
      if (rest[0] === c && pairOf[u] === -1) {
        pairOf[t] = pairOf[u] = pairs.length;
        pairs.push(u);
      }
      break;
    }
  }
  duplicate += await dropWalls({ indices, body }, uses, live, stars, { pairOf, pairs, copies }, pace);

  // Every triangle dropped above was live and is counted once.
  const kept = triangles - degenerateCount - duplicate;
  // A split triangle dropped since as a duplicate (both copies of a double-sided face split) emits no halves.
  let splits = 0;
  for (const u of halves.keys()) if (live[u]) splits++;
  const out: Tris = { indices: new Uint32Array(3 * (kept + splits)), body: new Uint16Array(kept + splits), state: new Uint8Array(kept + splits) };
  let n = 0;
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    if (!live[t]) continue;
    const split = halves.get(t);
    out.indices.set(split ?? indices.subarray(3 * t, 3 * t + 3), 3 * n);
    out.body.fill(body[t] ?? 0, n, n + (split ? 2 : 1));
    if (split) out.state[n + 1] = UNCOUNTED;
    n += split ? 2 : 1;
  }
  return { tris: out, degenerate: degenerateCount, duplicate };
}

/** Step 3's opposite-wound pairs: pair p is pairOf[t] for both its copies t, and pairs[p] is the kept one. */
interface Pairs {
  pairOf: Int32Array;
  pairs: readonly number[];
  /** Per kept triangle, its copies dropped as duplicates, saturating at 2. */
  copies: Uint8Array;
}

/** Opposite-wound pairs joined through shared edges form a group; its rim is the edges only one of its pairs carries.
 *  A group is a zero-thickness wall between two shells when it has a rim and each rim edge also carries two sheets
 *  (`walls`): the shells' sides, as in two stacked cubes whose shared face is triangulated alike. A group with no rim
 *  is a closed double-sided shell (an exporter writing each face once per side), whatever touches it, and one copy
 *  of each face stays. A face of such a shell with a further copy may be shared with another shell, so those pairs
 *  are grouped again among themselves and tested the same way. The kept copy of each wall pair whose every edge
 *  carries four or more half-edges is dropped too; keeping it would leave a fin on non-manifold edges. Returns the
 *  number dropped. */
async function dropWalls(
  tris: Pick<Tris, 'indices' | 'body'>,
  uses: Uint8Array,
  live: Uint8Array,
  stars: { start: Uint32Array; list: Uint32Array },
  found: Pairs,
  pace: Pace,
): Promise<number> {
  const { pairs, copies } = found;
  const wall = await walls(tris, live, stars, found, new Uint8Array(pairs.length).fill(1), pace);
  const shared = new Uint8Array(pairs.length);
  for (let p = 0; p < pairs.length; p++) {
    if (due(p)) await pace();
    shared[p] = !wall[p] && (copies[pairs[p] ?? 0] ?? 0) > 1 ? 1 : 0;
  }
  const sharedWall = await walls(tris, live, stars, found, shared, pace);
  let dropped = 0;
  for (let p = 0; p < pairs.length; p++) {
    if (due(p)) await pace();
    const u = pairs[p] ?? 0;
    if (!(wall[p] || sharedWall[p]) || ![0, 1, 2].every((k) => (uses[3 * u + k] ?? 0) >= 4)) continue;
    live[u] = 0;
    dropped++;
  }
  return dropped;
}

/** Per pair, whether it is in a wall among the pairs `member` selects. A sheet is a kept triangle in no pair or the
 *  kept copy of a pair outside the selection; each rim edge of a wall carries two or more. */
async function walls(
  { indices, body }: Pick<Tris, 'indices' | 'body'>,
  live: Uint8Array,
  { start, list }: { start: Uint32Array; list: Uint32Array },
  { pairOf, pairs }: Pairs,
  member: Uint8Array,
  pace: Pace,
): Promise<Uint8Array> {
  const parent = new Int32Array(pairs.length);
  for (let p = 0; p < pairs.length; p++) {
    if (due(p)) await pace();
    parent[p] = p;
  }
  const find = (p: number): number => {
    while (parent[p] !== p) {
      const up = parent[p] ?? p;
      p = parent[p] = parent[up] ?? up; // path halving
    }
    return p;
  };
  const rim = new Uint8Array(pairs.length); // bit 1: a rim edge; bit 2: a rim edge with fewer than two other sheets
  for (let p = 0; p < pairs.length; p++) {
    if (due(p)) await pace();
    if (!member[p]) continue;
    const u = pairs[p] ?? 0;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [corner(indices, u, k), corner(indices, u, k + 1)];
      // The star holds the triangles that survived the degenerate test: both copies of each pair.
      const [v, other] = starSize(start, a) <= starSize(start, b) ? [a, b] : [b, a];
      let [onRim, sheets] = [true, 0];
      for (let i = start[v] ?? 0; i < (start[v + 1] ?? 0); i++) {
        const w = list[i] ?? 0;
        if (body[w] !== body[u] || ![0, 1, 2].some((j) => corner(indices, w, j) === other)) continue;
        const q = pairOf[w] ?? -1;
        if (q < 0 || !member[q]) {
          if (live[w]) sheets++;
        } else if (q !== p) {
          onRim = false;
          parent[find(q)] = find(p);
        }
      }
      if (onRim) rim[p] = (rim[p] ?? 0) | (sheets >= 2 ? 1 : 3);
    }
  }
  for (let p = 0; p < pairs.length; p++) {
    if (due(p)) await pace();
    const r = find(p);
    rim[r] = (rim[r] ?? 0) | (rim[p] ?? 0);
  }
  const wall = new Uint8Array(pairs.length);
  for (let p = 0; p < pairs.length; p++) {
    if (due(p)) await pace();
    wall[p] = member[p] && rim[find(p)] === 1 ? 1 : 0;
  }
  return wall;
}

/** Corners 1 and 2 swapped, with the neighbours across edges 0 and 2. */
function flip({ indices, state }: Tris, neighbors: Int32Array, t: number): void {
  const b = corner(indices, t, 1);
  indices[3 * t + 1] = corner(indices, t, 2);
  indices[3 * t + 2] = b;
  const n0 = neighbors[3 * t] ?? OPEN;
  neighbors[3 * t] = neighbors[3 * t + 2] ?? OPEN;
  neighbors[3 * t + 2] = n0;
  state[t] = (state[t] ?? 0) ^ FLIPPED;
}

/** Connected components over paired edges, each a BFS from its lowest triangle. With `orient` (step 5), a
 *  neighbour that uses the shared edge in the same direction is flipped. */
async function components(tris: Tris, neighbors: Int32Array, orient: boolean, pace: Pace): Promise<{ comp: Int32Array; count: number }> {
  const { indices } = tris;
  const triangles = indices.length / 3;
  const comp = new Int32Array(triangles).fill(-1);
  const queue = new Int32Array(triangles);
  let [head, tail, count] = [0, 0, 0];
  for (let seed = 0; seed < triangles; seed++) {
    if (due(seed)) await pace();
    if (comp[seed] !== -1) continue;
    comp[seed] = count;
    queue[tail++] = seed;
    while (head < tail) {
      if (due(head)) await pace();
      const t = queue[head++] ?? 0;
      for (let k = 0; k < 3; k++) {
        const u = neighbors[3 * t + k] ?? OPEN;
        if (u < 0 || comp[u] !== -1) continue;
        comp[u] = count;
        queue[tail++] = u;
        const [a, b] = [corner(indices, t, k), corner(indices, t, k + 1)];
        if (orient && [0, 1, 2].some((j) => corner(indices, u, j) === a && corner(indices, u, j + 1) === b)) flip(tris, neighbors, u);
      }
    }
    count++;
  }
  return { comp, count };
}

/** Body b's triangles are start[b] .. start[b+1]: the bodies stay contiguous runs in input order. */
async function bodyStarts(body: Uint16Array, bodyCount: number, pace: Pace): Promise<Uint32Array> {
  const start = new Uint32Array(bodyCount + 1);
  for (let t = 0; t < body.length; t++) {
    if (due(t)) await pace();
    const b = body[t] ?? 0;
    start[b + 1] = (start[b + 1] ?? 0) + 1;
  }
  for (let b = 0; b < bodyCount; b++) start[b + 1] = (start[b + 1] ?? 0) + (start[b] ?? 0);
  return start;
}

/** Step 6: per body, each boundary loop of OPEN half-edges, traversed against them, is fan-filled from its vertex
 *  average when it is small, planar, not a crack and its fan is valid. Each body's fill triangles follow its own. */
async function fillHoles(
  P: Float32Array,
  tris: Tris,
  neighbors: Int32Array,
  comp: Int32Array,
  compCount: number,
  bodyCount: number,
  diag: number,
  bounds: Bounds,
  pace: Pace,
): Promise<{ positions: Float32Array; tris: Tris; holes: number }> {
  const { indices } = tris;
  const triangles = indices.length / 3;
  const compArea = new Float64Array(compCount);
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    const c = comp[t] ?? 0;
    compArea[c] = (compArea[c] ?? 0) + Math.hypot(...normalOf(P, corner(indices, t, 0), corner(indices, t, 1), corner(indices, t, 2))) / 2;
  }
  const vertexCount = P.length / 3;
  const next = new Int32Array(vertexCount).fill(-1); // the loop's next vertex, against the open half-edge
  const outgoing = new Uint8Array(vertexCount); // open half-edges leaving the vertex in loop order (saturating)
  const loopComp = new Int32Array(vertexCount);
  const done = new Uint8Array(vertexCount);
  const start = await bodyStarts(tris.body, bodyCount, pace);
  const fills: number[][] = []; // per body, fill triangles' corners
  const centres: number[] = [];
  for (let b = 0; b < bodyCount; b++) {
    const open: number[] = [];
    for (let h = 3 * (start[b] ?? 0); h < 3 * (start[b + 1] ?? 0); h++) {
      if (due(h)) await pace();
      if (neighbors[h] !== OPEN) continue;
      const t = Math.floor(h / 3);
      const [from, to] = [corner(indices, t, h + 1), corner(indices, t, h)];
      if (outgoing[from] === 0) open.push(from);
      outgoing[from] = Math.min((outgoing[from] ?? 0) + 1, 2);
      next[from] = to;
      loopComp[from] = comp[t] ?? 0;
    }
    const bodyFills: number[] = [];
    let walked = 0; // one loop may hold most of the open vertices
    for (let i = 0; i < open.length; i++) {
      if (due(i)) await pace();
      const walk: number[] = [];
      let v = open[i] ?? 0;
      // Only through vertices with an open half-edge out of them, the ones `open` lists and the reset below clears.
      for (; v >= 0 && outgoing[v] && !done[v]; v = next[v] ?? -1) {
        if (due(++walked)) await pace();
        done[v] = 1;
        walk.push(v);
      }
      // A walk that comes back to one of its own vertices closes a loop there; an open chain may lead into it.
      const j = walk.indexOf(v);
      const loop = j < 0 ? [] : walk.slice(j);
      if (loop.length < 3 || loop.length > HOLE_MAX_EDGES || loop.some((w) => outgoing[w] !== 1)) continue;
      const centre = fanCentre(P, loop, compArea[loopComp[v] ?? 0] ?? 0, diag, bounds);
      if (!centre) continue;
      const c = vertexCount + centres.length / 3;
      centres.push(...centre);
      loop.forEach((w, i) => bodyFills.push(w, loop[(i + 1) % loop.length] ?? 0, c));
    }
    fills.push(bodyFills);
    for (let i = 0; i < open.length; i++) {
      if (due(i)) await pace();
      const v = open[i] ?? 0;
      [next[v], outgoing[v], done[v]] = [-1, 0, 0];
    }
  }
  const holes = centres.length / 3;
  if (holes === 0) return { positions: P, tris, holes };

  const positions = new Float32Array(P.length + centres.length);
  positions.set(P);
  positions.set(centres, P.length);
  const total = triangles + fills.reduce((sum, f) => sum + f.length / 3, 0);
  const out: Tris = { indices: new Uint32Array(3 * total), body: new Uint16Array(total), state: new Uint8Array(total) };
  let n = 0;
  for (let b = 0; b < bodyCount; b++) {
    const [s, e] = [start[b] ?? 0, start[b + 1] ?? 0];
    const bodyFills = fills[b] ?? [];
    out.indices.set(indices.subarray(3 * s, 3 * e), 3 * n);
    out.indices.set(bodyFills, 3 * (n + e - s));
    out.state.set(tris.state.subarray(s, e), n);
    out.state.fill(UNCOUNTED, n + e - s, n + e - s + bodyFills.length / 3);
    out.body.fill(b, n, (n += e - s + bodyFills.length / 3));
  }
  return { positions, tris: out, holes };
}

/** The float32 vertex average a loop is fan-filled from, or null when the loop must stay open. */
function fanCentre(P: Float32Array, loop: number[], compArea: number, diag: number, bounds: Bounds): number[] | null {
  const n = loop.length;
  const at = (i: number, k: number): number => P[3 * (loop[i % n] ?? 0) + k] ?? 0;
  const average = [0, 1, 2].map((k) => loop.reduce((sum, _, i) => sum + at(i, k), 0) / n);
  const newell = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const [k1, k2] = [(k + 1) % 3, (k + 2) % 3];
      newell[k] = (newell[k] ?? 0) + (at(i, k1) - at(i + 1, k1)) * (at(i, k2) + at(i + 1, k2));
    }
  }
  const length = Math.hypot(...newell);
  if (length / 2 > (n === 3 ? HOLE_TRI_AREA_FRAC : HOLE_AREA_FRAC) * compArea) return null;
  const offPlane = (i: number): number => Math.abs([0, 1, 2].reduce((sum, k) => sum + (at(i, k) - (average[k] ?? 0)) * (newell[k] ?? 0), 0)) / length;
  if (loop.some((_, i) => offPlane(i) > holePlane(diag))) return null;
  const centre = average.map(Math.fround);
  let fanLength = 0;
  for (let i = 0; i < n; i++) {
    const fan = Float64Array.of(at(i, 0), at(i, 1), at(i, 2), at(i + 1, 0), at(i + 1, 1), at(i + 1, 2), ...centre);
    const normal = normalOf(fan, 0, 1, 2);
    if (degenerate(fan, 0, 1, 2, bounds) || normal.reduce((sum, x, k) => sum + x * (newell[k] ?? 0), 0) <= 0) return null;
    fanLength += Math.hypot(...normal);
  }
  // The fan's normals sum to n whatever its centre, so their lengths sum to |n| only when none tilts from n. A loop
  // that crosses itself, its lobes cancelling, leaves n short and its fan folded onto itself, far above.
  return fanLength > (1 + HOLE_FAN_EXCESS) * length ? null : centre;
}

/** Step 7: a component whose signed volume about its body's bbox centre is negative is reversed; one that faces
 *  inward, a closed shell inside an odd number of its body's others (enclosedShells), when it is positive. Returns
 *  step 8's `flipped`: the counted triangles whose winding now differs from the input's. */
async function orientOutward(
  P: Float32Array,
  tris: Tris,
  neighbors: Int32Array,
  comp: Int32Array,
  compCount: number,
  bodyCount: number,
  touch: number,
  pace: Pace,
): Promise<number> {
  const { indices, body } = tris;
  const triangles = indices.length / 3;
  const box = new Float64Array(6 * bodyCount);
  for (let b = 0; b < bodyCount; b++) box.fill(Infinity, 6 * b, 6 * b + 3).fill(-Infinity, 6 * b + 3, 6 * b + 6);
  for (let i = 0; i < indices.length; i++) {
    if (due(i)) await pace();
    const [b, v] = [body[Math.floor(i / 3)] ?? 0, indices[i] ?? 0];
    for (let k = 0; k < 3; k++) {
      box[6 * b + k] = Math.min(box[6 * b + k] ?? 0, P[3 * v + k] ?? 0);
      box[6 * b + 3 + k] = Math.max(box[6 * b + 3 + k] ?? 0, P[3 * v + k] ?? 0);
    }
  }
  const volume = new Float64Array(compCount);
  const corners = new Float64Array(12); // the body's bbox centre, then the triangle's corners
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    const b = body[t] ?? 0;
    for (let k = 0; k < 3; k++) corners[k] = ((box[6 * b + k] ?? 0) + (box[6 * b + 3 + k] ?? 0)) / 2;
    for (let i = 0; i < 9; i++) corners[3 + i] = P[3 * corner(indices, t, Math.floor(i / 3)) + (i % 3)] ?? 0;
    const [nx, ny, nz] = normalOf(corners, 0, 2, 3);
    const [ax, ay, az] = [0, 1, 2].map((k) => (corners[3 + k] ?? 0) - (corners[k] ?? 0)) as [number, number, number];
    const c = comp[t] ?? 0;
    volume[c] = (volume[c] ?? 0) + ax * nx + ay * ny + az * nz;
  }
  const inward = await enclosedShells(P, tris, neighbors, comp, compCount, touch, pace);
  let flipped = 0;
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    const c = comp[t] ?? 0;
    if ((volume[c] ?? 0) * (inward[c] ? -1 : 1) < 0) flip(tris, neighbors, t);
    if (tris.state[t] === FLIPPED) flipped++;
  }
  return flipped;
}

/** Parity rays leave along the first of these that is unambiguous; none lies along an axis or a cube diagonal. */
export const PARITY_DIRECTIONS: readonly Vec3[] = (
  [
    [0.5773, 0.6181, 0.5331],
    [-0.7071, 0.309, 0.6358],
    [0.2718, -0.866, 0.4196],
    [-0.3141, -0.5772, -0.7539],
    [0.8414, 0.1415, -0.5216],
    [-0.1732, 0.9238, -0.3412],
    [0.6931, -0.4142, -0.5898],
    [-0.9003, -0.2236, 0.3734],
  ] as const
).map(([x, y, z]) => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
});
/** A hit within this barycentric distance of an edge or a vertex is ambiguous. */
const PARITY_EDGE = 1e-7;
/** A hit triangle whose plane the ray meets at |n·d| ≤ this·|n| (grazes) is ambiguous. */
const PARITY_GRAZE = 1e-7;

/**
 * Step 7's nesting: per component, 1 when it faces inward, an internal void. Only a closed shell (no open edge;
 * a non-manifold edge is allowed) of a body with two or more takes part. A shell casts only when its box lies
 * inside another closed shell's box of its body (faces may touch), and its rays count hits only on such shells.
 * Origins: the centroid of its largest triangle (the first of equal area) and its six axis-extreme vertices (each
 * the first in corner order). Per origin, the first of PARITY_DIRECTIONS whose ray is unambiguous gives the parity
 * of its hits at t >= 0; a hit is ambiguous within PARITY_EDGE of an edge or a vertex, or grazing. An origin within
 * `touch` (the weld cell) of a counted shell's plane, where its ray meets that shell, lies on it and counts even,
 * whichever side of it the shell is: counting that hit at t = 0 or not would depend on the side, so a model and its
 * mirror image differed. The shell faces inward when an origin resolves and every resolved one is odd; one even
 * origin, or none resolved, leaves it outward, as before nesting: a shell that cuts through or touches another
 * counts as material twice.
 */
async function enclosedShells(
  P: Float32Array,
  { indices, body }: Tris,
  neighbors: Int32Array,
  comp: Int32Array,
  compCount: number,
  touch: number,
  pace: Pace,
): Promise<Uint8Array> {
  const triangles = indices.length / 3;
  const inward = new Uint8Array(compCount);
  const closed = new Uint8Array(compCount).fill(1);
  const compBody = new Int32Array(compCount);
  const seed = new Int32Array(compCount).fill(-1);
  const seedArea = new Float64Array(compCount);
  const box = new Float32Array(6 * compCount);
  for (let c = 0; c < compCount; c++) box.fill(Infinity, 6 * c, 6 * c + 3).fill(-Infinity, 6 * c + 3, 6 * c + 6);
  const extreme = new Int32Array(6 * compCount).fill(-1); // per axis, the first vertex at the box's min, then max
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    const c = comp[t] ?? 0;
    compBody[c] = body[t] ?? 0;
    if ((neighbors[3 * t] ?? OPEN) === OPEN || (neighbors[3 * t + 1] ?? OPEN) === OPEN || (neighbors[3 * t + 2] ?? OPEN) === OPEN) closed[c] = 0;
    const area = areaOf(P, corner(indices, t, 0), corner(indices, t, 1), corner(indices, t, 2));
    if (seed[c] === -1 || area > (seedArea[c] ?? 0)) [seed[c], seedArea[c]] = [t, area];
    for (let j = 0; j < 3; j++) {
      const v = corner(indices, t, j);
      for (let k = 0; k < 3; k++) {
        const x = P[3 * v + k] ?? 0;
        if (x < (box[6 * c + k] ?? 0)) [box[6 * c + k], extreme[6 * c + k]] = [x, v];
        if (x > (box[6 * c + 3 + k] ?? 0)) [box[6 * c + 3 + k], extreme[6 * c + 3 + k]] = [x, v];
      }
    }
  }
  const shells = new Map<number, number>(); // closed shells per body
  for (let c = 0; c < compCount; c++) if (closed[c]) shells.set(compBody[c] ?? 0, (shells.get(compBody[c] ?? 0) ?? 0) + 1);
  const nested: number[] = [];
  for (let c = 0; c < compCount; c++) if (closed[c] && (shells.get(compBody[c] ?? 0) ?? 0) >= 2) nested.push(c);
  if (nested.length === 0) return inward;
  // a's box holds c's (faces may touch): necessary for a to enclose c.
  const around = (a: number, c: number): boolean => {
    for (let k = 0; k < 3; k++) {
      if ((box[6 * a + k] ?? 0) > (box[6 * c + k] ?? 0) || (box[6 * c + 3 + k] ?? 0) > (box[6 * a + 3 + k] ?? 0)) return false;
    }
    return true;
  };
  // The casters (a box inside another closed shell's of the body) and the shells around them, through a BVH of
  // the shells' boxes: one degenerate triangle (min, max, max) per shell, whose bounds are its box.
  const boxes = new Float32Array(6 * nested.length);
  nested.forEach((c, s) => boxes.set(box.subarray(6 * c, 6 * c + 6), 6 * s));
  const boxSoup = { positions: boxes, indices: Uint32Array.from({ length: 3 * nested.length }, (_, i) => 2 * Math.floor(i / 3) + Math.min(i % 3, 1)) };
  const boxBvh = await buildBvh(boxSoup, pace);
  const caster = new Uint8Array(compCount);
  const container = new Uint8Array(compCount);
  let work = 0; // shells and the boxes they meet since the last pace point: nested shells each meet all the outer ones
  for (const c of nested) {
    if (work >= PACE_EVERY) {
      work = 0;
      await pace();
    }
    work++;
    const lo: Vec3 = [box[6 * c] ?? 0, box[6 * c + 1] ?? 0, box[6 * c + 2] ?? 0];
    const hi: Vec3 = [box[6 * c + 3] ?? 0, box[6 * c + 4] ?? 0, box[6 * c + 5] ?? 0];
    containing(boxBvh, lo, hi, (e) => {
      work++;
      const a = nested[e] ?? 0;
      if (a === c || compBody[a] !== compBody[c] || !around(a, c)) return;
      caster[c] = 1;
      container[a] = 1;
    });
  }
  const walls: number[] = [];
  for (let t = 0; t < triangles; t++) {
    if (due(t)) await pace();
    if (container[comp[t] ?? 0]) walls.push(t);
  }
  if (walls.length === 0) return inward;
  const mesh = { positions: P, indices };
  const bvh = await buildBvh(mesh, pace, Uint32Array.from(walls));
  // A hit on a plane within `touch` of the origin that does not graze lies within this of it, behind or ahead.
  const behind = -touch / PARITY_GRAZE;
  for (const c of nested) {
    if (!caster[c]) continue;
    const s = seed[c] ?? 0;
    const origins: Vec3[] = [[0, 1, 2].map((k) => [0, 1, 2].reduce((sum, j) => sum + (P[3 * corner(indices, s, j) + k] ?? 0), 0) / 3) as Vec3];
    for (let q = 0; q < 6; q++) {
      const v = extreme[6 * c + q] ?? 0;
      origins.push([P[3 * v] ?? 0, P[3 * v + 1] ?? 0, P[3 * v + 2] ?? 0]);
    }
    let [resolved, even] = [0, false];
    for (const o of origins) {
      for (const d of PARITY_DIRECTIONS) {
        // One ray can cross most of the mesh: the triangles of a fan all hold its centre.
        await pace();
        let [hits, ambiguous, touching] = [0, false, false];
        traverse(
          bvh,
          mesh,
          o,
          d,
          behind,
          Infinity,
          (hit) => {
            const u = hit.tri;
            const a = comp[u] ?? 0;
            if (a === c || compBody[a] !== compBody[c] || !around(a, c)) return Infinity;
            const n = normalOf(P, corner(indices, u, 0), corner(indices, u, 1), corner(indices, u, 2));
            const across = Math.abs(n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / Math.hypot(...n);
            if (across > PARITY_GRAZE && Math.abs(hit.t) * across <= touch) {
              touching = true;
              return -Infinity;
            }
            if (hit.t < 0) return Infinity;
            if (across <= PARITY_GRAZE || Math.min(hit.u, hit.v, 1 - hit.u - hit.v) <= PARITY_EDGE) {
              ambiguous = true;
              return -Infinity;
            }
            hits++;
            return Infinity;
          },
          PARITY_EDGE,
        );
        if (ambiguous) continue;
        resolved++;
        even = touching || (hits & 1) === 0;
        break;
      }
      if (even) break;
    }
    inward[c] = !even && resolved > 0 ? 1 : 0;
  }
  return inward;
}

/** Step 9: vertices numbered by first use in the final index order; every array a copy that owns its buffer. */
async function compact(P: Float32Array, { indices, body }: Tris, bodies: readonly Body[], pace: Pace): Promise<Pick<Repaired, 'mesh' | 'bodies'>> {
  const remap = new Int32Array(P.length / 3).fill(-1);
  const out = new Uint32Array(indices.length);
  let count = 0;
  for (let i = 0; i < indices.length; i++) {
    if (due(i)) await pace();
    const v = indices[i] ?? 0;
    if (remap[v] === -1) remap[v] = count++;
    out[i] = remap[v] ?? 0;
  }
  const positions = new Float32Array(3 * count);
  for (let v = 0; v < remap.length; v++) {
    if (due(v)) await pace();
    const to = remap[v] ?? -1;
    if (to >= 0) positions.set(P.subarray(3 * v, 3 * v + 3), 3 * to);
  }
  const start = await bodyStarts(body, bodies.length, pace);
  const kept: Body[] = [];
  bodies.forEach((b, i) => {
    const [s, e] = [start[i] ?? 0, start[i + 1] ?? 0];
    if (e > s) kept.push({ ...b, triStart: s, triCount: e - s });
  });
  if (kept.length <= 1) return { mesh: { positions, indices: out }, bodies: kept };
  const bodyOfTri = new Uint16Array(body.length);
  kept.forEach((b, i) => bodyOfTri.fill(i, b.triStart, b.triStart + b.triCount));
  return { mesh: { positions, indices: out, bodyOfTri }, bodies: kept };
}
