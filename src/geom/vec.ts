import type { Vec3 } from './types';

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** a / |a|, and the zero vector for a zero vector: repair keeps zero-area needles (§6.2 step 2), whose cross product is 0. */
export function unit(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

/** Two unit vectors that make (u, v, n) right-handed and orthonormal, for a unit n; the same n always gives the same pair. */
export function planeBasis(n: Vec3): { u: Vec3; v: Vec3 } {
  const u = unit(cross(Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], n));
  return { u, v: cross(n, u) };
}

/**
 * §5's roll: u0 turned by `deg` about the unit normal n, cos θ·u0 + sin θ·(n × u0), for u0 ⟂ n. Exact at multiples
 * of 90°, where cos and sin of the radian angle are not. Positive turns counter-clockwise seen from the front of the
 * board (looking along n): +X_W becomes up at +90°.
 */
export function rolled(u0: Vec3, n: Vec3, deg: number): Vec3 {
  const q = ((deg % 360) + 360) % 360;
  const [c, s] = q === 0 ? [1, 0] : q === 90 ? [0, 1] : q === 180 ? [-1, 0] : q === 270 ? [0, -1] : [Math.cos((q * Math.PI) / 180), Math.sin((q * Math.PI) / 180)];
  const x = cross(n, u0);
  return [c * u0[0] + s * x[0] + 0, c * u0[1] + s * x[1] + 0, c * u0[2] + s * x[2] + 0];
}
