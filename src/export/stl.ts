// Binary STL export (DESIGN §10.1, §10.3): every part merged into one mesh, transformed by T_EM in float64.
import { PACE_EVERY, type Pace } from '../geom/pace';
import type { Mat4, TriMesh } from '../geom/types';

const HEADER = 'skadify';

export async function writeStl(parts: readonly TriMesh[], T: Mat4, pace: Pace): Promise<Uint8Array<ArrayBuffer>> {
  const n = parts.reduce((k, p) => k + p.indices.length / 3, 0);
  const bytes = new Uint8Array(84 + 50 * n);
  // §10.3: "skadify" padded with zeros.
  for (let i = 0; i < HEADER.length; i++) bytes[i] = HEADER.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, n, true);
  const row = (r: number) => [T[r] ?? 0, T[4 + r] ?? 0, T[8 + r] ?? 0, T[12 + r] ?? 0] as const;
  const [rx, ry, rz] = [row(0), row(1), row(2)];
  let at = 84;
  let t = 0;
  for (const { positions: P, indices: I } of parts) {
    const vertex = (k: number): [number, number, number] => {
      const i = 3 * (I[k] ?? 0);
      const [x, y, z] = [P[i] ?? 0, P[i + 1] ?? 0, P[i + 2] ?? 0];
      return [
        rx[0] * x + rx[1] * y + rx[2] * z + rx[3],
        ry[0] * x + ry[1] * y + ry[2] * z + ry[3],
        rz[0] * x + rz[1] * y + rz[2] * z + rz[3],
      ];
    };
    for (let k = 0; k < I.length; k += 3) {
      if ((t++ & (PACE_EVERY - 1)) === 0) await pace();
      const a = vertex(k);
      const b = vertex(k + 1);
      const c = vertex(k + 2);
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [wx, wy, wz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
      const len = Math.hypot(n[0] ?? 0, n[1] ?? 0, n[2] ?? 0);
      for (const x of [...n.map((q) => (len > 0 ? q / len : 0)), ...a, ...b, ...c]) {
        view.setFloat32(at, x, true);
        at += 4;
      }
      // The attribute byte count stays 0.
      at += 2;
    }
  }
  return bytes;
}
