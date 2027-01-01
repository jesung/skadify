// Finding the connectors a part already has (DESIGN §8.1): the wall a part's own Skadis-style connectors stand on, or,
// where no such set is sure on any wall and one wall alone has them, the hooks that stand on it by themselves, said as
// a maybe; or nothing. It only finds: it cuts nothing, selects nothing and changes nothing, and what it answers is
// previewed before a cut (§8.3).
// There is no mount frame here: this runs before Side is answered, and the hooked side of a part
// is often not among the sides the analysis offers, so the candidate walls are the list's own (surface.ts's
// `wallLevels`). Pure and paced, no manifold-3d and nothing of src/build, so it may run unasked on a part of any size
// and stop softly at any pace point (§4.4).
import { PACE_EVERY, type Pace } from '../geom/pace';
import {
  BEHIND_DIST,
  DETECT_DEPTH,
  DETECT_FLAT_DEG,
  DETECT_HEAD,
  DETECT_LIP,
  DETECT_LIP_NECK,
  DETECT_LIP_STRONG,
  DETECT_LIP_WIDTH,
  DETECT_MATE_WIDTH,
  DETECT_MAX_LENGTH,
  DETECT_MAX_PIECES,
  DETECT_MAX_TRIS,
  DETECT_MAX_WORK,
  DETECT_NECK,
  DETECT_NECK_LENGTH,
  DETECT_OWN_HOOK,
  DETECT_OWN_TAB,
  DETECT_OWN_TOL,
  DETECT_PARALLEL_DEG,
  DETECT_PITCH_TOL,
  DETECT_SHALLOW_DEG,
  DETECT_SLACK,
  DETECT_WIDTH,
  MIN_WALL_AREA,
  REMOVE_MIN_VOLUME,
} from '../geom/tolerances';
import { triData, type TriData } from '../geom/triData';
import type { TriMesh, Vec2, Vec3 } from '../geom/types';
import type { FoundMount } from '../rpc/protocol';
import type { Points } from '../systems/lattice';
import { MAX_BEYOND, surfaceAt, wallLevels, type WallBasis } from './surface';

type Soup = Pick<TriMesh, 'positions' | 'indices' | 'bodyOfTri'>;

/** A candidate wall (§8.1 step 1): one level of one normal cell, as a plane with the whole level on its kept side. */
export interface Wall {
  /** The level's area-weighted mean normal, unit, outward. */
  n: Vec3;
  /** The highest n·v over the level's vertices. */
  d: number;
  /** The level's largest triangle: what `surfaceAt` fits the wall from. */
  tri: number;
  /** The level's area (mm²). */
  area: number;
}

/** What is measured of a piece (§8.1 step 4), in mm and in the wall's plane (`planeAxes`). No up direction is used to
 *  measure; `sense` is what a lip says of one. */
export interface Measures {
  /** The narrowest width of the silhouette: the section at DETECT_NECK of the depth and every corner above it. */
  width: number;
  /** The section's extent along the long axis. */
  neck: number;
  /** The silhouette's extent along the long axis. */
  length: number;
  /** The longest of the sections at DETECT_HEAD of the depth, along the long axis: what a lip is measured by. The
   *  section's own length (`neck`) where the silhouette is not DETECT_LIP longer than the section: such a piece has no
   *  lip by either measure, and is not cut again. */
  head: number;
  /** How far that longest section reaches past an end of the section at DETECT_NECK, the further of its two ends,
   *  along the long axis: a hook's lip hangs to one side, a T's head stands half to each. 0 where `head` is the
   *  section's own length. */
  hang: number;
  /** The end the longest section overhangs, as a unit direction along the long axis in the wall's plane: the side a
   *  lip hangs to. [0, 0] where no section was cut higher up, and where the section reaches past both ends alike,
   *  within DETECT_LIP: a T's head says no side. Read only of a piece with a lip (`hasLip`). */
  sense: Vec2;
  /** The narrow axis, unit: the lattice's x when this piece is the anchor. */
  axis: Vec2;
  /** Where the lattice fit places the piece: the middle of its width and, along the long axis, of its section. */
  at: Vec2;
}

/** A piece standing on a wall (§8.1 step 3): a component of the wall's standing triangles over shared vertices. */
export interface Piece {
  /** Its triangles, full-mesh ids, ascending. */
  tris: number[];
  /** How far it stands out of the wall (mm). */
  depth: number;
  /** Its volume past the wall (mm³), closed on the wall's plane. */
  volume: number;
  /** Null when the depth is outside DETECT_DEPTH: the piece is an "other" and is not measured. */
  measures: Measures | null;
}

/** What the lattice fit reads of a slot-like piece. */
export interface Seat {
  axis: Vec2;
  at: Vec2;
  lip: boolean;
  /** skadify's own hook by its shape (`ownHook`): as the anchor it takes mates. Absent: not one. */
  own?: boolean;
  /** A mate (`mateLike`): skadify's own tab under the plain band. No anchor, and a member only of an own hook's set.
   *  Absent: not one. */
  mate?: boolean;
}

/** A set of seats on one lattice (§8.1 step 6). */
export interface LatticeFit {
  /** The anchor first, then the seats that fit it, by their place in the input. */
  members: number[];
  /** At least one member has a lip. */
  lip: boolean;
  /** The members lie on two lattice directions: not all in one row. */
  spread: boolean;
}

const DEG = Math.PI / 180;
const PARALLEL_COS = Math.cos(DETECT_PARALLEL_DEG * DEG);
const SHALLOW_COS = Math.cos(DETECT_SHALLOW_DEG * DEG);
const FLAT_SIN = Math.sin(DETECT_FLAT_DEG * DEG);
/** Every comparison with a band's end gives DETECT_SLACK: a size drawn on the bound is inside it wherever on the part
 *  it is drawn. */
const within = (x: number, [lo, hi]: readonly [number, number]): boolean => x >= lo - DETECT_SLACK && x <= hi + DETECT_SLACK;
/** How the triangles round one point of a piece lie (`piecesOf`): none with a plane yet, one, two or more all in one
 *  plane, or two that are not. */
const [NONE, ONE, FLAT, BENT] = [0, 1, 2, 3];

/** Two unit axes of the plane with normal `n`, with u × v = n: the coordinates every `Measures` is in. */
export function planeAxes(n: Vec3): [Vec3, Vec3] {
  const [ax, ay, az] = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  // n × the model axis n leans on least; then v = n × u.
  const e: Vec3 = ax <= ay && ax <= az ? [1, 0, 0] : ay <= az ? [0, 1, 0] : [0, 0, 1];
  const c: Vec3 = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const len = Math.hypot(...c);
  const u: Vec3 = [c[0] / len + 0, c[1] / len + 0, c[2] / len + 0];
  return [u, [n[1] * u[2] - n[2] * u[1] + 0, n[2] * u[0] - n[0] * u[2] + 0, n[0] * u[1] - n[1] * u[0] + 0]];
}

