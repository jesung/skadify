// build/removeMount.cutAt (DESIGN §8.3, §11.2): what stands past a marked plane comes off and the part stays; the
// refusals; bodies that are not cut; shells; and no handle or heap left behind. The numbers in the names are the
// R1a1 plan's acceptance items.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { surfaceAt, surfaces } from '../../src/analysis/surface';
import type { Cut, CutDone } from '../../src/build/removeMount';
import { triNormal } from '../../src/geom/contact';
import type { Pace } from '../../src/geom/pace';
import { BEHIND_DIST, FLAT_EPS, HULL_CONTACT_DIST, MAX_REMOVED_FRACTION, REMOVE_MIN_VOLUME, WALL_DIST } from '../../src/geom/tolerances';
import type { Body, ModelData, Plane, TriMesh, Vec3 } from '../../src/geom/types';
import { AppError, type RemovalBlock } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { ManifoldApi } from '../../src/systems/types';
import {
  binaryStl,
  binOnPlate,
  boundsOf,
  box,
  gridCube,
  hooksDoubled,
  hooksFine,
  join,
  meshOf,
  mulberry32,
  objFile,
  oldHooksBridging,
  oldHooksBridgingLoose,
  open,
  slab,
  solidOf,
  translated,
  withHooksOnPad,
  withOldHooks,
  withOldHooksLip,
  withOldHooksRough,
  withOldHooksShells,
  withOldHooksTwoBodies,
  withRoundPins,
} from '../fixtures/gen';
import { plateAsBody, plated, plateOnBinLaid, plateOnSmallSlab, withMulticonnectBacker, withSkadisHooks } from './mountFixtures';

// Every WebAssembly instance's memory, patched before the bridge initialises (as apply.test).
const memories: WebAssembly.Memory[] = [];
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = (async (...args: Parameters<typeof instantiate>) => {
  const result: unknown = await instantiate(...args);
  const instance = result instanceof WebAssembly.Instance ? result : (result as WebAssembly.WebAssemblyInstantiatedSource).instance;
  memories.push(...Object.values(instance.exports).filter((x) => x instanceof WebAssembly.Memory));
  return result;
}) as typeof instantiate;

let bridge: typeof import('../../src/geom/manifoldBridge');
let remove: typeof import('../../src/build/removeMount');
let sessions: typeof import('../../src/workers/session');
let heap: WebAssembly.Memory;
let m: ManifoldApi;

beforeAll(async () => {
  bridge = await import('../../src/geom/manifoldBridge');
  remove = await import('../../src/build/removeMount');
  sessions = await import('../../src/workers/session');
  const before = memories.length;
  m = await bridge.manifold();
  heap = memories[before] as WebAssembly.Memory;
});
afterAll(() => {
  WebAssembly.instantiate = instantiate;
});

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
const NO_PACE: Pace = async () => {};
const BACK: Plane = { n: [0, -1, 0], d: 10 };
const SLAB_VOLUME = 120_000;
/** The seeded poses each part is tried in by the float32-wall sweep. */
const POSES_EACH = 12;
const all = (mesh: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);

/** The model a session holds after loading `bytes`, with the bodies `included`. */
async function modelOf(bytes: Uint8Array, name = 'part.stl', included?: boolean[]): Promise<ModelData> {
  const session = sessions.createSession();
  await session.load({ file: bytes.slice().buffer, name }, ctx);
  if (included) await session.setBodies({ included }, ctx);
  const model = session.current();
  if (!model) throw new Error('no model');
  return model;
}
const stlModel = async (mesh: TriMesh | Promise<TriMesh>): Promise<ModelData> => modelOf(binaryStl(await mesh));
const cut = (model: ModelData, plane: Plane, pace: Pace = NO_PACE): Promise<Cut> => remove.cutAt(m, model, plane, pace);
function done(result: Cut): CutDone {
  if (result.blocked !== null) throw new Error(`refused: ${result.blocked}`);
  return result;
}
const volumeOf = async (mesh: TriMesh): Promise<number> => (await solidOf(mesh)).volume;
/** The largest n·v − d over the mesh's vertices. */
function past({ positions }: Pick<TriMesh, 'positions'>, { n, d }: Plane): number {
  let most = -Infinity;
  for (let q = 0; q < positions.length; q += 3) most = Math.max(most, n[0] * (positions[q] ?? 0) + n[1] * (positions[q + 1] ?? 0) + n[2] * (positions[q + 2] ?? 0) - d);
  return most;
}
/** Triangle `t`'s area, in float64. */
function areaOf({ positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>, t: number): number {
  const [a, b, c] = [0, 1, 2].map((j) => 3 * (I[3 * t + j] ?? 0)) as [number, number, number];
  const [ux, uy, uz] = [(P[b] ?? 0) - (P[a] ?? 0), (P[b + 1] ?? 0) - (P[a + 1] ?? 0), (P[b + 2] ?? 0) - (P[a + 2] ?? 0)];
  const [vx, vy, vz] = [(P[c] ?? 0) - (P[a] ?? 0), (P[c + 1] ?? 0) - (P[a + 1] ?? 0), (P[c + 2] ?? 0) - (P[a + 2] ?? 0)];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}
/** A body's triangles as coordinates, nine per triangle. */
function coordsOf(mesh: TriMesh, body: Pick<Body, 'triStart' | 'triCount'>): number[] {
  const out: number[] = [];
  for (let k = 3 * body.triStart; k < 3 * (body.triStart + body.triCount); k++) {
    const v = mesh.indices[k] ?? 0;
    out.push(mesh.positions[3 * v] ?? NaN, mesh.positions[3 * v + 1] ?? NaN, mesh.positions[3 * v + 2] ?? NaN);
  }
  return out;
}
/** The model's buffers, copied: a refusal or a cut must leave them as they are. */
const snapshot = (model: ModelData) => ({ positions: model.mesh.positions.slice(), indices: model.mesh.indices.slice(), bodies: structuredClone(model.bodies) });
function expectUntouched(model: ModelData, before: ReturnType<typeof snapshot>): void {
  expect(model.mesh.positions).toEqual(before.positions);
  expect(model.mesh.indices).toEqual(before.indices);
  expect(model.bodies).toEqual(before.bodies);
}
/** The plane the card's list finds first. */
async function found(model: ModelData): Promise<Plane> {
  const [first] = await surfaces(model.mesh, all(model.mesh), NO_PACE);
  if (!first) throw new Error('no surface');
  return first.plane;
}
/** The mesh turned as manifold's rotate([x, y, z]) turns it (about X, then Y, then Z, degrees) and then moved by
 *  `move`: worked in float64 and stored float32, as an exported STL is. */
function posed({ positions, indices }: TriMesh, [rx, ry, rz]: Vec3, move: Vec3 = [0, 0, 0]): TriMesh {
  const DEG = Math.PI / 180;
  const out = new Float32Array(positions.length);
  for (let q = 0; q < positions.length; q += 3) {
    let [x, y, z] = [positions[q] ?? 0, positions[q + 1] ?? 0, positions[q + 2] ?? 0];
    [y, z] = [y * Math.cos(rx * DEG) - z * Math.sin(rx * DEG), y * Math.sin(rx * DEG) + z * Math.cos(rx * DEG)];
    [x, z] = [x * Math.cos(ry * DEG) + z * Math.sin(ry * DEG), -x * Math.sin(ry * DEG) + z * Math.cos(ry * DEG)];
    [x, y] = [x * Math.cos(rz * DEG) - y * Math.sin(rz * DEG), x * Math.sin(rz * DEG) + y * Math.cos(rz * DEG)];
    out.set([x + move[0], y + move[1], z + move[2]], q);
  }
  return { positions: out, indices };
}
/** `mesh` loaded from a float32 STL, the plane the card would cut it at (the connectors' wall when analyze.mounts
 *  finds one, else the list's first surface) and build.removal's answer there. */
async function previewOf(mesh: TriMesh): Promise<{ model: ModelData; plane: Plane; preview: Awaited<ReturnType<ReturnType<typeof sessions.createSession>['removal']>> }> {
  const session = sessions.createSession();
  const model = await session.load({ file: binaryStl(mesh).slice().buffer, name: 'posed.stl' }, ctx);
  const plane = (await session.mounts({}, ctx))?.surface.plane ?? (await session.surfaces({}, ctx))[0]?.plane;
  if (!plane) throw new Error('no surface');
  return { model, plane, preview: await session.removal({ plane }, ctx) };
}
/** The area of the mesh's triangles whose three vertices lie within FLAT_EPS of the plane; with `facing`, of those
 *  among them whose normal has a part along it. */
function inPlaneArea(mesh: TriMesh, { n, d }: Plane, facing?: Vec3): number {
  const { positions: P, indices: I } = mesh;
  const on = (q: number): boolean => Math.abs(n[0] * (P[3 * q] ?? 0) + n[1] * (P[3 * q + 1] ?? 0) + n[2] * (P[3 * q + 2] ?? 0) - d) <= FLAT_EPS;
  let area = 0;
  for (let t = 0; t < I.length / 3; t++) {
    if (!on(I[3 * t] ?? 0) || !on(I[3 * t + 1] ?? 0) || !on(I[3 * t + 2] ?? 0)) continue;
    const normal = triNormal(mesh, t);
    if (!facing || (normal && normal[0] * facing[0] + normal[1] * facing[1] + normal[2] * facing[2] > 0)) area += areaOf(mesh, t);
  }
  return area;
}
/** A direction turned as `posed` turns a mesh. */
const turned = (v: Vec3, turn: Vec3): Vec3 => [...posed({ positions: Float32Array.from(v), indices: new Uint32Array(0) }, turn).positions] as Vec3;
/** The plane a wall facing `n` is cut at: through the highest of the mesh's vertices within 0.01 mm of offset `d`
 *  (surface.ts's fit, by hand). */
function wallPlane({ positions: P }: TriMesh, n: Vec3, d: number): Plane {
  let top = -Infinity;
  for (let q = 0; q < P.length; q += 3) {
    const at = n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0);
    if (Math.abs(at - d) < 0.01) top = Math.max(top, at);
  }
  return { n, d: top };
}
/** `withOldHooks` as body 0 and `second` as body 1, from an OBJ. */
async function twoBodyModel(second: TriMesh, included?: boolean[]): Promise<ModelData> {
  const first = await withOldHooks();
  const n = first.indices.length / 3;
  return modelOf(objFile(join(first, second), [{ name: 'Slab', triStart: 0 }, { name: 'Box', triStart: n }]), 'two.obj', included);
}
/** What a stub reads and replaces of one half of a split. */
interface Half {
  status: () => string;
  volume: () => number;
  getMesh: () => { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array };
  translate: (by: Vec3) => Half;
  delete: () => void;
}
/** `call` with every splitByPlane result, [removed, kept], passed through `patch` first; what `patch` returns takes
 *  the halves' place. */
