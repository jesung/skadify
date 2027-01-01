// Cutting off the connectors a part already has (DESIGN §8.3): everything of the included bodies that stands past a
// plane the user marked, as a pure function of the model and the plane. build.removal shows its result and
// session.removeMount applies it, so the two cannot differ. Every handle is recorded in one arena, freed as soon as it
// has been read, and the rest in `finally` (§6.2: no handle outlives the op). Each manifold call is one WASM call; the
// paces fall between bodies, so a cancel inside one is the hard cancel (§4.4). Its refusals are restated for the raw
// mesh in analysis/standsOn.ts (`cutRead`, §8.1): a rule changed here is changed there, and `standsOn.test` 6 holds
// the two together. The cap rule is not asked at the back of a plate found by its slots (`foundPlate`, §8.3 rule 5).
import type { Manifold } from 'manifold-3d';
import { Arena, bodyMesh, meshOfManifold, toManifold } from '../geom/manifoldBridge';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { BEHIND_DIST, FLAT_EPS, HULL_CONTACT_DIST, MAX_REMOVED_FRACTION, REMOVE_MIN_VOLUME, VOLUME_TOL, WALL_DEG, WALL_DIST } from '../geom/tolerances';
import type { Body, ModelData, Plane, TriMesh, Vec3 } from '../geom/types';
import { AppError, type RemovalBlock } from '../rpc/protocol';
import type { ManifoldApi } from '../systems/types';

/** A cut that is not made: why, and how far the included bodies stand out of the plane (mm). */
export interface CutRefused {
  blocked: RemovalBlock;
  depth: number;
}

/** A cut as it would be made. M, float32. */
export interface CutDone {
  blocked: null;
  /** The model's mesh without what stood past the plane: the bodies in their order, each a contiguous run, with
   *  `bodyOfTri` when there is more than one. A body the plane does not cross keeps its triangles, coordinate for
   *  coordinate. */
  mesh: TriMesh;
  /** The model's bodies with their runs in `mesh`. A cut body's `solid` is the session's to measure. */
  bodies: Body[];
  /** The indices of the bodies that were cut, ascending. */
  cut: number[];
  /** What comes off, as one mesh. */
  removed: TriMesh;
  /** The components of what comes off. Pieces, not connectors: a lip or a foot past the plane is one too. */
  pieces: number;
  depth: number;
}

export type Cut = CutRefused | CutDone;

const failed = (detail: Record<string, number | string>): AppError =>
  new AppError('removal-failed', 'The old connectors could not be removed.', { detail });

/** §8.3: a cut does not throw, so its status is read; anything but NoError is `removal-failed`, never bridge's
 *  `boolean-failed`, whose words are about joining connectors. */
function sound<T extends Pick<Manifold, 'status'>>(solid: T, what: string, body: number): T {
  const status = solid.status();
  if (status !== 'NoError') throw failed({ status, what, body });
  return solid;
}

/** The meshes as one, in order: each one's vertices and triangles a contiguous run. `runs[i]` is mesh i's first triangle. */
export function concatMeshes(parts: readonly TriMesh[]): { mesh: TriMesh; runs: number[] } {
  const positions = new Float32Array(parts.reduce((n, p) => n + p.positions.length, 0));
  const indices = new Uint32Array(parts.reduce((n, p) => n + p.indices.length, 0));
  const runs: number[] = [];
  let [pa, ia] = [0, 0];
  for (const p of parts) {
    runs.push(ia / 3);
    positions.set(p.positions, pa);
    for (let k = 0; k < p.indices.length; k++) indices[ia + k] = (p.indices[k] ?? 0) + pa / 3;
    pa += p.positions.length;
    ia += p.indices.length;
  }
  return { mesh: { positions, indices }, runs };
}

/** A half of a split without what lies in the plane with no thickness (`offPlane`). */
interface OffPlane {
  /** The half's mesh; null when all of it lies in the plane. */
  mesh: TriMesh | null;
  /** Whether `mesh` was made here, closed again where it meets the plane, and not by manifold. */
  remade: boolean;
  /** The area of the half's face in the plane (mm²): for the removed half, the cut's cap on this body. */
  cap: number;
}

