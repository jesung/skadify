// Finding the slots cut into a part (DESIGN §8.1): the wall a part's own Multiconnect slots are cut into, or nothing.
// A template, not a pocket finder: a floor at the template's depth behind a flat wall and of its width, and then the
// template's profile met by rays along a stretch of the slot and round its round top. It only finds: it fills
// nothing, cuts nothing and changes nothing. Pure and paced, no manifold-3d and nothing of src/build, so it may run
// unasked on a part of any size and stop softly at any pace point (§4.4). No BVH is built: the rays of one floor are
// tried against the triangles round it one by one, and their number is bounded. Where the model's volume and bodies
// are given it also names the surface behind the wall at which the existing cut would take the slotted wall off
// (`standsOn`, analysis/standsOn.ts).
import { intersect } from '../geom/bvh';
import { minAreaRect } from '../geom/hull';
import { PACE_EVERY, type Pace } from '../geom/pace';
import {
  BEHIND_DIST,
  DETECT_PARALLEL_DEG,
  DETECT_PITCH_TOL,
  MIN_WALL_AREA,
  RECESS_EDGE,
  RECESS_LIFT,
  RECESS_MAX_FLOORS,
  RECESS_MAX_LOCAL,
  RECESS_MAX_STATIONS,
  RECESS_MAX_TRIS,
  RECESS_MAX_WORK,
  RECESS_MIN_STRAIGHT,
  RECESS_OFF_CENTRE,
  RECESS_RAY_EPS,
  RECESS_START,
  RECESS_STATION,
  RECESS_TOL,
  WALL_DEG,
} from '../geom/tolerances';
import { triData, type TriData } from '../geom/triData';
import type { TriMesh, Vec3 } from '../geom/types';
import type { FoundRecess, RecessSlot } from '../rpc/protocol';
import { counting, planeAxes, visited, type Wall } from './detectMount';
import { plateBack, type CutBasis } from './standsOn';
import { surfaceAt, wallLevels, type WallBasis } from './surface';

export type { CutBasis };

type Soup = Pick<TriMesh, 'positions' | 'indices' | 'bodyOfTri'>;
type Vec2 = readonly [number, number];

/** The slot looked for (§8.1): a half-profile and the scales and pitches it comes in. */
export interface SlotTemplate {
  /** The half-profile in (x, e): e the depth behind the wall, at scale 1. */
  half: readonly (readonly [x: number, e: number])[];
  /** The scales looked for, both ends included. */
  scale: readonly [lo: number, hi: number];
  /** The boards' pitches (mm). They name `pitch`; they never gate a find. */
  pitches: readonly number[];
}

/** What the rays of a find may still cost (§8.1): one for each triangle a ray is tried against. Spent when `left` is
 *  under 0; a wall whose rays spend it answers no slot, and the find nothing. */
export interface Budget {
  left: number;
}

/** A wall's answer (`slotsOn`), with how far its slots' floors lie from the template's depth behind it, summed (mm). */
export interface WallAnswer {
  wall: Wall;
  slots: RecessSlot[];
  others: number;
  misfit: number;
}

/** A candidate wall with what the passes over the triangles gathered for it (`recessWalls`). */
export interface RecessWall {
  wall: Wall;
  /** Its floor triangles (step 2), full-mesh ids, in the included triangles' order. Empty for a wall that is left. */
  floors: number[];
  /** The triangles its rays are tried against (step 4): the band between the wall and the deepest floor, and what
   *  stands over a floor of the template's width. Empty for a wall with no such floor, and for a wall that is left. */
  band: number[];
}

const DEG = Math.PI / 180;
const WALL_COS = Math.cos(WALL_DEG * DEG);
const PARALLEL_COS = Math.cos(DETECT_PARALLEL_DEG * DEG);
/** The undercut's ray rises at this x of the template (mm at scale 1): on its slope, between the mouth and the widest. */
const UNDERCUT_X = 9;
/** An end of a floor is round when no floor vertex within ROUND_NEAR of the tip is more than ROUND_WIDE from the
 *  centre line, both in half-widths of the floor. */
const [ROUND_NEAR, ROUND_WIDE] = [0.3, 0.8];
/** A floor's local triangles are the band's within this of its bounding rectangle (mm). */
const LOCAL_GROW = 3;
/** `open`: the ray out of a straight end reaches this far past the widest half-width (mm). */
const OPEN_PAST = 3;
/** The end rays' directions from the axis (degrees). */
const END_DEG: readonly number[] = [0, 45, -45];
/** What may stand on a floor's centre line (§7.3's detent, a cone as high as its radius): nothing is asked of the
 *  centre line up to this height above the floor, in mm at the depth's scale 1. */
const DETENT = RECESS_OFF_CENTRE / 2;
/** Two walls see the same slots when they are parallel within SAME_DEG and lie within SAME_FACE of each other (mm):
 *  either may then be RECESS_TOL off the face the slots are cut into. Parallel as two flat faces of one design are:
 *  the levels a wall flat only to tolerance falls into are not, and between those the larger is said. */
const SAME_FACE = 2 * RECESS_TOL;
const SAME_DEG = 0.1;
const SAME_COS = Math.cos(SAME_DEG * DEG);
/** Floors' depths behind two such walls differ when they differ by more than this (mm); under it the larger wall is said. */
const MISFIT_EPS = 1e-3;
/** Thrown by a ray that the budget does not cover, and caught by its wall (`slotsOf`): never a distance, so no reader
 *  of a ray can take it for a clear one. */
const SPENT = Symbol('spent');

