// Whether the drawn connectors pass through the board only in its drawn used slots (DESIGN §9.2 F): a test hook of
// the view, computed from what it draws — build.preview's mesh in M and the board spec in W.
import { Matrix4, Vector3 } from 'three';
import type { BoardSpec } from '../app/board';
import type { TriMesh } from '../geom/types';

/** Slack on the hole box, mm: float32 positions and the seat's own clearance stay inside it. */
const SLACK = 0.05;

/**
 * The connectors' material where it crosses the board's mid-plane y_W = T/2 (the points where the mesh's edges cross
 * it: a hook's neck crosses the board as long faces with no vertex inside) all lies in a used slot's hole box, and
 * every used slot has some: true; false otherwise; null without a board, used slots or a mesh.
 */
export function seatedInUsed(spec: BoardSpec | null, mesh: Pick<TriMesh, 'positions' | 'indices'> | null): boolean | null {
  if (!spec || !mesh || spec.used.length === 0 || mesh.indices.length === 0) return null;
  const T_WM = new Matrix4().fromArray(Array.from(spec.T_MW)).invert();
  const { positions: p, indices } = mesh;
  // Every vertex in W, once.
  const w = new Float64Array(p.length);
  const v = new Vector3();
  for (let k = 0; k < p.length; k += 3) {
    v.set(p[k] ?? 0, p[k + 1] ?? 0, p[k + 2] ?? 0).applyMatrix4(T_WM);
    w.set([v.x, v.y, v.z], k);
  }
  const mid = spec.front + spec.thickness / 2;
  const used = spec.used;
  const hit = new Uint8Array(used.length / 2);
  const [hw, hh] = [spec.holeW / 2 + SLACK, spec.holeH / 2 + SLACK];
  let crossings = 0;
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = 3 * (indices[t + e] ?? 0);
      const b = 3 * (indices[t + ((e + 1) % 3)] ?? 0);
      const [ya, yb] = [(w[a + 1] ?? 0) - mid, (w[b + 1] ?? 0) - mid];
      if (ya * yb >= 0) continue;
      const f = ya / (ya - yb);
      const x = (w[a] ?? 0) + f * ((w[b] ?? 0) - (w[a] ?? 0));
      const z = (w[a + 2] ?? 0) + f * ((w[b + 2] ?? 0) - (w[a + 2] ?? 0));
      crossings += 1;
      let inside = false;
      for (let u = 0; u < hit.length; u++) {
        if (Math.abs(x - (used[2 * u] ?? 0)) <= hw && Math.abs(z - (used[2 * u + 1] ?? 0)) <= hh) {
          hit[u] = 1;
          inside = true;
        }
      }
      if (!inside) return false;
    }
  }
  return crossings > 0 && hit.every((h) => h === 1);
}