/** How much longer the piece is higher up than at its section (mm): a lean, whose sections are all one length, has 0. */
const lipOf = (m: Measures): number => m.head - m.neck;
/** A lip of DETECT_LIP_STRONG or more, all of it to one side: the section higher up is that much longer and reaches
 *  that far past one end of the section. Both, because each alone is something else: a head that stands 2 over each
 *  side of a tab is 4 longer and no hook, and a lean reaches past one end and is no longer. */
const strongLip = (m: Measures): boolean => lipOf(m) >= DETECT_LIP_STRONG - DETECT_SLACK && m.hang >= DETECT_LIP_STRONG - DETECT_SLACK;

/**
 * §8.1 step 5: a piece a Skadis slot would take, by its depth, its length, and its width and section in one of two
 * bands. The plain band, for a piece with a lip or without: DETECT_WIDTH and DETECT_NECK_LENGTH. The lip band, for a
 * piece with a lip of DETECT_LIP_STRONG or more to one side: DETECT_LIP_WIDTH, and a section from DETECT_LIP_NECK.
 */
export function slotLike({ depth, measures: m }: Piece): boolean {
  if (m === null || m.length > DETECT_MAX_LENGTH + DETECT_SLACK || !within(depth, DETECT_DEPTH)) return false;
  if (within(m.width, DETECT_WIDTH) && within(m.neck, DETECT_NECK_LENGTH)) return true;
  return strongLip(m) && within(m.width, DETECT_LIP_WIDTH) && within(m.neck, [DETECT_LIP_NECK, DETECT_NECK_LENGTH[1]]);
}

/** §8.1 step 5: the piece is longer higher up than at its section by DETECT_LIP or more. */
export const hasLip = (m: Measures): boolean => lipOf(m) >= DETECT_LIP - DETECT_SLACK;

/** Within DETECT_OWN_TOL of one of skadify's own numbers; the bound gives DETECT_SLACK, as `within` does. */
const near = (x: number, y: number): boolean => Math.abs(x - y) <= DETECT_OWN_TOL + DETECT_SLACK;

/** §8.1 step 5b: skadify's own Skadis hook by its shape: slot-like with a lip of DETECT_LIP_STRONG or more to one
 *  side, standing DETECT_OWN_HOOK.depth out of its wall on a section DETECT_OWN_HOOK.neck long. */
export function ownHook(piece: Piece): boolean {
  const m = piece.measures;
  return m !== null && slotLike(piece) && strongLip(m) && near(piece.depth, DETECT_OWN_HOOK.depth) && near(m.neck, DETECT_OWN_HOOK.neck);
}

/**
 * §8.1 step 5b, a mate: skadify's own Skadis tab by its shape where it is under the plain band: no lip,
 * DETECT_MATE_WIDTH wide, standing DETECT_OWN_TAB.depth out of its wall on a section DETECT_OWN_TAB.neck long. No
 * connector by itself (not `slotLike`), and evidence only at a lattice offset from an own hook (`latticeFit`).
 */
export function mateLike(piece: Piece): boolean {
  const m = piece.measures;
  return m !== null && !slotLike(piece) && !hasLip(m) && within(m.width, DETECT_MATE_WIDTH) && near(piece.depth, DETECT_OWN_TAB.depth) && near(m.neck, DETECT_OWN_TAB.neck);
}

/** The way the lips of `pieces` hang, in the plane's coordinates, unit: the mean `sense` of those that have a lip
 *  (`hasLip`) and a side. Null when none has, or when any of them has no positive dot with the first. */
export function lipsDown(pieces: readonly Measures[]): Vec2 | null {
  const voters = pieces.filter((m) => hasLip(m) && (m.sense[0] !== 0 || m.sense[1] !== 0));
  const first = voters[0];
  if (!first) return null;
  let [x, y] = [0, 0];
  for (const { sense } of voters) {
    if (sense[0] * first.sense[0] + sense[1] * first.sense[1] <= 0) return null;
    [x, y] = [x + sense[0], y + sense[1]];
  }
  const len = Math.hypot(x, y);
  return [x / len + 0, y / len + 0];
}

/**
 * §8.1 step 7, the evidence table: what a set of `matched` slot-like pieces on one lattice is worth. A fixed table,
 * not a tuned score; each row carries its tier. `sure` needs a lip or pieces on two lattice directions, however many
 * there are: one row tests only the lattice's `a`, which is no more evidence than a pair, and a comb of plain fins has
 * a row of any length on it. Null under two.
 */
export function confidenceOf(matched: number, lip: boolean, spread: boolean): Pick<FoundMount, 'confidence' | 'tier'> | null {
  if (matched < 2) return null;
  if (!lip && !spread) return { confidence: 0.6, tier: 'maybe' };
  return { confidence: matched >= 4 ? 0.9 : matched === 3 ? 0.8 : 0.75, tier: 'sure' };
}

/**
 * §8.1 step 6: the best set of `seats` that sit together on `lattice`. Each seat in turn is the anchor and its narrow
 * axis the lattice's x; a seat whose narrow axis is within DETECT_PARALLEL_DEG of the anchor's fits when its offset
 * from the anchor is within DETECT_PITCH_TOL of a lattice vector i·a + j·b other than zero, on both axes. A site is
 * counted once: a seat on a site that an earlier seat took for this anchor is no member and gives no evidence, as one
 * on the anchor's own site never was. The lattice is its own mirror image along both axes, so neither axis needs a
 * direction. The best set is the one the evidence table rates highest, then the largest, then the first anchor's.
 * Null when no two seats fit.
 *
 * A mate (`Seat.mate`) fits under skadify's own hook (`Seat.own`) only (R1f3a): the tab skadify builds under the plain
 * band is evidence at a lattice offset from its hook, as a second hook would be. It is no anchor, and under any other
 * anchor it is no member. Every pair without a mate is tested as it was.
 */
