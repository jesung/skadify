// manifold-3d, initialised from the WASM bytes carried inside this JS chunk, so nothing is
// fetched (DESIGN §2.1), and the solid check. No handle outlives the op that made it (§6.2):
// one at 1 M triangles holds about 200 MB of WASM heap, which never shrinks. L4a1 adds a
// manifold's mesh for the connector preview; L5a1 the conversions, the arena and the status
// mapping for booleans.
import Module, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import manifoldWasm from 'manifold-3d/manifold.wasm?wasm-module';
import { AppError } from '../rpc/protocol';
import type { Body, TriMesh } from './types';

// manifold.d.ts types only locateFile; the Emscripten factory also takes wasmBinary.
const init = Module as unknown as (config: { wasmBinary: Uint8Array }) => Promise<ManifoldToplevel>;

let ready: Promise<ManifoldToplevel> | null = null;
let live = 0;

/** The manifold module, initialised on first use. A failed init rejects with `wasm-init-failed`, every time. */
export function manifold(): Promise<ManifoldToplevel> {
  ready ??= init({ wasmBinary: manifoldWasm() }).then(
    (wasm) => {
      wasm.setup();
      return wasm;
    },
    () => {
      throw new AppError('wasm-init-failed', 'The geometry engine could not start.');
    },
  );
  return ready;
}

/** Handles made by this module and not yet deleted. */
export function liveHandles(): number {
  return live;
}

/** The body's triangles with its own vertices, numbered by first use: O(body size), whatever the model's. The mesh
 *  itself when the body is all of it. */
export function bodyMesh({ positions, indices }: TriMesh, { triStart, triCount }: Pick<Body, 'triStart' | 'triCount'>): TriMesh {
  if (triStart === 0 && 3 * triCount === indices.length) return { positions, indices };
  const local = new Map<number, number>();
  const triVerts = indices.slice(3 * triStart, 3 * (triStart + triCount));
  triVerts.forEach((v, i) => {
    if (!local.has(v)) local.set(v, local.size);
    triVerts[i] = local.get(v) ?? 0;
  });
  const vertProperties = new Float32Array(3 * local.size);
  for (const [v, i] of local) vertProperties.set(positions.subarray(3 * v, 3 * v + 3), 3 * i);
  return { positions: vertProperties, indices: triVerts };
}

/** §6.2 step 6: whether manifold-3d accepts the body's triangles as a closed solid. A ManifoldError means false;
 *  any other throw propagates. One WASM call, not paced. */
export async function isSolid(mesh: TriMesh, body: Pick<Body, 'triStart' | 'triCount'>): Promise<boolean> {
  const wasm = await manifold();
  const { positions: vertProperties, indices: triVerts } = bodyMesh(mesh, body);
  let handle;
  try {
    handle = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties, triVerts }).merge());
  } catch (e) {
    if (e instanceof wasm.ManifoldError) return false;
    throw e;
  }
  live++;
  handle.delete();
  live--;
  return true;
}

/**
 * The handles one op makes (§6.2, §6.11): each is recorded as it is made, a temporary is freed as soon as it has been
 * read, and dispose(), called in the op's `finally`, deletes the rest, so a failed or cancelled op leaves none.
 */
export class Arena {
  private readonly held = new Set<{ delete(): void }>();

  add<T extends { delete(): void }>(handle: T): T {
    this.held.add(handle);
    live++;
    return handle;
  }

  /** Deletes one recorded handle now. */
  free(handle: { delete(): void }): void {
    if (!this.held.delete(handle)) return;
    live--;
    handle.delete();
  }

  /** Deletes every handle still recorded, the newest first. */
  dispose(): void {
    for (const handle of [...this.held].reverse()) this.free(handle);
  }
}

export const NOT_SOLID_MESSAGE =
  'This part has gaps in its surface, so the connectors cannot be joined to it. Close the gaps in the program that made it, then load it again.';

/** A closed solid's manifold, recorded in `arena`. A mesh manifold-3d refuses is `not-solid` (§6.11). */
export function toManifold(arena: Arena, wasm: ManifoldToplevel, { positions, indices }: TriMesh): Manifold {
  try {
    return arena.add(new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: positions, triVerts: indices }).merge()));
  } catch (e) {
    if (e instanceof wasm.ManifoldError) throw new AppError('not-solid', NOT_SOLID_MESSAGE);
    throw e;
  }
}

/** §6.11: booleans do not throw, so their status is read; anything but NoError is `boolean-failed`. */
export function checkStatus(result: Pick<Manifold, 'status'>, what: string): void {
  const status = result.status();
  if (status !== 'NoError') {
    throw new AppError('boolean-failed', 'The connectors could not be joined to the part.', { detail: { status, what } });
  }
}

/** A manifold's triangles as a TriMesh (float32 positions, as given); the handle is not deleted. */
export function meshOfManifold(solid: Manifold): TriMesh {
  const mesh = solid.getMesh();
  const P = mesh.vertProperties;
  const n = mesh.numProp;
  const positions = new Float32Array((P.length / n) * 3);
  for (let v = 0; v < P.length / n; v++) positions.set([P[v * n] ?? 0, P[v * n + 1] ?? 0, P[v * n + 2] ?? 0], 3 * v);
  return { positions, indices: Uint32Array.from(mesh.triVerts) };
}