/**
 * A half of a body split at a plane, as manifold gave it (closed and oriented), without the sheets. `n` is the
 * plane's normal pointing into the half, so the half's face in the plane faces −n.
 *
 * A wall is rarely in the cut plane to the last bit: turned out of the axes, its vertices are stored within a float32
 * step of the plane, not on it. manifold's split then leaves sheets of the wall in either half: two layers of
 * triangles in the plane, facing opposite ways, with no volume between them, some as components of their own and some
 * joined to the half along its rims. A sheet is nothing: not a piece of what comes off, not a bridge between two, not
 * part of the cap, not a second piece of the body that stays, and it is neither shown nor saved. The rule has no size
 * in it but FLAT_EPS: a triangle with its three vertices within FLAT_EPS of the plane lies in it, and what a half has
 * in the plane is its one face there, facing out of it.
 *
 * - The cap is the in-plane triangles' area facing −n less their area facing n: a sheet's two layers cancel, and a
 *   clean half has nothing facing n.
 * - With nothing in the plane facing n, the mesh is manifold's as it is. Otherwise the in-plane triangles are dropped
 *   and the half is closed again by triangulating the rims they leave. The caller has manifold accept that mesh and
 *   counts the components on it.
 */
function offPlane(m: ManifoldApi, half: TriMesh, n: Vec3, s: (q: number, positions: Float32Array) => number, body: number): OffPlane {
  const { positions: P, indices: I } = half;
  const V = P.length / 3;
  const on = Uint8Array.from({ length: V }, (_, q) => (Math.abs(s(q, P)) <= FLAT_EPS ? 1 : 0));
  // The edges of the triangles standing out of the plane that run in it, as from · V + to: one whose reverse is not
  // among them is on a rim, with an in-plane triangle on its other side.
  const flatEdges = new Set<number>();
  let [cap, sheets, standing] = [0, false, 0];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] ?? 0, I[t + 1] ?? 0, I[t + 2] ?? 0];
    if (on[a] && on[b] && on[c]) {
      const [ux, uy, uz] = [(P[3 * b] ?? 0) - (P[3 * a] ?? 0), (P[3 * b + 1] ?? 0) - (P[3 * a + 1] ?? 0), (P[3 * b + 2] ?? 0) - (P[3 * a + 2] ?? 0)];
      const [vx, vy, vz] = [(P[3 * c] ?? 0) - (P[3 * a] ?? 0), (P[3 * c + 1] ?? 0) - (P[3 * a + 1] ?? 0), (P[3 * c + 2] ?? 0) - (P[3 * a + 2] ?? 0)];
      // The triangle's area as seen from the other half: negative when it faces into this one.
      const area = -((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2]) / 2;
      cap += area;
      if (area < 0) sheets = true;
      continue;
    }
    standing++;
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) if (on[from] && on[to]) flatEdges.add(from * V + to);
  }
  if (standing === 0) return { mesh: null, remade: false, cap: 0 };
  if (!sheets) return { mesh: half, remade: false, cap };

  // The rims, each edge turned the way a cap's triangle has it, as the loops they close into. A vertex two rims meet
  // at has two ways on; either leaves closed loops.
  const onward = new Map<number, number[]>();
  for (const edge of flatEdges) {
    const [from, to] = [Math.floor(edge / V), edge % V];
    if (flatEdges.has(to * V + from)) continue;
    const ways = onward.get(to);
    if (ways) ways.push(from);
    else onward.set(to, [from]);
  }
  // In-plane coordinates u, v with u × v = −n, the half above the page: its face is wound counter-clockwise and a hole
  // in it clockwise, as manifold's triangulator reads them.
  const least = [0, 1, 2].reduce((k, j) => (Math.abs(n[j] ?? 0) < Math.abs(n[k] ?? 0) ? j : k), 0);
  const e = [0, 1, 2].map((k) => (k === least ? 1 : 0)) as [number, number, number];
  const cross = (p: readonly number[], q: readonly number[]): [number, number, number] => [
    (p[1] ?? 0) * (q[2] ?? 0) - (p[2] ?? 0) * (q[1] ?? 0),
    (p[2] ?? 0) * (q[0] ?? 0) - (p[0] ?? 0) * (q[2] ?? 0),
    (p[0] ?? 0) * (q[1] ?? 0) - (p[1] ?? 0) * (q[0] ?? 0),
  ];
  const along = cross(n, e);
  const u = along.map((x) => x / Math.hypot(...along));
  const v = cross(u, n);
  const loops: [number, number][][] = [];
  const rim: number[] = [];
  for (const [start, ways] of onward) {
    while (ways.length > 0) {
      const loop: [number, number][] = [];
      let q = start;
      do {
        const [x, y, z] = [P[3 * q] ?? 0, P[3 * q + 1] ?? 0, P[3 * q + 2] ?? 0];
        loop.push([x * (u[0] ?? 0) + y * (u[1] ?? 0) + z * (u[2] ?? 0), x * v[0] + y * v[1] + z * v[2]]);
        rim.push(q);
        const next = onward.get(q)?.pop();
        if (next === undefined) throw failed({ status: 'cap', what: 'rim', body });
        q = next;
      } while (q !== start);
      loops.push(loop);
    }
  }
  let caps: [number, number, number][];
  try {
    caps = loops.length > 0 ? m.triangulate(loops) : [];
  } catch (error) {
    if (error instanceof m.ManifoldError) throw failed({ status: 'cap', what: 'triangulation', body });
    throw error;
  }

  // The triangles standing out of the plane and the new ones in it, on the vertices they use.
  const local = new Int32Array(V).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const add = (q: number): void => {
    if (local[q] === -1) {
      local[q] = positions.length / 3;
      positions.push(P[3 * q] ?? 0, P[3 * q + 1] ?? 0, P[3 * q + 2] ?? 0);
    }
    indices.push(local[q] ?? 0);
  };
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] ?? 0, I[t + 1] ?? 0, I[t + 2] ?? 0];
    if (on[a] && on[b] && on[c]) continue;
    add(a);
    add(b);
    add(c);
  }
  for (const tri of caps) for (const k of tri) add(rim[k] ?? 0);
  return { mesh: { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }, remade: true, cap };
}

