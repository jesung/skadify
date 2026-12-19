// Mass properties (DESIGN §6.2 step 7), in Float64, about each body's bbox centre so that a
// model far from the origin keeps its precision.
import { PACE_EVERY, type Pace } from './pace';
import { degVolume } from './tolerances';
import type { Body, ModelData, TriMesh, Vec3 } from './types';

export interface BodyProps {
  volume: number | null; // signed tetrahedra about the body's bbox centre; null unless body.solid
  /** Volume centroid; null unless body.solid and |volume| > degVolume(diag of the body's bbox). */
  com: Vec3 | null;
  area: number;
  surfaceCentroid: Vec3; // area-weighted triangle centroids
}

export async function bodyProps({ positions: P, indices }: TriMesh, body: Body, pace: Pace): Promise<BodyProps> {
  const [first, end] = [body.triStart, body.triStart + body.triCount];
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 3 * first; i < 3 * end; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    const v = indices[i] ?? 0;
    for (const k of [0, 1, 2] as const) {
      min[k] = Math.min(min[k], P[3 * v + k] ?? 0);
      max[k] = Math.max(max[k], P[3 * v + k] ?? 0);
    }
  }
  const r: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  // Coordinate k of a triangle's corner j, relative to r.
  const x = (t: number, j: number, k: 0 | 1 | 2): number => (P[3 * (indices[3 * t + j] ?? 0) + k] ?? 0) - r[k];
  let volume = 0;
  let area = 0;
  const moment: Vec3 = [0, 0, 0];
  const weighted: Vec3 = [0, 0, 0];
  for (let t = first; t < end; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [x(t, 0, 0), x(t, 0, 1), x(t, 0, 2), x(t, 1, 0), x(t, 1, 1), x(t, 1, 2), x(t, 2, 0), x(t, 2, 1), x(t, 2, 2)];
    const tetra = (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const triangle = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    volume += tetra;
    area += triangle;
    const sums = [ax + bx + cx, ay + by + cy, az + bz + cz] as const;
    for (const k of [0, 1, 2] as const) {
      moment[k] += (tetra * sums[k]) / 4;
      weighted[k] += (triangle * sums[k]) / 3;
    }
  }
  const at = (sum: Vec3, weight: number): Vec3 => [r[0] + sum[0] / weight, r[1] + sum[1] / weight, r[2] + sum[2] / weight];
  const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  return {
    volume: body.solid ? volume : null,
    com: body.solid && Math.abs(volume) > degVolume(diag) ? at(moment, volume) : null,
    area,
    surfaceCentroid: at(weighted, area),
  };
}

/** The model's volume and comM over the included bodies. `diag` is the model's: no volume centroid is taken
 *  from a total volume at or below degVolume(diag). At least one body must be included: with none, comM is NaN
 *  (0/0). session.setBodies refuses that, and the UI and the controller never ask for it. */
export function combine(bodies: readonly Body[], props: readonly BodyProps[], diag: number): Pick<ModelData, 'volume' | 'comM'> {
  const included = props.filter((_, i) => bodies[i]?.included);
  const solid = props.filter((_, i) => bodies[i]?.included && bodies[i]?.solid);
  const volume = solid.length > 0 ? solid.reduce((sum, p) => sum + (p.volume ?? 0), 0) : null;
  const withCom = solid.filter((p) => p.com !== null);
  const weightedMean = (parts: { weight: number; at: Vec3 }[]): Vec3 => {
    const total = parts.reduce((sum, p) => sum + p.weight, 0);
    return [0, 1, 2].map((k) => parts.reduce((sum, p) => sum + p.weight * (p.at[k] ?? 0), 0) / total) as Vec3;
  };
  const comVolume = withCom.reduce((sum, p) => sum + (p.volume ?? 0), 0);
  if (solid.length === included.length && withCom.length > 0 && comVolume > degVolume(diag)) {
    return { volume, comM: weightedMean(withCom.map((p) => ({ weight: p.volume ?? 0, at: p.com ?? [0, 0, 0] }))) };
  }
  return { volume, comM: weightedMean(included.map((p) => ({ weight: p.area, at: p.surfaceCentroid }))) };
}
