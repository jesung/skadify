// Up inference (DESIGN §6.7): four in-plane candidates for the part's up, scored by S_up. On a side that keeps an
// opening up (analysis/seat.ts) the opening's projection is the first candidate; without one the file's own orientation
// decides, then the weight distribution.
import { minAreaRect } from '../geom/hull';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { UP_CONFIDENCE_SPAN, UP_LIPS_DEG, UP_PREFERENCE, UP_PRIOR_MIN, UP_SAMPLE, UP_WEIGHTS, UP_WIDE_TIE } from '../geom/tolerances';
import type { Plane, TriMesh, UpCandidate, UpTerm, Vec3 } from '../geom/types';
import type { UpResult } from '../rpc/protocol';
import { cross, dot, planeBasis } from '../geom/vec';
import { rank } from './backFace';

/** The model-frame axes S_up reads: +Z_M and +Y_M of gPrior, and the preference order. Tests rotate them with the part. */
export interface UpAxes {
  z: Vec3;
  y: Vec3;
  preference: readonly Vec3[];
}
export const UP_AXES: UpAxes = { z: [0, 0, 1], y: [0, 1, 0], preference: UP_PREFERENCE };

/** The opening a side keeps up (§6.6), for `upCandidates`: its direction, and open(u) of the part's cavity (cavity.ts). */
export interface UpOpening {
  opening: Vec3;
  openAt: (u: Vec3, pace: Pace) => Promise<number>;
}

/** `a` projected on the plane of unit normal n, normalised; null when the projection is not longer than UP_PRIOR_MIN. */
function inPlane(a: Vec3, n: Vec3): Vec3 | null {
  const k = dot(a, n);
  const p: Vec3 = [a[0] - k * n[0], a[1] - k * n[1], a[2] - k * n[2]];
  const l = Math.hypot(...p);
  return l > UP_PRIOR_MIN ? [p[0] / l, p[1] / l, p[2] / l] : null;
}

const neg = (a: Vec3): Vec3 => [-a[0] + 0, -a[1] + 0, -a[2] + 0];

/** The used vertices of triangles `tris`, in vertex-id order. */
async function usedVertices(indices: Uint32Array, tris: Uint32Array, V: number, pace: Pace): Promise<Uint32Array> {
  const seen = new Uint8Array(V);
  let count = 0;
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    for (let j = 0; j < 3; j++) {
      const q = indices[3 * t + j] ?? 0;
      if (!seen[q]) {
        seen[q] = 1;
        count++;
      }
    }
  }
  const out = new Uint32Array(count);
  let at = 0;
  for (let q = 0; q < V; q++) {
    if ((q & (PACE_EVERY - 1)) === 0) await pace();
    if (seen[q]) out[at++] = q;
  }
  return out;
}

/**
 * §6.7 over the included triangles `tris`, for the back plane `plane`: the four candidates and the confidence.
 * Candidates are p, n × p, −p, −n × p, with p the projection of +Z_M when it is longer than UP_PRIOR_MIN (all four, so
 * they stay exactly 90° apart for the 90° turns), else the axis of the minimum-area rectangle of up to UP_SAMPLE used
 * vertices, every k-th by id, so the same in any pose. gLow and gWide read every used vertex.
 *
 * With `open`, when the opening has a projection on the plane (longer than UP_PRIOR_MIN): the four candidates are built
 * from that projection and it is candidate 0 by construction, not by score (gPrior + gLow + gWide can outvote gOpen: a
 * tall bin upside-down or on its side in the file). Every candidate carries gOpen = open(u) and its S_up, the other
 * three follow by S_up, the confidence is 1 and the result says `opening`. Otherwise (the opening's bottom, a picked
 * face along the opening) the candidates and scores are those without it, gOpen 0.
 */