export async function latticeFit(seats: readonly Seat[], { a, b }: Points, pace: Pace): Promise<LatticeFit | null> {
  const det = a[0] * b[1] - a[1] * b[0];
  let best: (LatticeFit & { confidence: number }) | null = null;
  let work = 0;
  for (const [k, anchor] of seats.entries()) {
    if (anchor.mate) continue;
    const [xx, xy] = anchor.axis;
    const members = [k];
    const cells: Vec2[] = [];
    const taken = new Set<number>();
    let lip = anchor.lip;
    for (const [m, seat] of seats.entries()) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      if (m === k || (seat.mate && !anchor.own) || Math.abs(xx * seat.axis[0] + xy * seat.axis[1]) < PARALLEL_COS) continue;
      const [ox, oy] = [seat.at[0] - anchor.at[0], seat.at[1] - anchor.at[1]];
      // The offset along the anchor's narrow axis (x) and its long axis (z), then in lattice vectors.
      const [dx, dz] = [ox * xx + oy * xy, oy * xx - ox * xy];
      const [i, j] = [Math.round((dx * b[1] - dz * b[0]) / det), Math.round((a[0] * dz - a[1] * dx) / det)];
      if (i === 0 && j === 0) continue;
      if (Math.abs(dx - i * a[0] - j * b[0]) > DETECT_PITCH_TOL || Math.abs(dz - i * a[1] - j * b[1]) > DETECT_PITCH_TOL) continue;
      const site = (i + 32768) * 65536 + (j + 32768);
      if (taken.has(site)) continue;
      taken.add(site);
      members.push(m);
      cells.push([i, j]);
      lip ||= seat.lip;
    }
    const first = cells[0];
    const spread = first !== undefined && cells.some(([i, j]) => i * first[1] - j * first[0] !== 0);
    const rated = confidenceOf(members.length, lip, spread);
    if (!rated) continue;
    if (!best || rated.confidence > best.confidence || (rated.confidence === best.confidence && members.length > best.members.length)) {
      best = { members, lip, spread, confidence: rated.confidence };
    }
  }
  return best && { members: best.members, lip: best.lip, spread: best.spread };
}

/** The convex hull of the points (x, y pairs in `pts`), counter-clockwise, without repeats or points on an edge. */
function hullOf(pts: number[]): Vec2[] {
  const order = Array.from({ length: pts.length / 2 }, (_, i) => i).sort((p, q) => (pts[2 * p] ?? 0) - (pts[2 * q] ?? 0) || (pts[2 * p + 1] ?? 0) - (pts[2 * q + 1] ?? 0));
  const hull: Vec2[] = [];
  const turn = (o: Vec2, p: Vec2, x: number, y: number): number => (p[0] - o[0]) * (y - o[1]) - (p[1] - o[1]) * (x - o[0]);
  const chain = (from: number, to: number, step: number): void => {
    const base = hull.length;
    for (let k = from; k !== to; k += step) {
      const [x, y] = [pts[2 * (order[k] ?? 0)] ?? 0, pts[2 * (order[k] ?? 0) + 1] ?? 0];
      while (hull.length >= base + 2 && turn(hull[hull.length - 2] as Vec2, hull[hull.length - 1] as Vec2, x, y) <= 0) hull.pop();
      hull.push([x, y]);
    }
    hull.pop(); // the chain's last point is the next chain's first
  };
  chain(0, order.length, 1);
  chain(order.length - 1, -1, -1);
  return hull;
}

/**
 * §8.1 step 4 for one piece: `silhouette` is its section at DETECT_NECK of its depth and every corner of its surface
 * above that, and the first `sectionPts` points of it are the section, all as (x, y) pairs in the wall's plane. The
 * width and the narrow axis are those of the minimum-width rectangle over the edges of the silhouette's convex hull.
 * Null when the silhouette spans no area or the piece has no section (a loose shell hanging clear of the wall). `head`
 * is given as the section's own length, and `hang` as 0: `piecesOf` cuts the sections higher up where the silhouette
 * shows a lip.
 */
function measure(silhouette: number[], sectionPts: number): Measures | null {
  if (sectionPts === 0) return null;
  const hull = hullOf(silhouette);
  const h = hull.length;
  if (h < 3) return null;
  let width = Infinity;
  let [lx, ly] = [1, 0]; // the long axis: the edge the narrowest rectangle lies along
  for (let i = 0, j = 1; i < h; i++) {
    const [p, q] = [hull[i] as Vec2, hull[(i + 1) % h] as Vec2];
    const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
    const off = (k: number): number => ex * ((hull[k % h] as Vec2)[1] - p[1]) - ey * ((hull[k % h] as Vec2)[0] - p[0]);
    // The point furthest from this edge only moves on round the hull as the edge does.
    while (off(j + 1) > off(j)) j++;
    const len = Math.hypot(ex, ey);
    if (off(j) / len < width) [width, lx, ly] = [off(j) / len, ex / len, ey / len];
  }
  const [nx, ny] = [-ly, lx];
  let [n0, n1, l0, l1, s0, s1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of hull) {
    [n0, n1] = [Math.min(n0, x * nx + y * ny), Math.max(n1, x * nx + y * ny)];
    [l0, l1] = [Math.min(l0, x * lx + y * ly), Math.max(l1, x * lx + y * ly)];
  }
  for (let k = 0; k < sectionPts; k++) {
    const along = (silhouette[2 * k] ?? 0) * lx + (silhouette[2 * k + 1] ?? 0) * ly;
    [s0, s1] = [Math.min(s0, along), Math.max(s1, along)];
  }
  const [across, along] = [(n0 + n1) / 2, (s0 + s1) / 2];
  return { width, neck: s1 - s0, length: l1 - l0, head: s1 - s0, hang: 0, sense: [0, 0], axis: [nx + 0, ny + 0], at: [across * nx + along * lx, across * ny + along * ly] };
}

/**
 * §8.1 steps 3 and 4: the pieces of `standing`, a wall's standing triangles, in the order of their first triangle,
 * each with its depth and, when that is in DETECT_DEPTH, its measures. Pieces are the standing triangles' components
 * over the vertices they share that are not behind the wall. A component whose signed volume past the wall is under
 * REMOVE_MIN_VOLUME is dropped: the closed void shells of a hollow connector face inward, so theirs is negative. The
 * volume is that of the piece cut and closed at the wall's plane, so it is the same wherever the part lies. Neither
 * the volume nor the measures move with how a flat face is cut into triangles, also where they reach from the piece
 * to far behind the wall, fold over each other or have vertices of their own inside the face. `N` is the mesh's
 * triangle data. `local` is scratch, one −1 per vertex of the mesh, and is left as it was found.
 */