/**
 * Cuts the included bodies of `model` at `plane` (n outward, n·p = d: the marked wall's, analysis/surface.ts) and
 * keeps the side the part is on. In §8.3's order:
 *
 * 1. Nothing stands more than HULL_CONTACT_DIST past the plane: refused `nothing`. Below that the contact rule still
 *    reads the wall, so what is left poisons no analysis.
 * 2. A body crosses when a vertex of it is more than BEHIND_DIST past the plane. A crossing body with gaps: refused
 *    `not-solid`, with no WASM call.
 * 3. Each crossing body is split by the plane; a body of several overlapping closed shells is unioned first (apply.ts's
 *    D5 case), so the kept body is the union. Nothing kept: refused `removes-body`. More components kept than the
 *    body had with something on the kept side: refused `splits`. A component wholly past the plane (a connector
 *    modelled as a loose touching shell) goes as one more piece. What the split leaves lying in the plane with no
 *    volume is counted on neither side and is in neither result (`offPlane`).
 * 4. Under REMOVE_MIN_VOLUME removed: refused `nothing`. The cut's cap larger than the wall it was marked on (the
 *    included triangles within WALL_DEG of n lying in the plane), or more than MAX_REMOVED_FRACTION of the included
 *    volume removed: refused `too-much` — a click on a connector's own side face, or a plane through the part. The
 *    cap rule is not asked at the back of a plate found by its slots (`foundPlate`; DESIGN 8.3 rule 5): the function
 *    is called only where the cap rule alone would refuse, so it changes no other verdict, and a cut the cap rule
 *    does not refuse never waits for it. More than half the part is refused there too.
 *
 * A status other than NoError, halves that do not add up to the body within VOLUME_TOL, a half made again without
 * its sheets that manifold refuses or that has another volume (VOLUME_TOL), or a kept vertex more than FLAT_EPS past
 * the plane throw `removal-failed`. The model is not changed.
 */
