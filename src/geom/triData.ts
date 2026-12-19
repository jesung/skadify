// Per-triangle unit normals and areas of the session mesh, computed once per analysis and read by every candidate's
// measure and the hull's thinning (§6.6); L3b's segmentation and cavity sampling read the same table. Float32, 16 bytes per triangle (16 MB at
// 1 M). A zero-area needle kept by repair (§6.2 step 2) has normal (0, 0, 0) and area 0, so it is in no contact.
import { PACE_EVERY, type Pace } from './pace';
import type { TriMesh } from './types';

/** nx, ny, nz, area per triangle of the mesh. */
export type TriData = Float32Array;

export async function triData({ positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>, pace: Pace): Promise<TriData> {
  const T = I.length / 3;
  const data = new Float32Array(4 * T);
  for (let t = 0; t < T; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    const a = 3 * (I[3 * t] ?? 0);
    const b = 3 * (I[3 * t + 1] ?? 0);
    const c = 3 * (I[3 * t + 2] ?? 0);
    const ux = (P[b] ?? 0) - (P[a] ?? 0);
    const uy = (P[b + 1] ?? 0) - (P[a + 1] ?? 0);
    const uz = (P[b + 2] ?? 0) - (P[a + 2] ?? 0);
    const vx = (P[c] ?? 0) - (P[a] ?? 0);
    const vy = (P[c + 1] ?? 0) - (P[a + 1] ?? 0);
    const vz = (P[c + 2] ?? 0) - (P[a + 2] ?? 0);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len === 0) continue; // a zero-area needle: normal (0, 0, 0), area 0
    data[4 * t] = nx / len;
    data[4 * t + 1] = ny / len;
    data[4 * t + 2] = nz / len;
    data[4 * t + 3] = len / 2;
  }
  return data;
}
