// Triangle adjacency within one body (DESIGN §6.2 step 3), found through vertex stars.
import { PACE_EVERY, type Pace } from './pace';

export const OPEN = -1;
export const NON_MANIFOLD = -2;
const UNSET = -3;

export interface Adjacency {
  /** neighbors[3t + k]: the triangle across edge (indices[3t+k], indices[3t+(k+1)%3]); OPEN, or NON_MANIFOLD
   *  when three or more half-edges of the body share the edge. A pair needs only the same two vertices (either
   *  direction), so an inconsistent winding still pairs and the winding step can fix it. */
  neighbors: Int32Array;
  /** uses[3t + k]: the body's half-edges on that edge, t's own included (1 open, 2 paired, 3 or more
   *  non-manifold), saturating at 255. Repair step 3 reads it. */
  uses: Uint8Array;
  openEdges: number; // half-edges with no partner
  nonManifoldEdges: number; // edges (vertex pairs) with three or more half-edges, each counted once
}

/** Vertex stars in CSR form: the live triangles using v are list[start[v] .. start[v+1]), in triangle order. */
export async function vertexStars(
  indices: Uint32Array,
  vertexCount: number,
  pace: Pace,
  live?: Uint8Array,
): Promise<{ start: Uint32Array; list: Uint32Array }> {
  const triangles = indices.length / 3;
  const start = new Uint32Array(vertexCount + 1);
  for (let t = 0; t < triangles; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    if (live && !live[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = (indices[3 * t + k] ?? 0) + 1;
      start[v] = (start[v] ?? 0) + 1;
    }
  }
  for (let v = 0; v < vertexCount; v++) {
    if ((v & (PACE_EVERY - 1)) === 0) await pace();
    start[v + 1] = (start[v + 1] ?? 0) + (start[v] ?? 0);
  }
  const fill = start.slice(0, vertexCount);
  const list = new Uint32Array(start[vertexCount] ?? 0);
  for (let t = 0; t < triangles; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    if (live && !live[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = indices[3 * t + k] ?? 0;
      list[fill[v] ?? 0] = t;
      fill[v] = (fill[v] ?? 0) + 1;
    }
  }
  return { start, list };
}

/** The number of entries in v's star. */
export function starSize(start: Uint32Array, v: number): number {
  return (start[v + 1] ?? 0) - (start[v] ?? 0);
}

/** Triangles of different bodies never pair (bodyOfTri null: one body). */
export async function adjacency(indices: Uint32Array, vertexCount: number, bodyOfTri: Uint16Array | null, pace: Pace): Promise<Adjacency> {
  const { start, list } = await vertexStars(indices, vertexCount, pace);
  const neighbors = new Int32Array(indices.length).fill(UNSET);
  const uses = new Uint8Array(indices.length);
  let openEdges = 0;
  let nonManifoldEdges = 0;
  const group: number[] = []; // the half-edges on one edge
  for (let t = 0; t < indices.length / 3; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    const body = bodyOfTri?.[t];
    for (let k = 0; k < 3; k++) {
      if (neighbors[3 * t + k] !== UNSET) continue;
      const a = indices[3 * t + k] ?? 0;
      const b = indices[3 * t + ((k + 1) % 3)] ?? 0;
      // The smaller star, else every edge at a fan's centre scans the whole fan. A triangle that uses a vertex
      // twice is listed twice in a row in its star.
      const v = starSize(start, a) <= starSize(start, b) ? a : b;
      group.length = 0;
      for (let i = start[v] ?? 0, prev = -1; i < (start[v + 1] ?? 0); i++) {
        const u = list[i] ?? 0;
        if (u === prev || bodyOfTri?.[u] !== body) continue;
        prev = u;
        for (let j = 0; j < 3; j++) {
          const p = indices[3 * u + j];
          const q = indices[3 * u + ((j + 1) % 3)];
          if ((p === a && q === b) || (p === b && q === a)) group.push(3 * u + j);
        }
      }
      const count = group.length;
      for (const h of group) {
        uses[h] = Math.min(count, 255);
        neighbors[h] = NON_MANIFOLD;
      }
      if (count === 1) {
        neighbors[3 * t + k] = OPEN;
        openEdges++;
      } else if (count === 2) {
        const [h0 = 0, h1 = 0] = group;
        neighbors[h0] = Math.floor(h1 / 3);
        neighbors[h1] = Math.floor(h0 / 3);
      } else {
        nonManifoldEdges++;
      }
    }
  }
  return { neighbors, uses, openEdges, nonManifoldEdges };
}
