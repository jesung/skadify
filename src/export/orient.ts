// Export orientation (DESIGN §5): the rigid transform T_EM applied to every exported vertex. Its determinant is +1,
// so the winding stays outward.
import { det3, fromBasis, identity, multiply, translate } from '../geom/mat4';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { BED_EPS, BED_FACING } from '../geom/tolerances';
import type { Frame, Mat4, TriMesh } from '../geom/types';
import { AppError } from '../rpc/protocol';

export type Orientation = 'original' | 'as-hung' | 'on-side';

/** Ry(+90°): x' = z, z' = −x. Ry(−90°): x' = −z, z' = x. */
export const RY_PLUS = fromBasis([0, 0, -1], [0, 1, 0], [1, 0, 0], [0, 0, 0]);
export const RY_MINUS = fromBasis([0, 0, 1], [0, 1, 0], [-1, 0, 0], [0, 0, 0]);

/** Row r of m applied to (x, y, z, 1). */
const rowOf = (m: Mat4, r: number) => {
  const [a, b, c, d] = [m[r] ?? 0, m[4 + r] ?? 0, m[8 + r] ?? 0, m[12 + r] ?? 0];
  return (x: number, y: number, z: number): number => a * x + b * y + c * z + d;
};

/** The lowest z of every part's vertices under T. */
export async function minZ(T: Mat4, parts: readonly TriMesh[], pace: Pace): Promise<number> {
  const z = rowOf(T, 2);
  let lo = Infinity;
  for (const { positions: P } of parts) {
    for (let v = 0; v < P.length / 3; v++) {
      if ((v & (PACE_EVERY - 1)) === 0) await pace();
      lo = Math.min(lo, z(P[3 * v] ?? 0, P[3 * v + 1] ?? 0, P[3 * v + 2] ?? 0));
    }
  }
  return lo;
}

/** T moved up so that the parts' lowest point is at z = 0. */
export async function onBed(T: Mat4, parts: readonly TriMesh[], pace: Pace): Promise<Mat4> {
  const lo = await minZ(T, parts, pace);
  return Number.isFinite(lo) ? multiply(translate(0, 0, -lo), T) : T;
}

/**
 * The area (mm²) of the triangles that would rest on the bed under T: all three vertices within BED_EPS of the lowest
 * point and the face turned down within 1°.
 */
export async function bedContact(T: Mat4, parts: readonly TriMesh[], pace: Pace): Promise<number> {
  const lo = await minZ(T, parts, pace);
  const [X, Y, Z] = [rowOf(T, 0), rowOf(T, 1), rowOf(T, 2)];
  let area = 0;
  for (const { positions: P, indices: I } of parts) {
    const at = (v: number): [number, number, number] => {
      const [x, y, z] = [P[3 * v] ?? 0, P[3 * v + 1] ?? 0, P[3 * v + 2] ?? 0];
      return [X(x, y, z), Y(x, y, z), Z(x, y, z)];
    };
    for (let t = 0; t < I.length / 3; t++) {
      if ((t & (PACE_EVERY - 1)) === 0) await pace();
      const a = at(I[3 * t] ?? 0);
      const b = at(I[3 * t + 1] ?? 0);
      const c = at(I[3 * t + 2] ?? 0);
      if (a[2] - lo > BED_EPS || b[2] - lo > BED_EPS || c[2] - lo > BED_EPS) continue;
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
      const twice = Math.hypot(n[0], n[1], n[2]);
      if (twice > 0 && n[2] / twice <= -BED_FACING) area += twice / 2;
    }
  }
  return area;
}

/** T_EM for `o` (§5). on-side tries Ry(±90°)·T_WM and keeps the larger bed contact, +90° on a tie. */
export async function exportTransform(o: Orientation, frame: Frame, parts: readonly TriMesh[], pace: Pace): Promise<Mat4> {
  let T: Mat4;
  if (o === 'original') T = identity();
  else if (o === 'as-hung') T = await onBed(frame.T_WM, parts, pace);
  else {
    const plus = multiply(RY_PLUS, frame.T_WM);
    const minus = multiply(RY_MINUS, frame.T_WM);
    const [a, b] = [await bedContact(plus, parts, pace), await bedContact(minus, parts, pace)];
    T = await onBed(b > a + 1e-6 * Math.max(a, b) ? minus : plus, parts, pace);
  }
  if (Math.abs(det3(T) - 1) > 1e-9) throw new AppError('internal', 'The export transform is not a rotation.');
  return T;
}
