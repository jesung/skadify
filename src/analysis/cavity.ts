// The opening analysis (DESIGN §6.6): which way a container opens. Points sampled on the surface look out along the
// part's own directions, the hull plane normals and their opposites, so no file axis is read and the answer moves with
// the part. A point something overhangs is a cavity sample; the directions most of them see out along are the
// openings. analysis/seat.ts reads the result for the side to hang by, analysis/up.ts for the way up.
import { rayAnyHit, type Bvh } from '../geom/bvh';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { mulberry32 } from '../geom/random';
import { CAVITY_GRAZE, CAVITY_INTO, CAVITY_K_MIN, CAVITY_PACE, CAVITY_RAY_EPS, CAVITY_SAMPLES, CAVITY_SEED } from '../geom/tolerances';
import type { TriData } from '../geom/triData';
import type { TriMesh, Vec3 } from '../geom/types';
import { dot } from '../geom/vec';

/** Two unit directions closer than this (1 − their dot product) are one direction. */
const SAME_DIR = 1e-6;

const neg = (a: Vec3): Vec3 => [-a[0] + 0, -a[1] + 0, -a[2] + 0];

/** What cavityOf found (§6.6). Every number is 0, and `dirs` is still listed, when the part has no cavity. */
export interface Cavity {
  /** The samples' mean shelter weight: Σw / CAVITY_SAMPLES. Under CAVITY_K_MIN the part has no cavity. */
  K: number;
  /** D: every hull plane normal and its opposite, deduplicated, in the planes' order (n, then −n). */
  dirs: Vec3[];
  /** Per direction of `dirs`: the weighted share of the cavity samples that see out along it. */
  E: number[];
  /** Per direction of `dirs`: E(d) − E(−d). */
  open: number[];
  /** open(u) for any unit direction: read from `open` when u is one of `dirs`, else cast from the kept cavity samples. */
  openAt(u: Vec3, pace: Pace): Promise<number>;
}

/** The index in `dirs` of the direction `d`, −1 when it is none of them. */
export function dirIndex(dirs: readonly Vec3[], d: Vec3): number {
  return dirs.findIndex((e) => dot(e, d) > 1 - SAME_DIR);
}

/**
 * §6.6 over the included triangles `tris`, with their BVH `bvh` and the hull plane normals `normals`. CAVITY_SAMPLES
 * points are drawn area-weighted by triangle id (mulberry32, CAVITY_SEED: the same points on the part in any pose),
 * each lifted rayEps = CAVITY_RAY_EPS · diag off its triangle. For a sample of normal n and each d of D: d·n under
 * CAVITY_INTO starts into the material and is blocked without a ray, else one `rayAnyHit` says. Its shelter weight is
 * w = blocked / seen over the directions with d·n ≥ CAVITY_GRAZE; w = 0 is no cavity sample. K = Σw / samples,
 * E(d) = Σ w·free(d) / Σw, open(d) = E(d) − E(−d). Two departures from the first §6.6, both measured: "any direction
 * at or above GRAZE is blocked" in place of "the own-normal ray hits" (a tray with drafted walls read K 0), and the
 * weight (a wide back plate no longer dilutes a small bin). Paced every CAVITY_PACE samples.
 */