async function piecesOf({ positions: P, indices: I }: Soup, N: TriData, { n, d }: Wall, standing: readonly number[], local: Int32Array, pace: Pace): Promise<Piece[]> {
  const [u, v] = planeAxes(n);
  let work = 0;
  // The standing vertices, numbered as they come, in the wall's frame: (x, y) in its plane and the height above it.
  const verts: number[] = [];
  const xyh: number[] = [];
  for (const t of standing) {
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    for (let j = 0; j < 3; j++) {
      const q = I[3 * t + j] ?? 0;
      if ((local[q] ?? -1) >= 0) continue;
      local[q] = verts.push(q) - 1;
      const [x, y, z] = [P[3 * q] ?? 0, P[3 * q + 1] ?? 0, P[3 * q + 2] ?? 0];
      xyh.push(u[0] * x + u[1] * y + u[2] * z, v[0] * x + v[1] * y + v[2] * z, n[0] * x + n[1] * y + n[2] * z - d);
    }
  }
  // Components over shared vertices: the session's mesh is welded at load, and manifold's output is welded. A vertex
  // behind the wall joins nothing: where a piece's face is flush with a face of the part the two are one polygon to
  // a mesher, whose triangles then reach from the piece to vertices of the part behind the wall, and two pieces may
  // reach the same one.
  const parent = Int32Array.from({ length: verts.length }, (_, k) => k);
  const root = (k: number): number => {
    while ((parent[k] ?? k) !== k) k = parent[k] = parent[parent[k] ?? k] ?? k;
    return k;
  };
  const corner = (t: number, j: number): number => local[I[3 * t + j] ?? 0] ?? 0;
  const behind = (q: number): boolean => (xyh[3 * q + 2] ?? 0) < -BEHIND_DIST;
  for (const t of standing) {
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    let first = -1;
    for (let j = 0; j < 3; j++) {
      const q = corner(t, j);
      if (behind(q)) continue;
      if (first < 0) first = root(q);
      else parent[root(q)] = first;
    }
  }
  /** Where the edge between the standing vertices at `p` and `q` (places in `xyh`) is at height `h`, less (ox, oy).
   *  Taken from the lower-numbered end, so the two triangles on an edge get one point, to the last bit. Where `h` is
   *  not between the ends (the lower end of an edge of the section may lie within DETECT_SLACK above its height), the
   *  end nearer to it: a point of the edge always. */
  const crossing = (p: number, q: number, h: number, ox: number, oy: number): [number, number] => {
    const [lo, hi] = p < q ? [p, q] : [q, p];
    const s = Math.min(1, Math.max(0, (h - (xyh[lo + 2] ?? 0)) / ((xyh[hi + 2] ?? 0) - (xyh[lo + 2] ?? 0))));
    return [(xyh[lo] ?? 0) + s * ((xyh[hi] ?? 0) - (xyh[lo] ?? 0)) - ox, (xyh[lo + 1] ?? 0) + s * ((xyh[hi + 1] ?? 0) - (xyh[lo + 1] ?? 0)) - oy];
  };
  const cut: number[] = [];
  const byRoot = new Map<number, { tris: number[]; volume: number; depth: number; ox: number; oy: number }>();
  for (const t of standing) {
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    const q = [3 * corner(t, 0), 3 * corner(t, 1), 3 * corner(t, 2)] as const;
    // A standing triangle has a corner past the wall, so one that is not behind it.
    const r = root((q.find((k) => !behind(k / 3)) ?? 0) / 3);
    let piece = byRoot.get(r);
    if (!piece) byRoot.set(r, (piece = { tris: [], volume: 0, depth: 0, ox: xyh[3 * r] ?? 0, oy: xyh[3 * r + 1] ?? 0 }));
    // The triangle is cut at the wall's plane, and what of it is past the plane is summed as tetrahedra from a point
    // of the plane. That closes the piece on the plane, where its missing cap adds 0, whatever the triangles are: a
    // triangle left reaching behind the wall would leave the piece open there, and the sum would then move with the
    // point it is taken from; one whose far corners were only brought up onto the plane is another triangle, and
    // right only on a face square to the wall. The point is under a vertex of the piece, not under the model's
    // origin, so a part far from the origin loses no digits to it.
    const { ox, oy } = piece;
    cut.length = 0;
    for (let j = 0; j < 3; j++) {
      const [qa, qb] = [q[j] ?? 0, q[(j + 1) % 3] ?? 0];
      const [ha, hb] = [xyh[qa + 2] ?? 0, xyh[qb + 2] ?? 0];
      if (ha >= 0) cut.push((xyh[qa] ?? 0) - ox, (xyh[qa + 1] ?? 0) - oy, ha);
      if (ha >= 0 !== hb >= 0) cut.push(...crossing(qa, qb, 0, ox, oy), 0);
      piece.depth = Math.max(piece.depth, ha);
    }
    // `cut` is the triangle, or the three or four corners of its part past the plane, in order.
    for (let k = 3; k + 5 < cut.length; k += 3) {
      const [ax, ay, ah, bx, by, bh, cx, cy, ch] = [cut[0] ?? 0, cut[1] ?? 0, cut[2] ?? 0, cut[k] ?? 0, cut[k + 1] ?? 0, cut[k + 2] ?? 0, cut[k + 3] ?? 0, cut[k + 4] ?? 0, cut[k + 5] ?? 0];
      piece.volume += (ax * (by * ch - bh * cy) - ay * (bx * ch - bh * cx) + ah * (bx * cy - by * cx)) / 6;
    }
    piece.tris.push(t);
  }
  // What is measured: the piece's surface at and above DETECT_NECK of its depth, as the points its silhouette's hull
  // can turn on. Those are the points where the piece's edges pass that height (the section) and its vertices above
  // it (by DETECT_SLACK or more: `over`, below). Each is a true point of its triangle, also when the triangle's other
  // corners are far behind the wall: the height is past the wall, so cutting the triangle at the wall first changes nothing. What is in doubt is the
  // triangle. An edge or a vertex inside one flat face is the mesher's choice. Where the face's triangles lie inside
  // it, such a point is a point of the face, and inside the hull of the face's own corners; where they fold over each
  // other and over the air beside the face, as a fan across an outline that is not convex does, it may be a point of
  // no face at all, as far from the piece as the part is long. The surface's own points are where it is not flat: an
  // edge whose triangles are not in one plane, a vertex whose triangles are not. So a point counts only when the
  // triangles round it are not in one plane (FLAT_SIN between their normals, either way up: a triangle turned over is
  // in its face's plane still), or when they do not close round it, as in an open mesh: an edge with fewer than two
  // triangles that have a plane, a vertex with an edge that is on an odd number of its triangles. A flat face's part
  // above the height is a polygon whose corners are such points, so the hull loses nothing by the rest.
  /** How the triangles at one point lie once triangle `t` is counted: `lie` is how they lay before, and the first
   *  triangle's unit normal is kept in `first` from place `o`. A triangle of no area has no plane and counts nowhere. */
  const laid = (first: number[] | Float64Array, o: number, lie: number, t: number): number => {
    const [nx, ny, nz] = [N[4 * t] ?? 0, N[4 * t + 1] ?? 0, N[4 * t + 2] ?? 0];
    if (lie === BENT || (nx === 0 && ny === 0 && nz === 0)) return lie;
    if (lie === NONE) {
      [first[o], first[o + 1], first[o + 2]] = [nx, ny, nz];
      return ONE;
    }
    const [fx, fy, fz] = [first[o] ?? 0, first[o + 1] ?? 0, first[o + 2] ?? 0];
    return Math.hypot(fy * nz - fz * ny, fz * nx - fx * nz, fx * ny - fy * nx) > FLAT_SIN ? BENT : FLAT;
  };
  const pieces: Piece[] = [];
  // Per standing vertex, used only for a vertex above its piece's height, whose triangles are all that piece's:
  // whether it was met, how its triangles lie with the first one's normal, and its neighbours' numbers xor-ed, each
  // once per triangle. An edge on two of the vertex's triangles cancels, so the xor is 0 when every edge at the vertex
  // is on two, and otherwise the xor of the far ends of its open edges (on one triangle only). A vertex has an even
  // number of those: two never cancel, being two different vertices, but four or more can (0 ^ 1 ^ 2 ^ 3 is 0), where
  // two boundary loops of an open mesh touch. Such a vertex is taken for one inside a face, and where its triangles
  // lie flat the outline loses that corner: the piece can only look less like a connector (DESIGN §8.1's known
  // limits; TODO R1f).
  const met = new Uint8Array(verts.length);
  const lies = new Uint8Array(verts.length);
  const firsts = new Float64Array(3 * verts.length);
  const ring = new Int32Array(verts.length);
  const ends = new Map<number, number>();
  for (const { tris, volume, depth } of byRoot.values()) {
    await pace();
    if (volume < REMOVE_MIN_VOLUME) continue;
    if (!within(depth, DETECT_DEPTH)) {
      pieces.push({ tris, depth, volume, measures: null });
      continue;
    }
    // The section is taken at `at`. What is above it is told DETECT_SLACK higher, at `over`: a ledge drawn on the
    // height (a root flare 2.5 high under a reach of 10) is stored a few millionths to either side of it by where the
    // part lies, and would be measured at one place and passed under at the next. So a ledge on the height is under
    // the section at every place, as a lower one is, and the piece is measured by what stands above it. The points
    // stay those at `at`, so no measure moves by the slack: on a leaning piece a section cut higher is one further
    // along.
    const at = DETECT_NECK * depth;
    const over = at + DETECT_SLACK;
    // One record per edge that passes the height: where (x, y), the first normal, and how its triangles lie.
    const end: number[] = [];
    const above: number[] = [];
    ends.clear();
    for (const t of tris) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      const q = [3 * corner(t, 0), 3 * corner(t, 1), 3 * corner(t, 2)] as const;
      for (let j = 0; j < 3; j++) {
        const [qa, qb, qc] = [q[j] ?? 0, q[(j + 1) % 3] ?? 0, q[(j + 2) % 3] ?? 0];
        const [ha, hb] = [xyh[qa + 2] ?? 0, xyh[qb + 2] ?? 0];
        if (ha >= over) {
          const k = qa / 3;
          if (!met[k]) {
            met[k] = 1;
            above.push(qa);
          }
          lies[k] = laid(firsts, qa, lies[k] ?? NONE, t);
          ring[k] = (ring[k] ?? 0) ^ (qb / 3) ^ (qc / 3);
        }
        // An edge with one end below the height and one above it: two of the triangle's edges, or none.
        if (ha < over === hb < over) continue;
        const key = (Math.min(qa, qb) / 3) * verts.length + Math.max(qa, qb) / 3;
        let e = ends.get(key);
        if (e === undefined) {
          ends.set(key, (e = end.length));
          end.push(...crossing(qa, qb, at, 0, 0), 0, 0, 0, NONE);
        }
        end[e + 5] = laid(end, e + 2, end[e + 5] ?? NONE, t);
      }
    }
    const silhouette: number[] = [];
    for (let e = 0; e < end.length; e += 6) if (end[e + 5] !== FLAT) silhouette.push(end[e] ?? 0, end[e + 1] ?? 0);
    const sectionPts = silhouette.length / 2;
    for (const qa of above) if (lies[qa / 3] !== FLAT || ring[qa / 3] !== 0) silhouette.push(xyh[qa] ?? 0, xyh[qa + 1] ?? 0);
    const measures = measure(silhouette, sectionPts);
    // The lip: the sections at DETECT_HEAD of the depth, cut as the section above is (the edges that pass the height,
    // without those inside a flat face), in one more pass, and only where the silhouette is longer than the section:
    // a piece that is not has no lip by either measure. What is kept of each is its extent along the long axis. Each
    // is cut DETECT_SLACK above its height, so a lip whose underside lies on the height is cut through and not
    // missed or met by float rounding: a lip drawn a tenth of the depth thick is seen at the top height.
    if (measures && measures.length - measures.neck >= DETECT_LIP - DETECT_SLACK) {
      const [lx, ly] = [measures.axis[1], -measures.axis[0]];
      const H = DETECT_HEAD.length;
      // One record per edge and height it passes: where along the long axis, the first normal, how its triangles lie.
      const cuts: number[] = [];
      ends.clear();
      for (const t of tris) {
        if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
        const q = [3 * corner(t, 0), 3 * corner(t, 1), 3 * corner(t, 2)] as const;
        for (let j = 0; j < 3; j++) {
          const [qa, qb] = [q[j] ?? 0, q[(j + 1) % 3] ?? 0];
          const [ha, hb] = [xyh[qa + 2] ?? 0, xyh[qb + 2] ?? 0];
          for (let k = 0; k < H; k++) {
            const h = (DETECT_HEAD[k] ?? 0) * depth + DETECT_SLACK;
            if (ha < h === hb < h) continue;
            const key = ((Math.min(qa, qb) / 3) * verts.length + Math.max(qa, qb) / 3) * H + k;
            let e = ends.get(key);
            if (e === undefined) {
              ends.set(key, (e = cuts.length));
              const [x, y] = crossing(qa, qb, h, 0, 0);
              cuts.push(x * lx + y * ly, k, 0, 0, 0, NONE);
            }
            cuts[e + 5] = laid(cuts, e + 2, cuts[e + 5] ?? NONE, t);
          }
        }
      }
      const span = Array.from({ length: H }, (): [number, number] => [Infinity, -Infinity]);
      for (let e = 0; e < cuts.length; e += 6) {
        if (cuts[e + 5] === FLAT) continue;
        const of = span[cuts[e + 1] ?? 0] as [number, number];
        const along = cuts[e] ?? 0;
        if (along < of[0]) of[0] = along;
        if (along > of[1]) of[1] = along;
      }
      // The longest of them, how far it reaches past an end of the section, whose middle along the axis is `at`'s, and
      // which end: a side is said only when it reaches DETECT_LIP further past one end than past the other.
      const mid = measures.at[0] * lx + measures.at[1] * ly;
      const [n0, n1] = [mid - measures.neck / 2, mid + measures.neck / 2];
      measures.head = 0;
      for (const [s0, s1] of span) if (s1 - s0 > measures.head) {
        const [lo, hi] = [n0 - s0, s1 - n1];
        const to = Math.abs(lo - hi) < DETECT_LIP - DETECT_SLACK ? 0 : lo > hi ? -1 : 1;
        [measures.head, measures.hang, measures.sense] = [s1 - s0, Math.max(0, lo, hi), [to * lx + 0, to * ly + 0]];
      }
    }
    pieces.push({ tris, depth, volume, measures });
  }
  for (const q of verts) local[q] = -1;
  return pieces;
}

