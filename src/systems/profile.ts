// Profile helpers for connector solids (DESIGN §6.10): every solid is built from manifold primitives, so it is
// watertight by construction. The API object is passed in; nothing here imports manifold-3d at run time.
import type { CrossSection, Manifold, Mat4 } from 'manifold-3d';
import type { ManifoldApi } from './types';

export type YZ = [number, number];

/** Twice the signed area of a closed polygon. */
function area2(points: readonly YZ[]): number {
  let a = 0;
  for (let k = 0; k < points.length; k++) {
    const [y0, z0] = points[k] as YZ;
    const [y1, z1] = points[(k + 1) % points.length] as YZ;
    a += y0 * z1 - y1 * z0;
  }
  return a;
}

/** Column-major maps from the section's (X, Y, Z) to S, each a cyclic permutation (determinant +1). */
const AXES = {
  x: [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0], // section (y, z): X ↦ y, Y ↦ z, Z ↦ x
  y: [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0], // section (z, x): X ↦ z, Y ↦ x, Z ↦ y
  z: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], // section (x, y): identity
} as const;

/**
 * A closed polygon extruded along `axis` from a0 to a1. Its points are in the two other axes taken cyclically: (y, z)
 * along x, (z, x) along y, (x, y) along z. The cross-section is built in (X, Y), counter-clockwise (reversed if given
 * clockwise: the positive fill rule makes a clockwise polygon empty), extruded along Z, then mapped by the cyclic
 * permutation onto S, which keeps the winding outward.
 */
export function prism(m: ManifoldApi, points: readonly YZ[], axis: 'x' | 'y' | 'z', a0: number, a1: number): Manifold {
  const ring = area2(points) < 0 ? [...points].reverse() : [...points];
  const section = new m.CrossSection(ring.map(([u, v]) => [u, v] as [number, number]));
  let solid: Manifold | null = null;
  try {
    solid = section.extrude(a1 - a0);
    const t: [number, number, number] = [axis === 'x' ? a0 : 0, axis === 'y' ? a0 : 0, axis === 'z' ? a0 : 0];
    return solid.transform([...AXES[axis], ...t, 1] as Mat4);
  } finally {
    section.delete();
    solid?.delete();
  }
}

/** The profile `points` in (y, z) of S, extruded along X from x0 to x1. */
export function extrudeYZ(m: ManifoldApi, points: readonly YZ[], x0: number, x1: number): Manifold {
  return prism(m, points, 'x', x0, x1);
}

/**
 * Vertex `index` of a closed polygon replaced by two points: `sizeBefore` along the edge to the previous vertex and
 * `sizeAfter` (default `sizeBefore`) along the edge to the next. A leg ≤ 0 leaves the vertex as it is.
 */
export function chamfer(points: readonly YZ[], index: number, sizeBefore: number, sizeAfter = sizeBefore): YZ[] {
  if (sizeBefore <= 0 || sizeAfter <= 0) return [...points];
  const n = points.length;
  const p = points[index] as YZ;
  const toward = (q: YZ, size: number): YZ => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [p[0] + ((q[0] - p[0]) * size) / l, p[1] + ((q[1] - p[1]) * size) / l];
  };
  const before = toward(points[(index + n - 1) % n] as YZ, sizeBefore);
  const after = toward(points[(index + 1) % n] as YZ, sizeAfter);
  return [...points.slice(0, index), before, after, ...points.slice(index + 1)];
}

/**
 * An obround of width w and height h (h ≥ w), centred, long axis along Y: the hull of two w/2 circles of `segments`
 * vertices per full turn, every vertex on the true circle (inscribed).
 */
export function stadium(m: ManifoldApi, w: number, h: number, segments: number): CrossSection {
  const r = w / 2;
  const c = h / 2 - r;
  const half = segments / 2;
  const ring: [number, number][] = [];
  for (let k = 0; k <= half; k++) {
    const a = (Math.PI * k) / half;
    ring.push([r * Math.cos(a), c + r * Math.sin(a)]);
  }
  for (let k = 0; k <= half; k++) {
    const a = Math.PI + (Math.PI * k) / half;
    ring.push([r * Math.cos(a), -c + r * Math.sin(a)]);
  }
  return new m.CrossSection(ring);
}

/** The box [x0, x1] × [y0, y1] × [z0, z1]. */
export function boxXYZ(m: ManifoldApi, [x0, x1]: YZ, [y0, y1]: YZ, [z0, z1]: YZ): Manifold {
  const cube = m.Manifold.cube([x1 - x0, y1 - y0, z1 - z0]);
  try {
    return cube.translate([x0, y0, z0]);
  } finally {
    cube.delete();
  }
}