export async function cavityOf(
  mesh: Pick<TriMesh, 'positions' | 'indices'>,
  tris: Uint32Array,
  bvh: Bvh,
  normals: readonly Vec3[],
  data: TriData,
  pace: Pace,
): Promise<Cavity> {
  const { positions: P, indices: I } = mesh;
  const dirs: Vec3[] = [];
  for (const n of normals) for (const d of [n, neg(n)]) if (dirIndex(dirs, d) < 0) dirs.push(d);
  const D = dirs.length;
  const none: Cavity = { K: 0, dirs, E: dirs.map(() => 0), open: dirs.map(() => 0), openAt: async () => 0 };

  // Cumulative area by triangle id, and the included vertices' bounds for rayEps.
  const cum = new Float64Array(tris.length);
  let total = 0;
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    total += data[4 * t + 3] ?? 0;
    cum[k] = total;
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      const [x, y, z] = [P[q] ?? 0, P[q + 1] ?? 0, P[q + 2] ?? 0];
      [x0, y0, z0, x1, y1, z1] = [Math.min(x0, x), Math.min(y0, y), Math.min(z0, z), Math.max(x1, x), Math.max(y1, y), Math.max(z1, z)];
    }
  }
  if (!(total > 0) || D === 0) return none;
  const eps = CAVITY_RAY_EPS * Math.hypot(x1 - x0, y1 - y0, z1 - z0);

  const r = mulberry32(CAVITY_SEED);
  // The cavity samples kept for openAt: origin, normal, weight.
  const kept: number[] = [];
  const free = new Float64Array(D);
  const row = new Uint8Array(D);
  let sum = 0;
  for (let s = 0; s < CAVITY_SAMPLES; s++) {
    if (s % CAVITY_PACE === 0) await pace();
    const x = r() * total;
    let [a, b] = [0, tris.length - 1];
    while (a < b) {
      const m = (a + b) >> 1;
      if ((cum[m] ?? 0) < x) a = m + 1;
      else b = m;
    }
    const t = tris[a] ?? 0;
    let [u, v] = [r(), r()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const [q0, q1, q2] = [3 * (I[3 * t] ?? 0), 3 * (I[3 * t + 1] ?? 0), 3 * (I[3 * t + 2] ?? 0)];
    const n: Vec3 = [data[4 * t] ?? 0, data[4 * t + 1] ?? 0, data[4 * t + 2] ?? 0];
    const o: Vec3 = [0, 0, 0];
    for (let c = 0; c < 3; c++) o[c] = (1 - u - v) * (P[q0 + c] ?? 0) + u * (P[q1 + c] ?? 0) + v * (P[q2 + c] ?? 0) + eps * n[c]!;
    let [seen, blocked] = [0, 0];
    for (let i = 0; i < D; i++) {
      const d = dirs[i] as Vec3;
      const c = dot(d, n);
      if (c < CAVITY_INTO) {
        row[i] = 0;
        continue;
      }
      const hit = rayAnyHit(bvh, mesh, o, d);
      row[i] = hit ? 0 : 1;
      if (c >= CAVITY_GRAZE) {
        seen++;
        if (hit) blocked++;
      }
    }
    if (blocked === 0) continue;
    const w = blocked / seen;
    kept.push(o[0], o[1], o[2], n[0], n[1], n[2], w);
    sum += w;
    for (let i = 0; i < D; i++) free[i] = (free[i] ?? 0) + w * (row[i] ?? 0);
  }
  const K = sum / CAVITY_SAMPLES;
  if (K < CAVITY_K_MIN) return { ...none, K };
  const E = dirs.map((_, i) => (free[i] ?? 0) / sum);
  const open = dirs.map((d, i) => (E[i] ?? 0) - (E[dirIndex(dirs, neg(d))] ?? 0));

  const samples = Float64Array.from(kept);
  /** E along a direction that is none of `dirs`: one ray per kept sample. */
  const freeAt = async (d: Vec3, pace: Pace): Promise<number> => {
    let f = 0;
    for (let k = 0; k < samples.length; k += 7) {
      if ((k / 7) % (8 * CAVITY_PACE) === 0) await pace();
      const n: Vec3 = [samples[k + 3] ?? 0, samples[k + 4] ?? 0, samples[k + 5] ?? 0];
      if (dot(d, n) < CAVITY_INTO) continue;
      if (!rayAnyHit(bvh, mesh, [samples[k] ?? 0, samples[k + 1] ?? 0, samples[k + 2] ?? 0], d)) f += samples[k + 6] ?? 0;
    }
    return f / sum;
  };
  const openAt = async (u: Vec3, pace: Pace): Promise<number> => {
    const i = dirIndex(dirs, u);
    if (i >= 0) return open[i] ?? 0;
    return (await freeAt(u, pace)) - (await freeAt(neg(u), pace));
  };
  return { K, dirs, E, open, openAt };
}
