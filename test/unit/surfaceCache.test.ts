// What the session keeps of a model for the surfaces of §8.3 (R1e1): the basis is built once for a model object,
// every answer is the one a session that kept nothing gives, a model that changed is read afresh, what is kept is let
// go of where the model is replaced, and no reading op writes to the model it keeps.
import { createHash } from 'node:crypto';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { detectExisting } from '../../src/analysis/existing';
import type { SlotTemplate } from '../../src/analysis/recess';
import { surfaceAt, surfaceCache, surfaces, wallLevels } from '../../src/analysis/surface';
import { NO_PACE, type Pace } from '../../src/geom/pace';
import { triData } from '../../src/geom/triData';
import type { ModelData, Plane, TriMesh } from '../../src/geom/types';
import { AppError } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { MULTICONNECT_PITCHES, SLOT_HALF, SLOT_PARAMS } from '../../src/systems/multiconnect';
import { SKADIS } from '../../src/systems/skadis';
import { createSession } from '../../src/workers/session';
import { bigWithPegs, binaryStl, hookOnRoughWall, join, objFile, slab, translated, withOldHooks, withOldHooksLip, withOldHooksShells, withOldHooksTwoBodies, withThirdPartyPegs } from '../fixtures/gen';
import { withMulticonnectBacker, withMulticonnectSlots } from './mountFixtures';

/** How often geom/adjacency.ts's `adjacency` ran: the basis is the surfaces' only use of it. A plain function, not a
 *  spy: nothing here holds what it returns strongly. */
const built = vi.hoisted(() => ({ calls: 0, made: [] as WeakRef<Int32Array>[] }));
vi.mock('../../src/geom/adjacency', async (original) => {
  const real = await original<typeof import('../../src/geom/adjacency')>();
  const adjacency: typeof real.adjacency = (...args) => {
    built.calls++;
    const out = real.adjacency(...args);
    // The neighbours each call made, held weakly: test 6 reads whether the basis around them is still alive.
    void Promise.resolve(out).then(({ neighbors }) => built.made.push(new WeakRef(neighbors)));
    return out;
  };
  return { ...real, adjacency };
});

/** The rows `wallLevels` handed to analysis/existing.ts, the scan's own (surface.ts's list calls it inside the module). */
const levelled = vi.hoisted(() => ({ rows: [] as unknown[][] }));
vi.mock('../../src/analysis/surface', async (original) => {
  const real = await original<typeof import('../../src/analysis/surface')>();
  const wallLevels: typeof real.wallLevels = async (...args) => {
    const out = await real.wallLevels(...args);
    levelled.rows.push(out.levels);
    return out;
  };
  return { ...real, wallLevels };
});

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
const BACK: Plane = { n: [0, -1, 0], d: 10 };
type Session = ReturnType<typeof createSession>;
const fileOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;
const all = (mesh: TriMesh): Uint32Array => Uint32Array.from({ length: mesh.indices.length / 3 }, (_, t) => t);
async function sessionOf(source: TriMesh | Uint8Array, name = 'part.stl'): Promise<Session> {
  const session = createSession();
  await session.load({ file: fileOf(source instanceof Uint8Array ? source : binaryStl(source)), name }, ctx);
  return session;
}
/** A session that never held anything, around `model`. */
async function fresh(model: ModelData): Promise<Session> {
  const session = createSession();
  await session.load({ model }, ctx);
  return session;
}
/** The surface ops' answers for the session's model: the list, the scan, and a fit from six triangles. */
async function answers(session: Session): Promise<unknown[]> {
  const T = (session.current()?.mesh.indices.length ?? 0) / 3;
  const out: unknown[] = [await session.surfaces({}, ctx), await session.existing({}, ctx)];
  for (let k = 0; k < 6; k++) out.push(await session.surfaceAt({ tri: Math.floor((k * T) / 6) }, ctx));
  return out;
}