/** What the rule reads of a template. */
interface Shape {
  /** The deepest e and the widest x. */
  D: number;
  R: number;
  /** The mouth's half-width: the widest x at the wall. */
  mouth: number;
  /** The middle of each segment of the half-profile that is not level. */
  mids: { x: number; e: number }[];
  /** The profile's e at UNDERCUT_X. */
  ledge: number;
  s0: number;
  s1: number;
  /** The heights of a floor triangle and the height a band triangle must reach above. */
  floorLo: number;
  floorHi: number;
}

function shapeOf({ half, scale: [s0, s1] }: SlotTemplate): Shape | null {
  let [D, R, mouth] = [0, 0, 0];
  let ledge: number | null = null;
  const mids: Shape['mids'] = [];
  for (const [k, [x0, e0]] of half.entries()) {
    [D, R] = [Math.max(D, e0), Math.max(R, x0)];
    if (e0 === 0) mouth = Math.max(mouth, x0);
    const next = half[k + 1];
    if (!next || next[1] === e0) continue;
    const [x1, e1] = next;
    mids.push({ x: (x0 + x1) / 2, e: (e0 + e1) / 2 });
    if (Math.min(x0, x1) < UNDERCUT_X && UNDERCUT_X < Math.max(x0, x1)) ledge = e0 + ((UNDERCUT_X - x0) * (e1 - e0)) / (x1 - x0);
  }
  if (!(D > 0 && R > 0 && mouth > 0 && s0 > 0 && s1 >= s0) || mids.length === 0 || ledge === null) return null;
  return { D, R, mouth, mids, ledge, s0, s1, floorLo: -(D * s1 + RECESS_TOL), floorHi: -(D * Math.min(1, s0) - RECESS_TOL) };
}

/** A candidate axis of a floor group: a direction in `planeAxes`' frame, and the scales the floor has along it. */
interface Candidate {
  a: Vec2;
  /** The floor's width across the axis over the template's. */
  s: number;
  /** The floor's depth over the template's. */
  sd: number;
}

/** A floor group (step 3): floor triangles joined over shared vertices. */
interface Group {
  /** Its vertices in `planeAxes`' frame, (u, v) pairs. */
  xy: Float64Array;
  /** How far behind the wall it lies: its vertices' mean (mm). */
  depth: number;
  /** Its bounding rectangle in that frame: u0, v0, u1, v1. */
  box: [number, number, number, number];
  /** The axes along which it has the template's width and depth, in the order they are tried; none: not a slot. */
  candidates: Candidate[];
}

/**
 * Step 3: the floor groups of one wall, in the order of their first triangles, at most RECESS_MAX_FLOORS (the groups
 * after those are not looked at). A group's candidate axes are the two sides of the least rectangle round its
 * vertices and the two heaviest directions of its boundary edges by summed length. No aspect is assumed: a slot cut
 * short by a chamfer has a square floor. A candidate is kept when the floor's width across it is the template's at a
 * scale s within the template's range, give RECESS_EDGE, and the floor's depth is the template's at scale 1 or at s,
 * give RECESS_TOL. An axis within DETECT_PARALLEL_DEG of one already kept is not tried: the first of such a set
 * stays, so the least rectangle's sides come before the boundary's runs, and an axis is never left for being near one
 * that was itself not kept.
 */