async function withSplit<T>(patch: (halves: [Half, Half]) => [Half, Half] | void, call: () => Promise<T>): Promise<T> {
  // The class the handles are instances of (m.Manifold is a wrapper around it).
  const probe = m.Manifold.cube([1, 1, 1]);
  const proto = Object.getPrototypeOf(probe) as { splitByPlane: (...args: unknown[]) => [Half, Half] };
  probe.delete();
  const real = proto.splitByPlane;
  proto.splitByPlane = function (this: unknown, ...args: unknown[]) {
    const halves = real.apply(this, args);
    return patch(halves) ?? halves;
  };
  try {
    return await call();
  } finally {
    proto.splitByPlane = real;
  }
}
/** `call` with every splitByPlane result's first half reporting `status`. */
const withSplitStatus = <T>(status: string, call: () => Promise<T>): Promise<T> => withSplit(([out]) => void (out.status = () => status), call);
/** The stubs of a cut whose result does not verify (§8.3), by the `status` of the failure each must end in. */
const BAD_SPLITS: Record<'volume' | 'past-plane', (halves: [Half, Half]) => [Half, Half] | void> = {
  // The removed half reads twice its volume: the halves no longer add up to the body.
  volume: ([out]) => {
    const real = out.volume.bind(out);
    out.volume = () => 2 * real();
  },
  // The kept half comes back 0.01 mm further out (n = −Y): the same volumes, and its wall past the plane.
  'past-plane': ([out, kept]) => {
    const moved = kept.translate([0, -0.01, 0]);
    kept.delete();
    return [out, moved];
  },
};
/** The kept half's mesh as `change` leaves its triangles: closed and sound in manifold, not in what cutAt reads. */
const keptMesh = (change: (triVerts: Uint32Array, vertProperties: Float32Array) => Uint32Array) => ([, kept]: [Half, Half]): void => {
  const real = kept.getMesh.bind(kept);
  kept.getMesh = () => {
    const mesh = real();
    return { numProp: mesh.numProp, vertProperties: mesh.vertProperties, triVerts: change(Uint32Array.from(mesh.triVerts), mesh.vertProperties) };
  };
};
/** The triangles with one turned over: every edge still has its two triangles, and the winding is broken. The first
 *  that does not lie in BACK, since a triangle in the cut plane facing the wrong way is a sheet's and is made again
 *  (removeMount's `offPlane`). */
function turnedOver(tris: Uint32Array, positions: Float32Array): Uint32Array {
  for (let t = 0; t < tris.length; t += 3) {
    if ([0, 1, 2].every((j) => Math.abs((positions[3 * (tris[t + j] ?? 0) + 1] ?? 0) + BACK.d) <= FLAT_EPS)) continue;
    [tris[t], tris[t + 1]] = [tris[t + 1] ?? 0, tris[t] ?? 0];
    return tris;
  }
  throw new Error('every triangle lies in the plane');
}
/** What stands past `plane` of the solid `mesh`, measured apart from cutAt: its volume, and its cap, the area of its
 *  triangles lying in the plane. */
function pastOf(mesh: TriMesh, { n, d }: Plane): { volume: number; cap: number } {
  const arena = new bridge.Arena();
  try {
    const [out] = bridge.toManifold(arena, m, mesh).splitByPlane(n, d).map((h) => arena.add(h));
    if (!out) throw new Error('no half');
    const off = bridge.meshOfManifold(out);
    const { positions: P, indices: I } = off;
    const on = (q: number): boolean => Math.abs(n[0] * (P[3 * q] ?? 0) + n[1] * (P[3 * q + 1] ?? 0) + n[2] * (P[3 * q + 2] ?? 0) - d) <= FLAT_EPS;
    let cap = 0;
    for (let t = 0; t < I.length / 3; t++) if (on(I[3 * t] ?? 0) && on(I[3 * t + 1] ?? 0) && on(I[3 * t + 2] ?? 0)) cap += areaOf(off, t);
    return { volume: out.volume(), cap };
  } finally {
    arena.dispose();
  }
}