describe('workers/session: what is kept for the surfaces of a model (§8.3, R1e1)', () => {
  beforeEach(() => void (built.calls = 0));

  it('1. the basis is built once for a model: the scan, the list, the list again and three clicks', async () => {
    const session = await sessionOf(await withOldHooks());
    built.calls = 0; // the load's own
    const found = await session.existing({}, ctx);
    expect(found.mount?.surface.plane).toEqual(BACK);
    expect(built.calls).toBe(1);
    const list = await session.surfaces({}, ctx);
    for (const tri of [0, 5, 11]) await session.surfaceAt({ tri }, ctx);
    expect(await session.surfaces({}, ctx)).toEqual(list);
    expect(built.calls).toBe(1);
    // Without the scan first, the list builds it; a part the scan finds nothing on builds none until the list is asked.
    const plain = await sessionOf(await slab());
    built.calls = 0;
    await plain.existing({}, ctx);
    expect(built.calls).toBe(0);
    await plain.surfaces({}, ctx);
    await plain.surfaceAt({ tri: 0 }, ctx);
    expect(built.calls).toBe(1);
    // Every fit of the scan is on that one basis. A backer plate: the slotted wall's fit and the fit of the surface the
    // plate stands on; then the list and a click build nothing.
    const backer = await sessionOf(await withMulticonnectBacker('multiboard', 'slab'));
    built.calls = 0;
    const plate = await backer.existing({}, ctx);
    expect(plate.recess?.surface).toBeTruthy();
    expect(plate.recess?.standsOn?.plane).toEqual(BACK);
    expect(built.calls).toBe(1);
    await backer.surfaces({}, ctx);
    await backer.surfaceAt({ tri: 0 }, ctx);
    expect(built.calls).toBe(1);
    // A hook on a wall that gives no surface, and a set kept behind it: the scan's first fit is null, its second the
    // set's wall, and the two are on one basis.
    const rough = await sessionOf(hookOnRoughWall());
    built.calls = 0;
    const set = await rough.existing({}, ctx);
    expect(set.mount).toMatchObject({ tier: 'maybe', matched: 2, surface: { plane: { n: [1, 0, 0], d: 50 } } });
    expect(built.calls).toBe(1);
  });

  it('2. warm or cold, in any order, the answers are those of a session that kept nothing', async () => {
    const parts: [string, TriMesh | Uint8Array][] = [
      ['withOldHooks', await withOldHooks()],
      ['withOldHooks turned', await withOldHooks([20, 30, 40])],
      ['withOldHooksLip', await withOldHooksLip()],
      ['withOldHooksShells', await withOldHooksShells()],
      ['a backer', await withMulticonnectBacker('multiboard', 'slab')],
      ['hooks and slots', join(await withOldHooks(), translated(await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 }), [150, 0, 0]))],
      ['slab', await slab()],
      ['bigWithPegs(20_000)', await bigWithPegs(20_000)],
      // Lists of several rows, which the list's order moves: four, and the one part whose rows are not found in order.
      ['bigWithPegs(752)', await bigWithPegs(752)],
      ['withThirdPartyPegs', await withThirdPartyPegs()],
    ];
    for (const [name, source] of parts) {
      const session = await sessionOf(source);
      const model = session.current() as ModelData;
      const tris = all(model.mesh);
      // What analysis/surface.ts answers with no cache at all.
      const list = await surfaces(model.mesh, tris, NO_PACE);
      const first = await answers(session);
      expect(first[0], name).toEqual(list);
      expect(await answers(session), `${name}, warm`).toEqual(first);
      // The other order, on a session of its own: the clicks first, then the scan, then the list.
      const other = await fresh(model);
      const T = model.mesh.indices.length / 3;
      for (let k = 0; k < 6; k++) {
        const tri = Math.floor((k * T) / 6);
        expect(await other.surfaceAt({ tri }, ctx), `${name}, triangle ${tri}`).toEqual(await surfaceAt(model.mesh, tris, tri, NO_PACE));
        expect(await other.surfaceAt({ tri }, ctx), `${name}, triangle ${tri}`).toEqual(first[2 + k]);
      }
      expect(await other.existing({}, ctx), name).toEqual(first[1]);
      expect(await other.surfaces({}, ctx), name).toEqual(list);
    }
  });

  it('3. an answer is an object of its own: changing it changes no later answer', async () => {
    const session = await sessionOf(await withOldHooks());
    const model = session.current() as ModelData;
    // What analysis/surface.ts answers with no cache at all.
    const kept = await surfaces(model.mesh, all(model.mesh), NO_PACE);
    const keptAt = await surfaceAt(model.mesh, all(model.mesh), 0, NO_PACE);
    expect(kept.length).toBeGreaterThan(0);
    expect(keptAt).not.toBeNull();
    // The first answer (round 0: the list as it was built, and the fit as it was made) and the ones after it, which
    // are read from what the session kept: each is overwritten and the list emptied.
    for (let round = 0; round < 4; round++) {
      const list = await session.surfaces({}, ctx);
      const at = await session.surfaceAt({ tri: 0 }, ctx);
      expect(list, `round ${round}`).toEqual(kept);
      expect(at, `round ${round}`).toEqual(keptAt);
      for (const row of [...list, at]) {
        if (!row) continue;
        row.plane.n[0] = 9;
        row.plane.d = 9;
        row.area = 9;
        row.depth = 9;
      }
      list.length = 0;
    }
    expect((await session.existing({}, ctx)).mount?.surface).toEqual(kept[0]);
  });

  it('4. a model that changed is read afresh: a unit, a body, a removal, the part put back', async () => {
    const two = await withOldHooksTwoBodies();
    const session = await sessionOf(objFile(two.mesh, two.bodies), 'two.obj');
    const loaded = session.current() as ModelData;
    built.calls = 0;
    const steps: [string, () => unknown][] = [
      ['loaded', async () => {}],
      ['inch', () => session.setUnit({ unit: 'inch' }, ctx)],
      ['mm again', () => session.setUnit({ unit: 'mm' }, ctx)],
      ['one body', () => session.setBodies({ included: [true, false] }, ctx)],
      ['both bodies', () => session.setBodies({ included: [true, true] }, ctx)],
      ['removed', () => session.removeMount({ plane: BACK }, ctx)],
      ['put back', () => session.load({ model: structuredClone(loaded) }, ctx)],
    ];
    let seen: unknown[] = [];
    for (const [name, change] of steps) {
      await change();
      built.calls = 0; // a removal's own, for its solid check
      const model = session.current() as ModelData;
      const now = await answers(session);
      // Read afresh: the basis once for this model object, and the answers of a session that never saw another.
      expect(built.calls, name).toBe(1);
      expect(now, name).toEqual(await answers(await fresh(model)));
      if (name === 'inch' || name === 'one body' || name === 'removed') expect(now, name).not.toEqual(seen);
      seen = now;
    }
    // The same unit asked again is the same model object: nothing is built again.
    built.calls = 0;
    await session.setUnit({ unit: 'mm' }, ctx);
    await answers(session);
    expect(built.calls).toBe(0);
  });

  it('5. analysis/surface: one cache serves one mesh and its included triangles; without one nothing is kept', async () => {
    const mesh = (await sessionOf(await withOldHooks())).current()?.mesh as TriMesh;
    const tris = all(mesh);
    const cache = surfaceCache();
    built.calls = 0;
    const cold = await surfaces(mesh, tris, NO_PACE);
    const coldAt = await surfaceAt(mesh, tris, 0, NO_PACE);
    expect(built.calls).toBe(2);
    expect(await surfaces(mesh, tris, NO_PACE, cache)).toEqual(cold);
    expect(await surfaceAt(mesh, tris, 0, NO_PACE, cache)).toEqual(coldAt);
    expect(await surfaces(mesh, tris, NO_PACE, cache)).toEqual(cold);
    expect(built.calls).toBe(3);
    expect(cache.list).toEqual(cold);
    expect(cache.basis?.mesh).toBe(mesh);
    // What the scan keeps for the list is the list's own levels and total.
    const scanned = surfaceCache();
    levelled.rows.length = 0;
    const template: SlotTemplate = { half: SLOT_HALF, scale: [SLOT_PARAMS[0]?.min ?? 0, SLOT_PARAMS[0]?.max ?? 0], pitches: MULTICONNECT_PITCHES };
    await detectExisting(mesh, tris, SKADIS.lattice as Points, template, NO_PACE, undefined, undefined, scanned);
    const scans = levelled.rows.slice();
    const made = await wallLevels(mesh, tris, await triData(mesh, NO_PACE), NO_PACE);
    expect(scanned.levels).toEqual({ levels: made.levels, total: made.total });
    expect(scanned.list).toBeNull();
    // They are the cache's own rows, not the scan's: writing to the scan's changes no list.
    expect(scans).toHaveLength(1);
    const own = scans[0] as { area: number; tri: number; normal: number[] }[];
    expect(own).toEqual(made.levels);
    scanned.levels?.levels.forEach((row, k) => {
      expect(row).not.toBe(own[k]);
      expect(row.normal).not.toBe(own[k]?.normal);
    });
    for (const row of own) [row.area, row.tri, row.normal[0]] = [0, 0, 9];
    own.reverse();
    const keptLevels = scanned.levels;
    expect(await surfaces(mesh, tris, NO_PACE, scanned)).toEqual(cold);
    // The list reads the levels the scan kept and does not level the part again: the kept object stands, and the list
    // on a scanned cache has `wallLevels`' pace points fewer than on one whose levels were taken away.
    expect(scanned.levels).toBe(keptLevels);
    const paces = async (run: (pace: Pace) => Promise<unknown>): Promise<number> => {
      let calls = 0;
      await run(async () => void calls++);
      return calls;
    };
    const levelling = await paces(async (pace) => wallLevels(mesh, tris, await triData(mesh, NO_PACE), pace));
    expect(levelling).toBeGreaterThan(0);
    const [withLevels, without] = [surfaceCache(), surfaceCache()];
    for (const filled of [withLevels, without]) await detectExisting(mesh, tris, SKADIS.lattice as Points, template, NO_PACE, undefined, undefined, filled);
    without.levels = null;
    const [read, anew] = [await paces((pace) => surfaces(mesh, tris, pace, withLevels)), await paces((pace) => surfaces(mesh, tris, pace, without))];
    expect(anew - read).toBe(levelling);
    expect(withLevels.list).toEqual(cold);
    expect(without.list).toEqual(cold);
    // A cache answers for the mesh and the count of included triangles it was first read with, and throws for another.
    const other = { ...mesh };
    await expect(surfaces(other, tris, NO_PACE, cache)).rejects.toThrow('another model');
    await expect(surfaceAt(other, tris, 0, NO_PACE, cache)).rejects.toThrow('another model');
    await expect(surfaceAt(mesh, tris.subarray(1), 0, NO_PACE, cache)).rejects.toThrow('another model');
    await expect(detectExisting(mesh, tris.subarray(1), SKADIS.lattice as Points, template, NO_PACE, undefined, undefined, scanned)).rejects.toThrow('another model');
    expect(await surfaces(mesh, tris, NO_PACE, cache)).toEqual(cold);
    // The scan's own read of the cache, where it keeps the levels, on a part with no find (so no fit of the scan reads
    // the cache after it): a cache first read by a click throws there for another count and for another mesh object,
    // keeps no levels of them, and then takes the levels of its own mesh.
    const plain = (await sessionOf(await slab())).current()?.mesh as TriMesh;
    const plainTris = all(plain);
    const clicked = surfaceCache();
    await surfaceAt(plain, plainTris, 0, NO_PACE, clicked);
    expect(await detectExisting(plain, plainTris, SKADIS.lattice as Points, template, NO_PACE)).toEqual({ mount: null, recess: null });
    await expect(detectExisting(plain, plainTris.subarray(1), SKADIS.lattice as Points, template, NO_PACE, undefined, undefined, clicked)).rejects.toThrow('another model');
    await expect(detectExisting({ ...plain }, plainTris, SKADIS.lattice as Points, template, NO_PACE, undefined, undefined, clicked)).rejects.toThrow('another model');
    expect(clicked.levels).toBeNull();
    expect(await detectExisting(plain, plainTris, SKADIS.lattice as Points, template, NO_PACE, undefined, undefined, clicked)).toEqual({ mount: null, recess: null });
    const plainLevels = await wallLevels(plain, plainTris, await triData(plain, NO_PACE), NO_PACE);
    expect(clicked.levels).toEqual({ levels: plainLevels.levels, total: plainLevels.total });
  });
});

