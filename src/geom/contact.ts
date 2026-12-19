// The triangles of a back plane's contact and a normal's support plane (DESIGN §6.6, §6.7), on any thread: the 3D view
// tints the contact and previews a pick with them on main; supportPlane is the plane analyze.planeAt finds. The
// contact rule is `measure`'s and `mountContext`'s (all three vertices within HULL_CONTACT_DIST of the plane, the normal
// within HULL_CONTACT_DEG of n, area not 0); the three must agree, as must supportPlane and planeAt's plane.
import { HULL_CONTACT_DEG, HULL_CONTACT_DIST } from './tolerances';
import type { Body, Plane, TriMesh, Vec3 } from './types';

type Soup = Pick<TriMesh, 'positions' | 'indices'>;

/** Triangle t's unit normal (CCW seen from outside), null for a zero-area triangle. */
export function triNormal({ positions: P, indices: I }: Soup, t: number): Vec3 | null {
  const [a, b, c] = [3 * (I[3 * t] ?? 0), 3 * (I[3 * t + 1] ?? 0), 3 * (I[3 * t + 2] ?? 0)];
  const ux = (P[b] ?? 0) - (P[a] ?? 0);
  const uy = (P[b + 1] ?? 0) - (P[a + 1] ?? 0);
  const uz = (P[b + 2] ?? 0) - (P[a + 2] ?? 0);
  const vx = (P[c] ?? 0) - (P[a] ?? 0);
  const vy = (P[c + 1] ?? 0) - (P[a + 1] ?? 0);
  const vz = (P[c + 2] ?? 0) - (P[a + 2] ?? 0);
  const n: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const len = Math.hypot(...n);
  return len > 0 ? [n[0] / len, n[1] / len, n[2] / len] : null;
}

/** Calls `visit` with every triangle id of the included bodies, in body order. */
function eachIncluded(bodies: readonly Body[], visit: (t: number) => void): void {
  for (const { included, triStart, triCount } of bodies) if (included) for (let t = triStart; t < triStart + triCount; t++) visit(t);
}

/** The plane with outward normal `n` that touches the included bodies and has all of them on its inner side: d = max n·p. */
export function supportPlane({ positions: P, indices: I }: Soup, bodies: readonly Body[], n: Vec3): Plane {
  let d = -Infinity;
  eachIncluded(bodies, (t) => {
    for (let j = 0; j < 3; j++) {
      const q = 3 * (I[3 * t + j] ?? 0);
      const s = n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0);
      if (s > d) d = s;
    }
  });
  return { n, d: Number.isFinite(d) ? d : 0 };
}

/** The included triangles in contact with `plane`, in body order. */
export function contactTriangles(mesh: Soup, bodies: readonly Body[], { n, d }: Plane): Uint32Array {
  const { positions: P, indices: I } = mesh;
  const cos = Math.cos((HULL_CONTACT_DEG * Math.PI) / 180);
  const out: number[] = [];
  const s = (q: number): number => n[0] * (P[3 * q] ?? 0) + n[1] * (P[3 * q + 1] ?? 0) + n[2] * (P[3 * q + 2] ?? 0) - d;
  eachIncluded(bodies, (t) => {
    if (Math.abs(s(I[3 * t] ?? 0)) > HULL_CONTACT_DIST || Math.abs(s(I[3 * t + 1] ?? 0)) > HULL_CONTACT_DIST) return;
    if (Math.abs(s(I[3 * t + 2] ?? 0)) > HULL_CONTACT_DIST) return;
    const m = triNormal(mesh, t);
    if (m && m[0] * n[0] + m[1] * n[1] + m[2] * n[2] >= cos) out.push(t);
  });
  return Uint32Array.from(out);
}
