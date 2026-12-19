// The mount frame W and its mount context (DESIGN §5, §6.7): built by session.setFrame from the back plane and the up,
// over the included triangles at the applied unit. thickness(x, z) and distanceToEdge arrive with their first reader,
// L4a's placement search.
import { fromBasis, invertRigid, transformPoint } from '../geom/mat4';
import { PACE_EVERY, type Pace } from '../geom/pace';
import { maskOver, rasterise } from '../geom/raster';
import { BED_DEG, BEHIND_DIST, HULL_CONTACT_DEG, HULL_CONTACT_DIST, maskCell } from '../geom/tolerances';
import { triData } from '../geom/triData';
import type { Frame, MountContext, Plane, Rect, TriMesh, Vec3 } from '../geom/types';
import { cross, dot } from '../geom/vec';

/** §5: W's axes in M are x = n × u, y = n, z = u, with origin o: T_MW = [x y z o], T_WM its inverse. */
export function frameOf(planeM: Plane, upM: Vec3, originM: Vec3): Frame {
  const T_MW = fromBasis(cross(planeM.n, upM), planeM.n, upM, originM);
  return { T_WM: invertRigid(T_MW), T_MW, planeM, upM, originM };
}

/**
 * §6.7's MountContext for back plane `plane` and up `upM` (unit, in the plane) over the included triangles `tris`.
 * Contact triangles follow L3a's hull-plane rule: all three vertices within HULL_CONTACT_DIST of the plane, the normal
 * within HULL_CONTACT_DEG of n, area not 0. The origin is the point on the plane at the centre of the contact vertices'
 * axis-aligned rectangle in W (§5), or the COM's projection when nothing is in contact. Both masks share one grid of
 * maskCell over the included vertices' extents; the silhouette holds the triangles whose centroid lies at most
 * BEHIND_DIST beyond the plane. `bed` is the included vertices' furthest point along `down` (§6.8 step 2), null for a
 * bed-face back.
 */
export async function mountContext(
  mesh: Pick<TriMesh, 'positions' | 'indices'>,
  tris: Uint32Array,
  plane: Plane,
  upM: Vec3,
  comM: Vec3,
  volume: number | null,
  pace: Pace,
  down: Vec3 = [0, 0, -1],
): Promise<MountContext> {
  const { positions: P, indices: I } = mesh;
  const { n, d } = plane;
  const x = cross(n, upM);
  const V = P.length / 3;
  const S = new Float64Array(V);
  for (let q = 0; q < V; q++) {
    if ((q & (PACE_EVERY - 1)) === 0) await pace();
    S[q] = n[0] * (P[3 * q] ?? 0) + n[1] * (P[3 * q + 1] ?? 0) + n[2] * (P[3 * q + 2] ?? 0) - d;
  }
  const N = await triData(mesh, pace);
  const cos = Math.cos((HULL_CONTACT_DEG * Math.PI) / 180);
  const along = (q: number, a: Vec3): number => a[0] * (P[3 * q] ?? 0) + a[1] * (P[3 * q + 1] ?? 0) + a[2] * (P[3 * q + 2] ?? 0);
  // One pass: the contact triangles, the contact vertices' extents and every included vertex's, along x and up (in M).
  const contact: number[] = [];
  const silhouette: number[] = [];
  let [cx0, cx1, cz0, cz1] = [Infinity, -Infinity, Infinity, -Infinity];
  let [ax0, ax1, az0, az1, depth] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  let level = -Infinity;
  // Plain locals in this loop: it runs once per included triangle.
  for (let k = 0; k < tris.length; k++) {
    if ((k & (PACE_EVERY - 1)) === 0) await pace();
    const t = tris[k] ?? 0;
    const s0 = S[I[3 * t] ?? 0] ?? 0;
    const s1 = S[I[3 * t + 1] ?? 0] ?? 0;
    const s2 = S[I[3 * t + 2] ?? 0] ?? 0;
    const touches =
      (N[4 * t + 3] ?? 0) > 0 &&
      Math.max(Math.abs(s0), Math.abs(s1), Math.abs(s2)) <= HULL_CONTACT_DIST &&
      (N[4 * t] ?? 0) * n[0] + (N[4 * t + 1] ?? 0) * n[1] + (N[4 * t + 2] ?? 0) * n[2] >= cos;
    if (touches) contact.push(t);
    if (s0 + s1 + s2 <= 3 * BEHIND_DIST) silhouette.push(t);
    depth = Math.max(depth, -s0, -s1, -s2);
    for (let j = 0; j < 3; j++) {
      const v = I[3 * t + j] ?? 0;
      const px = along(v, x);
      const pz = along(v, upM);
      const pd = along(v, down);
      if (pd > level) level = pd;
      if (px < ax0) ax0 = px;
      if (px > ax1) ax1 = px;
      if (pz < az0) az0 = pz;
      if (pz > az1) az1 = pz;
      if (touches) {
        if (px < cx0) cx0 = px;
        if (px > cx1) cx1 = px;
        if (pz < cz0) cz0 = pz;
        if (pz > cz1) cz1 = pz;
      }
    }
  }
  // The origin's offsets along x and up: the contact rectangle's centre, or the COM's.
  const touching = contact.length > 0;
  const [cx, cz] = touching ? [(cx0 + cx1) / 2, (cz0 + cz1) / 2] : [dot(comM, x), dot(comM, upM)];
  const o: Vec3 = [n[0] * d + cx * x[0] + cz * upM[0], n[1] * d + cx * x[1] + cz * upM[1], n[2] * d + cx * x[2] + cz * upM[2]];
  const frame = frameOf(plane, upM, o);
  const [xlo, xhi, zlo, zhi] = tris.length > 0 ? [ax0 - cx, ax1 - cx, az0 - cz, az1 - cz] : [0, 0, 0, 0];
  const size = { w: xhi - xlo, h: zhi - zlo, depth };
  const cell = maskCell(Math.max(size.w, size.h));
  const masks = [maskOver([xlo, zlo], [xhi, zhi], cell), maskOver([xlo, zlo], [xhi, zhi], cell)] as const;
  const basis = { o, u: x, v: upM };
  await rasterise(masks[0], mesh, contact, basis, pace);
  await rasterise(masks[1], mesh, silhouette, basis, pace);
  const backIsBedFace = dot(n, down) >= Math.cos((BED_DEG * Math.PI) / 180);
  const contactRect: Rect = touching ? { x0: cx0 - cx, z0: cz0 - cz, x1: cx1 - cx, z1: cz1 - cz } : { x0: 0, z0: 0, x1: 0, z1: 0 };
  const { x0, z0, x1, z1 } = contactRect;
  return {
    frame,
    contact: masks[0],
    silhouette: masks[1],
    contactOutline: touching ? [Float32Array.of(x0, z0, x1, z0, x1, z1, x0, z1)] : [],
    comW: transformPoint(frame.T_WM, comM),
    volume,
    size,
    contactRect,
    backIsBedFace,
    bed: backIsBedFace || tris.length === 0 ? null : { down, level },
    padApplied: false,
  };
}