describe('workers/session: what is kept is let go of with its model, and no reading op writes to a model (R1e1)', () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  /** Whether what the last basis was built around is still alive after full collections. */
  const alive = async (ref: WeakRef<Int32Array>): Promise<boolean> => {
    for (let k = 0; k < 4 && ref.deref(); k++) {
      await new Promise((done) => setTimeout(done, 5));
      collect();
    }
    return ref.deref() !== undefined;
  };
  /** The neighbours of the basis the session's surface ops build for its model now. */
  const basisOfNow = async (session: Session): Promise<WeakRef<Int32Array>> => {
    await new Promise((done) => setTimeout(done, 0));
    built.made.length = 0;
    await session.surfaces({}, ctx);
    await new Promise((done) => setTimeout(done, 0));
    expect(built.made).toHaveLength(1);
    return built.made[0] as WeakRef<Int32Array>;
  };

  it('6. the basis of a model is let go of where the model is replaced, before the next analysis', async () => {
    const two = await withOldHooksTwoBodies();
    const file = objFile(two.mesh, two.bodies);
    const session = await sessionOf(file, 'two.obj');
    await session.back({}, ctx);
    let loaded: ModelData | null = structuredClone(session.current() as ModelData);
    const changes: [string, (c: OpContext) => unknown][] = [
      ['a unit', (c) => session.setUnit({ unit: 'inch' }, c)],
      ['the unit back', (c) => session.setUnit({ unit: 'mm' }, c)],
      ['a body left out', (c) => session.setBodies({ included: [true, false] }, c)],
      ['the body put in', (c) => session.setBodies({ included: [true, true] }, c)],
      ['a removal', (c) => session.removeMount({ plane: BACK }, c)],
      ['the part put back', (c) => session.load({ model: loaded as ModelData }, c)],
      ['a file', (c) => session.load({ file: fileOf(file), name: 'two.obj' }, c)],
    ];
    /** Stops an op at its k-th check. */
    const stopAt = (k: number): OpContext => ({ ...ctx, check: () => void (--k === 0 && (() => { throw new AppError('cancelled', 'Cancelled.'); })()) });
    for (const [name, change] of changes) {
      const ref = await basisOfNow(session);
      // Held while the model is the session's: a refused change and a reading op let nothing go.
      expect(() => session.setBodies({ included: [false, false] }, ctx)).toThrow('at least one body');
      await session.surfaceAt({ tri: 0 }, ctx);
      expect(await alive(ref), `${name}, before`).toBe(true);
      built.calls = 0;
      await session.surfaces({}, ctx);
      expect(built.calls, name).toBe(0);
      // The change stopped at each of its checks changes nothing and lets nothing go: the list is still the kept one.
      const model = session.current();
      let stopped = 0;
      for (let k = 1; ; k++) {
        const done = await Promise.resolve().then(() => change(stopAt(k))).then(() => true, (e: unknown) => (expect(e).toMatchObject({ code: 'cancelled' }), false));
        if (done) break;
        stopped++;
        expect(session.current(), `${name}, stopped at check ${k}`).toBe(model);
        built.calls = 0; // a removal's own, for its solid check
        await session.surfaces({}, ctx);
        expect(built.calls, `${name}, stopped at check ${k}`).toBe(0);
      }
      if (name !== 'the part put back') expect(stopped, name).toBeGreaterThan(0);
      if (name === 'the part put back') loaded = null;
      // Gone at the change itself: the hull basis and the BVH still hold the old model here, until analyze.back.
      expect(await alive(ref), `${name}, after the change`).toBe(false);
      await session.back({}, ctx);
    }
  });

  it('7. an op that keeps the model object writes nothing to it', async () => {
    const hash = (model: ModelData): string => {
      const h = createHash('sha1');
      for (const a of [model.mesh.positions, model.mesh.indices, model.mesh.bodyOfTri]) if (a) h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
      return h.update(JSON.stringify([model.bodies, model.unit, model.removed ?? null])).digest('hex');
    };
    const two = await withOldHooksTwoBodies();
    const session = await sessionOf(objFile(two.mesh, two.bodies), 'two.obj');
    const model = session.current() as ModelData;
    const before = hash(model);
    const stopAt = (k: number): OpContext => ({ ...ctx, check: () => void (--k < 0 && (() => { throw Object.assign(new Error('stop'), { code: 'cancelled' }); })()) });
    const ops: [string, (c: OpContext) => unknown][] = [
      ['back', (c) => session.back({}, c)],
      ['existing', (c) => session.existing({}, c)],
      ['surfaces', (c) => session.surfaces({}, c)],
      ['surfaceAt', (c) => session.surfaceAt({ tri: 3 }, c)],
      ['removal', (c) => session.removal({ plane: BACK }, c)],
      ['removal refused', (c) => session.removal({ plane: { n: [0, 1, 0], d: 5 } }, c)],
      ['mounts', (c) => session.mounts({}, c)],
      ['recesses', (c) => session.recesses({}, c)],
      ['ray', (c) => session.ray({ originM: [3, -100, 7], dirM: [0, 1, 0] }, c)],
      ['the same unit', (c) => session.setUnit({ unit: 'mm' }, c)],
      ['a refused setBodies', (c) => session.setBodies({ included: [false, false] }, c)],
    ];
    for (const [name, op] of ops) {
      for (const c of [stopAt(0), stopAt(2), ctx, ctx]) {
        await Promise.resolve().then(() => op(c)).catch(() => {});
        expect(session.current(), name).toBe(model);
        expect(hash(model), name).toBe(before);
      }
    }
  });
});