export async function upCandidates(
  { positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>,
  tris: Uint32Array,
  { n }: Plane,
  comM: Vec3,
  pace: Pace,
  axes: UpAxes = UP_AXES,
  open?: UpOpening,
): Promise<UpResult> {
  const used = await usedVertices(I, tris, P.length / 3, pace);
  if (used.length === 0) return { candidates: [], confidence: 0 };
  const vertex = (q: number): Vec3 => [P[3 * q] ?? 0, P[3 * q + 1] ?? 0, P[3 * q + 2] ?? 0];
  const kept = open ? inPlane(open.opening, n) : null;
  let first = kept ?? inPlane(axes.z, n);
  if (!first) {
    const { u, v } = planeBasis(n);
    const step = Math.ceil(used.length / UP_SAMPLE);
    const xy = new Float64Array(2 * Math.ceil(used.length / step));
    for (let i = 0, k = 0; i < used.length; i += step, k++) {
      if ((k & (PACE_EVERY - 1)) === 0) await pace();
      const p = vertex(used[i] ?? 0);
      xy[2 * k] = dot(p, u);
      xy[2 * k + 1] = dot(p, v);
    }
    const { a } = await minAreaRect(xy, pace);
    first = [u[0] * a[0] + v[0] * a[1], u[1] * a[0] + v[1] * a[1], u[2] * a[0] + v[2] * a[1]];
  }
  const second = cross(n, first);
  // Exact extents along the two axes, over every used vertex.
  let [lo1, hi1, lo2, hi2] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < used.length; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    const p = vertex(used[i] ?? 0);
    const [s, t] = [dot(p, first), dot(p, second)];
    [lo1, hi1, lo2, hi2] = [Math.min(lo1, s), Math.max(hi1, s), Math.min(lo2, t), Math.max(hi2, t)];
  }
  const prior = inPlane(axes.z, n) ?? inPlane(axes.y, n);
  // open(−u) = −open(u): two questions answer the four candidates.
  const gOpen = kept && open ? [await open.openAt(first, pace), await open.openAt(second, pace)] : [0, 0];
  const [g1 = 0, g2 = 0] = gOpen;
  const scored = ([
    [first, lo1, hi1, hi2 - lo2, g1],
    [second, lo2, hi2, hi1 - lo1, g2],
    [neg(first), -hi1, -lo1, hi2 - lo2, -g1 + 0],
    [neg(second), -hi2, -lo2, hi1 - lo1, -g2 + 0],
  ] as const).map(([u, lo, hi, across, g]): UpCandidate => {
    const height = hi - lo;
    const terms: Record<UpTerm, number> = {
      gOpen: g,
      gPrior: prior ? dot(u, prior) : 0,
      gLow: height > 0 ? ((lo + hi) / 2 - dot(comM, u)) / (height / 2) : 0,
      gWide: height <= across * (1 + UP_WIDE_TIE) ? 1 : 0,
    };
    const W = UP_WEIGHTS;
    return { u, score: W.gOpen * terms.gOpen + W.gPrior * terms.gPrior + W.gLow * terms.gLow + W.gWide * terms.gWide, terms };
  });
  if (kept) {
    const [top, ...rest] = scored as [UpCandidate, ...UpCandidate[]];
    return { candidates: [top, ...rank(rest, (c) => c.score, (c) => c.u, axes.preference)], confidence: 1, opening: true };
  }
  const candidates = rank(scored, (c) => c.score, (c) => c.u, axes.preference);
  const [s1 = 0, s2 = -Infinity] = candidates.map((c) => c.score);
  const confidence = Math.min(1, Math.max(0, (s1 - s2) / UP_CONFIDENCE_SPAN));
  return { candidates, confidence };
}

/** After a removal (§6.7): the candidate nearest the top the removed lips name (−`down`, projected on `n`) goes
 *  first, when it is within UP_LIPS_DEG of it; the others keep their order. The four candidates are kept as they are.
 *  `result` itself when `down` is undefined, has no projection on `n` longer than UP_PRIOR_MIN, lies further than
 *  UP_LIPS_DEG from every candidate, or names the first anyway. A result whose first changes loses `opening`:
 *  candidate 0 is then not the opening's. `confidence` is left as it was. */
export function preferUp(result: UpResult, n: Vec3, down: Vec3 | undefined): UpResult {
  const top = down && inPlane(neg(down), n);
  if (!top) return result;
  let [at, nearest] = [-1, Math.cos((UP_LIPS_DEG * Math.PI) / 180)];
  result.candidates.forEach((c, i) => {
    const d = dot(c.u, top);
    if (d >= nearest) [at, nearest] = [i, d];
  });
  const first = result.candidates[at];
  if (at <= 0 || !first) return result;
  const { opening: _opening, ...rest } = result;
  return { ...rest, candidates: [first, ...result.candidates.filter((_, k) => k !== at)] };
}