/**
 * How far the scan is (§8.1), as the shares of its time that its stretches take: the passes over the triangles,
 * measuring the walls, the lattice fit, and the three stretches of the fit of the wall found (`surfaceAt`: up to the
 * vertex stars, the edge neighbours, the wall itself). Each share advances by its own known bound, so the fraction is
 * in [0, 1), never goes back, and jumps forward where a share ends early or is not run: a part with no find ends at
 * the lattice fit.
 *
 * The weights are a timing in Node of the two parts of 1 000 000 triangles, the median of five runs each. On
 * `bigWithPegs(1_000_000)`, found on four pegs, of 1 050 ms: the passes 505 (the normals 42, the binning and the
 * levelling 214, the offsets 41, the standing pass 208), measuring its 40 standing triangles 0.4, the lattice fit 2,
 * and the wall found 543 (up to the vertex stars 116, the edge neighbours 319, the wall 108): 0.48, 0.00, 0.00, 0.11,
 * 0.30 and 0.10 of the whole. `big(1_000_000)`, with no find, is the passes alone, 584 ms the same way. Measuring
 * and the lattice fit are given 0.02 and 0.01, off the neighbours, so that they show on a part with more standing on
 * its walls than four pegs: measuring costs about 1.4 ms per 1 000 standing triangles (DETECT_MAX_WORK). The wall
 * itself is given the hundredth the rounding leaves, so that the six are 1 together.
 */
