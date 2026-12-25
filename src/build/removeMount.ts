// Cutting off the connectors a part already has (DESIGN §8.3): everything of the included bodies that stands past a
// plane the user marked, as a pure function of the model and the plane. build.removal shows its result and
// session.removeMount applies it, so the two cannot differ. Every handle is recorded in one arena, freed as soon as it
// has been read, and the rest in `finally` (§6.2: no handle outlives the op). Each manifold call is one WASM call; the
// paces fall between bodies, so a cancel inside one is the hard cancel (§4.4). Its refusals are restated for the raw
// mesh in analysis/standsOn.ts (`cutRefusal`, §8.1): a rule changed here is changed there, and `standsOn.test` 6 holds
// the two together.
import type { Manifold } from 'manifold-3d';
import { Arena, bodyMesh, meshOfManifold, toManifold } from '../geom/manifoldBridge';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { BEHIND_DIST, FLAT_EPS, HULL_CONTACT_DIST, MAX_REMOVED_FRACTION, REMOVE_MIN_VOLUME, VOLUME_TOL, WALL_DEG, WALL_DIST } from '../geom/tolerances';
import type { Body, ModelData, Plane, TriMesh } from '../geom/types';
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
 *    modelled as a loose touching shell) goes as one more piece.
 * 4. Under REMOVE_MIN_VOLUME removed: refused `nothing`. The cut's cap larger than the wall it was marked on (the
 *    included triangles within WALL_DEG of n lying in the plane), or more than MAX_REMOVED_FRACTION of the included
 *    volume removed: refused `too-much` — a click on a connector's own side face, or a plane through the part.
 *
 * A status other than NoError, halves that do not add up to the body within VOLUME_TOL, or a kept vertex more than
 * FLAT_EPS past the plane throw `removal-failed`. The model is not changed.
 */
export async function cutAt(m: ManifoldApi, model: ModelData, plane: Plane, pace: Pace, stage: (name: 'boolean') => void = () => {}): Promise<Cut> {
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
        if (parts.length === 1) keptSide = 1;
        else {
          const { positions } = meshOfManifold(c);
          for (let q = 0; q < positions.length / 3; q++) {
            if (s(q, positions) < -FLAT_EPS) {
              keptSide++;
              break;
            }
          }
        }
        arena.free(c);
      }
      await pace();

      const halves = B.splitByPlane(plane.n, plane.d).map((h) => arena.add(h));
      const [out, keep] = [sound(halves[0] as Manifold, 'removed', i), sound(halves[1] as Manifold, 'kept', i)];
      if (keep.isEmpty()) return { blocked: 'removes-body', depth };
      if (count(keep) > keptSide) return { blocked: 'splits', depth };
      const [vB, vOut, vKeep] = [B.volume(), out.volume(), keep.volume()];
      if (Math.abs(vKeep + vOut - vB) > VOLUME_TOL * Math.abs(vB)) throw failed({ status: 'volume', body: i, before: vB, kept: vKeep, removed: vOut });
      crossedVolume += vB;
      if (!out.isEmpty()) {
        pieces += count(out);
        removedVolume += vOut;
        const off = meshOfManifold(out);
        // The cut's cap on this body: the removed solid's triangles lying in the plane.
        for (let t = 0; t < off.indices.length; t += 3) {
          const [a, b, c] = [off.indices[t] ?? 0, off.indices[t + 1] ?? 0, off.indices[t + 2] ?? 0];
          if (Math.abs(s(a, off.positions)) <= FLAT_EPS && Math.abs(s(b, off.positions)) <= FLAT_EPS && Math.abs(s(c, off.positions)) <= FLAT_EPS) rootArea += facing(off.positions, a, b, c, -1);
        }
        outs.push(off);
        const left = meshOfManifold(keep);
        for (let q = 0; q < left.positions.length / 3; q++) past = Math.max(past, s(q, left.positions));
        kept.set(i, left);
      }
      for (const h of [out, keep, B]) arena.free(h);
      await pace();
    }
    if (removedVolume < REMOVE_MIN_VOLUME) return { blocked: 'nothing', depth };
    if (rootArea > wallArea || removedVolume > MAX_REMOVED_FRACTION * (model.volume ?? crossedVolume)) return { blocked: 'too-much', depth };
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
