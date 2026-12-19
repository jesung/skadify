// 4×4 matrices, column-major Float64Array(16): element (row r, column c) is m[4·c + r] and
// the translation is m[12..14], the layout of manifold's Mat4 and three's Matrix4.elements
// (DESIGN §5). The only module that indexes into a Mat4.
import type { Mat4, Vec3 } from './types';
import { cross, dot } from './vec';

export function identity(): Mat4 {
  return fromBasis([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]);
}

export function translate(x: number, y: number, z: number): Mat4 {
  return fromBasis([1, 0, 0], [0, 1, 0], [0, 0, 1], [x, y, z]);
}

/**
 * T_AB, which maps frame B coordinates to frame A: its columns are B's axes x, y, z and
 * origin o, given in A. Rigid when the axes are orthonormal and right-handed.
 */
export function fromBasis(x: Vec3, y: Vec3, z: Vec3, o: Vec3): Mat4 {
  return Float64Array.of(...x, 0, ...y, 0, ...z, 0, ...o, 1);
}

/** Uniform scale about the origin. */
export function scale(s: number): Mat4 {
  return fromBasis([s, 0, 0], [0, s, 0], [0, 0, s], [0, 0, 0]);
}

/**
 * The twelve numbers of a 3MF `transform` attribute (row-vector convention), which are our
 * m[0..2], m[4..6], m[8..10], m[12..14] in that order (§5).
 */
export function from3mf(a: ArrayLike<number>): Mat4 {
  const triple = (i: number): Vec3 => [a[i] ?? Number.NaN, a[i + 1] ?? Number.NaN, a[i + 2] ?? Number.NaN];
  return fromBasis(triple(0), triple(3), triple(6), triple(9));
}

/** a · b: with a = T_AB and b = T_BC, the result is T_AC. */
export function multiply(a: Mat4, b: Mat4): Mat4 {
  const m = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += at(a, r, k) * at(b, k, c);
      m[4 * c + r] = sum;
    }
  }
  return m;
}

/**
 * multiply(a, from3mf(t.subarray(o, o + 12))) written into out, with the same products summed in the same order
 * (row 3 of the 3MF matrix is 0, 0, 0, 1), so bitwise equal. Allocates nothing: the 3MF bake's scratch matrices.
 */
export function multiply3mfInto(out: Mat4, a: Mat4, t: ArrayLike<number>, o: number): Mat4 {
  for (let c = 0; c < 4; c++) {
    const b0 = t[o + 3 * c] ?? Number.NaN;
    const b1 = t[o + 3 * c + 1] ?? Number.NaN;
    const b2 = t[o + 3 * c + 2] ?? Number.NaN;
    const b3 = c === 3 ? 1 : 0;
    // 0 + first, as multiply's running sum starts: −0 + −0 is −0, but 0 + −0 is 0.
    for (let r = 0; r < 4; r++) out[4 * c + r] = 0 + at(a, r, 0) * b0 + at(a, r, 1) * b1 + at(a, r, 2) * b2 + at(a, r, 3) * b3;
  }
  return out;
}

/** The inverse of a rotation plus translation: [R t; 0 1]⁻¹ = [Rᵀ −Rᵀt; 0 1]. */
export function invertRigid(m: Mat4): Mat4 {
  const column = (c: number): Vec3 => [at(m, 0, c), at(m, 1, c), at(m, 2, c)];
  const row = (r: number): Vec3 => [at(m, r, 0), at(m, r, 1), at(m, r, 2)];
  const t = column(3);
  // The columns of Rᵀ are the rows of R; (Rᵀt)_i is column i of R dotted with t.
  return fromBasis(row(0), row(1), row(2), [-dot(column(0), t), -dot(column(1), t), -dot(column(2), t)]);
}

export function transformPoint(m: Mat4, p: Vec3): Vec3 {
  const [x, y, z] = p;
  const row = (r: number): number => at(m, r, 0) * x + at(m, r, 1) * y + at(m, r, 2) * z + at(m, r, 3);
  return [row(0), row(1), row(2)];
}

/** The determinant of the 3×3 part: negative for a mirroring transform. */
export function det3(m: Mat4): number {
  const axis = (c: number): Vec3 => [at(m, 0, c), at(m, 1, c), at(m, 2, c)];
  return dot(axis(0), cross(axis(1), axis(2)));
}

/**
 * Transforms each xyz triple of src in double precision and writes the results, as float32,
 * into dst from dst[dstOffset] on.
 */
export function transformPoints(m: Mat4, src: ArrayLike<number>, dst: Float32Array, dstOffset: number): void {
  const row = (r: number) => [at(m, r, 0), at(m, r, 1), at(m, r, 2), at(m, r, 3)] as const;
  const [xx, xy, xz, xt] = row(0);
  const [yx, yy, yz, yt] = row(1);
  const [zx, zy, zz, zt] = row(2);
  for (let i = 0; i + 2 < src.length; i += 3) {
    const x = src[i] ?? Number.NaN;
    const y = src[i + 1] ?? Number.NaN;
    const z = src[i + 2] ?? Number.NaN;
    const o = dstOffset + i;
    dst[o] = xx * x + xy * y + xz * z + xt;
    dst[o + 1] = yx * x + yy * y + yz * z + yt;
    dst[o + 2] = zx * x + zy * y + zz * z + zt;
  }
}

/** Element (row r, column c); NaN, not undefined, if m is too short. */
function at(m: Mat4, r: number, c: number): number {
  return m[4 * c + r] ?? Number.NaN;
}