export const SCAN_SHARE = { passes: 0.48, walls: 0.02, fit: 0.01, stars: 0.11, neighbours: 0.27, wall: 0.11 } as const;

/** `pace`, telling `at` first how many times it was called before: the fraction is counted at the pace points the
 *  loops already have, with no pass and no pace of its own. */
export function counting(pace: Pace, at: (calls: number) => void): Pace {
  let calls = 0;
  return async () => {
    at(calls++);
    await pace();
  };
}

/** The items visited before the pace point that `calls` came before, in `passes` loops over `length` items one after
 *  the other, each pacing once per PACE_EVERY items; all of them at any pace point after the loops. */
export function visited(calls: number, length: number, passes = 1): number {
  const per = Math.ceil(length / PACE_EVERY);
  return calls >= passes * per ? passes * length : Math.floor(calls / per) * length + (calls % per) * PACE_EVERY;
}

/**
 * §8.1 steps 1 to 4: the candidate walls of the included triangles `tris`, each with the pieces standing on it.
 *
 * 1. The walls are the list's levels (`wallLevels`: the two heaviest levels of each of the heaviest normal cells) of
 *    at least MIN_WALL_AREA, each as the plane of its own mean normal through its highest vertex. No fit, no adjacency.
 * 2. One pass tests every included triangle against every wall: it stands on a wall when its highest vertex is more
 *    than BEHIND_DIST past it. A wall with more than DETECT_MAX_TRIS standing triangles, or with more than MAX_BEYOND
 *    of the included area standing, is a section through the part. A wall that MIN_WALL_AREA or more of standing
 *    triangles leave within DETECT_SHALLOW_DEG (they touch it and face nearly as it does) is one facet of a rough or
 *    curved surface, which rises through the facet's plane. Either is dropped where the pass finds that out. Of the
 *    walls left, the ones with the fewest standing triangles are measured first, and a wall that would take the
 *    running total past DETECT_MAX_WORK is not measured, nor any after it (ties by the walls' own order).
 * 3. and 4. `piecesOf`, for the walls measured, in the walls' own order.
 *
 * `progress`, when given, is told how far the scan is at its pace points: the passes' and the walls' shares of
 * SCAN_SHARE. It changes no answer. `basis`, when given, is the mesh's `triData` and the included triangles'
 * `wallLevels`, read and not built again: the fraction then starts where those passes would have ended.
 */