describe('build/removeMount: cutAt (§8.3)', () => {
  it('5. removal leaves the slab', async () => {
    for (const [name, mesh] of [['withOldHooks', await withOldHooks()], ['withSkadisHooks', await withSkadisHooks()]] as const) {
      const model = await stlModel(mesh);
      const before = snapshot(model);
      const plane = await found(model);
      const result = done(await cut(model, plane));
      const [kept, removed, whole] = [await solidOf(result.mesh), await solidOf(result.removed), await solidOf(model.mesh)];
      expect(kept.status, name).toBe('NoError');
      expect(kept.components, name).toBe(1);
      expect(Math.abs(kept.volume - SLAB_VOLUME), name).toBeLessThan(0.001 * SLAB_VOLUME);
      expect(Math.abs(kept.volume + removed.volume - whole.volume), name).toBeLessThan(0.001 * whole.volume);
      expect(past(result.mesh, plane), name).toBeLessThanOrEqual(1e-3);
      expect(result.pieces, name).toBe(4);
      expect(removed.components, name).toBe(4);
      expect(result.cut, name).toEqual([0]);
      expect(result.bodies, name).toEqual([{ ...model.bodies[0], triStart: 0, triCount: result.mesh.indices.length / 3 }]);
      expect(result.mesh.bodyOfTri, name).toBeUndefined();
      expectUntouched(model, before);
      expect(bridge.liveHandles(), name).toBe(0);
    }
    const model = await stlModel(withOldHooks());
    const result = done(await cut(model, await found(model)));
    expect(Math.abs(result.depth - 10.6)).toBeLessThan(0.01);
    expect(Math.abs((await volumeOf(result.removed)) - 1538.24)).toBeLessThan(0.5);
    // The slab again: 12 triangles on its own 8 corners.
    expect(result.mesh.indices.length / 3).toBe(12);
    expect(boundsOf(result.mesh)).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    // Our own hooks: 969.419 mm³ past the wall (apply.test's HOOK_OUT and TAB_OUT, two of each).
    const ours = await stlModel(withSkadisHooks());
    const off = done(await cut(ours, BACK));
    expect(await volumeOf(off.removed)).toBeCloseTo(969.419, 1);
    expect(off.depth).toBeCloseTo(9.8, 5);
  });

  it('6. tilted: the same volumes', async () => {
    const model = await stlModel(withOldHooks([17, 23, 5]));
    const plane = await found(model);
    const result = done(await cut(model, plane));
    const [kept, removed] = [await solidOf(result.mesh), await solidOf(result.removed)];
    expect(Math.abs(kept.volume - SLAB_VOLUME)).toBeLessThan(0.001 * SLAB_VOLUME);
    expect(Math.abs(removed.volume - 1538.24)).toBeLessThan(0.001 * 1538.24);
    expect(Math.abs(kept.volume + removed.volume - (model.volume ?? NaN))).toBeLessThan(0.001 * SLAB_VOLUME);
    expect(result.pieces).toBe(4);
    expect(kept.components).toBe(1);
    expect(Math.abs(result.depth - 10.6)).toBeLessThan(0.01);
    expect(past(result.mesh, plane)).toBeLessThanOrEqual(1e-3);
  });

  it('7. the kept half is §8.3’s trim', async () => {
    const arena = new bridge.Arena();
    try {
      const B = bridge.toManifold(arena, m, await withOldHooks());
      const [out, kept] = B.splitByPlane(BACK.n, BACK.d).map((h) => arena.add(h));
      const trimmed = arena.add(B.trimByPlane([0, 1, 0], -BACK.d));
      expect(kept?.volume()).toBeCloseTo(trimmed.volume(), 6);
      expect(kept?.volume()).toBeCloseTo(SLAB_VOLUME, 3);
      expect(out?.volume()).toBeCloseTo(1538.24, 2);
    } finally {
      arena.dispose();
    }
    expect(bridge.liveHandles()).toBe(0);
  });

  it('8a. a bad status is a failed removal; shells are joined first', async () => {
    const model = await stlModel(withOldHooks());
    const before = snapshot(model);
    const failure = await withSplitStatus('NotManifold', () => cut(model, BACK)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'removal-failed', detail: { status: 'NotManifold', what: 'removed', body: 0 } });
    expectUntouched(model, before);
    expect(bridge.liveHandles()).toBe(0);
    // Halves that do not add up to the body, and a kept half that reaches past the plane: failed the same way.
    const unsound = await withSplit(BAD_SPLITS.volume, () => cut(model, BACK)).catch((e: unknown) => e);
    expect(unsound).toBeInstanceOf(AppError);
    expect(unsound).toMatchObject({ code: 'removal-failed', detail: { status: 'volume', body: 0, before: expect.closeTo(121538.24, 1), kept: expect.closeTo(SLAB_VOLUME, 1), removed: expect.closeTo(2 * 1538.24, 1) } });
    const reaching = await withSplit(BAD_SPLITS['past-plane'], () => cut(model, BACK)).catch((e: unknown) => e);
    expect(reaching).toBeInstanceOf(AppError);
    expect(reaching).toMatchObject({ code: 'removal-failed', detail: { status: 'past-plane', by: expect.closeTo(0.01, 5) } });
    expect(0.01).toBeGreaterThan(FLAT_EPS);
    expectUntouched(model, before);
    expect(bridge.liveHandles()).toBe(0);
    // The stub is gone: the same cut goes through.
    expect(done(await cut(model, BACK)).pieces).toBe(4);

    // The four connectors as their own closed shells, 0.6 into the slab, in one body: the pieces and the kept body are
    // the union's. Unioned, the body is withOldHooks; its shells' volumes add to 110.4 mm³ more (the overlaps).
    const shells = await stlModel(withOldHooksShells());
    expect(shells.bodies.map((b) => b.solid)).toEqual([true]);
    expect((await solidOf(shells.mesh)).components).toBe(5);
    const result = done(await cut(shells, BACK));
    const kept = await solidOf(result.mesh);
    expect(result.pieces).toBe(4);
    expect(kept.components).toBe(1);
    expect(Math.abs(kept.volume - SLAB_VOLUME)).toBeLessThan(0.001 * SLAB_VOLUME);
    expect(await volumeOf(result.removed)).toBeCloseTo(1538.24, 1);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('8. refusals, each leaving the model unchanged', async () => {
    const refused = async (model: ModelData, plane: Plane, why: RemovalBlock, api: ManifoldApi = m): Promise<number> => {
      const before = snapshot(model);
      const result = await remove.cutAt(api, model, plane, NO_PACE);
      expect(result.blocked).toBe(why);
      expect(Object.keys(result).sort()).toEqual(['blocked', 'depth']);
      expectUntouched(model, before);
      expect(bridge.liveHandles()).toBe(0);
      return result.depth;
    };
    // An api that throws when touched: a refusal made with it was made before any manifold call.
    const untouchable = new Proxy({}, { get: () => { throw new Error('manifold was called'); } }) as ManifoldApi; // prettier-ignore
    const bare = await stlModel(slab());
    // Nothing stands out of the slab's own back; a plane through its middle would take half of it off a wall of none.
    expect(await refused(bare, BACK, 'nothing')).toBe(0);
    expect(await refused(bare, { n: [0, -1, 0], d: 0 }, 'too-much')).toBe(10);
    // Under HULL_CONTACT_DIST the contact rule still reads the wall: a 0.4 mm label is not removed, a 0.6 mm one is.
    const raised = (by: number): Promise<TriMesh> =>
      meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 20, 60], true)).add(keep(keep(Manifold.cube([30, by + 0.6, 30], true)).translate([0, -10 - (by - 0.6) / 2, 0])))));
    expect(0.4).toBeLessThan(HULL_CONTACT_DIST);
    expect(await refused(await stlModel(raised(0.4)), BACK, 'nothing', untouchable)).toBeCloseTo(0.4, 5);
    expect(done(await cut(await stlModel(raised(0.6)), BACK)).pieces).toBe(1);
    // Under REMOVE_MIN_VOLUME the cut takes nothing worth a new model: a 1 × 1 pin standing 0.9 out, 0.9 mm³, is
    // refused after the split, with its handles freed (the api is touched); at 1.1 out, 1.1 mm³, it goes.
    const pin = (by: number): Promise<TriMesh> =>
      meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 20, 60], true)).add(keep(keep(Manifold.cube([1, by + 0.6, 1], true)).translate([0, -10 - (by - 0.6) / 2, 0])))));
    const short = await stlModel(pin(0.9));
    expect(pastOf(short.mesh, BACK).volume).toBeCloseTo(0.9, 4);
    expect(0.9).toBeLessThan(REMOVE_MIN_VOLUME);
    expect(await refused(short, BACK, 'nothing')).toBeCloseTo(0.9, 5);
    await expect(remove.cutAt(untouchable, short, BACK, NO_PACE)).rejects.toThrow('manifold was called');
    const long = done(await cut(await stlModel(pin(1.1)), BACK));
    expect(long.pieces).toBe(1);
    expect(await volumeOf(long.removed)).toBeCloseTo(1.1, 4);
    expect(1.1).toBeGreaterThan(REMOVE_MIN_VOLUME);

    // A click on a peg's own +X side face: the wall is the peg's and the tab's side faces, 167.2 mm², and the cut's cap
    // the slab's whole section, 1200 mm². 9240 mm³ would go, under half the part: the cap rule alone refuses.
    const hooked = await stlModel(withOldHooks());
    const side = (() => {
      for (let t = 0; t < hooked.mesh.indices.length / 3; t++) {
        const n = triNormal(hooked.mesh, t);
        const xs = [0, 1, 2].map((j) => hooked.mesh.positions[3 * (hooked.mesh.indices[3 * t + j] ?? 0)] ?? 0);
        if (n?.[0] === 1 && xs.every((x) => Math.abs(x - 42.3) < 1e-4)) return t;
      }
      throw new Error('no side face');
    })();
    const marked = await surfaceAt(hooked.mesh, all(hooked.mesh), side, NO_PACE);
    expect(marked?.area).toBeCloseTo(167.2, 3);
    const beside = pastOf(hooked.mesh, marked?.plane as Plane);
    expect(beside.cap).toBeCloseTo(1200, 2);
    expect(beside.volume).toBeCloseTo(9240, 1);
    expect(beside.volume).toBeLessThan(MAX_REMOVED_FRACTION * (hooked.volume ?? NaN));
    expect(await refused(hooked, marked?.plane as Plane, 'too-much')).toBeCloseTo(7.7, 5);
    // More than half the part past a wall larger than the cut's cap: the volume rule alone refuses. A 100 × 2 × 100
    // plate (20 000 mm³) under a 20 × 20 post 200 long (80 000 mm³).
    const post = await stlModel(
      meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 2, 100], true)).add(keep(keep(Manifold.cube([20, 200.6, 20], true)).translate([0, -1 - 99.7, 0]))))),
    );
    const under = pastOf(post.mesh, { n: [0, -1, 0], d: 1 });
    expect(under.cap).toBeCloseTo(400, 2);
    expect(under.cap).toBeLessThan(100 * 100 - 400);
    expect(under.volume).toBeGreaterThan(MAX_REMOVED_FRACTION * (post.volume ?? NaN));
    await refused(post, { n: [0, -1, 0], d: 1 }, 'too-much');

    // The bar is all that joins the two blocks. With a loose block wholly past the wall in the same body the count is
    // of the components that have something on the kept side, so it is still refused (§8.3).
    await refused(await stlModel(oldHooksBridging()), BACK, 'splits');
    const loose = await stlModel(oldHooksBridgingLoose());
    expect((await solidOf(loose.mesh)).components).toBe(2);
    await refused(loose, BACK, 'splits');

    // A whole separate body past the wall would vanish from the file.
    const beyond = await twoBodyModel(translated(gridCube(1, 20), [0, -40, 0]));
    expect(beyond.bodies.map((b) => b.solid)).toEqual([true, true]);
    expect(await refused(beyond, BACK, 'removes-body')).toBe(40);
    // Left out, it is not read: the cut is withOldHooks's.
    const leftOut = await twoBodyModel(translated(gridCube(1, 20), [0, -40, 0]), [true, false]);
    expect(done(await cut(leftOut, BACK)).pieces).toBe(4);

    // A body with gaps that the plane crosses: refused before any manifold call.
    const gappy = await stlModel(open());
    expect(gappy.bodies.map((b) => b.solid)).toEqual([false]);
    await refused(gappy, { n: [0, -1, 0], d: 0 }, 'not-solid', untouchable);
    // The same api on a solid part is touched.
    await expect(remove.cutAt(untouchable, hooked, BACK, NO_PACE)).rejects.toThrow('manifold was called');
    expect(bridge.liveHandles()).toBe(0);
  });

  it('9. a lip is shown, not hidden', async () => {
    // Accepted: the lip is past the wall and under half the part. The tabs stand on the lip's top face, so it and they
    // are one piece: three pieces, not five (the two pegs; the lip with both tabs).
    const model = await stlModel(withOldHooksLip());
    const result = done(await cut(model, BACK));
    expect(result.pieces).toBe(3);
    const removed = await solidOf(result.removed);
    expect(removed.components).toBe(3);
    // The pegs' and tabs' 1538.24 and the lip's 100 × 8 × 6.
    expect(removed.volume).toBeCloseTo(1538.24 + 4800, 1);
    expect(boundsOf(result.removed)).toEqual({ min: [-50, expect.closeTo(-20.6, 5), -30], max: [50, -10, 26] });
    // The lip is in the removed solid: its far face at y = −18 spans the part's width.
    const lipFace = [...all(result.removed)].filter((t) => [0, 1, 2].every((j) => Math.abs((result.removed.positions[3 * (result.removed.indices[3 * t + j] ?? 0) + 1] ?? 0) + 18) < 1e-4));
    const xs = lipFace.flatMap((t) => [0, 1, 2].map((j) => result.removed.positions[3 * (result.removed.indices[3 * t + j] ?? 0)] ?? 0));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([-50, 50]);
    expect(Math.abs((await volumeOf(result.mesh)) - SLAB_VOLUME)).toBeLessThan(0.001 * SLAB_VOLUME);
    expect(result.depth).toBeCloseTo(10.6, 5);
  });

  it('connectors on a raised pad: the wall and the pad’s top are both listed, the cut at the wall takes the pad with them, the cut at the pad’s top the connectors alone', async () => {
    const model = await stlModel(withHooksOnPad());
    expect(await solidOf(model.mesh)).toMatchObject({ status: 'NoError', components: 1 });
    expect(boundsOf(model.mesh)).toEqual({ min: [-50, -23, -30], max: [50, 10, 30] });
    const listed = await surfaces(model.mesh, all(model.mesh), NO_PACE);
    // The pad's top first (less of the part lies beyond it), then the wall under it.
    expect(listed.map((row) => [row.plane.n, Math.round(row.plane.d * 1000) / 1000, Math.round(row.area * 10) / 10, Math.round(row.depth * 1000) / 1000])).toEqual([
      [[0, -1, 0], 13, 1089.6, 10],
      [[0, -1, 0], 10, 4800, 13],
    ]);
    // The wall under the pad: accepted, one piece (the pad with both pegs), and the plain slab is left.
    const atWall = done(await cut(model, BACK));
    expect(atWall.pieces).toBe(1);
    expect((await solidOf(atWall.removed)).volume).toBeCloseTo(40 * 30 * 3 + 2 * 4.6 * 12 * 10, 1);
    expect(Math.abs((await volumeOf(atWall.mesh)) - SLAB_VOLUME)).toBeLessThan(0.001 * SLAB_VOLUME);
    // The pad's top: the two pegs come off and the pad stays.
    const atPad = done(await cut(model, { n: [0, -1, 0], d: 13 }));
    expect(atPad.pieces).toBe(2);
    expect((await solidOf(atPad.removed)).volume).toBeCloseTo(2 * 4.6 * 12 * 10, 1);
    // A point on the pad's top stands more than the cut's margin past the wall: it is inside what the wall's cut shows.
    expect(13 - BACK.d).toBeGreaterThan(BEHIND_DIST);
  });

  it('10. bodies that are not cut are not touched', async () => {
    const { mesh, bodies } = await withOldHooksTwoBodies();
    for (const included of [[true, false], [true, true]]) {
      const model = await modelOf(objFile(mesh, bodies), 'two.obj', included);
      const before = snapshot(model);
      const result = done(await cut(model, BACK));
      expect(result.cut, `${included}`).toEqual([0]);
      expect(result.pieces).toBe(4);
      // The cube: the same triangles in the same order, coordinate for coordinate, never through manifold.
      const [cubeBefore, cubeAfter] = [model.bodies[1] as Body, result.bodies[1] as Body];
      expect(coordsOf(result.mesh, cubeAfter), `${included}`).toEqual(coordsOf(model.mesh, cubeBefore));
      expect(cubeAfter).toEqual({ ...cubeBefore, triStart: 12 });
      // Contiguous runs in body order, and bodyOfTri says the same.
      expect(result.bodies.map((b) => [b.triStart, b.triCount])).toEqual([[0, 12], [12, 12]]);
      expect([...(result.mesh.bodyOfTri ?? [])]).toEqual([...Array<number>(12).fill(0), ...Array<number>(12).fill(1)]);
      expect(result.bodies.map((b) => [b.name, b.included])).toEqual(model.bodies.map((b) => [b.name, b.included]));
      // No vertex is shared between the runs.
      const cubeVerts = new Set(result.mesh.indices.subarray(36));
      expect([...result.mesh.indices.subarray(0, 36)].some((v) => cubeVerts.has(v))).toBe(false);
      expect(Math.abs((await volumeOf(result.mesh)) - (SLAB_VOLUME + 8000))).toBeLessThan(1);
      expectUntouched(model, before);
    }
    // A body with gaps that the plane does not cross is carried the same way, gaps and all.
    const { positions, indices } = translated(gridCube(1, 20), [90, 0, 0]);
    const openBox: TriMesh = { positions, indices: indices.slice(0, 30) };
    const model = await twoBodyModel(openBox);
    expect(model.bodies.map((b) => b.solid)).toEqual([true, false]);
    const result = done(await cut(model, BACK));
    expect(coordsOf(result.mesh, result.bodies[1] as Body)).toEqual(coordsOf(model.mesh, model.bodies[1] as Body));
    expect(result.bodies[1]).toMatchObject({ solid: false, triCount: 10 });
    expect(bridge.liveHandles()).toBe(0);
  });

  it('2a. a rough wall is not shaved, and a connector on a low spot of it leaves a stub under BEHIND_DIST', async () => {
    const model = await stlModel(withOldHooksRough());
    expect(model.bodies.map((b) => b.solid)).toEqual([true]);
    const plane = await found(model);
    expect(Math.abs(plane.d - 10.03)).toBeLessThan(1e-4);
    const result = done(await cut(model, plane));
    expect(result.pieces).toBe(4);
    // The four prisms from the plane on, the same whatever level their roots are at: 2 × 4.6 × (12 × 10.57 + 8 × 4.97).
    const removed = await volumeOf(result.removed);
    expect(removed).toBeCloseTo(1532.72, 2);
    expect(Math.abs(removed - 1538.24)).toBeLessThan(0.02 * 1538.24);
    // The wall keeps its roughness: every wall vertex of the part is still there, none shaved to the plane.
    const wallYs = (mesh: TriMesh): number[] => [...mesh.positions].filter((_, k) => k % 3 === 1).filter((y) => Math.abs(y + 10) < 0.04).sort();
    expect(new Set(wallYs(result.mesh))).toEqual(new Set(wallYs(model.mesh)));
    expect(Math.abs((await volumeOf(result.mesh)) + removed - (model.volume ?? NaN))).toBeLessThan(0.5);
    expect(past(result.mesh, plane)).toBeLessThanOrEqual(FLAT_EPS);

    // The left peg and tab stand on the wall's highest vertices and leave nothing. The right ones stand on a low spot
    // (y = −9.97) and each leaves a stub from there to the plane, 0.06 high: the kept part's only triangles square to
    // the wall that lie wholly within 2 × WALL_DIST of the plane are the stubs' sides, a ring round a 4.6 × 12 and a
    // 4.6 × 8 section.
    const { positions: P, indices: I } = result.mesh;
    let [ring, lowest] = [0, 0];
    for (let t = 0; t < I.length / 3; t++) {
      const n = triNormal(result.mesh, t);
      const ys = [0, 1, 2].map((j) => -(P[3 * (I[3 * t + j] ?? 0) + 1] ?? NaN) - plane.d);
      if (!n || Math.abs(n[1]) > 1e-6 || Math.min(...ys) < -2 * WALL_DIST) continue;
      ring += areaOf(result.mesh, t);
      lowest = Math.min(lowest, ...ys);
      // On the right peg or tab, x ∈ [37.7, 42.3].
      expect(Math.abs((P[3 * (I[3 * t] ?? 0)] ?? NaN) - 40), `triangle ${t}`).toBeLessThan(2.31);
    }
    expect(lowest).toBeCloseTo(-0.06, 5);
    expect(ring).toBeCloseTo(0.06 * 2 * (4.6 + 12 + 4.6 + 8), 3);
    expect(-lowest).toBeLessThanOrEqual(2 * WALL_DIST);
    expect(2 * WALL_DIST).toBeLessThan(BEHIND_DIST);

    // Through the session the cleaned part is solid, and analyze.back then reads the wall: −Y through its highest
    // vertices, first, with the bare slab's score.
    const session = sessions.createSession();
    await session.load({ file: binaryStl(withOldHooksRough()).slice().buffer, name: 'rough.stl' }, ctx);
    const cleaned = await session.removeMount({ plane }, ctx);
    expect(cleaned.bodies.map((b) => b.solid)).toEqual([true]);
    expect(cleaned.mesh.positions).toEqual(result.mesh.positions);
    const first = (await session.back({}, ctx)).candidates[0];
    first?.plane.n.forEach((x, k) => expect(x, `n ${k}`).toBeCloseTo([0, -1, 0][k] ?? NaN, 9));
    expect(Math.abs((first?.plane.d ?? NaN) - 10.03)).toBeLessThan(1e-4);
    expect(Math.abs((first?.score ?? NaN) - 0.885)).toBeLessThan(0.01);

    // At the wall's mean plane the same cut would be refused or shave it: 0.03 mm lower the cap is the whole wall.
    expect((await cut(model, { n: plane.n, d: 10 })).blocked).toBe('too-much');
  });

  it('a loose shell wholly past the plane goes as one more piece (§8.3)', async () => {
    // Connectors modelled as loose shells of the same body: a cube 5 mm off the wall, and one touching it face to face.
    const gap = await stlModel(join(await withOldHooks(), translated(gridCube(1, 10), [0, -20, 0])));
    expect((await solidOf(gap.mesh)).components).toBe(2);
    const result = done(await cut(gap, BACK));
    expect(result.pieces).toBe(5);
    expect(await volumeOf(result.removed)).toBeCloseTo(1538.24 + 1000, 1);
    const kept = await solidOf(result.mesh);
    expect(kept.components).toBe(1);
    expect(kept.volume).toBeCloseTo(SLAB_VOLUME, 1);

    const touching = await stlModel(join(await slab(), translated(gridCube(1, 10), [0, -15, 0])));
    const off = done(await cut(touching, BACK));
    expect(off.pieces).toBe(1);
    expect(await volumeOf(off.removed)).toBeCloseTo(1000, 1);
    expect(await volumeOf(off.mesh)).toBeCloseTo(SLAB_VOLUME, 1);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('a wall flat only to float32 precision: the named poses (§8.3)', async () => {
    // Two round pins on a wall turned 10° about Z and moved: the wall's vertices are within 1e-5 mm of the plane, not
    // on it. Two pieces on a root of two Ø 5.8 48-gons, 52.7 mm².
    const pins = await previewOf(posed(await withRoundPins(5.8, 25.4), [0, 0, 10], [100, 50, 20]));
    expect(pins.preview.blocked).toBeNull();
    expect(pins.preview.pieces).toBe(2);
    expect(inPlaneArea(pins.preview.removed as TriMesh, pins.plane)).toBeCloseTo(52.69, 1);
    expect(await volumeOf(pins.preview.removed as TriMesh)).toBeCloseTo(526.91, 1);
    // Hooks as loose shells touching the wall face to face: the kept half is the plate alone.
    const doubled = await previewOf(posed(hooksDoubled(), [5, 60, 0]));
    expect(doubled.preview.blocked).toBeNull();
    expect(doubled.preview.pieces).toBe(2);
    // A pose in which the split leaves a sheet on the kept half too, joined to the plate: the part that is saved is
    // the plate's 12 triangles, with nothing lying on its wall face down.
    const sheeted = posed(hooksDoubled(), [184.262425750494, 250.29203290119767, 113.88523371890187], [190.25935409590602, -174.79887325316668, 105.05813984200358]);
    const under = await previewOf(sheeted);
    expect(under.preview.pieces).toBe(2);
    const plate = done(await cut(under.model, under.plane)).mesh;
    expect(plate.indices.length / 3).toBe(12);
    expect(inPlaneArea(plate, under.plane, [-under.plane.n[0], -under.plane.n[1], -under.plane.n[2]])).toBe(0);
    expect(Math.abs((await volumeOf(plate)) - SLAB_VOLUME)).toBeLessThan(1e-4 * SLAB_VOLUME);
    const five = await previewOf(posed(hooksFine(5, 3), [31, 47, 73], [123.4, 56.7, 89.1]));
    expect(five.preview.blocked).toBeNull();
    expect(five.preview.pieces).toBe(5);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('a wall flat only to float32 precision: seeded poses give the axis-aligned answer (§8.3)', async () => {
    const parts: [string, TriMesh][] = [
      ['withRoundPins(5.8, 25.4)', await withRoundPins(5.8, 25.4)],
      ['hooksDoubled', hooksDoubled()],
      ['hooksFine(5, 1)', hooksFine(5, 1)],
      ['hooksFine(5, 3)', hooksFine(5, 3)],
      ['withOldHooks', await withOldHooks()],
    ];
    const random = mulberry32(83);
    for (const [name, mesh] of parts) {
      const asMade = await previewOf(mesh);
      expect(asMade.preview.blocked, name).toBeNull();
      const removed = asMade.preview.removed as TriMesh;
      const [root, volume] = [inPlaneArea(removed, asMade.plane), await volumeOf(removed)];
      const plate = await volumeOf(done(await cut(asMade.model, asMade.plane)).mesh);
      expect(root, name).toBeGreaterThan(10);
      for (let k = 0; k < POSES_EACH; k++) {
        const turn: Vec3 = [360 * random(), 360 * random(), 360 * random()];
        const move: Vec3 = [400 * random() - 200, 400 * random() - 200, 400 * random() - 200];
        const at = `${name} turned ${turn.join()} moved ${move.join()}`;
        const session = sessions.createSession();
        await session.load({ file: binaryStl(posed(mesh, turn, move)).slice().buffer, name: 'posed.stl' }, ctx);
        const plane = (await session.mounts({}, ctx))?.surface.plane ?? (await session.surfaces({}, ctx))[0]?.plane;
        if (!plane) throw new Error(`no surface: ${at}`);
        const preview = await session.removal({ plane }, ctx);
        expect(preview.blocked, at).toBeNull();
        expect(preview.pieces, at).toBe(asMade.preview.pieces);
        const off = preview.removed as TriMesh;
        // The red solid is what comes off and no more: closed, the same volume, and in the plane only its root.
        const solid = await solidOf(off);
        expect(solid.status, at).toBe('NoError');
        expect(solid.components, at).toBe(asMade.preview.pieces);
        expect(Math.abs(solid.volume - volume), at).toBeLessThan(1e-3 * volume);
        expect(Math.abs(inPlaneArea(off, plane) - root), at).toBeLessThan(0.01 * root);
        expect(inPlaneArea(off, plane, plane.n), at).toBe(0);
        // And the cut that is applied leaves the plate in one piece, with nothing lying on its wall face down.
        const cleaned = await session.removeMount({ plane }, ctx);
        const kept = await solidOf(cleaned.mesh);
        expect(kept.status, at).toBe('NoError');
        expect(kept.components, at).toBe(1);
        expect(inPlaneArea(cleaned.mesh, plane, [-plane.n[0], -plane.n[1], -plane.n[2]]), at).toBe(0);
        expect(Math.abs(kept.volume - plate), at).toBeLessThan(1e-4 * plate);
        expect(bridge.liveHandles(), at).toBe(0);
      }
    }
  });

  it('a wall flat only to float32 precision: a real refusal is still one in seeded poses (§8.3)', async () => {
    const random = mulberry32(29);
    const [bridging, loose, hooked, bare] = [await oldHooksBridging(), await oldHooksBridgingLoose(), await withOldHooks(), await slab()];
    for (let k = 0; k < POSES_EACH; k++) {
      const turn: Vec3 = [360 * random(), 360 * random(), 360 * random()];
      const move: Vec3 = [400 * random() - 200, 400 * random() - 200, 400 * random() - 200];
      const at = `turned ${turn.join()} moved ${move.join()}`;
      const n = turned(BACK.n, turn);
      const back = BACK.d + n[0] * move[0] + n[1] * move[1] + n[2] * move[2];
      // The bar that is all that joins two blocks, alone and beside a loose block wholly past the wall.
      for (const [name, mesh] of [['bridging', bridging], ['bridging, loose', loose]] as const) {
        const model = await stlModel(posed(mesh, turn, move));
        expect((await cut(model, wallPlane(model.mesh, n, back))).blocked, `${name} ${at}`).toBe('splits');
      }
      // A plane through the middle of the part, and one in a peg's own +X side face.
      const model = await stlModel(posed(hooked, turn, move));
      expect((await cut(model, { n, d: back - 10 })).blocked, `through the part ${at}`).toBe('too-much');
      const side = turned([1, 0, 0], turn);
      const beside = wallPlane(model.mesh, side, 42.3 + side[0] * move[0] + side[1] * move[1] + side[2] * move[2]);
      expect((await cut(model, beside)).blocked, `a peg's side ${at}`).toBe('too-much');
      // Nothing stands out of a bare slab's back.
      const plain = await stlModel(posed(bare, turn, move));
      expect((await cut(plain, wallPlane(plain.mesh, n, back))).blocked, `bare ${at}`).toBe('nothing');
      expect(bridge.liveHandles(), at).toBe(0);
    }
  });

  it('11. no handle outlives the op: a cancel at every pace point', async () => {
    const { mesh, bodies } = await withOldHooksTwoBodies();
    const model = await modelOf(objFile(mesh, bodies), 'two.obj');
    // The cube with a peg of its own past the slab's back: two bodies the plane crosses, the second cut with the
    // first one's kept half held. And one body of five shells, unioned before its split.
    const pegged = await meshOf(({ Manifold }, keep) =>
      keep(keep(keep(Manifold.cube([20, 20, 20], true)).add(keep(keep(Manifold.cube([4, 6.6, 4], true)).translate([0, -12.7, 0])))).translate([90, 0, 0])),
    );
    const swept: [string, ModelData, number[], number][] = [
      ['one of two bodies cut', model, [0], 4],
      ['two bodies cut', await twoBodyModel(pegged), [0, 1], 5],
      ['shells', await stlModel(withOldHooksShells()), [0], 4],
    ];
    for (const [name, part, crossed, pieces] of swept) {
      // The handles held at each pace point of a cut that is left to finish: a cancel there has them to free.
      const held: number[] = [];
      const whole = done(await cut(part, BACK, async () => void held.push(bridge.liveHandles())));
      expect([whole.cut, whole.pieces], name).toEqual([crossed, pieces]);
      expect(held.length, name).toBeGreaterThanOrEqual(1 + 2 * crossed.length);
      expect(Math.max(...held), name).toBeGreaterThanOrEqual(1);
      for (let k = 1; k <= held.length; k++) {
        let calls = 0;
        const pace: Pace = async () => {
          if (++calls === k) throw new Error('cancelled');
        };
        await expect(cut(part, BACK, pace), `${name}, pace ${k}`).rejects.toThrow('cancelled');
        expect(bridge.liveHandles(), `${name}, pace ${k}`).toBe(0);
      }
      // Then the same cut as before the sweep.
      expect(done(await cut(part, BACK)), name).toEqual(whole);
    }
    // The stage is named before the first pace.
    const stages: string[] = [];
    await remove.cutAt(m, model, BACK, NO_PACE, (stage) => stages.push(stage));
    expect(stages).toEqual(['boolean']);
  });

  it('11. a removal that fails leaves the session as it was, whichever check fails', async () => {
    const session = sessions.createSession();
    const model = await session.load({ file: binaryStl(await withOldHooks()).slice().buffer, name: 'hooked.stl' }, ctx);
    await session.setFrame({ plane: { n: [0, -1, 0], d: 20.6 }, upM: [0, 0, 1], pad: null }, ctx);
    const before = session.state();
    const buffers = snapshot(model);
    const failures: [string, (halves: [Half, Half]) => [Half, Half] | void, Record<string, unknown>][] = [
      ['a bad status', ([out]) => void (out.status = () => 'NotManifold'), { status: 'NotManifold', what: 'removed', body: 0 }],
      ['halves that do not add up', BAD_SPLITS.volume, { status: 'volume', body: 0 }],
      ['a kept half past the plane', BAD_SPLITS['past-plane'], { status: 'past-plane' }],
      // The session's own check of the cut body (§8.3: measured, not repaired): a kept mesh a triangle short has open
      // edges; one with a triangle turned over has none, and manifold refuses it.
      ['a kept body with a gap', keptMesh((tris) => tris.subarray(3)), { status: 'not-solid', body: 0 }],
      ['a kept body manifold refuses', keptMesh(turnedOver), { status: 'not-solid', body: 0 }],
    ];
    for (const [name, patch, detail] of failures) {
      const failure = await withSplit(patch, async () => session.removeMount({ plane: BACK }, ctx)).catch((e: unknown) => e);
      expect(failure, name).toBeInstanceOf(AppError);
      expect(failure, name).toMatchObject({ code: 'removal-failed', message: 'The old connectors could not be removed.', detail });
      expect(session.state(), name).toBe(before);
      expect(session.current(), name).toBe(model);
      expect(session.state()?.mount, name).not.toBeNull();
      expectUntouched(model, buffers);
      expect(bridge.liveHandles(), name).toBe(0);
    }
    // The preview fails as the cut does where the cut itself does not verify; the solid check is the session's alone.
    await expect(withSplit(BAD_SPLITS.volume, async () => session.removal({ plane: BACK }, ctx))).rejects.toMatchObject({ code: 'removal-failed' });
    expect(session.state()).toBe(before);
    // The stubs gone, the same session removes them.
    expect((await session.removeMount({ plane: BACK }, ctx)).removed).toEqual({ bodies: [0], plane: BACK });
    expect(bridge.liveHandles()).toBe(0);
  });

  it('11. the WASM heap is flat over 20 repeats: cut, refused, failed and cancelled', async () => {
    const hooked = await stlModel(withSkadisHooks());
    const bridging = await stlModel(oldHooksBridging());
    const beyond = await twoBodyModel(translated(gridCube(1, 20), [0, -40, 0]));
    const shells = await stlModel(withOldHooksShells());
    const runs: [string, () => Promise<unknown>][] = [
      ['cut', () => cut(hooked, BACK)],
      ['shells', () => cut(shells, BACK)],
      ['too-much', () => cut(hooked, { n: [0, -1, 0], d: 0 })],
      ['splits', () => cut(bridging, BACK)],
      ['removes-body', () => cut(beyond, BACK)],
      ['failed', () => expect(withSplitStatus('NotManifold', () => cut(hooked, BACK))).rejects.toMatchObject({ code: 'removal-failed' })],
      ['failed: volume', () => expect(withSplit(BAD_SPLITS.volume, () => cut(hooked, BACK))).rejects.toMatchObject({ code: 'removal-failed' })],
      ['failed: past the plane', () => expect(withSplit(BAD_SPLITS['past-plane'], () => cut(hooked, BACK))).rejects.toMatchObject({ code: 'removal-failed' })],
      [
        'cancelled',
        () => {
          let calls = 0;
          return cut(hooked, BACK, async () => {
            if (++calls === 2) throw new Error('cancelled');
          }).catch(() => null);
        },
      ],
    ];
    for (const [name, run] of runs) {
      const sizes: number[] = [];
      for (let i = 0; i < 20; i++) {
        await run();
        sizes.push(heap.buffer.byteLength);
      }
      expect(sizes[19], name).toBe(sizes[1]);
      expect(bridge.liveHandles(), name).toBe(0);
    }
  }, 60_000);

  // The number is the R1c1 plan's acceptance item: what taking skadify's own Multiconnect plate off a part relies on.
  it('14. skadify’s own Multiconnect backer plate comes off at the back: one piece, and the part as it was [own]', async () => {
    for (const [systemId, on, plane, bare] of [
      ['multiboard', 'slab', BACK, await slab()],
      ['opengrid', 'slab', BACK, await slab()],
      ['multiboard', 'binOnPlate', { n: BACK.n, d: 4 }, await binOnPlate()],
    ] as const) {
      const name = `${systemId} on ${on}`;
      const model = await stlModel(withMulticonnectBacker(systemId, on));
      const before = snapshot(model);
      const result = done(await cut(model, plane));
      const [kept, removed, whole, part] = [await solidOf(result.mesh), await solidOf(result.removed), await solidOf(model.mesh), await solidOf(bare)];
      // The plate is one piece, BACKER_T (6.5) deep, slots and all.
      expect(result.pieces, name).toBe(1);
      expect(removed.components, name).toBe(1);
      expect(result.depth, name).toBeCloseTo(6.5, 5);
      // What is kept is the part before the plate was built on it.
      expect(kept.status, name).toBe('NoError');
      expect(kept.components, name).toBe(1);
      expect(Math.abs(kept.volume - part.volume), name).toBeLessThan(1e-4 * part.volume);
      expect(Math.abs(kept.volume + removed.volume - whole.volume), name).toBeLessThan(1e-4 * whole.volume);
      expect(boundsOf(result.mesh), name).toEqual(boundsOf(bare));
      expect(past(result.mesh, plane), name).toBeLessThanOrEqual(1e-3);
      expect(result.cut, name).toEqual([0]);
      expectUntouched(model, before);
      expect(bridge.liveHandles(), name).toBe(0);
    }
    // On `slab` with Multiboard: 120 000 mm³ kept and the plate's 8 768.64 off, the slab's 12 triangles left.
    const model = await stlModel(withMulticonnectBacker('multiboard', 'slab'));
    const result = done(await cut(model, BACK));
    expect(await volumeOf(result.mesh)).toBeCloseTo(SLAB_VOLUME, 2);
    expect(await volumeOf(result.removed)).toBeCloseTo(8768.64, 1);
    expect(result.mesh.indices.length / 3).toBe(12);
  });

  // R1i (§8.3 rule 5): `foundPlate` is asked only where the cap rule alone would refuse, so its answer can change no
  // other verdict, and no cut the cap rule does not refuse waits for it.
  it('a found plate: only the cap rule is not asked', async () => {
    /** A `foundPlate` that answers `is`, and how often it was asked. */
    const asked = (is: boolean) => {
      let calls = 0;
      return { ask: async () => (calls++, is), calls: () => calls };
    };
    const at = (model: ModelData, plane: Plane, foundPlate?: () => Promise<boolean>): Promise<Cut> => remove.cutAt(m, model, plane, NO_PACE, () => {}, foundPlate);

    // i. The plate on a back smaller than its footprint: the cap (674.6) is over the wall (585.4), under a tenth of
    // the part would go. Refused by default and where the plate is not a found one; cut where it is.
    const small = await stlModel(plateOnSmallSlab());
    const before = snapshot(small);
    expect((await cut(small, BACK)).blocked).toBe('too-much');
    expect((await at(small, BACK)).blocked).toBe('too-much');
    const [yes, no] = [asked(true), asked(false)];
    const off = done(await at(small, BACK, yes.ask));
    expect(off.pieces).toBe(1);
    expect(off.depth).toBeCloseTo(6.5, 5);
    expect(off.mesh.indices.length / 3).toBe(12);
    expect(await volumeOf(off.mesh)).toBeCloseTo(25200, 2);
    expect(past(off.mesh, BACK)).toBeLessThanOrEqual(FLAT_EPS);
    expect(yes.calls()).toBe(1);
    expect(await at(small, BACK, no.ask)).toMatchObject({ blocked: 'too-much' });
    expect(no.calls()).toBe(1);
    expectUntouched(small, before);
    expect(bridge.liveHandles()).toBe(0);

    // j. Not asked where the cap does not refuse, nor where another rule answers first.
    const sliver = await stlModel(plated(await box(30, 2, 42), { systemId: 'multiboard', plane: { n: [0, -1, 0], d: 1 }, upM: [0, 0, 1], slots: 1 }));
    const own = await plateAsBody();
    const nubbed = await stlModel(join(await box(30, 20, 42), translated(await box(1, 1.2, 1), [0, -10.6, 0])));
    expect(pastOf(nubbed.mesh, { n: [0, -1, 0], d: 10.6 }).volume).toBeCloseTo(0.6, 4);
    const rows: [name: string, model: ModelData, plane: Plane, answer: RemovalBlock | number][] = [
      ['withOldHooks at its back: the cap passes', await stlModel(withOldHooks()), BACK, 4],
      // 2 659 of 5 179 mm³ would go and the cap is over the wall: the volume answers, and the find is not asked.
      ['a plate on a sliver: the volume and the cap both refuse', sliver, { n: [0, -1, 0], d: 1 }, 'too-much'],
      ['plateAsBody at the plate’s back', await modelOf(objFile(own.mesh, own.bodies), 'part.obj'), BACK, 'removes-body'],
      ['nothing past the plane', small, { n: [0, -1, 0], d: 16.5 }, 'nothing'],
      // Under REMOVE_MIN_VOLUME with the cap over the wall: a nub shell 1 × 1.2 × 1 on the slab’s back, cut 0.6 from its top
      // (0.6 mm³ past the plane, further than HULL_CONTACT_DIST; the cap is 1 and no wall lies in the plane).
      ['under 1 mm³ past the plane, the cap over the wall', nubbed, { n: [0, -1, 0], d: 10.6 }, 'nothing'],
      ['a body with gaps', await stlModel(open()), { n: [0, -1, 0], d: 0 }, 'not-solid'],
    ];
    for (const [name, model, plane, answer] of rows) {
      for (const is of [true, false]) {
        const found = asked(is);
        const result = await at(model, plane, found.ask);
        if (typeof answer === 'number') expect(done(result).pieces, name).toBe(answer);
        else expect(result.blocked, name).toBe(answer);
        expect(found.calls(), name).toBe(0);
        expect(bridge.liveHandles(), name).toBe(0);
      }
    }
    const most = pastOf(sliver.mesh, { n: [0, -1, 0], d: 1 });
    expect(most.volume).toBeGreaterThan(MAX_REMOVED_FRACTION * (sliver.volume ?? NaN));
    expect(most.volume / (sliver.volume ?? NaN)).toBeCloseTo(0.513, 2);

    // k. More than half the part is refused at a found plate's back too: the bin laid on its plate at its rim, 67.5
    // behind the slots (0.918 of the part), and `withOldHooks` through the slab's middle.
    const laid = await stlModel(plateOnBinLaid());
    const rim: Plane = { n: [0, 0, -1], d: 10.5 - 67.5 };
    expect(pastOf(laid.mesh, rim).volume / (laid.volume ?? NaN)).toBeCloseTo(0.918, 2);
    const half: [name: string, model: ModelData, plane: Plane][] = [['plateOnBinLaid at its rim', laid, rim], ['withOldHooks through its middle', await stlModel(withOldHooks()), { n: [0, -1, 0], d: 0 }]];
    for (const [name, model, plane] of half) {
      const found = asked(true);
      expect((await at(model, plane, found.ask)).blocked, name).toBe('too-much');
      expect(found.calls(), name).toBe(0);
      expect(bridge.liveHandles(), name).toBe(0);
    }

    // l. A `foundPlate` that throws is the op's failure, and leaves no handle: the arena is disposed.
    await expect(at(small, BACK, async () => Promise.reject(new AppError('cancelled', 'Cancelled.')))).rejects.toMatchObject({ code: 'cancelled' });
    expect(bridge.liveHandles()).toBe(0);
    expectUntouched(small, before);
  });

  it('concatMeshes: runs in order, indices offset', () => {
    const a: TriMesh = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 1, 2) };
    const b: TriMesh = { positions: Float32Array.of(5, 5, 5, 6, 5, 5, 5, 6, 5, 5, 5, 6), indices: Uint32Array.of(0, 1, 2, 0, 2, 3) };
    const { mesh, runs } = remove.concatMeshes([a, b, a]);
    expect(runs).toEqual([0, 1, 3]);
    expect([...mesh.indices]).toEqual([0, 1, 2, 3, 4, 5, 3, 5, 6, 7, 8, 9]);
    expect(mesh.positions.length).toBe(30);
    expect([...mesh.positions.subarray(9, 21)]).toEqual([...b.positions]);
    expect(remove.concatMeshes([])).toEqual({ mesh: { positions: new Float32Array(0), indices: new Uint32Array(0) }, runs: [] });
  });
});
