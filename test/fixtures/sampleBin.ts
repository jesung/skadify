// The sample bin that skadify offered before the three sample models (owner decision 7, superseded 2026-12-18): an
// open-top wall bin built from cells on a small grid. It stays a fixture because the Side and Hangs specs and
// test/unit/side.test.ts test those steps on this shape, and the back-face selector is being reworked elsewhere.
//
// Every face between a full cell and an empty one (or the outside) becomes two triangles on shared grid corners,
// wound outward, so the mesh is closed and has no T-junction. Model frame, mm: a box W × D × H with a cavity open at
// the top, and a back wall that rises above the sides and front to BACK_H. Its back, the −Y face at y = 0, is the
// largest flat face and has no twin of its size; the cavity opens towards +Z.
import { writeStl } from '../../src/export/stl';
import { identity } from '../../src/geom/mat4';
import { NO_PACE } from '../../src/geom/pace';
import type { TriMesh } from '../../src/geom/types';

/** The bin's file name. No extension: the worker sniffs a binary STL by its content. */
export const SAMPLE_BIN_NAME = 'sample-bin';

/** Outer width (X), depth (Y), height of the sides and front, height of the back wall (Z); walls, back and floor. */
export const SAMPLE_BIN = { width: 100, depth: 45, height: 60, backHeight: 110, wall: 2.4, back: 4, floor: 3 } as const;

const { width: W, depth: D, height: H, backHeight: HB, wall: T, back: B, floor: F } = SAMPLE_BIN;
const XS = [-W / 2, -W / 2 + T, W / 2 - T, W / 2] as const;
const YS = [0, B, D - T, D] as const;
const ZS = [0, F, H, HB] as const;

/** Whether cell (i, j, k) of the grid XS × YS × ZS is solid: everything below H but the cavity, and the back above. */
function full(i: number, j: number, k: number): boolean {
  if (i < 0 || j < 0 || k < 0 || i > 2 || j > 2 || k > 2) return false;
  if (k === 2) return j === 0;
  return !(k === 1 && i === 1 && j === 1);
}

/** The bin's mesh: indexed, wound counter-clockwise seen from outside. */
export function sampleBinMesh(): TriMesh {
  const corner = (i: number, j: number, k: number): number => (i * 4 + j) * 4 + k;
  const positions = new Float32Array(4 * 4 * 4 * 3);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) positions.set([XS[i] ?? 0, YS[j] ?? 0, ZS[k] ?? 0], 3 * corner(i, j, k));
  const indices: number[] = [];
  // Per axis a: the face of cell c on its +a side (s = 1) or −a side (s = 0), from the two other axes b, c in
  // cyclic order, so (b, c) seen from +a is counter-clockwise.
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) {
        if (!full(i, j, k)) continue;
        const cell = [i, j, k];
        for (let a = 0; a < 3; a++) {
          for (const s of [0, 1]) {
            const n = [...cell];
            n[a] = (n[a] ?? 0) + (s ? 1 : -1);
            if (full(n[0] ?? 0, n[1] ?? 0, n[2] ?? 0)) continue;
            const b = (a + 1) % 3;
            const c = (a + 2) % 3;
            const at = (db: number, dc: number): number => {
              const p = [...cell];
              p[a] = (p[a] ?? 0) + s;
              p[b] = (p[b] ?? 0) + db;
              p[c] = (p[c] ?? 0) + dc;
              return corner(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0);
            };
            const quad = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
            const [q0 = 0, q1 = 0, q2 = 0, q3 = 0] = s ? quad : quad.reverse();
            indices.push(q0, q1, q2, q0, q2, q3);
          }
        }
      }
    }
  }
  return { positions, indices: Uint32Array.from(indices) };
}

/** The bin as a dropped file would arrive: a binary STL named SAMPLE_BIN_NAME. */
export async function sampleBinFile(): Promise<File> {
  const bytes = await writeStl([sampleBinMesh()], identity(), NO_PACE);
  return new File([bytes], SAMPLE_BIN_NAME, { type: 'model/stl' });
}