export async function scanWalls(
  mesh: Soup,
  tris: Uint32Array,
  pace: Pace,
  progress?: (frac: number) => void,
  basis?: WallBasis,
): Promise<{ wall: Wall; pieces: Piece[] }[]> {
  const { positions: P, indices: I } = mesh;
  // The passes' share: the triangles visited over the mesh's (the normals) and four times the included ones (the
  // binning and the levelling, the walls' offsets, the standing pass). `before` is what the earlier passes visited.
  const [all, own] = [I.length / 3, tris.length];
  const pass = (before: number, length: number, passes = 1): Pace =>
    progress ? counting(pace, (calls) => progress((SCAN_SHARE.passes * (before + visited(calls, length, passes))) / (all + 4 * own))) : pace;
  const N = basis?.N ?? (await triData(mesh, pass(0, all)));
  const { levels, levelOfTri, total } = basis?.levels ?? (await wallLevels(mesh, tris, N, pass(all, own, 2)));

  const walls: Wall[] = [];
  const wallOfLevel = new Map<number, number>();
  for (const level of levels) {
    if (level.area < MIN_WALL_AREA) continue;
    const len = Math.hypot(...level.normal);
    wallOfLevel.set(level.id, walls.length);
    // + 0: a −0 component reads as 0, as surface.ts's fit gives it.
    walls.push({ n: [level.normal[0] / len + 0, level.normal[1] / len + 0, level.normal[2] / len + 0], d: -Infinity, tri: level.tri, area: level.area });
  }
  if (walls.length === 0) return [];
  const offsets = pass(all + 2 * own, own);
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await offsets();
    const wall = walls[wallOfLevel.get(levelOfTri[k] ?? -1) ?? -1];
    if (!wall) continue;
    const t = tris[k] ?? 0;
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      wall.d = Math.max(wall.d, wall.n[0] * (P[q] ?? 0) + wall.n[1] * (P[q + 1] ?? 0) + wall.n[2] * (P[q + 2] ?? 0));
    }
  }

  const W = walls.length;
  const plane = Float64Array.from(walls.flatMap(({ n, d }) => [n[0], n[1], n[2], d]));
  const standing: number[][] = walls.map(() => []);
  const area = new Float64Array(W);
  const shallow = new Float64Array(W);
  const dropped = new Uint8Array(W);
  // The walls still live, packed at the front of `liveW`, and nothing allocated per triangle: this pass is the scan's
  // cost on a large part. Each wall's list is in `tris`' order, whatever order the walls are tested in.
  const liveW = Int32Array.from({ length: W }, (_, w) => w);
  const half = MAX_BEYOND * total;
  let live = W;
  const stand = pass(all + 3 * own, own);
  for (let k = 0; k < tris.length && live > 0; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await stand();
    const t = tris[k] as number;
    const a = 3 * (I[3 * t] as number);
    const b = 3 * (I[3 * t + 1] as number);
    const c = 3 * (I[3 * t + 2] as number);
    const ax = P[a] as number, ay = P[a + 1] as number, az = P[a + 2] as number;
    const bx = P[b] as number, by = P[b + 1] as number, bz = P[b + 2] as number;
    const cx = P[c] as number, cy = P[c + 1] as number, cz = P[c + 2] as number;
    for (let l = 0; l < live; l++) {
      const w = liveW[l] as number;
      const nx = plane[4 * w] as number, ny = plane[4 * w + 1] as number, nz = plane[4 * w + 2] as number;
      const past = plane[4 * w + 3] as number;
      const ha = nx * ax + ny * ay + nz * az;
      const hb = nx * bx + ny * by + nz * bz;
      const hc = nx * cx + ny * cy + nz * cz;
      const hi = ha > hb ? (ha > hc ? ha : hc) : hb > hc ? hb : hc;
      if (!(hi - past > BEHIND_DIST)) continue;
      const lo = ha < hb ? (ha < hc ? ha : hc) : hb < hc ? hb : hc;
      const list = standing[w] as number[];
      list.push(t);
      const ar = N[4 * t + 3] as number;
      area[w] = (area[w] as number) + ar;
      // Shallow: it touches the wall and faces within DETECT_SHALLOW_DEG of the wall's own direction.
      if (lo - past <= BEHIND_DIST && nx * (N[4 * t] as number) + ny * (N[4 * t + 1] as number) + nz * (N[4 * t + 2] as number) >= SHALLOW_COS) shallow[w] = (shallow[w] as number) + ar;
      // The list stops at DETECT_MAX_TRIS + 1: a dropped wall holds nothing.
      if (list.length > DETECT_MAX_TRIS || (area[w] as number) > half || (shallow[w] as number) >= MIN_WALL_AREA) {
        dropped[w] = 1;
        list.length = 0;
        live--;
        liveW[l] = liveW[live] as number;
        l--;
      }
    }
  }

  // The work bound: the lightest walls first, until the next would take the total past DETECT_MAX_WORK.
  const order = walls.map((_, w) => w).filter((w) => !dropped[w] && (standing[w] as number[]).length > 0);
  order.sort((p, q) => (standing[p] as number[]).length - (standing[q] as number[]).length || p - q);
  const measured = new Uint8Array(W);
  let spent = 0;
  for (const w of order) {
    spent += (standing[w] as number[]).length;
    if (spent > DETECT_MAX_WORK) break;
    measured[w] = 1;
  }

  // The walls' share: the standing triangles visited over three times those of the walls measured, known now. Three
  // is `piecesOf`'s passes over a wall's whole list, which pace on one counter: once per PACE_EVERY triangles of the
  // three together. Its passes over single pieces are run or not by what the pieces are; at their pace points the
  // wall's list counts as visited in full, so the first of them moves the share to the wall's end and the rest move
  // nothing.
  const lists = walls.map((_, w) => (measured[w] ? (standing[w] as number[]).length : 0));
  const sum = 3 * lists.reduce((a, b) => a + b, 0);
  let before = 0;

  const out: { wall: Wall; pieces: Piece[] }[] = [];
  const local = new Int32Array(P.length / 3).fill(-1);
  for (const [w, wall] of walls.entries()) {
    await pace();
    if (!measured[w]) continue;
    const [from, length] = [before, lists[w] as number];
    const wallPace = progress ? counting(pace, (calls) => progress(SCAN_SHARE.passes + (SCAN_SHARE.walls * (from + Math.min(calls * PACE_EVERY, 3 * length))) / sum)) : pace;
    out.push({ wall, pieces: await piecesOf(mesh, N, wall, standing[w] as number[], local, wallPace) });
    before += 3 * length;
  }
  return out;
}

/** What `ahead` orders two walls' finds by. */
export type Ranked = Pick<FoundMount, 'confidence' | 'matched'> & { wall: Pick<Wall, 'area' | 'tri'> };

/** §8.1 step 8: whether the find `a` is answered rather than `b`: the higher confidence, then the more matched, then
 *  the larger wall, then the lower triangle. */
export function ahead(a: Ranked, b: Ranked): boolean {
  return (a.confidence - b.confidence || a.matched - b.matched || a.wall.area - b.wall.area || b.wall.tri - a.wall.tri) > 0;
}

/** §8.1 step 7b: what hooks by themselves are worth: a `maybe`, said hedged, under every row of the evidence table
 *  that is `sure` and over the table's own `maybe`. */
export const ALONE: Pick<FoundMount, 'confidence' | 'tier'> = { confidence: 0.7, tier: 'maybe' };

/** Hooks by themselves: their places in the slot-like pieces given, and the way their lips hang. */
export interface HooksAlone {
  members: number[];
  down: Vec2;
}

/**
 * §8.1 step 7b, asked of every wall's slot-like pieces: those that are hooks by themselves, one or more. A hook is a
 * piece with a lip of DETECT_LIP_STRONG or more to one side (`strongLip`, and a `sense`). They are an answer only when
 * their narrow axes are one direction, within DETECT_PARALLEL_DEG of the first's, and their lips hang one way
 * (`lipsDown`): hooks that could not go into one board together are none. The wall's other slot-like pieces are no
 * members. Null when there is no hook, or when they disagree.
 */
export function hooksAlone(slots: readonly Measures[]): HooksAlone | null {
  const members = slots.flatMap((m, k) => (strongLip(m) && (m.sense[0] !== 0 || m.sense[1] !== 0) ? [k] : []));
  const first = slots[members[0] ?? -1];
  if (!first) return null;
  const hooks = members.map((k) => slots[k] as Measures);
  if (hooks.some((m) => Math.abs(m.axis[0] * first.axis[0] + m.axis[1] * first.axis[1]) < PARALLEL_COS)) return null;
  const down = lipsDown(hooks);
  return down && { members, down };
}