async function groupsOf({ positions: P, indices: I }: Soup, wall: Wall, floors: readonly number[], shape: Shape, pace: Pace): Promise<Group[]> {
  const { n, d } = wall;
  const [u, v] = planeAxes(n);
  // The floors' vertices, numbered as met; their place in the plane and their height.
  const numberOf = new Map<number, number>();
  const parent: number[] = [];
  const at: number[] = [];
  const corner = new Int32Array(3 * floors.length);
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  for (let k = 0; k < floors.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = floors[k] ?? 0;
    for (let j = 0; j < 3; j++) {
      const q = I[3 * t + j] ?? 0;
      let i = numberOf.get(q);
      if (i === undefined) {
        i = parent.length;
        numberOf.set(q, i);
        parent.push(i);
        const [x, y, z] = [P[3 * q] ?? 0, P[3 * q + 1] ?? 0, P[3 * q + 2] ?? 0];
        at.push(u[0] * x + u[1] * y + u[2] * z, v[0] * x + v[1] * y + v[2] * z, n[0] * x + n[1] * y + n[2] * z - d);
      }
      corner[3 * k + j] = i;
    }
    const a = root(corner[3 * k] ?? 0);
    for (let j = 1; j < 3; j++) parent[root(corner[3 * k + j] ?? 0)] = a;
  }
  const L = parent.length;
  const groupOf = new Int32Array(L).fill(-2);
  const members: number[][] = [];
  for (let k = 0; k < floors.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const r = root(corner[3 * k] ?? 0);
    if (groupOf[r] === -2) groupOf[r] = members.length < RECESS_MAX_FLOORS ? members.push([]) - 1 : -1;
    members[groupOf[r] ?? -1]?.push(k);
  }

  const groups: Group[] = [];
  const seen = new Int32Array(L).fill(-1);
  for (const [g, list] of members.entries()) {
    const verts: number[] = [];
    const edges = new Map<number, number>();
    for (let m = 0; m < list.length; m++) {
      if ((m & (PACE_EVERY - 1)) === 0) await pace();
      const k = list[m] ?? 0;
      for (let j = 0; j < 3; j++) {
        const [i, next] = [corner[3 * k + j] ?? 0, corner[3 * k + ((j + 1) % 3)] ?? 0];
        if (seen[i] !== g) {
          seen[i] = g;
          verts.push(i);
        }
        const key = Math.min(i, next) * L + Math.max(i, next);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    const xy = new Float64Array(2 * verts.length);
    const box: Group['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    let depth = 0;
    for (const [m, i] of verts.entries()) {
      const [x, y] = [at[3 * i] ?? 0, at[3 * i + 1] ?? 0];
      [xy[2 * m], xy[2 * m + 1]] = [x, y];
      [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
      depth -= (at[3 * i + 2] ?? 0) / verts.length;
    }

    // The boundary's directions: the edges of one floor triangle only, summed by length, either way round.
    const runs: { x: number; y: number; length: number }[] = [];
    let visited = 0;
    for (const [key, count] of edges) {
      if ((visited++ & (PACE_EVERY - 1)) === 0) await pace();
      if (count !== 1) continue;
      const [i, j] = [Math.floor(key / L), key % L];
      const [ex, ey] = [(at[3 * j] ?? 0) - (at[3 * i] ?? 0), (at[3 * j + 1] ?? 0) - (at[3 * i + 1] ?? 0)];
      const length = Math.hypot(ex, ey);
      if (length === 0) continue;
      const run = runs.find((r) => Math.abs(r.x * ex + r.y * ey) >= PARALLEL_COS * length * Math.hypot(r.x, r.y));
      if (!run) runs.push({ x: ex, y: ey, length });
      else {
        const sign = run.x * ex + run.y * ey < 0 ? -1 : 1;
        [run.x, run.y, run.length] = [run.x + sign * ex, run.y + sign * ey, run.length + length];
      }
    }
    runs.sort((p, q) => q.length - p.length);
    const rect = await minAreaRect(xy, pace);
    const axes: Vec2[] = [rect.a, [-rect.a[1], rect.a[0]]];
    for (const run of runs.slice(0, 2)) axes.push([run.x / Math.hypot(run.x, run.y), run.y / Math.hypot(run.x, run.y)]);

    const candidates: Candidate[] = [];
    for (const a of axes) {
      await pace();
      // An axis near one already kept is not tried again.
      if (candidates.some(({ a: b }) => Math.abs(a[0] * b[0] + a[1] * b[1]) >= PARALLEL_COS)) continue;
      let [lo, hi] = [Infinity, -Infinity];
      for (let m = 0; m < verts.length; m++) {
        const x = (xy[2 * m] ?? 0) * a[1] - (xy[2 * m + 1] ?? 0) * a[0];
        [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
      }
      const width = hi - lo;
      // No widening by RECESS_TOL: a flat floor's width is exact.
      if (width < 2 * shape.R * shape.s0 - RECESS_EDGE || width > 2 * shape.R * shape.s1 + RECESS_EDGE) continue;
      const s = width / (2 * shape.R);
      if (depth < shape.D * Math.min(1, s) - RECESS_TOL || depth > shape.D * Math.max(1, s) + RECESS_TOL) continue;
      // The depth's own scale: the slot is scaled across only, or whole.
      const sd = depth / shape.D;
      if (Math.abs(sd - 1) > RECESS_TOL / shape.D && Math.abs(sd - s) > RECESS_TOL / shape.D) continue;
      candidates.push({ a, s, sd });
    }
    groups.push({ xy, depth, box, candidates });
  }
  return groups;
}

/**
 * Steps 3 to 6 on one wall: the slots among its floor groups, and the number of groups looked at that are not slots.
 * `floors` and `band` are `recessWalls`' lists for the wall and `N` the mesh's `triData`.
 *
 * A group with a candidate axis gets its local triangles (the band's, reaching more than BEHIND_DIST behind the wall,
 * whose box in the plane meets the group's bounding rectangle grown LOCAL_GROW) and its cover (those reaching to
 * within BEHIND_DIST of the wall or past it, whose box meets the rectangle); more than RECESS_MAX_LOCAL of the two
 * together and the group fails. Per candidate axis, in order, until one holds:
 *
 * - Ends. An end of the floor is round when no floor vertex near its tip lies wide of the centre line; its centre is
 *   one half-width in from the tip. A round end is true when the end rays find the profile revolved about that
 *   centre, a ramp when every end ray that misses the profile hits farther out and none nearer or nothing, and cut
 *   off by an edge of the part, which is a straight end, when every end ray hits nothing; any other round end fails
 *   that axis. At least one end is true.
 * - Stations every RECESS_STATION from RECESS_START below a true end's centre (the seat) to the other end: its centre
 *   when it is round, its tip when it is straight. At a station, on both sides and from RECESS_OFF_CENTRE off the
 *   centre line: a ray across at the middle depth of each segment of the profile that is not level hits at the
 *   profile's width; a ray up from the floor under the slope hits the slope; a ray up from the floor under the mouth
 *   hits nothing, local or cover, and nor does one 2 · RECESS_TOL inside the mouth's edge. On the centre line, above
 *   what a detent may reach (DETENT): a ray up hits nothing, and a ray across from one side's start, at each of those
 *   depths that lies higher, hits the other side at the profile's width. The slot holds when consecutive passing
 *   stations span RECESS_MIN_STRAIGHT; no more than RECESS_MAX_STATIONS are tried.
 * - `open`: a ray down the axis out of a straight end meets nothing within the widest half-width and OPEN_PAST.
 *
 * A ray's hit is the nearest triangle that faces its origin. Widths are the template's times the floor's scale across
 * and depths the template's times the floor's own depth scale; every comparison gives RECESS_TOL.
 *
 * `opts.budget`, when given, bounds the rays: each takes the number of triangles it is tried against. When a ray would
 * take more than is left the wall answers no slot and no other floor, whatever it had found, and `budget.left` is
 * under 0: that is how a spent wall is told from an empty one. Without a budget the rays are not bounded.
 */
export async function slotsOn(
  mesh: Soup,
  N: TriData,
  wall: Wall,
  floors: readonly number[],
  band: readonly number[],
  template: SlotTemplate,
  pace: Pace,
  opts?: { budget?: Budget },
): Promise<{ slots: RecessSlot[]; others: number }> {
  const { slots, others } = await slotsOf(mesh, N, wall, floors, band, template, pace, opts?.budget);
  return { slots, others };
}

/** `slotsOn`, and with it how far the slots' floors lie from the template's depth behind this wall, summed (mm): the
 *  least of the depth's distances from the template's at scale 1 and at the slot's own scale. */
async function slotsOf(
  mesh: Soup,
  N: TriData,
  wall: Wall,
  floors: readonly number[],
  band: readonly number[],
  template: SlotTemplate,
  pace: Pace,
  budget?: Budget,
): Promise<{ slots: RecessSlot[]; others: number; misfit: number }> {
  const shape = shapeOf(template);
  if (!shape || floors.length === 0) return { slots: [], others: 0, misfit: 0 };
  const { positions: P, indices: I } = mesh;
  const { n, d } = wall;
  const [u, v] = planeAxes(n);
  const groups = await groupsOf(mesh, wall, floors, shape, pace);
  const slots: RecessSlot[] = [];
  let misfit = 0;
  let others = groups.filter((group) => group.candidates.length === 0).length;
  if (others === groups.length) return { slots, others, misfit };

  try {
    // The band's triangles in the wall's frame: lowest and highest height, and the box in the plane.
    const B = band.length;
    const span = new Float64Array(6 * B);
    for (let k = 0; k < B; k++) {
      if ((k & (PACE_EVERY - 1)) === 0) await pace();
      const t = band[k] ?? 0;
      let [lo, hi, u0, v0, u1, v1] = [Infinity, -Infinity, Infinity, Infinity, -Infinity, -Infinity];
      for (let j = 0; j < 3; j++) {
        const q = 3 * (I[3 * t + j] ?? 0);
        const [x, y, z] = [P[q] ?? 0, P[q + 1] ?? 0, P[q + 2] ?? 0];
        const [h, a, b] = [n[0] * x + n[1] * y + n[2] * z - d, u[0] * x + u[1] * y + u[2] * z, v[0] * x + v[1] * y + v[2] * z];
        [lo, hi, u0, v0, u1, v1] = [Math.min(lo, h), Math.max(hi, h), Math.min(u0, a), Math.min(v0, b), Math.max(u1, a), Math.max(v1, b)];
      }
      span.set([lo, hi, u0, v0, u1, v1], 6 * k);
    }
    /** The band's triangles of the kind asked whose box in the plane meets the box given. */
    const near = async (kind: 'local' | 'cover', [a0, b0, a1, b1]: readonly number[]): Promise<number[]> => {
      const out: number[] = [];
      for (let k = 0; k < B; k++) {
        if ((k & (PACE_EVERY - 1)) === 0) await pace();
        const [lo, hi] = [span[6 * k] ?? 0, span[6 * k + 1] ?? 0];
        if (kind === 'local' ? !(lo < -BEHIND_DIST && hi > shape.floorLo) : !(hi > -BEHIND_DIST)) continue;
        if ((span[6 * k + 2] ?? 0) > (a1 ?? 0) || (span[6 * k + 4] ?? 0) < (a0 ?? 0) || (span[6 * k + 3] ?? 0) > (b1 ?? 0) || (span[6 * k + 5] ?? 0) < (b0 ?? 0)) continue;
        out.push(band[k] ?? 0);
      }
      return out;
    };
    /** How far along the ray o + t · dir its first hit is, among the triangles of `set` that face its origin. A ray
     *  the budget does not cover is not tried and answers nothing: it throws. */
    const cast = async (set: readonly number[], o: Vec3, dir: Vec3): Promise<number> => {
      if (budget && (budget.left -= set.length) < 0) throw SPENT;
      let first = Infinity;
      for (let k = 0; k < set.length; k++) {
        if ((k & (PACE_EVERY - 1)) === 0) await pace();
        const t = set[k] ?? 0;
        if ((N[4 * t] ?? 0) * dir[0] + (N[4 * t + 1] ?? 0) * dir[1] + (N[4 * t + 2] ?? 0) * dir[2] >= 0) continue;
        const hit = intersect(P, I, t, o, dir, RECESS_RAY_EPS);
        if (hit && hit.t > 0 && hit.t < first) first = hit.t;
      }
      return first;
    };

    for (const group of groups) {
      if (group.candidates.length === 0) continue;
      await pace();
      const { xy, depth, box } = group;
      const local = await near('local', [box[0] - LOCAL_GROW, box[1] - LOCAL_GROW, box[2] + LOCAL_GROW, box[3] + LOCAL_GROW]);
      const cover = await near('cover', box);
      let slot: RecessSlot | null = null;
      for (const { a, s, sd } of local.length + cover.length > RECESS_MAX_LOCAL ? [] : group.candidates) {
        // Along the axis l, across it x; the floor's extent in both.
        let [l0, l1, x0, x1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let m = 0; m < xy.length / 2; m++) {
          const [l, x] = [(xy[2 * m] ?? 0) * a[0] + (xy[2 * m + 1] ?? 0) * a[1], (xy[2 * m] ?? 0) * a[1] - (xy[2 * m + 1] ?? 0) * a[0]];
          [l0, l1, x0, x1] = [Math.min(l0, l), Math.max(l1, l), Math.min(x0, x), Math.max(x1, x)];
        }
        const [xc, half, off] = [(x0 + x1) / 2, shape.R * s, RECESS_OFF_CENTRE * s];
        /** The direction (dl, dx) of the plane, and the point (l, x) at height h, in the model's frame. */
        const turned = (dl: number, dx: number): Vec3 => {
          const [p, q] = [dl * a[0] + dx * a[1], dl * a[1] - dx * a[0]];
          return [p * u[0] + q * v[0], p * u[1] + q * v[1], p * u[2] + q * v[2]];
        };
        const point = (l: number, x: number, h: number): Vec3 => {
          const [w, e] = [turned(l, x), d + h];
          return [w[0] + e * n[0], w[1] + e * n[1], w[2] + e * n[2]];
        };
        const tipOf = (end: number): number => (end > 0 ? l1 : l0);

        // Ends.
        const kinds: ('straight' | 'true' | 'ramp')[] = [];
        let fails = false;
        for (const end of [1, -1]) {
          const tip = tipOf(end);
          let round = true;
          for (let m = 0; m < xy.length / 2 && round; m++) {
            const [l, x] = [(xy[2 * m] ?? 0) * a[0] + (xy[2 * m + 1] ?? 0) * a[1], (xy[2 * m] ?? 0) * a[1] - (xy[2 * m + 1] ?? 0) * a[0]];
            if (Math.abs(l - tip) <= ROUND_NEAR * half && Math.abs(x - xc) > ROUND_WIDE * half) round = false;
          }
          if (!round) {
            kinds.push('straight');
            continue;
          }
          // The profile revolved: at the mouth's depth and at the widest.
          const centre = tip - end * half;
          let [nearer, farther, rays, nothing] = [false, false, 0, 0];
          for (const deg of END_DEG) {
            for (const mid of shape.mids.length > 1 ? [shape.mids[0], shape.mids[shape.mids.length - 1]] : shape.mids) {
              if (!mid || nearer) continue;
              const [dl, dx] = [end * Math.cos(deg * DEG), Math.sin(deg * DEG)];
              const t = await cast(local, point(centre + off * dl, xc + off * dx, -mid.e * sd), turned(dl, dx));
              const want = mid.x * s - off;
              rays++;
              if (t === Infinity) nothing++;
              else if (Math.abs(t - want) <= RECESS_TOL) continue;
              else if (t < want) nearer = true;
              else farther = true;
            }
          }
          // Nothing round it at all: the floor is cut off by an edge of the part that leaves it narrow at the tip, and
          // the end is a straight one. Nothing on some rays only is no end of a slot.
          if (!nearer && nothing === rays) {
            kinds.push('straight');
            continue;
          }
          if (nearer || nothing > 0) fails = true;
          kinds.push(farther ? 'ramp' : 'true');
        }
        const trues = kinds.filter((kind) => kind === 'true').length;
        if (fails || trues === 0) continue;

        // Stations, from the seat towards the other end.
        const seat = kinds[0] === 'true' ? 1 : -1;
        const other = kinds[seat > 0 ? 1 : 0] ?? 'straight';
        const seatAt = tipOf(seat) - seat * half;
        const reach = Math.abs(tipOf(-seat) - seatAt) - (other === 'straight' ? 0 : half);
        const passes = async (l: number): Promise<boolean> => {
          for (const side of [1, -1]) {
            for (const mid of shape.mids) {
              const t = await cast(local, point(l, xc + side * off, -mid.e * sd), turned(0, side));
              if (!(Math.abs(t - (mid.x * s - off)) <= RECESS_TOL)) return false;
            }
            const under = await cast(local, point(l, xc + side * UNDERCUT_X * s, RECESS_LIFT - depth), n);
            if (!(Math.abs(RECESS_LIFT - depth + under + shape.ledge * sd) <= RECESS_TOL)) return false;
            // The mouth is open: off the centre line, and just inside its edge.
            for (const x of [off, shape.mouth * s - 2 * RECESS_TOL]) {
              const mouth = point(l, xc + side * x, RECESS_LIFT - depth);
              if ((await cast(local, mouth, n)) < Infinity || (await cast(cover, mouth, n)) < Infinity) return false;
            }
          }
          // The centre line, above what a detent may reach: open to the mouth, and clear from side to side.
          const above = DETENT * sd + RECESS_LIFT;
          const centre = point(l, xc, above - depth);
          if ((await cast(local, centre, n)) < Infinity || (await cast(cover, centre, n)) < Infinity) return false;
          for (const mid of shape.mids) {
            if (!(depth - mid.e * sd > above)) continue;
            const t = await cast(local, point(l, xc - off, -mid.e * sd), turned(0, 1));
            if (!(Math.abs(t - (mid.x * s + off)) <= RECESS_TOL)) return false;
          }
          return true;
        };
        let [run, holds] = [0, false];
        for (let k = 0; !holds && k < RECESS_MAX_STATIONS && RECESS_START + k * RECESS_STATION <= reach + 1e-9; k++) {
          run = (await passes(seatAt - seat * (RECESS_START + k * RECESS_STATION))) ? run + 1 : 0;
          holds = (run - 1) * RECESS_STATION >= RECESS_MIN_STRAIGHT;
        }
        if (!holds) continue;

        // `open`: out of a straight end, from RECESS_START inside its tip.
        let open = false;
        if (other === 'straight') {
          const [from, to] = [tipOf(-seat) + seat * RECESS_START, tipOf(-seat) - seat * (half + OPEN_PAST)];
          const ends = [turned(from, xc), turned(to, xc)].map((p): Vec2 => [p[0] * u[0] + p[1] * u[1] + p[2] * u[2], p[0] * v[0] + p[1] * v[1] + p[2] * v[2]]);
          const [p, q] = [ends[0] ?? [0, 0], ends[1] ?? [0, 0]];
          const along = await near('local', [Math.min(p[0], q[0]) - RECESS_TOL, Math.min(p[1], q[1]) - RECESS_TOL, Math.max(p[0], q[0]) + RECESS_TOL, Math.max(p[1], q[1]) + RECESS_TOL]);
          open = (await cast(along, point(from, xc, RECESS_LIFT - depth), turned(-seat, 0))) > Math.abs(to - from);
        }
        // One true end: up, towards it, from its centre. Two: no way up, the floor's middle, the axis's first component
        // in the plane's frame positive.
        const up = trues === 1;
        const way = up ? seat : Math.abs(a[0]) > 1e-9 ? Math.sign(a[0]) : Math.sign(a[1]);
        slot = { at: point(up ? seatAt : (l0 + l1) / 2, xc, 0), axis: turned(way, 0), up, scale: s, length: l1 - l0, open };
        misfit += shape.D * Math.min(Math.abs(sd - 1), Math.abs(sd - s));
        break;
      }
      if (slot) slots.push(slot);
      else others++;
    }
    return { slots, others, misfit };
  } catch (e) {
    // Out of budget: the wall answers nothing, the slots it had found with the rest.
    if (e !== SPENT) throw e;
    return { slots: [], others: 0, misfit: 0 };
  }
}

/**
 * Steps 1, 2 and 4: the candidate walls of the included triangles `tris` with their floor and band triangles, and
 * the mesh's `triData`.
 *
 * 1. Walls. `wallLevels`' `levels` and `outer` together, without repeats, of at least MIN_WALL_AREA; each as the scan
 *    for what stands out makes a wall (`scanWalls`): the level's unit mean normal and the highest n·v of its vertices.
 * 2. Floors, one pass. A floor triangle of a wall faces within WALL_DEG of it and has its three corners at the
 *    template's depth behind it, at any scale looked for, give RECESS_TOL. A wall with more than RECESS_MAX_TRIS is
 *    left. On a part with no floor triangle the find ends here.
 * 4. Band, a second pass, only for walls with a floor group that has a candidate axis (`groupsOf`): the triangles
 *    reaching more than BEHIND_DIST behind the wall and to above the deepest floor, and, for the cover, those reaching
 *    to within BEHIND_DIST of the wall or past it that are not of the wall's own level and whose box in the plane
 *    meets such a group's bounding rectangle. A wall with more than RECESS_MAX_TRIS of them is left.
 *
 * `opts.basis`, when given, is the mesh's `triData` and the included triangles' `wallLevels`, read and not built
 * again. `opts.progress`, when given, is told how far the three passes over the included triangles are (the offsets,
 * the floors, the band: a third each, by the triangles visited) at the pace points they have: a fraction in [0, 1)
 * that never goes back, and jumps forward where a pass ends early. It changes no answer and adds no pace.
 */
export async function recessWalls(
  mesh: Soup,
  tris: Uint32Array,
  template: SlotTemplate,
  pace: Pace,
  opts?: { progress?: (frac: number) => void; basis?: WallBasis },
): Promise<{ N: TriData; walls: RecessWall[] }> {
  const { positions: P, indices: I } = mesh;
  const N = opts?.basis?.N ?? (await triData(mesh, pace));
  const shape = shapeOf(template);
  if (!shape) return { N, walls: [] };
  const { levels, outer, levelOfTri } = opts?.basis?.levels ?? (await wallLevels(mesh, tris, N, pace));
  const progress = opts?.progress;
  /** The pace of the `k`th of the three passes, each with a counter of its own. */
  const pass = (k: number): Pace => (progress ? counting(pace, (calls) => progress((k + visited(calls, tris.length) / tris.length) / 3)) : pace);

  const walls: RecessWall[] = [];
  const wallOfLevel = new Map<number, number>();
  for (const level of [...levels, ...outer]) {
    if (level.area < MIN_WALL_AREA || wallOfLevel.has(level.id)) continue;
    const len = Math.hypot(...level.normal);
    wallOfLevel.set(level.id, walls.length);
    // + 0: a −0 component reads as 0, as surface.ts's fit gives it.
    walls.push({ wall: { n: [level.normal[0] / len + 0, level.normal[1] / len + 0, level.normal[2] / len + 0], d: -Infinity, tri: level.tri, area: level.area }, floors: [], band: [] });
  }
  if (walls.length === 0) return { N, walls };
  const levelOf = new Int32Array(walls.length);
  for (const [id, w] of wallOfLevel) levelOf[w] = id;
  const offsets = pass(0);
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await offsets();
    const wall = walls[wallOfLevel.get(levelOfTri[k] ?? -1) ?? -1]?.wall;
    if (!wall) continue;
    const t = tris[k] ?? 0;
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      wall.d = Math.max(wall.d, wall.n[0] * (P[q] ?? 0) + wall.n[1] * (P[q + 1] ?? 0) + wall.n[2] * (P[q + 2] ?? 0));
    }
  }

  // The floor pass is the find's cost on a part without a slot: nothing is allocated per triangle, and a wall is
  // asked for a triangle's heights only when the triangle faces as it does.
  const W = walls.length;
  const plane = Float64Array.from(walls.flatMap(({ wall: { n, d } }) => [n[0], n[1], n[2], d]));
  const liveW = Int32Array.from({ length: W }, (_, w) => w);
  let live = W;
  let any = false;
  const floored = pass(1);
  for (let k = 0; k < tris.length && live > 0; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await floored();
    const t = tris[k] as number;
    if ((N[4 * t + 3] as number) === 0) continue;
    const tx = N[4 * t] as number, ty = N[4 * t + 1] as number, tz = N[4 * t + 2] as number;
    for (let l = 0; l < live; l++) {
      const w = liveW[l] as number;
      const nx = plane[4 * w] as number, ny = plane[4 * w + 1] as number, nz = plane[4 * w + 2] as number;
      if (nx * tx + ny * ty + nz * tz < WALL_COS) continue;
      const past = plane[4 * w + 3] as number;
      let floor = true;
      for (let j = 0; j < 3 && floor; j++) {
        const q = 3 * (I[3 * t + j] as number);
        const h = nx * (P[q] as number) + ny * (P[q + 1] as number) + nz * (P[q + 2] as number) - past;
        floor = h >= shape.floorLo && h <= shape.floorHi;
      }
      if (!floor) continue;
      const list = (walls[w] as RecessWall).floors;
      list.push(t);
      any = true;
      if (list.length > RECESS_MAX_TRIS) {
        list.length = 0;
        live--;
        liveW[l] = liveW[live] as number;
        l--;
      }
    }
  }
  if (!any) return { N, walls };

  // The walls that get a band: those with a floor group of the template's width, and those groups' rectangles.
  const banded: { w: number; u: Vec3; v: Vec3; boxes: Group['box'][] }[] = [];
  for (const [w, { wall, floors }] of walls.entries()) {
    if (floors.length === 0) continue;
    await pace();
    const boxes = (await groupsOf(mesh, wall, floors, shape, pace)).filter((group) => group.candidates.length > 0).map((group) => group.box);
    const [u, v] = planeAxes(wall.n);
    if (boxes.length > 0) banded.push({ w, u, v, boxes });
  }
  const bands = pass(2);
  for (let k = 0; k < tris.length && banded.length > 0; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await bands();
    const t = tris[k] as number;
    const a = 3 * (I[3 * t] as number);
    const b = 3 * (I[3 * t + 1] as number);
    const c = 3 * (I[3 * t + 2] as number);
    const ax = P[a] as number, ay = P[a + 1] as number, az = P[a + 2] as number;
    const bx = P[b] as number, by = P[b + 1] as number, bz = P[b + 2] as number;
    const cx = P[c] as number, cy = P[c + 1] as number, cz = P[c + 2] as number;
    for (let l = 0; l < banded.length; l++) {
      const { w, u, v, boxes } = banded[l] as (typeof banded)[number];
      const nx = plane[4 * w] as number, ny = plane[4 * w + 1] as number, nz = plane[4 * w + 2] as number;
      const past = plane[4 * w + 3] as number;
      const ha = nx * ax + ny * ay + nz * az - past;
      const hb = nx * bx + ny * by + nz * bz - past;
      const hc = nx * cx + ny * cy + nz * cz - past;
      const hi = ha > hb ? (ha > hc ? ha : hc) : hb > hc ? hb : hc;
      if (!(hi > shape.floorLo)) continue;
      const lo = ha < hb ? (ha < hc ? ha : hc) : hb < hc ? hb : hc;
      if (!(lo < -BEHIND_DIST)) {
        // Not of the band: of the cover when it is not the wall's own and lies over a floor.
        if (levelOfTri[k] === levelOf[w]) continue;
        const ua = u[0] * ax + u[1] * ay + u[2] * az, ub = u[0] * bx + u[1] * by + u[2] * bz, uc = u[0] * cx + u[1] * cy + u[2] * cz;
        const va = v[0] * ax + v[1] * ay + v[2] * az, vb = v[0] * bx + v[1] * by + v[2] * bz, vc = v[0] * cx + v[1] * cy + v[2] * cz;
        const [u0, u1, v0, v1] = [Math.min(ua, ub, uc), Math.max(ua, ub, uc), Math.min(va, vb, vc), Math.max(va, vb, vc)];
        if (!boxes.some((box) => u0 <= box[2] && u1 >= box[0] && v0 <= box[3] && v1 >= box[1])) continue;
      }
      const at = walls[w] as RecessWall;
      at.band.push(t);
      if (at.band.length > RECESS_MAX_TRIS) {
        at.floors.length = 0;
        at.band.length = 0;
        banded.splice(l, 1);
        l--;
      }
    }
  }
  return { N, walls };
}

/** Step 7's pitch: the one template pitch that every pair of slots with parallel axes fits across the axis, as a
 *  whole multiple of it within DETECT_PITCH_TOL. Pairs less than DETECT_PITCH_TOL apart across the axis say nothing.
 *  Null with one slot, when no pair says anything, and when no pitch fits or more than one does. */
function pitchOf(slots: readonly RecessSlot[], pitches: readonly number[]): number | null {
  if (slots.length < 2) return null;
  const apart: number[] = [];
  for (const [i, p] of slots.entries()) {
    for (const q of slots.slice(i + 1)) {
      if (Math.abs(p.axis[0] * q.axis[0] + p.axis[1] * q.axis[1] + p.axis[2] * q.axis[2]) < PARALLEL_COS) continue;
      const delta: Vec3 = [q.at[0] - p.at[0], q.at[1] - p.at[1], q.at[2] - p.at[2]];
      const along = delta[0] * p.axis[0] + delta[1] * p.axis[1] + delta[2] * p.axis[2];
      const across = Math.hypot(delta[0] - along * p.axis[0], delta[1] - along * p.axis[1], delta[2] - along * p.axis[2]);
      if (across >= DETECT_PITCH_TOL) apart.push(across);
    }
  }
  if (apart.length === 0) return null;
  const fitting = pitches.filter((pitch) => apart.every((across) => Math.round(across / pitch) >= 1 && Math.abs(across - Math.round(across / pitch) * pitch) <= DETECT_PITCH_TOL));
  return fitting.length === 1 ? (fitting[0] ?? null) : null;
}

/**
 * Which of the walls' answers is the find's: null when none has a slot. Walls are joined into faces: two parallel
 * walls that lie within SAME_FACE of each other see the same slots (a face in two levels, or a pad a hair proud of the
 * face beside it), and a face is every wall so joined to another of it. Of a face, the wall with the most slots; among
 * those, the ones behind which the floors lie nearest the template's depth, give MISFIT_EPS (the face the slots are
 * cut into); then the larger, then the one with the lower triangle. Between the faces' walls: the most slots, then
 * the larger, then the lower triangle. A triangle is one wall's alone, so the order is total and the answer does not
 * depend on the order the walls are given in.
 */
export function chosen(answers: readonly WallAnswer[]): WallAnswer | null {
  const slotted = answers.filter(({ slots }) => slots.length > 0);
  const alike = (a: Wall, b: Wall): boolean => a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] >= SAME_COS && Math.abs(a.d - b.d) <= SAME_FACE;
  const face = slotted.map((_, i) => i);
  const root = (i: number): number => {
    while (face[i] !== i) i = face[i] as number;
    return i;
  };
  for (const [i, a] of slotted.entries()) for (let j = 0; j < i; j++) if (alike(a.wall, (slotted[j] as WallAnswer).wall)) face[root(i)] = root(j);
  const larger = (a: WallAnswer, b: WallAnswer): boolean => (a.slots.length - b.slots.length || a.wall.area - b.wall.area || b.wall.tri - a.wall.tri) > 0;
  let best: WallAnswer | null = null;
  for (const i of slotted.keys()) {
    if (face[i] !== i) continue;
    const members = slotted.filter((_, j) => root(j) === i);
    const most = Math.max(...members.map(({ slots }) => slots.length));
    const full = members.filter(({ slots }) => slots.length === most);
    const least = Math.min(...full.map(({ misfit }) => misfit));
    let said: WallAnswer | null = null;
    for (const a of full) if (a.misfit <= least + MISFIT_EPS && (!said || larger(a, said))) said = a;
    if (said && (!best || larger(said, best))) best = said;
  }
  return best;
}

/**
 * The wall the included triangles `tris` have slots of `template` cut into (§8.1), or null. On each candidate wall
 * (`recessWalls`) the floor groups are tried against the template (`slotsOn`); the wall answered is `chosen` among
 * them. It is then fitted exactly as a click on it would be (`surfaceAt`), and when that gives no surface the answer
 * is null: no other wall is tried.
 *
 * The rays of all the walls together are bounded by one budget, `opts.budget` or RECESS_MAX_WORK: when it is spent the
 * answer is null, whatever the walls before answered, so that no answer depends on the order the walls are met in and
 * no part of an answer is said. `opts.basis` and `opts.progress` are `recessWalls`'.
 *
 * `opts.cut`, when given, is the model's volume and bodies, and the answer's `standsOn` is then looked for: the nearest
 * flat level deeper behind the wall than the deepest floor looked for, where the cut takes what is in front
 * (`plateBack`, analysis/standsOn.ts: its cap rule is not asked at a found plate's back). Without it `standsOn` is
 * null and nothing is read or paced for it.
 */
export async function detectRecesses(
  mesh: Soup,
  tris: Uint32Array,
  template: SlotTemplate,
  pace: Pace,
  opts?: { progress?: (frac: number) => void; basis?: WallBasis; budget?: Budget; cut?: CutBasis },
): Promise<FoundRecess | null> {
  const { N, walls } = await recessWalls(mesh, tris, template, pace, { progress: opts?.progress, basis: opts?.basis });
  const budget = opts?.budget ?? { left: RECESS_MAX_WORK };
  const answers: WallAnswer[] = [];
  for (const { wall, floors, band } of walls) {
    if (floors.length === 0) continue;
    await pace();
    const on = await slotsOf(mesh, N, wall, floors, band, template, pace, budget);
    if (budget.left < 0) return null;
    answers.push({ wall, ...on });
  }
  const best = chosen(answers);
  if (!best) return null;
  const surface = await surfaceAt(mesh, tris, best.wall.tri, pace, opts?.basis?.fits);
  const shape = shapeOf(template);
  const standsOn = surface && shape && opts?.cut ? await plateBack(mesh, tris, N, surface.plane, -shape.floorLo, opts.cut, pace, opts.basis?.fits) : null;
  return surface && { kind: 'slot', surface, tier: 'sure', confidence: 0.9, slots: best.slots, pitch: pitchOf(best.slots, template.pitches), others: best.others, standsOn };
}
