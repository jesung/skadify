// Seeded rigid motions for the invariance tests of §6 (backFace, hull).
import type { Vec3 } from '../../src/geom/types';

export type M3 = [Vec3, Vec3, Vec3];
/** A seeded rotation (uniform unit quaternion) and a translation within ±100. */
export function rigid(r: () => number): { R: M3; t: Vec3 } {
  const [u1, u2, u3] = [r(), r(), r()];
  const [x, y, z, w] = [Math.sqrt(1 - u1) * Math.sin(2 * Math.PI * u2), Math.sqrt(1 - u1) * Math.cos(2 * Math.PI * u2), Math.sqrt(u1) * Math.sin(2 * Math.PI * u3), Math.sqrt(u1) * Math.cos(2 * Math.PI * u3)];
  const R: M3 = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
  return { R, t: [(r() - 0.5) * 200, (r() - 0.5) * 200, (r() - 0.5) * 200] };
}
export const rot = (R: M3, v: Vec3): Vec3 => [R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]];
export const moved = (R: M3, t: Vec3, v: Vec3): Vec3 => rot(R, v).map((x, k) => x + (t[k] ?? 0)) as Vec3;

