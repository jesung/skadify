import type { Mat4 as ManifoldMat4 } from 'manifold-3d';
import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { manifold } from '../../src/geom/manifoldBridge';
import { det3, from3mf, fromBasis, identity, invertRigid, multiply, multiply3mfInto, transformPoint, transformPoints, translate } from '../../src/geom/mat4';
import type { Mat4, Vec3 } from '../../src/geom/types';
import { cross } from '../../src/geom/vec';
import { mulberry32 } from '../fixtures/gen';

// A mount frame as §5 builds it: back normal n = y_W, up u = z_W, x_W = n × u, origin o.
const n: Vec3 = [0, 0, -1];
const u: Vec3 = [1, 0, 0];
const o: Vec3 = [5, -3, 12];
const T_MW = fromBasis(cross(n, u), n, u, o);
const T_WM = invertRigid(T_MW);

function expectMatrixClose(actual: Mat4, expected: Mat4): void {
  expect(actual).toHaveLength(16);
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i] ?? Number.NaN, 12));
}

function expectPointClose(actual: ArrayLike<number>, expected: Vec3): void {
  expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 9));
}

describe('geom/mat4 (column-major, DESIGN §5)', () => {
  it('stores a translation in m[12..14]', () => {
    const m = translate(10, 0, 0);
    expect(m[12]).toBe(10);
    expect(m[13]).toBe(0);
    expect(m[14]).toBe(0);
    expectPointClose(transformPoint(m, [1, 2, 3]), [11, 2, 3]);
  });

  it('moves a point by +10 in x in three.js and in manifold alike', async () => {
    const m = translate(10, 0, 0);
    expectPointClose(new Vector3(1, 2, 3).applyMatrix4(new Matrix4().fromArray(m)).toArray(), [11, 2, 3]);

    const { Manifold } = await manifold();
    const cube = Manifold.cube([1, 1, 1], true);
    const moved = cube.transform(Array.from(m) as ManifoldMat4);
    const { min, max } = moved.boundingBox();
    expectPointClose(min, [9.5, -0.5, -0.5]);
    expectPointClose(max, [10.5, 0.5, 0.5]);
    cube.delete();
    moved.delete();
  });

  it('agrees with three.js and manifold on a rotation plus translation', async () => {
    const p: Vec3 = [1, 2, 3];
    const a = transformPoint(T_WM, p);
    expectPointClose(new Vector3(...p).applyMatrix4(new Matrix4().fromArray(T_WM)).toArray(), a);

    // The rotation permutes the axes, so a unit cube at p stays axis-aligned and its
    // bounding box is spanned by its two transformed extreme corners.
    const { Manifold } = await manifold();
    const cube = Manifold.cube([1, 1, 1]);
    const moved = cube.transform(Array.from(multiply(T_WM, translate(...p))) as ManifoldMat4);
    const b = transformPoint(T_WM, [p[0] + 1, p[1] + 1, p[2] + 1]);
    const { min, max } = moved.boundingBox();
    expectPointClose(min, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])]);
    expectPointClose(max, [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]);
    cube.delete();
    moved.delete();
  });

  it('maps the frame origin to zero and the back normal to +Y_W', () => {
    expectPointClose(transformPoint(T_WM, o), [0, 0, 0]);
    const tip = transformPoint(T_WM, [o[0] + n[0], o[1] + n[1], o[2] + n[2]]);
    expectPointClose(tip, [0, 1, 0]);
  });

  it('inverts a rigid transform: T_WM · T_MW = I', () => {
    expectMatrixClose(multiply(T_WM, T_MW), identity());
    expectMatrixClose(multiply(T_MW, T_WM), identity());
  });

  it('composes as T_AC = T_AB · T_BC', () => {
    const T_AB = translate(1, 2, 3);
    const T_BC = T_MW;
    const p: Vec3 = [4, -5, 6];
    expectPointClose(transformPoint(multiply(T_AB, T_BC), p), transformPoint(T_AB, transformPoint(T_BC, p)));
  });
});

describe('geom/mat4 for 3MF transforms (DESIGN §5)', () => {
  const turn = from3mf([0, 1, 0, -1, 0, 0, 0, 0, 1, 30, 0, 0]);

  it('puts the last three numbers of a 3MF transform into m[12..14]', () => {
    expectMatrixClose(from3mf([1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 8, 9]), translate(7, 8, 9));
  });

  it('reads "0 1 0 -1 0 0 0 0 1 30 0 0" as (x, y, z) → (30 − y, x, z)', () => {
    expectPointClose(transformPoint(turn, [1, 0, 0]), [30, 1, 0]);
    expectPointClose(transformPoint(turn, [0, 1, 0]), [29, 0, 0]);
  });

  it('gives a mirror a negative determinant', () => {
    expect(det3(from3mf([-1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]))).toBe(-1);
    expect(det3(turn)).toBe(1);
  });

  it('transforms points as transformPoint does, from the given offset', () => {
    const src = [1, 2, 3, -4, 5.5, 0.25];
    const dst = new Float32Array(9);
    transformPoints(T_WM, src, dst, 3);
    expect([...dst.subarray(0, 3)]).toEqual([0, 0, 0]);
    expectPointClose(dst.subarray(3, 6), transformPoint(T_WM, [1, 2, 3]));
    expectPointClose(dst.subarray(6, 9), transformPoint(T_WM, [-4, 5.5, 0.25]));
  });

  // toEqual compares the elements with Object.is, so a −0 for a 0 fails too. A quarter of the entries are 0, as in
  // a quarter turn, so signed zeros are summed.
  it('multiply3mfInto equals multiply by from3mf, bit for bit', () => {
    const rnd = mulberry32(1);
    const entry = (): number => (rnd() < 0.25 ? 0 : rnd() * 2000 - 1000);
    const out = new Float64Array(16);
    for (let i = 0; i < 1000; i++) {
      const numbers = Array.from({ length: 12 }, entry);
      for (const d of [0, 4, 8]) numbers[d] = (rnd() < 1 / 3 ? -1 : 1) * Math.abs(numbers[d] ?? 0); // a's diagonal
      const a = from3mf(numbers);
      const t = Float64Array.from({ length: 36 }, entry);
      const o = 12 * (i % 3);
      expect(multiply3mfInto(out, a, t, o)).toBe(out);
      expect(out, `pair ${i}`).toEqual(multiply(a, from3mf(t.subarray(o, o + 12))));
    }
  });
});