/**
 * The wall the connectors of the included triangles `tris` stand on (§8.1), or null: Skadis-style connectors, by
 * `lattice` (the board's point lattice); or, where no such set is sure on any wall and one wall alone has them, the
 * hooks that stand on it by themselves, said as a maybe (`hooksAlone`). On each candidate wall (`scanWalls`) the
 * slot-like pieces are fitted to the lattice (`latticeFit`) and the fit is rated by the evidence table
 * (`confidenceOf`); `others` is every other piece standing on that wall. On a wall with an own hook (`ownHook`) its
 * mates (`mateLike`) go with the slot-like pieces: counted where a hook's set takes them, others where none does. A
 * wall with more than DETECT_MAX_PIECES slot-like pieces, mates among them where it has an own hook, is not fitted:
 * the fit is quadratic. The wall chosen is the one `ahead` of the others; it is then
 * fitted exactly as a click on it would be (`surfaceAt`), and when that gives no surface the answer is null: no other wall is tried, but one: where
 * hooks by themselves came before a set that is a maybe and their wall gives no surface, the set is answered as it
 * was before them. `matched` and `others` are what the scan saw on the level's own plane: the cut's count is the
 * preview's (build.removal).
 *
 * `progress`, when given, is told how far the scan is at its pace points, by SCAN_SHARE: a fraction in [0, 1) that
 * never goes back. The answer is the end; it is the same with and without. `basis` is `scanWalls`'.
 */
export async function detectMounts(
  mesh: Soup,
  tris: Uint32Array,
  lattice: Points,
  pace: Pace,
  progress?: (frac: number) => void,
  basis?: WallBasis,
): Promise<FoundMount | null> {
  type Candidate = Omit<FoundMount, 'surface' | 'down'> & { wall: Wall; lips: Vec2 | null };
  let best: Candidate | null = null;
  let alone: Candidate | null = null;
  let aloneWalls = 0;
  const scan = await scanWalls(mesh, tris, pace, progress, basis);
  const scanned = SCAN_SHARE.passes + SCAN_SHARE.walls;
  for (const [k, { wall, pieces }] of scan.entries()) {
    await pace();
    // On a wall with an own hook a mate is kept with the slot-like pieces, marked: it is counted where a hook's set
    // takes it, and is an other where none does. A wall without an own hook is fitted, and capped, as it was.
    const owned = pieces.some(ownHook);
    const slots = pieces.filter((piece) => slotLike(piece) || (owned && mateLike(piece)));
    const seats = slots.map((piece): Seat => {
      const m = piece.measures as Measures;
      return { axis: m.axis, at: m.at, lip: hasLip(m), own: ownHook(piece), mate: mateLike(piece) };
    });
    if (seats.length > DETECT_MAX_PIECES) continue;
    // The fit's share: the walls fitted and, of this one, the pairs of seats tried over all its pairs.
    const pairs = seats.length * seats.length;
    const fitPace = progress ? counting(pace, (calls) => progress(scanned + (SCAN_SHARE.fit * (k + visited(calls, pairs) / pairs)) / scan.length)) : pace;
    const fit = await latticeFit(seats, lattice, fitPace);
    const rated = fit && confidenceOf(fit.members.length, fit.lip, fit.spread);
    // Hooks by themselves (step 7b), one or more: kept apart from the sets on the lattice, and counted by wall.
    const hooks = hooksAlone(slots.map(({ measures }) => measures as Measures));
    if (hooks) {
      aloneWalls++;
      alone = { ...ALONE, matched: hooks.members.length, others: pieces.length - hooks.members.length, wall, lips: hooks.down };
    }
    if (!fit || !rated) continue;
    const lips = lipsDown(fit.members.map((m) => slots[m]?.measures as Measures));
    const found = { ...rated, matched: fit.members.length, others: pieces.length - fit.members.length, wall, lips };
    if (!best || ahead(found, best)) best = found;
  }
  // Step 7b's place in the order: after a set that is sure on any wall, before a set that is a maybe. Hooks alone on
  // two walls could not go into one board together: they are no answer, and what the sets say stands. A wall is a
  // level, so hooks that stand past a second level of their wall's facing (a raised pad, a step, a back rough by more
  // than a level) are counted on both and are no answer either: §8.1's limits of step 7b. The set they come before is
  // kept: it is answered after all when the hooks' wall gives no surface.
  let behind: Candidate | null = null;
  if (best?.tier !== 'sure' && alone && aloneWalls === 1) [behind, best] = [best, alone];
  if (!best) return null;
  // The surface's three shares, by pace points, in `surfaceAt`'s order: it paces once per PACE_EVERY of the mesh's
  // triangles three times and of its vertices once (the normals and the vertex stars), of the mesh's triangles once
  // more (the edge neighbours), and of the included triangles twice (the wall). Its walk over the wall and its pass
  // over the wall's own triangles are as long as the wall is large: what they add is held at the bound. A pace point
  // has work after it, so the last share is never whole. Where the session's cache of fits (§8.3) already holds the
  // basis, the fit's first pace points are the wall's: the fraction is held lower until the answer.
  const per = (length: number): number => Math.ceil(length / PACE_EVERY);
  const [all, points, own] = [per(mesh.indices.length / 3), per(mesh.positions.length / 3), per(tris.length)];
  const surfacePace = !progress
    ? pace
    : counting(pace, (calls) => {
        const [stars, neighbours, wall] = [Math.min(calls, 3 * all + points), Math.min(Math.max(calls - 3 * all - points, 0), all), Math.min(Math.max(calls - 4 * all - points, 0), 2 * own - 1)];
        progress(scanned + SCAN_SHARE.fit + (SCAN_SHARE.stars * stars) / (3 * all + points) + (SCAN_SHARE.neighbours * neighbours) / all + (SCAN_SHARE.wall * wall) / (2 * own));
      });
  let surface = await surfaceAt(mesh, tris, best.wall.tri, surfacePace, basis?.fits);
  // The second fit's pace points are past the first's: the fraction is held at its bound.
  if (!surface && behind) [best, surface] = [behind, await surfaceAt(mesh, tris, behind.wall.tri, surfacePace, basis?.fits)];
  if (!surface) return null;
  const { wall, lips, ...rest } = best;
  // The lips' way in M: out of the wall's plane coordinates, and into the plane the answer carries.
  let down: Vec3 | null = null;
  if (lips) {
    const [u, v] = planeAxes(wall.n);
    const w: Vec3 = [lips[0] * u[0] + lips[1] * v[0], lips[0] * u[1] + lips[1] * v[1], lips[0] * u[2] + lips[1] * v[2]];
    const { n } = surface.plane;
    const k = w[0] * n[0] + w[1] * n[1] + w[2] * n[2];
    const p: Vec3 = [w[0] - k * n[0], w[1] - k * n[1], w[2] - k * n[2]];
    const len = Math.hypot(...p);
    down = [p[0] / len + 0, p[1] / len + 0, p[2] / len + 0];
  }
  return { surface, ...rest, down };
}