export async function cutAt(m: ManifoldApi, model: ModelData, plane: Plane, pace: Pace, stage: (name: 'boolean') => void = () => {}, foundPlate: () => Promise<boolean> = async () => false): Promise<Cut> {
  const { mesh, bodies } = model;
  const { positions: P, indices: I } = mesh;
  const [nx, ny, nz] = plane.n;
  const s = (q: number, positions: Float32Array = P): number => nx * (positions[3 * q] ?? 0) + ny * (positions[3 * q + 1] ?? 0) + nz * (positions[3 * q + 2] ?? 0) - plane.d;
  /** The area of triangle (a, b, c) of `positions` when its normal is within `cos` of n, else 0. Float64. */
  const facing = (positions: Float32Array, a: number, b: number, c: number, cos: number): number => {
    const [ux, uy, uz] = [(positions[3 * b] ?? 0) - (positions[3 * a] ?? 0), (positions[3 * b + 1] ?? 0) - (positions[3 * a + 1] ?? 0), (positions[3 * b + 2] ?? 0) - (positions[3 * a + 2] ?? 0)];
    const [vx, vy, vz] = [(positions[3 * c] ?? 0) - (positions[3 * a] ?? 0), (positions[3 * c + 1] ?? 0) - (positions[3 * a + 1] ?? 0), (positions[3 * c + 2] ?? 0) - (positions[3 * a + 2] ?? 0)];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const len = Math.hypot(x, y, z);
    return len > 0 && x * nx + y * ny + z * nz >= cos * len ? len / 2 : 0;
  };
  stage('boolean');

  // One pass over the included triangles: how far they stand out, which bodies cross, and the wall's area before the
  // cut. The plane is the wall's highest point (surface.ts), so the wall lies in the one-sided band under it.
  const wallCos = Math.cos((WALL_DEG * Math.PI) / 180);
  const crossing: number[] = [];
  let depth = 0;
  let wallArea = 0;
  for (const [i, body] of bodies.entries()) {
    if (!body.included) continue;
    let reach = -Infinity;
    for (let t = body.triStart; t < body.triStart + body.triCount; t++) {
      if ((t & (PACE_EVERY - 1)) === 0) await pace();
      const [a, b, c] = [I[3 * t] ?? 0, I[3 * t + 1] ?? 0, I[3 * t + 2] ?? 0];
      const [s0, s1, s2] = [s(a), s(b), s(c)];
      const hi = Math.max(s0, s1, s2);
      if (hi > reach) reach = hi;
      if (hi <= FLAT_EPS && Math.min(s0, s1, s2) >= -2 * WALL_DIST) wallArea += facing(P, a, b, c, wallCos);
    }
    depth = Math.max(depth, reach);
    if (reach > BEHIND_DIST) crossing.push(i);
  }
  if (depth <= HULL_CONTACT_DIST) return { blocked: 'nothing', depth };
  if (crossing.some((i) => !bodies[i]?.solid)) return { blocked: 'not-solid', depth };

  const arena = new Arena();
  try {
    const components = (solid: Manifold): Manifold[] => solid.decompose().map((c) => arena.add(c));
    const count = (solid: Manifold): number => {
      const parts = components(solid);
      for (const c of parts) arena.free(c);
      return parts.length;
    };
    /** A half of body `i` without the sheets (`offPlane`), as a mesh and as a solid: `half` itself when manifold's
     *  mesh stands, else the remade mesh as manifold accepts it, with the volume `half` has. A mesh it refuses is a
     *  failed removal, not a part with gaps. Null when all of the half lies in the plane. */
    const clean = (half: Manifold, n: Vec3, i: number): { mesh: TriMesh; solid: Manifold; cap: number } | null => {
      const { mesh: off, remade, cap } = offPlane(m, meshOfManifold(half), n, s, i);
      if (!off) return null;
      if (!remade) return { mesh: off, solid: half, cap };
      let solid: Manifold;
      try {
        solid = sound(toManifold(arena, m, off), 'capped', i);
      } catch (error) {
        if (error instanceof AppError && error.code === 'not-solid') throw failed({ status: 'cap', what: 'open', body: i });
        throw error;
      }
      const [before, after] = [half.volume(), solid.volume()];
      if (Math.abs(after - before) > VOLUME_TOL * Math.abs(before)) throw failed({ status: 'cap', what: 'volume', body: i, before, after });
      return { mesh: off, solid, cap };
    };
    /** Whether a component of a body has something on the kept side: a vertex more than FLAT_EPS under the plane. */
    const under = ({ positions }: TriMesh): boolean => {
      for (let q = 0; q < positions.length / 3; q++) if (s(q, positions) < -FLAT_EPS) return true;
      return false;
    };
    const kept = new Map<number, TriMesh>();
    const outs: TriMesh[] = [];
    let [pieces, removedVolume, crossedVolume, rootArea, past] = [0, 0, 0, 0, 0];
    for (const i of crossing) {
      let B = sound(toManifold(arena, m, bodyMesh(mesh, bodies[i] as Body)), 'body', i);
      let parts = components(B);
      if (parts.length > 1) {
        // D5: overlapping closed shells of one body (connectors modelled as their own shells) are one solid first, so
        // the pieces and the components are counted on the union.
        const joined = sound(arena.add(m.Manifold.union(parts)), 'shells', i);
        for (const c of parts) arena.free(c);
        arena.free(B);
        B = joined;
        parts = components(B);
      }
      // The body's components with something on the kept side: one that lies wholly past the plane comes off whole.
      let keptSide = 0;
      for (const c of parts) {
        if (under(meshOfManifold(c))) keptSide++;
        arena.free(c);
      }
      await pace();

      const halves = B.splitByPlane(plane.n, plane.d).map((h) => arena.add(h));
      const [out, keep] = [sound(halves[0] as Manifold, 'removed', i), sound(halves[1] as Manifold, 'kept', i)];
      // The kept half without the sheets: what is left of it is what has something under the plane, as `keptSide`
      // counts, so a sheet is not a second piece of the body and does not join two that the cut parts.
      const stays = keep.isEmpty() ? null : clean(keep, [-nx, -ny, -nz], i);
      if (!stays) return { blocked: 'removes-body', depth };
      if (count(stays.solid) > keptSide) return { blocked: 'splits', depth };
      // The sheets have no volume, so the halves add up with them or without.
      const [vB, vOut, vKeep] = [B.volume(), out.volume(), keep.volume()];
      if (Math.abs(vKeep + vOut - vB) > VOLUME_TOL * Math.abs(vB)) throw failed({ status: 'volume', body: i, before: vB, kept: vKeep, removed: vOut });
      crossedVolume += vB;
      const off = out.isEmpty() ? null : clean(out, plane.n, i);
      if (off) {
        pieces += count(off.solid);
        removedVolume += vOut;
        rootArea += off.cap;
        outs.push(off.mesh);
        for (let q = 0; q < stays.mesh.positions.length / 3; q++) past = Math.max(past, s(q, stays.mesh.positions));
        kept.set(i, stays.mesh);
      }
      for (const h of [stays.solid, off?.solid]) if (h) arena.free(h);
      for (const h of [out, keep, B]) arena.free(h);
      await pace();
    }
    if (removedVolume < REMOVE_MIN_VOLUME) return { blocked: 'nothing', depth };
    // More than half the part: refused wherever the plane is. The cap over the wall: refused, but not at the back of
    // a plate found by its slots (the owner's word, 2027-01-01), which is asked for only where the cap alone refuses.
    if (removedVolume > MAX_REMOVED_FRACTION * (model.volume ?? crossedVolume) || (rootArea > wallArea && !(await foundPlate()))) return { blocked: 'too-much', depth };
    if (past > FLAT_EPS) throw failed({ status: 'past-plane', by: past });

    // The bodies in their order: a cut one as manifold gave it, any other as it was, never through manifold.
    const { mesh: whole, runs } = concatMeshes(bodies.map((body, i) => kept.get(i) ?? bodyMesh(mesh, body)));
    const next: Body[] = bodies.map((body, i) => ({ ...body, triStart: runs[i] ?? 0, triCount: (runs[i + 1] ?? whole.indices.length / 3) - (runs[i] ?? 0) }));
    if (next.length > 1) {
      whole.bodyOfTri = new Uint16Array(whole.indices.length / 3);
      next.forEach((body, i) => whole.bodyOfTri?.fill(i, body.triStart, body.triStart + body.triCount));
    }
    return { blocked: null, mesh: whole, bodies: next, cut: [...kept.keys()].sort((a, b) => a - b), removed: concatMeshes(outs).mesh, pieces, depth };
  } finally {
    arena.dispose();
  }
}
