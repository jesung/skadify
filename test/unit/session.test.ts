import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { meshState } from '../../src/app/strings';
import { renderProxy } from '../../src/geom/proxy';
import { maxExtent } from '../../src/geom/tolerances';
import type { ModelData, Vec3 } from '../../src/geom/types';
import { loadModel } from '../../src/io/load';
import { UNIT_SCALE } from '../../src/io/units';
import { AppError, type StageName } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { SKADIS } from '../../src/systems/skadis';
import { builtSites } from '../../src/systems/spacing';
import { createSession } from '../../src/workers/session';
import { leadOf } from '../../src/app/foundMount';
import { withoutCut } from '../../src/app/side';
import { liveHandles } from '../../src/geom/manifoldBridge';
import { natural, posed, POSES } from '../fixtures/zoo';
import { hooksAcrossPlate, hooksBesidePlate, hooksOnTwoWalls, loneHookAcrossPlate, plateAsBody, plated, plateOnSmallSlab, withMulticonnectBacker, withMulticonnectSlots, withSkadisHook, withSkadisHookAndTab } from './mountFixtures';
import { placed, tidy, turned } from './openingFixtures';
import { rot } from './rigid';
import { intersect } from '../../src/geom/bvh';
import { triNormal } from '../../src/geom/contact';
import {
  asSoup,
  binaryStl,
  binOnPlate,
  box,
  bufferProblems,
  cup,
  garbage,
  gridCube,
  gussetShelf,
  hooksNoSeat,
  hooksOnSmallSide,
  hooksOnThinSide,
  hooksRisen,
  inches,
  join,
  meshOf,
  objFile,
  open,
  slab,
  soup,
  translated,
  tray,
  TWO_BODIES,
  twoBodies,
  withOldHooks,
  withOldHooksTwoBodies,
} from '../fixtures/gen';

/** An op context whose check() throws `cancelled` from its `cancelFrom`-th call on (1-based). */
function context(cancelFrom = Infinity): OpContext & { stages: StageName[]; fracs: (number | null)[]; checks: () => number; checksIn: (stage: StageName) => number } {
  let checks = 0;
  const stages: StageName[] = [];
  const fracs: (number | null)[] = []; // the fraction of each report, by its place in `stages`
  const during = new Map<StageName | undefined, number>(); // checks by the stage last reported
  return {
    stages,
    fracs,
    checks: () => checks,
    checksIn: (stage) => during.get(stage) ?? 0,
    progress: (stage, frac) => {
      stages.push(stage);
      fracs.push(frac);
    },
    yield: async () => {},
    check: () => {
      during.set(stages.at(-1), (during.get(stages.at(-1)) ?? 0) + 1);
      if (++checks >= cancelFrom) throw new AppError('cancelled', 'Cancelled.');
    },
  };
}

const bambu = new Uint8Array(readFileSync(new URL('../fixtures/static/tiny-bambu.3mf', import.meta.url)));

/** A copy that owns its buffer, as a transferred file would. */
const fileOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;
const load = (bytes: Uint8Array, name: string, ctx = context()) => createSession().load({ file: fileOf(bytes), name }, ctx);
const twoBodiesObj = async (): Promise<ArrayBuffer> => fileOf(objFile(await twoBodies(), TWO_BODIES));

const extents = ({ min, max }: ModelData['bbox']): Vec3 => [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
/** How many coordinates differ. */
const differing = (a: Float32Array, b: Float32Array): number => a.reduce((n, x, k) => n + (Object.is(x, b[k]) ? 0 : 1), 0);
/** A synchronous throw as a rejection. */
const settled = <T>(op: () => T | Promise<T>): Promise<T> => Promise.resolve().then(op);

function expectClose(actual: Vec3, expected: Vec3, digits: number): void {
  actual.forEach((x, k) => expect(x, `component ${k}`).toBeCloseTo(expected[k] ?? Number.NaN, digits));
}

describe('workers/session', () => {
  it('holds the last model loaded, from a file or from main', async () => {
    const session = createSession();
    expect(session.current()).toBeNull();

    const ctx = context();
    const fromFile = await session.load({ file: fileOf(binaryStl(await slab())), name: 'slab.stl' }, ctx);
    expect(fromFile.mesh.indices.length / 3).toBe(12);
    expect(session.current()).toBe(fromFile);
    expect(ctx.stages).toEqual(['parse', 'weld', 'repair', 'solid']);

    const tiny = readFileSync(new URL('../fixtures/static/tiny.3mf', import.meta.url));
    const m = await loadModel(new Uint8Array(tiny), 'tiny.3mf', async () => {});
    expect(await session.load({ model: m }, context())).toBe(m);
    expect(session.current()).toBe(m);

    await expect(session.load({ file: fileOf(garbage()), name: 'garbage.bin' }, context())).rejects.toMatchObject({
      code: 'unsupported-format',
    });
    expect(session.current()).toBe(m);

    // The first check runs before the parse, the second after it.
    const cancelled = session.load({ file: fileOf(binaryStl(await binOnPlate())), name: 'binOnPlate.stl' }, context(2));
    await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
    expect(session.current()).toBe(m);
  });

  it('repairs soup into a solid with its mass properties', async () => {
    const model = await load(binaryStl(await soup()), 'soup.stl');
    expect([model.mesh.indices.length / 3, model.mesh.positions.length / 3]).toEqual([48, 26]);
    expect(model.bodies.map((b) => b.solid)).toEqual([true]);
    expect(model.volume).toBeCloseTo(125_868, 6);
    expectClose(model.comM, [0, 15.3561, -11.3263], 4);
    expect(model.report).toEqual({ welded: 127, degenerate: 10, duplicate: 0, flipped: 2, openEdges: 0, nonManifoldEdges: 0, holesFilled: 2, nanDropped: 0 });
    expect(bufferProblems(model.mesh)).toEqual([]);
  });

  it('loads an open model as not solid, not as an error', async () => {
    const model = await load(binaryStl(await open()), 'open.stl');
    expect(model.bodies.map((b) => b.solid)).toEqual([false]);
    expect(model.volume).toBeNull();
    expectClose(model.comM, [0, 0, -3.6585], 4);
  });

  it('checks each body of a two-body OBJ', async () => {
    const model = await load(objFile(await twoBodies(), TWO_BODIES), 'twoBodies.obj');
    expect(model.bodies.map(({ name, triStart, triCount, solid }) => ({ name, triStart, triCount, solid }))).toEqual([
      { name: 'Slab', triStart: 0, triCount: 12, solid: true },
      { name: 'Box', triStart: 12, triCount: 12, solid: true },
    ]);
    expect(model.volume).toBeCloseTo(128_000, 6);
    expectClose(model.comM, [5.625, 0, 0], 9);
    expect(bufferProblems(model.mesh)).toEqual([]);
  });

  // At the bed centre, where a slicer places a part, hMin (8.5e-5) is above the pin cap's slivers (7.6e-5 high): the
  // ones that split nothing stay, where dropping them left 'Open edges: 258'.
  it('loads a 1 mm pin at 360 segments on a plate at (128, 128, 5) as watertight', async () => {
    const mesh = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 100, 10], true)).add(keep(Manifold.cylinder(20, 0.5, 0.5, 360)))));
    const model = await load(binaryStl(translated(mesh, [128, 128, 5])), 'pin.stl');
    expect(meshState(model)).toBe('Watertight ✓');
    expect(model.volume).toBeCloseTo(100_011.78, 1);
  });

  it('gives the bbox of the repaired mesh, not of the parse', async () => {
    const { positions, indices } = await slab();
    const v = indices[0] ?? 0;
    const far = positions.length / 3;
    const mesh = { positions: Float32Array.from([...positions, 200, 0, 0]), indices: Uint32Array.from([...indices, v, v, far]) };
    const model = await load(binaryStl(mesh), 'slab.stl');
    expect(model.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    expect(model.report.degenerate).toBe(1);
  });

  it('rejects a file whose every triangle is degenerate with empty-model', async () => {
    const mesh = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 0, 1, 1, 2, 2, 2, 0, 2) };
    await expect(load(binaryStl(mesh), 'flat.stl')).rejects.toMatchObject({ code: 'empty-model', detail: { degenerate: 3 } });
  });

  it('reads an OBJ cube with a group and a material per face as one solid body', async () => {
    // Vertex 1 + 4x + 2y + z is at 10·(x, y, z); each quad CCW seen from outside.
    const quads = { px: [5, 7, 8, 6], nx: [1, 2, 4, 3], py: [3, 4, 8, 7], ny: [1, 5, 6, 2], pz: [2, 6, 8, 4], nz: [1, 3, 7, 5] };
    const vertices = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => `v ${10 * x} ${10 * y} ${10 * z}`)));
    const faces = Object.entries(quads).flatMap(([face, quad]) => [`g ${face}`, `usemtl m_${face}`, `f ${quad.join(' ')}`]);
    const model = await load(new TextEncoder().encode([...vertices, ...faces, ''].join('\n')), 'cube.obj');
    expect(model.bodies.map((b) => b.solid)).toEqual([true]);
    expect(meshState(model)).toBe('Watertight ✓');
    expect(model.report).toMatchObject({ openEdges: 0, flipped: 0 });
    expect(model.volume).toBeCloseTo(1000, 9);
  });

  it('loads tiny-bambu.3mf as one solid body', async () => {
    const model = await load(bambu, 'tiny-bambu.3mf');
    expect(model.bodies.map(({ name, solid }) => ({ name, solid }))).toEqual([{ name: 'Object 2', solid: true }]);
    expect(model.volume).toBeCloseTo(1000, 6);
    expectClose(model.comM, [128, 128, 2.5], 9);
  });

  it("reads a part enclosed in its object as a void, until L6 reads the slicer's part roles", async () => {
    // Object 3, the box halved (a modifier's shape), as a second component of the root's object 2.
    const entries = unzipSync(bambu);
    const part = strFromU8(entries['3D/Objects/object_1.model'] ?? new Uint8Array());
    const box = /<object id="1"[\s\S]*?<\/object>/.exec(part)?.[0] ?? '';
    const half = box.replace('id="1"', 'id="3"').replace(/ ([xyz])="([^"]*)"/g, (_, axis: string, value: string) => ` ${axis}="${Number(value) / 2}"`);
    const root = strFromU8(entries['3D/3dmodel.model'] ?? new Uint8Array());
    const second = '<component p:path="/3D/Objects/object_1.model" objectid="3"/></components>';
    const model = await load(
      zipSync({
        ...entries,
        '3D/3dmodel.model': strToU8(root.replace('</components>', second)),
        '3D/Objects/object_1.model': strToU8(part.replace('</resources>', `${half}</resources>`)),
      }),
      'modifier.3mf',
    );
    expect(model.bodies.map(({ name, solid }) => ({ name, solid }))).toEqual([{ name: 'Object 2', solid: true }]);
    expect(model.volume).toBeCloseTo(875, 6);
  });

  it('leaves the session as it was when a load is cancelled at any of its checks', async () => {
    // Every pace point is a check, so the count does not depend on the clock.
    const session = createSession({ pacer: (tick) => tick });
    const file = binaryStl(await soup());
    const counting = context();
    await session.load({ file: fileOf(file), name: 'soup.stl' }, counting);
    const before = session.current();
    expect(counting.checks()).toBeGreaterThan(10);
    // The parse's: loadModel's tick before and after it, and the parser's paces, in the triangle loop and extentOf.
    expect(counting.checksIn('parse')).toBe(4);
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(session.load({ file: fileOf(file), name: 'soup.stl' }, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(session.current()).toBe(before);
    }
  });

  it('leaves the session as it was when setUnit or setBodies is cancelled at any of its checks', async () => {
    const session = createSession({ pacer: (tick) => tick });
    await session.load({ file: await twoBodiesObj(), name: 'twoBodies.obj' }, context());
    const before = session.state();
    // Count setUnit's checks on a second session holding the same model.
    const counting = context();
    const probe = createSession({ pacer: (tick) => tick });
    await probe.load({ model: structuredClone(before?.model as ModelData) }, context());
    await probe.setUnit({ unit: 'inch' }, counting);
    expect(counting.checks()).toBeGreaterThan(1);
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(session.setUnit({ unit: 'inch' }, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(session.state()).toBe(before);
    }
    await expect(settled(() => session.setBodies({ included: [true, false] }, context(1)))).rejects.toMatchObject({ code: 'cancelled' });
    expect(session.state()).toBe(before);
  });

  it('leaves a body out with its volume and centre of mass, and refuses to leave none', async () => {
    const session = createSession();
    const loaded = await session.load({ file: await twoBodiesObj(), name: 'twoBodies.obj' }, context());
    const slabOnly = await session.setBodies({ included: [true, false] }, context());
    expect(slabOnly.bodies.map((b) => b.included)).toEqual([true, false]);
    expect(slabOnly.volume).toBeCloseTo(120000, 6);
    expectClose(slabOnly.comM, [0, 0, 0], 9);
    expect(session.current()?.bodies[1]?.included).toBe(false);
    expect(session.current()?.mesh).toBe(loaded.mesh);
    const boxOnly = await session.setBodies({ included: [false, true] }, context());
    expect(boxOnly.volume).toBeCloseTo(8000, 9);
    expectClose(boxOnly.comM, [90, 0, 0], 9);
    const both = await session.setBodies({ included: [true, true] }, context());
    expect([both.volume, both.comM]).toEqual([loaded.volume, loaded.comM]);
    const state = session.state();
    for (const included of [[false, false], [true]]) {
      await expect(settled(() => session.setBodies({ included }, context())), JSON.stringify(included)).rejects.toMatchObject({
        code: 'internal',
      });
      expect(session.state()).toBe(state);
    }
  });

  it('suggests inches for a model 3.94 mm across', async () => {
    const model = await load(binaryStl(await inches()), 'inches.stl');
    expectClose(extents(model.bbox), [3.937008, 0.787402, 2.362205], 5);
    // The tolerances scale with the model: the 3.9 mm slab is a closed solid.
    expect(meshState(model)).toBe('Watertight ✓');
    expect(model.volume).toBeCloseTo(120000 / 25.4 ** 3, 3);
    expect(model.unit).toMatchObject({ declared: null, applied: 'mm', scaleToMm: 1 });
    expect(model.unit.suggestion).toMatchObject({ unit: 'inch', scaleToMm: 25.4, alternatives: ['cm', 'm'] });
    expect(model.unit.suggestion?.resultingMaxExtent).toBeCloseTo(100, 4);
  });

  it('suggests the unit from the repaired bbox, not the parsed one', async () => {
    // inches plus (v, v, F): degenerate, so repair drops it and compaction drops F.
    const mesh = await inches();
    const v = mesh.indices[0] ?? 0;
    const F = mesh.positions.length / 3;
    const far = { positions: Float32Array.from([...mesh.positions, 100, 0, 0]), indices: Uint32Array.from([...mesh.indices, v, v, F]) };
    const file = binaryStl(asSoup(far));
    const parsed = await loadModel(file, 'far.stl', async () => {});
    expect(maxExtent(parsed.bbox)).toBeGreaterThan(12); // the parse suggests nothing
    const model = await load(file, 'far.stl');
    expect(model.report.degenerate).toBe(1);
    expectClose(extents(model.bbox), [3.937008, 0.787402, 2.362205], 5);
    expect(model.unit.suggestion).toMatchObject({ unit: 'inch', alternatives: ['cm', 'm'] });
  });

  it('applies a unit to the positions, the bbox and the mass properties, and keeps the suggestion', async () => {
    const session = createSession();
    const loaded = await session.load({ file: fileOf(binaryStl(await inches())), name: 'inches.stl' }, context());
    const inch = await session.setUnit({ unit: 'inch' }, context());
    expectClose(extents(inch.bbox), [100, 20, 60], 4);
    expect(Math.abs((inch.volume ?? 0) / 120000 - 1)).toBeLessThan(1e-3);
    expect(inch.unit).toEqual({ declared: null, applied: 'inch', scaleToMm: 25.4, suggestion: loaded.unit.suggestion });
    expect(session.current()).toBe(inch);
    expect(await session.setUnit({ unit: 'inch' }, context())).toBe(inch);
    // A body toggle after it reads the rescaled body properties.
    expect((await session.setBodies({ included: [true] }, context())).volume).toBe(inch.volume);
  });

  it('rescales from the positions it was loaded with, so changing back restores them bit for bit', async () => {
    // soup, not inches: rescaling inches' positions back from its inch result moves none of them.
    const session = createSession();
    const loaded = await session.load({ file: fileOf(binaryStl(await soup())), name: 'soup.stl' }, context());
    const base = loaded.mesh.positions;
    const inch = await session.setUnit({ unit: 'inch' }, context());
    expect((await session.setUnit({ unit: 'mm' }, context())).mesh.positions).toBe(base);
    // The control: rescaled back from the inch result, 12 of the 78 coordinates move.
    expect(base).toHaveLength(78);
    expect(differing(inch.mesh.positions.map((x) => x * (UNIT_SCALE.mm / UNIT_SCALE.inch)), base)).toBe(12);
  });

  it('keeps the solid flags and the report through a unit change', async () => {
    const session = createSession();
    const loaded = await session.load({ file: fileOf(binaryStl(await open())), name: 'open.stl' }, context());
    const cm = await session.setUnit({ unit: 'cm' }, context());
    expect(cm.bodies).toEqual(loaded.bodies);
    expect(cm.report).toBe(loaded.report);
  });

  it('rebuilds the body properties from a model main holds, over the model a resync replaces', async () => {
    const first = createSession();
    const model = await first.load({ file: await twoBodiesObj(), name: 'twoBodies.obj' }, context());
    // The worker a resync corrects: another file, in inches.
    const second = createSession();
    await second.load({ file: fileOf(binaryStl(await soup())), name: 'soup.stl' }, context());
    await second.setUnit({ unit: 'inch' }, context());
    const copy = structuredClone(model);
    expect(await second.load({ model: copy }, context())).toBe(copy);
    expect(second.state()).toEqual(first.state());
    expect(second.state()?.basePositions).toBe(copy.mesh.positions);
    expect(second.state()?.baseScale).toBe(1);
    const cm = await second.setUnit({ unit: 'cm' }, context());
    expectClose(extents(cm.bbox), [1500, 200, 600], 9);
    expect(cm.volume).toBeCloseTo(1.28e8, 0);
  });

  it('takes a replayed model’s positions and unit as its base: back to mm is exact only to float32 (§6.1)', async () => {
    const first = createSession();
    const loaded = await first.load({ file: fileOf(binaryStl(await soup())), name: 'soup.stl' }, context());
    const inch = await first.setUnit({ unit: 'inch' }, context());
    const second = createSession();
    await second.load({ model: structuredClone(inch) }, context());
    expect(second.state()?.baseScale).toBe(25.4);
    const mm = await second.setUnit({ unit: 'mm' }, context());
    expect(mm.unit.applied).toBe('mm');
    expectClose(extents(mm.bbox), extents(loaded.bbox), 4);
    expect(differing(mm.mesh.positions, loaded.mesh.positions)).toBe(12);
  });

  it('builds a proxy above proxyAbove triangles after the solid check, and scales it with the unit', async () => {
    const cube = (): ArrayBuffer => fileOf(binaryStl(gridCube(1, 10)));
    expect((await createSession({ proxyAbove: 12 }).load({ file: cube(), name: 'cube.stl' }, context())).proxy).toBeNull();

    // Every pace point a check: renderProxy's three on 8 vertices and 12 triangles, then load's own.
    const session = createSession({ proxyAbove: 11, pacer: (tick) => tick });
    const ctx = context();
    const loaded = await session.load({ file: cube(), name: 'cube.stl' }, ctx);
    expect(ctx.stages).toEqual(['parse', 'weld', 'repair', 'solid', 'proxy']);
    expect(ctx.checksIn('proxy')).toBe(4);
    const proxy = loaded.proxy;
    expect(proxy?.ranges).toEqual([{ triStart: 0, triCount: 12 }]);
    expect(proxy?.positions).toHaveLength(24);

    const inch = await session.setUnit({ unit: 'inch' }, context());
    expect(inch.proxy?.indices).toBe(proxy?.indices);
    expect(inch.proxy?.positions).toEqual(proxy?.positions.map((x) => x * 25.4));
    expect((await session.setUnit({ unit: 'mm' }, context())).proxy?.positions).toBe(proxy?.positions);

    // A replayed model's proxy is the base its unit changes scale.
    const replayed = createSession({ proxyAbove: 11 });
    await replayed.load({ model: inch }, context());
    const mm = await replayed.setUnit({ unit: 'mm' }, context());
    expect(mm.proxy?.indices).toBe(proxy?.indices);
    expect(mm.proxy?.positions).toEqual(inch.proxy?.positions.map((x) => x / 25.4));

    // Each repaired body reaches the proxy: one run each.
    const two = await createSession({ proxyAbove: 23 }).load({ file: await twoBodiesObj(), name: 'twoBodies.obj' }, context());
    expect(two.proxy?.ranges).toEqual([
      { triStart: 0, triCount: 12 },
      { triStart: 12, triCount: 12 },
    ]);

    // The proxy is the repaired model's: soup and a degenerate triangle out at x = 3000, then a cube, so repair
    // drops 11 degenerate triangles, flips 2 and fills 2 holes. The parsed bbox, 3 m wide, would merge cells, and
    // the parsed bodies would start the cube's run at 53, not 48.
    const broken = await soup();
    const F = broken.positions.length / 3;
    const farSoup = { positions: Float32Array.from([...broken.positions, 3000, 0, 0]), indices: Uint32Array.from([...broken.indices, 0, 0, F]) };
    const parts = [
      { name: 'Soup', triStart: 0 },
      { name: 'Cube', triStart: farSoup.indices.length / 3 },
    ];
    const mendedFile = fileOf(objFile(join(farSoup, translated(gridCube(1, 10), [200, 0, 0])), parts));
    const mended = await createSession({ proxyAbove: 1 }).load({ file: mendedFile, name: 'far.obj' }, context());
    expect(mended.report).toMatchObject({ degenerate: 11, flipped: 2, holesFilled: 2 });
    expect([parts[1]?.triStart, mended.bodies[1]?.triStart]).toEqual([53, 48]);
    expect(mended.proxy?.ranges).toEqual([
      { triStart: 0, triCount: 48 },
      { triStart: 48, triCount: 12 },
    ]);
    expect(mended.proxy).toEqual(await renderProxy(mended.mesh, mended.bodies, mended.bbox, async () => {}));

    // A proxy that keeps no triangle is dropped: two 0.3 mm cubes 1 m apart each fall within one cell (proxy.test).
    const tiny = gridCube(1, 0.3);
    const far = objFile(join(tiny, translated(tiny, [1000, 0, 0])), [
      { name: 'A', triStart: 0 },
      { name: 'B', triStart: 12 },
    ]);
    const farCtx = context();
    expect((await createSession({ proxyAbove: 23 }).load({ file: fileOf(far), name: 'far.obj' }, farCtx)).proxy).toBeNull();
    expect(farCtx.stages.at(-1)).toBe('proxy');
  });

  it('refuses setUnit and setBodies without a model', async () => {
    const session = createSession();
    const refused = { code: 'internal', message: 'No model is loaded.' };
    await expect(settled(() => session.setUnit({ unit: 'inch' }, context()))).rejects.toMatchObject(refused);
    await expect(settled(() => session.setBodies({ included: [true] }, context()))).rejects.toMatchObject(refused);
  });

  it('analyses the included bodies only (TODO L3 sub-note 10)', async () => {
    const session = createSession();
    await session.load({ file: await twoBodiesObj(), name: 'twoBodies.obj' }, context());
    // Both: the slab's back and the box's, coplanar at y = −10.
    const both = await session.back({}, context());
    expect(both.candidates[0]).toMatchObject({ plane: { n: [0, -1, 0], d: 10 }, contactArea: 6400 });
    await session.setBodies({ included: [false, true] }, context());
    // The box alone: six 400 mm² faces; its bottom wins by bed.
    const boxOnly = await session.back({}, context());
    expect(boxOnly.candidates[0]).toMatchObject({ plane: { n: [0, 0, -1], d: 10 }, contactArea: 400, fit: 1 });
    expect(boxOnly.candidates.every((c) => c.contactArea === 400)).toBe(true);
  });

  it('analyses the positions at the applied unit: inches, then inch', async () => {
    const session = createSession();
    await session.load({ file: fileOf(binaryStl(await inches())), name: 'inches.stl' }, context());
    const asMm = await session.back({}, context());
    expect(asMm.candidates[0]?.contactArea).toBeCloseTo(6000 / 25.4 ** 2, 2);
    expect(asMm.candidates[0]?.fit).toBe(0);
    await session.setUnit({ unit: 'inch' }, context());
    const ctx = context();
    const asInch = await session.back({}, ctx);
    expect(Math.abs((asInch.candidates[0]?.contactArea ?? 0) - 6000) / 6000).toBeLessThan(1e-3);
    expect(asInch.candidates[0]).toMatchObject({ plane: { n: [0, -1, 0] }, fit: 3 });
    // The hull planes and their measures, then the BVH and the opening analysis (§6.6).
    expect(ctx.stages).toEqual(['candidates', 'cavity']);
  });

  it('changes nothing in the session, and stops at any of its checks', async () => {
    const session = createSession({ pacer: (tick) => tick });
    await session.load({ file: fileOf(binaryStl(await binOnPlate())), name: 'binOnPlate.stl' }, context());
    const before = session.state();
    // Counted on a session of its own: an analysis that ends keeps its BVH (§6.6), so the next one has fewer checks; a
    // cancelled one keeps nothing, so every check of the first analysis is swept here.
    const probe = createSession({ pacer: (tick) => tick });
    await probe.load({ file: fileOf(binaryStl(await binOnPlate())), name: 'binOnPlate.stl' }, context());
    const counting = context();
    const answer = await probe.back({}, counting);
    expect(counting.checks()).toBeGreaterThan(5);
    expect(counting.checksIn('cavity')).toBeGreaterThan(5);
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(session.back({}, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
    }
    const first = context();
    expect(await session.back({}, first)).toEqual(answer);
    expect(first.checks()).toBe(counting.checks());
    expect(session.state()).toBe(before);
    // With the BVH kept, the second analysis is shorter and stops at any of its checks too.
    const again = context();
    expect(await session.back({}, again)).toEqual(answer);
    expect(again.checks()).toBeLessThan(counting.checks());
    for (let k = 1; k <= again.checks(); k++) {
      await expect(session.back({}, context(k)), `check ${k} with the BVH kept`).rejects.toMatchObject({ code: 'cancelled' });
    }
    expect(await session.back({}, context())).toEqual(answer);
  });

  it('refuses analyze.back without a model', async () => {
    await expect(settled(() => createSession().back({}, context()))).rejects.toMatchObject({ code: 'internal' });
  });

  it('analyze.up and session.setFrame on slab: the frame is kept until the model changes (MVP1)', async () => {
    const session = createSession({ pacer: (tick) => tick });
    await session.load({ file: fileOf(binaryStl(await slab())), name: 'slab.stl' }, context());
    const plane = { n: [0, -1, 0] as Vec3, d: 10 };
    const before = session.state();
    const upCtx = context();
    const up = await session.up({ plane }, upCtx);
    expect(session.state()).toBe(before);
    // No analyze.back ran in this session (a respawn replays load and setFrame only): analyze.up runs the opening
    // analysis itself, under its own stage, once; the next call reads what it kept.
    expect(upCtx.stages).toEqual(['up', 'cavity']);
    const second = context();
    expect(await session.up({ plane }, second)).toEqual(up);
    expect(second.stages).toEqual(['up']);
    expect(up.candidates[0]?.u.map((x) => x + 0)).toEqual([0, 0, 1]);
    // Cancelled at any check, setFrame keeps no frame: in a session that has analysed nothing (a respawn's replay),
    // where it builds the BVH, and in this one, which kept analyze.up's.
    const counting = context();
    const mount = await createSessionWithSlab().then((s) => s.setFrame({ plane, upM: [0, 0, 1], pad: null }, counting));
    const replayed = await createSessionWithSlab();
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(replayed.setFrame({ plane, upM: [0, 0, 1], pad: null }, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(replayed.state()?.mount).toBeNull();
    }
    const kept = context();
    const analysed = await createSessionWithSlab();
    await analysed.up({ plane }, context());
    expect(await analysed.setFrame({ plane, upM: [0, 0, 1], pad: null }, kept)).toEqual(mount);
    expect(kept.checks()).toBeLessThan(counting.checks());
    for (let k = 1; k <= kept.checks(); k++) {
      await expect(session.setFrame({ plane, upM: [0, 0, 1], pad: null }, context(k)), `check ${k} with the BVH kept`).rejects.toMatchObject({ code: 'cancelled' });
      expect(session.state()?.mount).toBeNull();
    }
    const frameCtx = context();
    expect(await session.setFrame({ plane, upM: [0, 0, 1], pad: null }, frameCtx)).toEqual(mount);
    expect(frameCtx.stages).toEqual(['frame']);
    expect(session.state()?.mount).toEqual(mount);
    expect(mount).toMatchObject({ size: { w: 100, h: 60, depth: 20 }, contactRect: { x0: -50, z0: -30, x1: 50, z1: 30 } });
    // The applied unit changes nothing; another unit, a body change and a load each drop the frame.
    await session.setUnit({ unit: 'mm' }, context());
    expect(session.state()?.mount).toEqual(mount);
    await session.setUnit({ unit: 'cm' }, context());
    expect(session.state()?.mount).toBeNull();
    await session.setFrame({ plane: { n: [0, -1, 0], d: 100 }, upM: [0, 0, 1], pad: null }, context());
    await session.setBodies({ included: [true] }, context());
    expect(session.state()?.mount).toBeNull();
    await session.setFrame({ plane, upM: [0, 0, 1], pad: null }, context());
    await session.load({ model: session.current() as ModelData }, context());
    expect(session.state()?.mount).toBeNull();
  });

  it('place.suggest and build.preview answer on the frame the session holds, and refuse any other (L4a1)', async () => {
    const plane = { n: [0, -1, 0] as Vec3, d: 10 };
    const frame = { plane, upM: [0, 0, 1] as Vec3 };
    const req = { systemId: 'skadis', connectorId: 'auto', attach: 'auto' as const, params: {}, frame };
    await expect(settled(() => createSession().suggest(req, context()))).rejects.toMatchObject({ code: 'internal' });
    const session = await createSessionWithSlab();
    await expect(settled(() => session.suggest(req, context()))).rejects.toMatchObject({ code: 'internal', message: 'No mount frame is set.' });
    const mount = await session.setFrame({ ...frame, pad: null }, context());
    const before = session.state();
    const ctx = context();
    const result = await session.suggest(req, ctx);
    expect(ctx.stages).toEqual(['place']);
    expect(session.state()).toBe(before);
    const top = result.suggestions[0];
    // Card 1 is the first style that fits (§6.8 step 5): Balanced, in the highest row (§11.2's slab golden).
    expect(top?.patternId).toBe('balanced');
    expect(top?.placement.t).toEqual([20, 7.5]);
    // A structured clone of the frame names the same mount; a frame that differs in a bit does not.
    expect(await session.suggest(structuredClone(req), context())).toEqual(result);
    const stale = { ...req, frame: { ...frame, upM: [0, 0, 1 - 2 ** -52] as Vec3 } };
    await expect(settled(() => session.suggest(stale, context()))).rejects.toMatchObject({ code: 'internal', message: 'The mount frame has changed.' });
    const previewCtx = context();
    const preview = await session.preview({ frame, placement: top?.placement as NonNullable<typeof top>['placement'] }, previewCtx);
    expect(previewCtx.stages).toEqual(['connectors']);
    expect(preview.removed).toBeNull();
    expect(preview.connectors.indices.length).toBeGreaterThan(0);
    expect(mount.frame.planeM).toEqual(plane);
    // A unit change drops the mount: both refuse until a new frame is set.
    await session.setUnit({ unit: 'cm' }, context());
    await expect(settled(() => session.suggest(req, context()))).rejects.toMatchObject({ code: 'internal' });
    await expect(settled(() => session.preview({ frame, placement: top?.placement as NonNullable<typeof top>['placement'] }, context()))).rejects.toMatchObject({ code: 'internal' });
  });

  it('pick.ray: the first included triangle along a ray, as brute force finds it, rebuilt per model state (MVP2)', async () => {
    const session = await createSessionWithSlab();
    const hit = await session.ray({ originM: [10, -100, 5], dirM: [0, 1, 0] }, context());
    const model = session.current() as ModelData;
    expect(hit).toMatchObject({ pointM: [10, -10, 5], groupId: null });
    expect(model.mesh.indices.slice(3 * (hit?.tri ?? 0), 3 * (hit?.tri ?? 0) + 3).every((q) => model.mesh.positions[3 * q + 1] === -10)).toBe(true);
    expect(await session.ray({ originM: [10, -100, 500], dirM: [0, 1, 0] }, context())).toBeNull();
    // Seeded rays toward the slab against every triangle.
    const { positions: P, indices: I } = model.mesh;
    let seed = 7;
    const rand = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let k = 0; k < 200; k++) {
      const o: Vec3 = [200 * rand(), 200 * rand(), 200 * rand()];
      const target: Vec3 = [60 * rand(), 15 * rand(), 40 * rand()];
      const d: Vec3 = [target[0] - o[0], target[1] - o[1], target[2] - o[2]];
      let [best, tri] = [Infinity, -1];
      for (let t = 0; t < I.length / 3; t++) {
        const at = intersect(P, I, t, o, d)?.t ?? Infinity;
        if (at < best) [best, tri] = [at, t];
      }
      const got = await session.ray({ originM: o, dirM: d }, context());
      if (best === Infinity) {
        expect(got).toBeNull();
        continue;
      }
      // Two triangles of a face meet on its diagonal: a hit there may name either, at the same point.
      expect(got && triNormal(model.mesh, got.tri)).toEqual(triNormal(model.mesh, tri));
      for (let k = 0; k < 3; k++) expect(got?.pointM[k]).toBeCloseTo((o[k] ?? 0) + best * (d[k] ?? 0), 6);
    }
    // A unit change moves every position: the next ray reads the new ones.
    await session.setUnit({ unit: 'cm' }, context());
    expect((await session.ray({ originM: [10, -1000, 5], dirM: [0, 1, 0] }, context()))?.pointM).toEqual([10, -100, 5]);
    // An excluded body is not hit.
    await session.load({ file: await twoBodiesObj(), name: 'twoBodies.obj' }, context());
    const both = session.current() as ModelData;
    const [slabBody, box] = [both.bodies[0], both.bodies[1]];
    if (!slabBody || !box) throw new Error('two bodies expected');
    const centreOf = (b: typeof box): Vec3 => {
      const { positions: Q, indices: J } = both.mesh;
      const c: Vec3 = [0, 0, 0];
      for (let t = b.triStart; t < b.triStart + b.triCount; t++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) c[k] = (c[k] ?? 0) + (Q[3 * (J[3 * t + j] ?? 0) + k] ?? 0) / (3 * b.triCount);
      return c;
    };
    // A ray from in front through the box's centre: with both included it may hit either; with the slab excluded, the box.
    const c = centreOf(box);
    await session.setBodies({ included: [false, true] }, context());
    const onBox = await session.ray({ originM: [c[0], -1000, c[2]], dirM: [0, 1, 0] }, context());
    expect(onBox?.tri).toBeGreaterThanOrEqual(box.triStart);
    expect(onBox?.tri).toBeLessThan(box.triStart + box.triCount);
    // Through the slab's centre with the slab excluded: the slab is not hit.
    const s0 = centreOf(slabBody);
    const throughSlab = await session.ray({ originM: [s0[0], -1000, s0[2]], dirM: [0, 1, 0] }, context());
    if (throughSlab) expect(throughSlab.tri).toBeGreaterThanOrEqual(box.triStart);
  });

  it("analyze.planeAt: a hull face's candidate, and the support plane for a recessed face (MVP2)", async () => {
    const session = await createSessionWithSlab();
    const { candidates } = await session.back({}, context());
    const model = session.current() as ModelData;
    const { positions: P, indices: I } = model.mesh;
    const onFace = (y: number): number => {
      for (let t = 0; t < I.length / 3; t++) if ([0, 1, 2].every((j) => P[3 * (I[3 * t + j] ?? 0) + 1] === y)) return t;
      throw new Error(`no triangle at y = ${y}`);
    };
    const picked = await session.planeAt({ tri: onFace(-10), pointM: [0, -10, 0] }, context());
    const hull = candidates.find((c) => c.plane.n[1] === -1);
    expect(picked).toMatchObject({ source: 'picked', plane: { n: [0, -1, 0], d: 10 }, contactArea: hull?.contactArea, fit: hull?.fit, twinOf: null });
    expect(picked.score).toBeCloseTo(hull?.score ?? NaN, 12);
    // A fresh worker (a replay) has no basis from analyze.back, and computes the same.
    const replayed = createSession();
    await replayed.load({ model }, context());
    expect((await replayed.planeAt({ tri: onFace(-10), pointM: [0, -10, 0] }, context())).score).toBeCloseTo(picked.score, 12);
    await expect(settled(() => createSession().planeAt({ tri: 0, pointM: [0, 0, 0] }, context()))).rejects.toMatchObject({ code: 'internal' });

    // A pocket 5 mm deep in the −Y face: a click on its floor gives the face's support plane, not the floor's.
    const dented = createSession();
    const mesh = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 20, 60], true)).subtract(keep(Manifold.cube([40, 10, 20], true).translate([0, -10, 0])))));
    await dented.load({ file: fileOf(binaryStl(mesh)), name: 'dented.stl' }, context());
    const m = dented.current() as ModelData;
    let floor = -1;
    for (let t = 0; t < m.mesh.indices.length / 3 && floor < 0; t++) {
      if ([0, 1, 2].every((j) => m.mesh.positions[3 * (m.mesh.indices[3 * t + j] ?? 0) + 1] === -5)) floor = t;
    }
    expect(floor).toBeGreaterThanOrEqual(0);
    const fromFloor = await dented.planeAt({ tri: floor, pointM: [0, -5, 0] }, context());
    expect(fromFloor.plane).toEqual({ n: [0, -1, 0], d: 10 });
    expect(fromFloor.contactArea).toBeCloseTo(6000 - 800, 6);
  });

  it('refuses analyze.up and session.setFrame without a model', async () => {
    const plane = { n: [0, -1, 0] as Vec3, d: 10 };
    await expect(settled(() => createSession().up({ plane }, context()))).rejects.toMatchObject({ code: 'internal' });
    await expect(settled(() => createSession().setFrame({ plane, upM: [0, 0, 1], pad: null }, context()))).rejects.toMatchObject({ code: 'internal' });
  });
});

// The opening analysis as it ships (§6.6, §6.7): analyze.back with the cavity provider, analyze.up with the row's own
// opening. test/unit/backFace.test.ts calls `backFaces` without the provider, so it pins the no-opening path only.
describe('workers/session: the way up first, then the side (§6.6)', () => {
  const Z: Vec3 = [0, 0, 1];
  const [, , , UPSIDE_DOWN, ON_SIDE] = POSES as [never, never, never, (typeof POSES)[number], (typeof POSES)[number]];
  const loaded = async (mesh: Pick<ModelData['mesh'], 'positions' | 'indices'>, options?: Parameters<typeof createSession>[0]) => {
    const session = createSession(options);
    await session.load({ file: fileOf(binaryStl(mesh as ModelData['mesh'])), name: 'part.stl' }, context());
    return session;
  };

  it('binOnPlate: the plate’s back first, its twin, a bin wall, the bottom; sure, and the stages are candidates, cavity', async () => {
    const session = await loaded(await binOnPlate());
    const ctx = context();
    const { candidates, confidence } = await session.back({}, ctx);
    expect(ctx.stages).toEqual(['candidates', 'cavity']);
    expect(candidates.map((c) => [tidy(c.plane.n), c.plane.d, c.fit, Math.round(c.contactArea)])).toEqual([
      [[0, -1, 0], 4, 3, 14400],
      [[0, 1, 0], 60, 3, 5600],
      [[0, 0, -1], 60, 0, 480],
    ]);
    expect(candidates.map((c) => c.seat)).toEqual([true, true, false].map((wall) => ({ opening: [0, 0, 1], sure: true, wall })));
    expect(candidates.map((c) => c.twinOf)).toEqual([null, null, null]);
    expect(candidates.map((c) => c.terms.openMul)).toEqual([1, 1, 0.05]);
    // The walls at (fit + A / maxA) / 4; the bottom at S_back · openMul.
    expect(candidates[0]?.score).toBe(1);
    expect(candidates[1]?.score).toBeCloseTo((3 + 5600 / 14400) / 4, 12);
    expect(candidates[2]?.score).toBeLessThan(0.01);
    expect(confidence).toBe(1);
    const up = await session.up({ plane: candidates[0]?.plane ?? { n: Z, d: 0 } }, context());
    expect(up.candidates.map((c) => tidy(c.u))).toEqual([[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]);
    expect(up).toMatchObject({ confidence: 1, opening: true });
    expect(up.candidates[0]?.terms.gOpen).toBeCloseTo(0.904, 3);
    // On the bottom the opening has no projection: the file's up, gOpen 0, and no `opening`.
    const under = await session.up({ plane: candidates[2]?.plane ?? { n: Z, d: 0 } }, context());
    expect(under.opening).toBeUndefined();
    expect(under.candidates.every((c) => c.terms.gOpen === 0)).toBe(true);
    expect(tidy(under.candidates[0]?.u)).toEqual([0, 1, 0]);
  });

  it('binOnPlate and a tall cup, upside-down and on their side in the file: up is the opening', async () => {
    for (const [name, mesh] of [['binOnPlate', await binOnPlate()], ['cup', await cup()]] as const) {
      for (const pose of [UPSIDE_DOWN, ON_SIDE]) {
        const what = `${name} ${pose.name}`;
        const session = await loaded(posed(mesh as ModelData['mesh'], pose.R, pose.t));
        const { candidates } = await session.back({}, context());
        const first = candidates[0];
        expect(first?.seat?.wall, what).toBe(true);
        expect(tidy(natural(pose.R, first?.seat?.opening ?? [0, 0, 0])), what).toEqual([0, 0, 1]);
        // The bin hangs by its plate in any pose. The cup on its side is a deep box lying down: it asks, a wall first.
        if (name === 'binOnPlate') expect([tidy(natural(pose.R, first?.plane.n ?? [0, 0, 0])), first?.seat?.sure], what).toEqual([[0, -1, 0], true]);
        else expect([Math.abs(natural(pose.R, first?.plane.n ?? [0, 0, 1])[2]) < 1e-6, first?.seat?.sure], what).toEqual([true, pose === UPSIDE_DOWN]);
        const up = await session.up({ plane: first?.plane ?? { n: Z, d: 0 } }, context());
        expect(tidy(natural(pose.R, up.candidates[0]?.u ?? [0, 0, 0])), what).toEqual([0, 0, 1]);
        expect(up, what).toMatchObject({ confidence: 1, opening: true });
        // Against the file: its +Z is the opening's opposite, or square to it.
        expect(up.candidates[0]?.terms.gPrior, what).toBeCloseTo(pose === UPSIDE_DOWN ? -1 : 0, 6);
      }
    }
  });

  it('a tray and a round cup turned 17° about X and 23° about Z, the file’s axes where they were: sure, up the opening', async () => {
    const R = turned(17, 23);
    // The cup's hull keeps 12 planes of its 66, so the directions the cavity is read along change with the pose.
    for (const [name, mesh] of [['tray', await tray()], ['cup', await cup()]] as const) {
      const session = await loaded(placed(mesh, R));
      const { candidates, confidence } = await session.back({}, context());
      const first = candidates[0];
      expect(first?.seat, name).toMatchObject({ sure: true, wall: true });
      expect(confidence, name).toBe(1);
      const opening = rot(R, Z);
      first?.seat?.opening.forEach((x, k) => expect(x, `${name} opening ${k}`).toBeCloseTo(opening[k] ?? NaN, 5));
      const wall = natural(R, first?.plane.n ?? [0, 0, 1]);
      if (name === 'tray') expect(Math.abs(wall[1]), name).toBeCloseTo(1, 5);
      else expect(Math.abs(wall[2]), name).toBeLessThan(1e-5);
      const up = await session.up({ plane: first?.plane ?? { n: Z, d: 0 } }, context());
      up.candidates[0]?.u.forEach((x, k) => expect(x, `${name} up ${k}`).toBeCloseTo(opening[k] ?? NaN, 5));
      expect(up.opening, name).toBe(true);
    }
  });

  it('gussetShelf: each of the first two rows gets its own opening as up', async () => {
    const session = await loaded(await gussetShelf());
    const { candidates } = await session.back({}, context());
    const [first, second] = candidates;
    expect([first, second].map((c) => [tidy(c?.plane.n), tidy(c?.seat?.opening), c?.seat?.sure])).toEqual([[[0, -1, 0], [0, 0, 1], true], [[0, 0, -1], [0, 1, 0], true]]);
    for (const row of [first, second]) {
      const up = await session.up({ plane: row?.plane ?? { n: Z, d: 0 } }, context());
      expect(tidy(up.candidates[0]?.u)).toEqual(tidy(row?.seat?.opening));
      expect(up.opening).toBe(true);
    }
    // Upside-down in the file the openings are +Y and the slope over the cheeks, and the second row is a cheek with
    // the slope up. The first opening has a projection on a cheek too: only the row's own opening gives the slope.
    const SLOPE = [0, 0.471652, 0.881785];
    const turned = await loaded(posed((await gussetShelf()) as ModelData['mesh'], UPSIDE_DOWN.R, UPSIDE_DOWN.t));
    const cheek = (await turned.back({}, context())).candidates[1];
    expect([Math.abs(natural(UPSIDE_DOWN.R, cheek?.plane.n ?? Z)[0]), tidy(natural(UPSIDE_DOWN.R, cheek?.seat?.opening ?? Z)), cheek?.seat?.sure]).toEqual([1, SLOPE, false]);
    const slope = await turned.up({ plane: cheek?.plane ?? { n: Z, d: 0 } }, context());
    expect(tidy(natural(UPSIDE_DOWN.R, slope.candidates[0]?.u ?? Z))).toEqual(SLOPE);
    expect(slope.opening).toBe(true);
  });

  it('a side that is not a row takes the first opening with a projection on it; one along the opening takes the file’s up', async () => {
    const session = await loaded(await tray());
    const { candidates } = await session.back({}, context());
    expect(candidates.map((c) => tidy(c.plane.n))).toEqual([[0, -1, 0], [0, 1, 0], [-1, 0, 0], [0, 0, -1]]);
    // The +X wall is the fourth wall, not listed.
    const side = await session.up({ plane: { n: [1, 0, 0], d: 200 } }, context());
    expect(tidy(side.candidates[0]?.u)).toEqual([0, 0, 1]);
    expect(side.opening).toBe(true);
    // The rim's plane: the opening is its normal.
    const rim = await session.up({ plane: { n: [0, 0, 1], d: 30 } }, context());
    expect(rim.opening).toBeUndefined();
    expect(tidy(rim.candidates[0]?.u)).toEqual([0, 1, 0]);
    expect(rim.candidates.every((c) => c.terms.gOpen === 0)).toBe(true);
  });

  it('analyze.up in a session that kept nothing (a respawn replays load and setFrame) gives the same up', async () => {
    for (const [name, mesh, row] of [
      ['binOnPlate upside-down', posed((await binOnPlate()) as ModelData['mesh'], UPSIDE_DOWN.R, UPSIDE_DOWN.t), 0],
      ['gussetShelf, the second row', await gussetShelf(), 1],
      // Its second row is a cheek with the slope up; the first opening (+Y) has a projection on it too.
      ['gussetShelf upside-down, the second row', posed((await gussetShelf()) as ModelData['mesh'], UPSIDE_DOWN.R, UPSIDE_DOWN.t), 1],
      ['tray, the bottom', await tray(), 3],
      ['slab', await slab(), 0],
    ] as const) {
      const session = await loaded(mesh);
      const plane = (await session.back({}, context())).candidates[row]?.plane ?? { n: Z, d: 0 };
      const ctx = context();
      const up = await session.up({ plane }, ctx);
      expect(ctx.stages, name).toEqual(['up']);
      const respawned = await loaded(mesh);
      const again = context();
      expect(await respawned.up({ plane }, again), name).toEqual(up);
      expect(again.stages, name).toEqual(['up', 'cavity']);
      // A new model object drops what was kept: the applied unit again changes nothing, another unit does.
      await session.setUnit({ unit: 'mm' }, context());
      const same = context();
      await session.up({ plane }, same);
      expect(same.stages, name).toEqual(['up']);
      await session.setUnit({ unit: 'cm' }, context());
      const other = context();
      await session.up({ plane: { n: plane.n, d: plane.d * 10 } }, other);
      expect(other.stages, name).toEqual(['up', 'cavity']);
    }
  });

  it('analyze.up stops at any of its checks, with the opening analysis to run and with it kept', async () => {
    const mesh = posed((await binOnPlate()) as ModelData['mesh'], ON_SIDE.R, ON_SIDE.t);
    const pacer = { pacer: (tick: () => Promise<void>) => tick };
    const probe = await loaded(mesh, pacer);
    const plane = (await probe.back({}, context())).candidates[0]?.plane ?? { n: Z, d: 0 };
    const kept = context();
    const up = await probe.up({ plane }, kept);
    const session = await loaded(mesh, pacer);
    const cold = context();
    expect(await (await loaded(mesh, pacer)).up({ plane }, cold)).toEqual(up);
    expect(cold.checks()).toBeGreaterThan(kept.checks());
    expect(cold.checksIn('cavity')).toBeGreaterThan(5);
    for (let k = 1; k <= cold.checks(); k++) await expect(session.up({ plane }, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
    expect(await session.up({ plane }, context())).toEqual(up);
    for (let k = 1; k <= kept.checks(); k++) await expect(session.up({ plane }, context(k)), `check ${k}, kept`).rejects.toMatchObject({ code: 'cancelled' });
    expect(await session.up({ plane }, context())).toEqual(up);
  });
});

// Removing the connectors a part already has (DESIGN §8.3): the session ops over analysis/surface.ts and
// build/removeMount.ts. The numbers in the names are the R1a1 plan's acceptance items.
describe('workers/session: the removal ops (§8.3)', () => {
  const BACK = { n: [0, -1, 0] as Vec3, d: 10 };
  const paced = { pacer: (tick: () => Promise<void>) => tick };
  /** A body's triangles as coordinates, nine per triangle. */
  const coordsOf = (model: ModelData, body: number): number[] => {
    const { triStart, triCount } = model.bodies[body] as ModelData['bodies'][number];
    return [...model.mesh.indices.subarray(3 * triStart, 3 * (triStart + triCount))].flatMap((v) => [...model.mesh.positions.subarray(3 * v, 3 * v + 3)]);
  };
  async function hooked(options = {}) {
    const session = createSession(options);
    const loaded = await session.load({ file: fileOf(binaryStl(await withOldHooks())), name: 'hooked.stl' }, context());
    return { session, loaded };
  }
  /** `withOldHooks` as body Slab and `second` as body Box, loaded from an OBJ. */
  async function withSecond(second: ModelData['mesh']) {
    const first = await withOldHooks();
    const session = createSession();
    const file = objFile(join(first, second), [{ name: 'Slab', triStart: 0 }, { name: 'Box', triStart: first.indices.length / 3 }]);
    const loaded = await session.load({ file: fileOf(file), name: 'two.obj' }, context());
    return { session, loaded };
  }

  it('analyze.surfaces, analyze.surfaceAt and build.removal answer and change nothing', async () => {
    for (const op of [(s: ReturnType<typeof createSession>) => s.surfaces({}, context()), (s: ReturnType<typeof createSession>) => s.surfaceAt({ tri: 0 }, context()), (s: ReturnType<typeof createSession>) => s.removal({ plane: BACK }, context())]) {
      await expect(settled(() => op(createSession()))).rejects.toMatchObject({ code: 'internal', message: 'No model is loaded.' });
    }
    const { session, loaded } = await hooked();
    await session.setFrame({ plane: { n: [0, -1, 0], d: 20.6 }, upM: [0, 0, 1], pad: null }, context());
    const before = session.state();
    const listCtx = context();
    const list = await session.surfaces({}, listCtx);
    expect(listCtx.stages).toEqual(['detect']);
    expect(list).toHaveLength(1);
    expect(list[0]?.plane).toEqual(BACK);
    expect(list[0]?.area).toBeCloseTo(5816, 3);
    expect(list[0]?.depth).toBeCloseTo(10.6, 5);

    // The triangle a ray at the wall hits gives the same surface; a ray at a peg's tip gives the tips.
    const wall = await session.ray({ originM: [0, -100, 0], dirM: [0, 1, 0] }, context());
    const atCtx = context();
    expect(await session.surfaceAt({ tri: wall?.tri ?? -1 }, atCtx)).toEqual(list[0]);
    expect(atCtx.stages).toEqual(['detect']);
    const tip = await session.ray({ originM: [40, -100, 20], dirM: [0, 1, 0] }, context());
    expect((await session.surfaceAt({ tri: tip?.tri ?? -1 }, context()))?.plane.d).toBeCloseTo(20.6, 5);
    for (const tri of [-1, loaded.mesh.indices.length / 3]) await expect(settled(() => session.surfaceAt({ tri }, context())), `tri ${tri}`).rejects.toMatchObject({ code: 'internal' });

    const previewCtx = context();
    const preview = await session.removal({ plane: BACK }, previewCtx);
    expect(previewCtx.stages).toEqual(['boolean']);
    expect(preview).toMatchObject({ plane: BACK, pieces: 4, blocked: null });
    expect(preview.depth).toBeCloseTo(10.6, 5);
    expect(preview.removed?.indices.length).toBe(3 * 48);
    expect(bufferProblems(preview.removed as ModelData['mesh'])).toEqual([]);
    // A refusal is an answer, with nothing to draw.
    expect(await session.removal({ plane: { n: [0, -1, 0], d: 0 } }, context())).toEqual({ plane: { n: [0, -1, 0], d: 0 }, removed: null, pieces: 0, depth: 20.600000381469727, blocked: 'too-much' });
    expect(await session.removal({ plane: { n: [0, -1, 0], d: 20.6 } }, context())).toMatchObject({ removed: null, pieces: 0, blocked: 'nothing' });
    // None of it changed the session: the same state object, its mount kept.
    expect(session.state()).toBe(before);
    expect(session.state()?.mount).not.toBeNull();
    expect(liveHandles()).toBe(0);

    // A triangle of a body that is left out is not a surface to mark, and the list reads the included bodies only.
    const two = await withSecond(translated(gridCube(1, 20), [0, -40, 0]));
    expect((await two.session.removal({ plane: BACK }, context())).blocked).toBe('removes-body');
    await two.session.setBodies({ included: [true, false] }, context());
    await expect(settled(() => two.session.surfaceAt({ tri: two.loaded.bodies[1]?.triStart ?? -1 }, context()))).rejects.toMatchObject({ code: 'internal' });
    expect(await two.session.surfaces({}, context())).toEqual(list);
    expect((await two.session.removal({ plane: BACK }, context())).pieces).toBe(4);
  });

  it('the removal ops stop at any of their checks', async () => {
    type S = ReturnType<typeof createSession>;
    const ops: [string, (session: S, ctx: OpContext) => Promise<unknown>][] = [
      ['surfaces', async (session, ctx) => session.surfaces({}, ctx)],
      ['surfaceAt', async (session, ctx) => session.surfaceAt({ tri: 0 }, ctx)],
      ['removal', async (session, ctx) => session.removal({ plane: BACK }, ctx)],
    ];
    for (const [name, op] of ops) {
      // The checks of the op as it is first asked: asked again, the session reads what it kept (R1e1), with fewer.
      const counting = context();
      const answer = await op((await hooked(paced)).session, counting);
      expect(counting.checks(), name).toBeGreaterThan(2);
      for (let k = 1; k <= counting.checks(); k++) {
        // A session of its own for each check, so every one of them is met; stopped there, it answers as one never stopped.
        const { session } = await hooked(paced);
        const before = session.state();
        await expect(op(session, context(k)), `${name}, check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
        expect(liveHandles(), `${name}, check ${k}`).toBe(0);
        expect(await op(session, context()), `${name}, after check ${k}`).toEqual(answer);
        expect(session.state(), `${name}, check ${k}`).toBe(before);
      }
      // The same op on a session that answered it once: it reads what the session kept, and stops at each check it still has.
      const warm = context();
      const { session: once } = await hooked(paced);
      await op(once, context());
      await op(once, warm);
      expect(warm.checks(), `${name}, warm`).toBeGreaterThan(0);
      expect(warm.checks(), `${name}, warm`).toBeLessThanOrEqual(counting.checks());
      for (let k = 1; k <= warm.checks(); k++) {
        const { session } = await hooked(paced);
        await op(session, context());
        const before = session.state();
        await expect(op(session, context(k)), `${name}, warm, check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
        expect(liveHandles(), `${name}, warm, check ${k}`).toBe(0);
        expect(await op(session, context()), `${name}, warm, after check ${k}`).toEqual(answer);
        expect(session.state(), `${name}, warm, check ${k}`).toBe(before);
      }
    }
  });

  it('12. removeMount replaces the model', async () => {
    const { session, loaded } = await hooked();
    expect(loaded.volume).toBeCloseTo(121538.24, 1);
    expect(loaded.comM[1]).toBeLessThan(-0.1);
    const oldFrame = { plane: { n: [0, -1, 0] as Vec3, d: 20.6 }, upM: [0, 0, 1] as Vec3 };
    await session.setFrame({ ...oldFrame, pad: null }, context());
    const before = session.state();
    const ctx = context();
    const cleaned = await session.removeMount({ plane: BACK }, ctx);
    expect(ctx.stages).toEqual(['boolean', 'solid']);
    expect(session.current()).toBe(cleaned);
    expect(session.state()).not.toBe(before);
    expect(session.state()?.mount).toBeNull();
    // A new model around a new mesh: the slab again, 12 triangles on its 8 corners.
    expect(cleaned).not.toBe(loaded);
    expect(cleaned.mesh).not.toBe(loaded.mesh);
    expect(cleaned.mesh.positions).not.toBe(loaded.mesh.positions);
    expect(cleaned.mesh.indices.length / 3).toBe(12);
    expect(cleaned.mesh.positions.length / 3).toBe(8);
    expect(bufferProblems(cleaned.mesh)).toEqual([]);
    // What was cut and where: the plane of the removal, as it was asked for, in the model's millimetres (§8.3).
    expect(cleaned.removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 10 } });
    expect(cleaned.removed?.plane).not.toBe(BACK);
    expect(cleaned.bodies).toEqual([{ ...loaded.bodies[0], triStart: 0, triCount: 12, solid: true }]);
    expect(cleaned.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    expect(cleaned.volume).toBeCloseTo(120000, 3);
    expectClose(cleaned.comM, [0, 0, 0], 6);
    expect(cleaned.proxy).toBeNull();
    // The size question and the repair list are about the file: the same objects, and so deep-equal.
    expect(cleaned.unit).toBe(loaded.unit);
    expect(cleaned.report).toBe(loaded.report);
    expect(cleaned.unit).toEqual({ declared: null, applied: 'mm', scaleToMm: 1, suggestion: loaded.unit.suggestion });
    expect(cleaned.report).toEqual(loaded.report);
    expect(cleaned.format).toBe('stl');
    // The model from before is as it was (main keeps it for "Put them back", R1a2).
    expect(loaded.mesh.indices.length / 3).toBe(76);
    expect(loaded.removed).toBeUndefined();
    expect(liveHandles()).toBe(0);

    // The analysis then reads the cleaned part as it reads slab(): −Y at d 10 first, slab's score 0.885, and the
    // suggested hooks where slab's are, x = ±40.
    const back = await session.back({}, context());
    const first = back.candidates[0];
    // It was the first side anyway: the cut side's mark says so, and nothing moved.
    expect(first?.cut).toBe(0);
    expect(first?.plane.n.map((x) => x + 0)).toEqual([0, -1, 0]);
    expect(Math.abs((first?.plane.d ?? NaN) - 10)).toBeLessThan(1e-3);
    expect(Math.abs((first?.score ?? NaN) - 0.885)).toBeLessThan(0.01);
    const bare = await createSessionWithSlab();
    expect(back.candidates.map((c) => [c.plane, c.score, c.terms])).toEqual((await bare.back({}, context())).candidates.map((c) => [c.plane, c.score, c.terms]));
    const frame = { plane: BACK, upM: [0, 0, 1] as Vec3 };
    const req = { systemId: 'skadis', connectorId: 'auto', attach: 'auto' as const, params: {}, frame };
    await session.setFrame({ ...frame, pad: null }, context());
    await bare.setFrame({ ...frame, pad: null }, context());
    const [suggested, onSlab] = [await session.suggest(req, context()), await bare.suggest(req, context())];
    expect(suggested.suggestions.map((x) => x.placement)).toEqual(onSlab.suggestions.map((x) => x.placement));
    const top = suggested.suggestions[0]?.placement;
    expect(top?.t).toEqual([20, 7.5]);
    const sites = builtSites(SKADIS.lattice as Points, top as NonNullable<typeof top>);
    expect(top?.items.flatMap((item, k) => (item.role === 'primary' ? [sites[k]?.[0]] : []))).toEqual([-40, 40, -40, 40]);
    // The frame from before the removal names no mount of this model.
    await expect(settled(() => session.suggest({ ...req, frame: oldFrame }, context()))).rejects.toMatchObject({ code: 'internal', message: 'The mount frame has changed.' });
  });

  it('12. a body that is not cut comes out coordinate for coordinate, its solid flag carried', async () => {
    // The cube replaced by an open box (two triangles short): not solid at load, not crossed by the plane.
    const { positions, indices } = translated(gridCube(1, 20), [90, 0, 0]);
    const open = await withSecond({ positions, indices: indices.slice(0, 30) });
    expect(open.loaded.bodies.map((b) => b.solid)).toEqual([true, false]);
    const cleaned = await open.session.removeMount({ plane: BACK }, context());
    expect(cleaned.bodies.map((b) => [b.name, b.solid, b.triStart, b.triCount])).toEqual([['Slab', true, 0, 12], ['Box', false, 12, 10]]);
    expect(coordsOf(cleaned, 1)).toEqual(coordsOf(open.loaded, 1));
    expect([...(cleaned.mesh.bodyOfTri ?? [])]).toEqual([...Array<number>(12).fill(0), ...Array<number>(10).fill(1)]);
    expect(cleaned.removed).toEqual({ bodies: [0], plane: BACK });
    expect(cleaned.volume).toBeCloseTo(120000, 3);
    // Its triangles' neighbours are its own: the open edges are still open.
    expect(bufferProblems(cleaned.mesh)).toEqual([]);

    // The flag of a body that is not cut is carried, not measured again. A replay takes the flags as given, so a
    // closed cube replayed as not solid shows it: a solid check would answer true for it, and it stays false, while
    // the cut body beside it is checked.
    const whole = await withOldHooksTwoBodies();
    const fromFile = await createSession().load({ file: fileOf(objFile(whole.mesh, whole.bodies)), name: 'two.obj' }, context());
    expect(fromFile.bodies.map((b) => b.solid)).toEqual([true, true]);
    const flagged: ModelData = { ...structuredClone(fromFile), bodies: fromFile.bodies.map((b, i) => (i === 1 ? { ...b, solid: false } : b)) };
    const replayed = createSession();
    await replayed.load({ model: flagged }, context());
    const carried = await replayed.removeMount({ plane: BACK }, context());
    expect(carried.bodies.map((b) => [b.name, b.solid, b.triCount])).toEqual([['Slab', true, 12], ['Box', false, 12]]);
    expect(coordsOf(carried, 1)).toEqual(coordsOf(fromFile, 1));

    // A neighbour 0.01 mm beside the slab, nearer than a weld or a seam of a repair would keep apart: no repair runs
    // after the cut, so the two bodies stay two, both solid, the cube untouched.
    const near = await withOldHooksTwoBodies(0.01);
    const session = createSession();
    const loaded = await session.load({ file: fileOf(objFile(near.mesh, near.bodies)), name: 'near.obj' }, context());
    expect(loaded.bodies.map((b) => b.solid)).toEqual([true, true]);
    const ctx = context();
    const kept = await session.removeMount({ plane: BACK }, ctx);
    expect(kept.bodies.map((b) => [b.name, b.solid, b.triStart, b.triCount])).toEqual([['Slab', true, 0, 12], ['Box', true, 12, 12]]);
    expect(coordsOf(kept, 1)).toEqual(coordsOf(loaded, 1));
    expect(kept.bodies[1]).toEqual({ ...loaded.bodies[1], triStart: 12 });
    expect(kept.volume).toBeCloseTo(128000, 2);
    expect(kept.report).toBe(loaded.report);
    expect(kept.bbox.max[0]).toBeCloseTo(70.01, 4);
  });

  it('12. a second removal joins the first: removed.bodies names every body that was cut', async () => {
    // The cube with a peg on its +Y face, level with the slab's front: the first cut is the slab's, the second the cube's.
    const pegged = await meshOf(({ Manifold }, keep) =>
      keep(keep(keep(Manifold.cube([20, 20, 20], true)).add(keep(keep(Manifold.cube([4, 6.6, 4], true)).translate([0, 12.7, 0])))).translate([90, 0, 0])),
    );
    const { session, loaded } = await withSecond(pegged);
    const once = await session.removeMount({ plane: BACK }, context());
    expect(once.removed).toEqual({ bodies: [0], plane: BACK });
    expect(coordsOf(once, 1)).toEqual(coordsOf(loaded, 1));
    const front = { n: [0, 1, 0] as Vec3, d: 10 };
    expect(await session.removal({ plane: front }, context())).toMatchObject({ pieces: 1, blocked: null });
    const twice = await session.removeMount({ plane: front }, context());
    // The plane is the last removal's: the part hung there last.
    expect(twice.removed).toEqual({ bodies: [0, 1], plane: front });
    expect(twice.bodies.map((b) => [b.solid, b.triCount])).toEqual([[true, 12], [true, 12]]);
    expect(coordsOf(twice, 0)).toEqual(coordsOf(once, 0));
    expect(twice.volume).toBeCloseTo(128000, 2);
    // The same body again: named once.
    const again = createSession();
    await again.load({ file: fileOf(binaryStl(join(await withOldHooks(), translated(gridCube(1, 4), [0, 12, 0])))), name: 'both.stl' }, context());
    await again.removeMount({ plane: BACK }, context());
    expect((await again.removeMount({ plane: front }, context())).removed).toEqual({ bodies: [0], plane: front });
  });

  it('13. atomic under the cancel sweep', async () => {
    const { session } = await hooked(paced);
    await session.setFrame({ plane: { n: [0, -1, 0], d: 20.6 }, upM: [0, 0, 1], pad: null }, context());
    const before = session.state();
    const probe = (await hooked(paced)).session;
    const counting = context();
    const cleaned = await probe.removeMount({ plane: BACK }, counting);
    expect(counting.checks()).toBeGreaterThan(8);
    expect(counting.checksIn('boolean')).toBeGreaterThan(2);
    expect(counting.checksIn('solid')).toBeGreaterThan(2);
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(session.removeMount({ plane: BACK }, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(session.state(), `check ${k}`).toBe(before);
      expect(liveHandles(), `check ${k}`).toBe(0);
    }
    // Then the same answer as the session that was never cancelled.
    expect(await session.removeMount({ plane: BACK }, context())).toEqual(cleaned);
  });

  it('14. a unit change after removal does not bring the connectors back', async () => {
    const { session } = await hooked();
    const cleaned = await session.removeMount({ plane: BACK }, context());
    const inch = await session.setUnit({ unit: 'inch' }, context());
    expect(inch.mesh.indices.length / 3).toBe(12);
    expect(inch.volume).toBeCloseTo(120000 * 25.4 ** 3, -4);
    // The cut plane moves with the positions: 25.4 times as far out in inches, and where it was back in millimetres.
    expect(cleaned.removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 10 } });
    expect(inch.removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 254 } });
    expect((await session.back({}, context())).candidates[0]).toMatchObject({ cut: 0, plane: { d: expect.closeTo(254, 2) } });
    const mm = await session.setUnit({ unit: 'mm' }, context());
    expect(mm.mesh.indices.length / 3).toBe(12);
    expect(mm.mesh.positions).toEqual(cleaned.mesh.positions);
    expect(Math.abs((mm.volume ?? NaN) - 120000)).toBeLessThan(120);
    expect(mm.bbox).toEqual({ min: [-50, -10, -30], max: [50, 10, 30] });
    expect(mm.removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 10 } });
    expect(mm.removed?.plane.d).toBe(10);
    // A unit and back by way of a third is the value again too: every change scales from the offset as loaded.
    await session.setUnit({ unit: 'cm' }, context());
    expect(session.current()?.removed?.plane.d).toBe(100);
    await session.setUnit({ unit: 'inch' }, context());
    expect((await session.setUnit({ unit: 'mm' }, context())).removed?.plane.d).toBe(10);
    // A body toggle keeps the note too, plane and all.
    await session.setBodies({ included: [true] }, context());
    expect(session.current()?.removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 10 } });
    // And the next file starts without it.
    expect((await session.load({ file: fileOf(binaryStl(await slab())), name: 'slab.stl' }, context())).removed).toBeUndefined();
  });

  it('15. a replayed cleaned model is the same session', async () => {
    const { session } = await hooked();
    const oldFrame = { plane: { n: [0, -1, 0] as Vec3, d: 20.6 }, upM: [0, 0, 1] as Vec3 };
    await session.setFrame({ ...oldFrame, pad: null }, context());
    const cleaned = await session.removeMount({ plane: BACK }, context());
    // As a respawn replays it: the store's model, through a structured clone.
    const fresh = createSession();
    const replayed = await fresh.load({ model: structuredClone(cleaned) }, context());
    expect(replayed).toEqual(cleaned);
    expect(replayed.removed).toEqual({ bodies: [0], plane: BACK });
    // The same first side, by the plane the model carries: the worker keeps nothing else of the removal.
    const [again, first] = [await fresh.back({}, context()), await session.back({}, context())];
    expect(again).toEqual(first);
    expect(again.candidates[0]).toMatchObject({ cut: 0, plane: { n: [0, -1, 0] } });
    // Replayed in inches: the plane as the model has it is the session's base, so back in mm it is float-close.
    const inInches = createSession();
    await inInches.load({ model: structuredClone(await session.setUnit({ unit: 'inch' }, context())) }, context());
    expect(inInches.current()?.removed?.plane.d).toBe(254);
    expect((await inInches.back({}, context())).candidates[0]?.cut).toBe(0);
    expect((await inInches.setUnit({ unit: 'mm' }, context())).removed?.plane.d).toBeCloseTo(10, 5);
    await session.setUnit({ unit: 'mm' }, context());
    expect(await fresh.surfaces({}, context())).toEqual([]);
    // Neither holds the frame from before the removal.
    const req = { systemId: 'skadis', connectorId: 'auto', attach: 'auto' as const, params: {}, frame: oldFrame };
    for (const s of [session, fresh]) await expect(settled(() => s.suggest(req, context()))).rejects.toMatchObject({ code: 'internal', message: 'No mount frame is set.' });
    const frame = { plane: BACK, upM: [0, 0, 1] as Vec3 };
    expect(await fresh.setFrame({ ...frame, pad: null }, context())).toEqual(await session.setFrame({ ...frame, pad: null }, context()));
    for (const s of [session, fresh]) await expect(settled(() => s.suggest(req, context()))).rejects.toMatchObject({ code: 'internal', message: 'The mount frame has changed.' });
    // A unit change in the replayed session rescales the cleaned mesh.
    expect((await fresh.setUnit({ unit: 'cm' }, context())).mesh.indices.length / 3).toBe(12);
  });

  it('16. a blocked plane is not applied', async () => {
    await expect(settled(() => createSession().removeMount({ plane: BACK }, context()))).rejects.toMatchObject({ code: 'internal', message: 'No model is loaded.' });
    const bare = await createSessionWithSlab();
    await bare.setFrame({ plane: BACK, upM: [0, 0, 1], pad: null }, context());
    const before = bare.state();
    await expect(bare.removeMount({ plane: BACK }, context())).rejects.toMatchObject({ code: 'internal', detail: { blocked: 'nothing' } });
    await expect(bare.removeMount({ plane: { n: [0, -1, 0], d: 0 } }, context())).rejects.toMatchObject({ code: 'internal', detail: { blocked: 'too-much' } });
    expect(bare.state()).toBe(before);
    expect(bare.state()?.mount).not.toBeNull();

    // A plane no surface op answers (a normal that is not unit, an offset that is no number) is not cut at, shown or
    // applied: a longer normal would scale every length the cut compares.
    const { session: hung } = await hooked();
    const held0 = hung.state();
    for (const plane of [{ n: [0, -2, 0] as Vec3, d: 20 }, { n: [0, 0, 0] as Vec3, d: 10 }, { n: [0, -1, 0] as Vec3, d: NaN }, { n: [NaN, -1, 0] as Vec3, d: 10 }]) {
      await expect(settled(() => hung.removal({ plane }, context())), JSON.stringify(plane)).rejects.toMatchObject({ code: 'internal', message: 'The plane of a cut has no unit normal or no offset.' });
      await expect(hung.removeMount({ plane }, context()), JSON.stringify(plane)).rejects.toMatchObject({ code: 'internal', message: 'The plane of a cut has no unit normal or no offset.' });
    }
    expect(hung.state()).toBe(held0);
    // A triangle id that is no whole number names no triangle.
    await expect(settled(() => hung.surfaceAt({ tri: 0.5 }, context()))).rejects.toMatchObject({ code: 'internal', detail: { tri: 0.5 } });
    await expect(settled(() => hung.planeAt({ tri: 0.5, pointM: [0, 0, 0] }, context()))).rejects.toMatchObject({ code: 'internal', detail: { tri: 0.5 } });

    const gappy = createSession();
    await gappy.load({ file: fileOf(binaryStl(await open())), name: 'open.stl' }, context());
    const held = gappy.state();
    expect(await gappy.removal({ plane: { n: [0, -1, 0], d: 0 } }, context())).toMatchObject({ blocked: 'not-solid', removed: null });
    await expect(gappy.removeMount({ plane: { n: [0, -1, 0], d: 0 } }, context())).rejects.toMatchObject({ code: 'not-solid' });
    expect(gappy.state()).toBe(held);
    expect(liveHandles()).toBe(0);
  });
  it('20. a cut that carries no lips leaves none; a down that cannot be used is ignored', async () => {
    // Test 12's two cuts: the slab's with lips, then the cube's without. The second cut's plane has no lips of its own.
    const pegged = await meshOf(({ Manifold }, keep) =>
      keep(keep(keep(Manifold.cube([20, 20, 20], true)).add(keep(keep(Manifold.cube([4, 6.6, 4], true)).translate([0, 12.7, 0])))).translate([90, 0, 0])),
    );
    const { session } = await withSecond(pegged);
    expect((await session.removeMount({ plane: BACK, down: [0, 0, -1] }, context())).removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, -1] });
    const front = { n: [0, 1, 0] as Vec3, d: 10 };
    const twice = await session.removeMount({ plane: front }, context());
    expect(twice.removed).toStrictEqual({ bodies: [0, 1], plane: front });
    expect('down' in (twice.removed ?? {})).toBe(false);

    // Not a unit direction, not finite, along the plane's normal, or none: the cut is made, and carries no lips.
    for (const down of [[0, 0, 2], [NaN, 0, 0], [0, -1, 0], null] as (Vec3 | null)[]) {
      const { session: each } = await hooked();
      const cleaned = await each.removeMount({ plane: BACK, down }, context());
      expect(cleaned.removed, String(down)).toStrictEqual({ bodies: [0], plane: BACK });
      expect(cleaned.mesh.indices.length / 3, String(down)).toBe(12);
      expect((await each.up({ plane: BACK }, context())).candidates.map((c) => tidy(c.u)), String(down)).toEqual([[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]);
    }
    // A direction that leans out of the plane is kept as its part in the plane.
    const { session: leaning } = await hooked();
    expect((await leaning.removeMount({ plane: BACK, down: [0, 0.8, 0.6] }, context())).removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    expect((await leaning.up({ plane: BACK }, context())).candidates.map((c) => tidy(c.u))).toEqual([[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0]]);
  });
});

// Finding the connectors a part already has (DESIGN §8.1): the session op over analysis/detectMount.ts. The number in
// the name is the R1b1 plan's acceptance item.
describe('workers/session: analyze.mounts (§8.1)', () => {
  const BACK = { n: [0, -1, 0] as Vec3, d: 10 };
  /** How many layouts place.suggest has on a side, at the first way up the analysis gives it. */
  const layoutsOn = async (session: ReturnType<typeof createSession>, plane: { n: Vec3; d: number }): Promise<number> => {
    const upM = (await session.up({ plane }, context())).candidates[0]?.u as Vec3;
    const { frame } = await session.setFrame({ plane, upM, pad: null }, context());
    const asked = await session.suggest({ systemId: 'skadis', connectorId: 'auto', attach: 'auto', params: {}, frame: { plane: frame.planeM, upM: frame.upM } }, context());
    return asked.suggestions.length;
  };
  const side = (c: { plane: { n: Vec3; d: number } } | undefined): unknown => c && [c.plane.n.map((x) => Math.round(x) + 0), Math.round(1e3 * c.plane.d) / 1e3];

  it('16. analyze.mounts finds the hooked wall, changes nothing, stops at any check, and finds nothing once they are off', async () => {
    await expect(settled(() => createSession().mounts({}, context()))).rejects.toMatchObject({ code: 'internal', message: 'No model is loaded.' });

    const session = createSession({ pacer: (tick) => tick });
    await session.load({ file: fileOf(binaryStl(await withOldHooks())), name: 'hooked.stl' }, context());
    await session.setFrame({ plane: { n: [0, -1, 0], d: 20.6 }, upM: [0, 0, 1], pad: null }, context());
    const before = session.state();
    const counting = context();
    const found = await session.mounts({}, counting);
    // The stage is said first, with no fraction; then how far the scan is, at each tick of the pace (every pace point
    // here), which never goes back and is under 1 to the end.
    expect(new Set(counting.stages)).toEqual(new Set(['detect']));
    expect(counting.fracs[0]).toBeNull();
    const fracs = counting.fracs.slice(1) as number[];
    expect(fracs.length).toBeGreaterThan(30);
    expect(fracs.every((frac, k) => typeof frac === 'number' && frac >= (fracs[k - 1] ?? 0) && frac < 1)).toBe(true);
    expect(fracs[0]).toBe(0);
    expect(fracs.at(-1)).toBeGreaterThan(0.5);
    expect(found).toMatchObject({ tier: 'sure', confidence: 0.9, matched: 4, others: 0 });
    // The surface is the one a click on the hooked wall marks (−Y, d 10).
    const wall = await session.ray({ originM: [0, -100, 0], dirM: [0, 1, 0] }, context());
    expect(found?.surface).toEqual(await session.surfaceAt({ tri: wall?.tri ?? -1 }, context()));
    expect(found?.surface.plane).toEqual(BACK);

    // Every pace point is a check here: the op stops at each of them, as the other reading ops do, and holds no handle.
    expect(counting.checks()).toBeGreaterThan(30);
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(session.mounts({}, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(liveHandles(), `check ${k}`).toBe(0);
    }
    expect(await session.mounts({}, context())).toEqual(found);
    // None of it changed the session: the same state object, its mount kept.
    expect(session.state()).toBe(before);
    expect(session.state()?.mount).not.toBeNull();

    // It reads the included bodies only, and with the connectors cut off it finds nothing.
    await session.removeMount({ plane: found?.surface.plane ?? BACK }, context());
    expect(await session.mounts({}, context())).toBeNull();
    expect(liveHandles()).toBe(0);
  });

  it('17. after a removal the cut side is the first side', async () => {
    /** The part loaded, its connectors found and cut off at the found surface; the sides before and after. */
    async function cutOff(mesh: ModelData['mesh']) {
      const session = createSession();
      await session.load({ file: fileOf(binaryStl(mesh)), name: 'part.stl' }, context());
      const found = await session.mounts({}, context());
      expect(found).toMatchObject({ tier: 'sure', matched: 2, surface: { plane: BACK } });
      const before = await session.back({}, context());
      expect(before.candidates.some((c) => c.cut !== undefined)).toBe(false);
      const cleaned = await session.removeMount({ plane: (found as NonNullable<typeof found>).surface.plane }, context());
      expect(cleaned.removed).toEqual({ bodies: [0], plane: BACK });
      return { session, before, back: await session.back({}, context()) };
    }

    // A shelf whose hooked wall (100 × 40) is not its largest side: the analysis alone puts a 100 × 80 face first.
    const small = await cutOff(hooksOnSmallSide());
    expect(side(small.back.candidates[0])).toEqual([[0, -1, 0], 10]);
    expect(small.back.candidates[0]).toMatchObject({ cut: 2, fit: 3, contactArea: expect.closeTo(4000, 0) });
    expect(small.back.candidates.slice(1).every((c) => c.cut === undefined)).toBe(true);
    const own = withoutCut(small.back);
    expect(side(own.candidates[0])).toEqual([[0, 0, -1], 20]);
    expect(own.candidates[0]?.contactArea).toBeCloseTo(8000, 0);
    expect(side(own.candidates[2])).toEqual([[0, -1, 0], 10]);
    expect(own.candidates.some((c) => c.cut !== undefined)).toBe(false);
    // The other sides keep the analysis's order behind it: the two 100 × 80 faces, then the wall opposite.
    expect(small.back.candidates.map(side)).toEqual([[[0, -1, 0], 10], [[0, 0, -1], 20], [[0, 0, 1], 20], [[0, 1, 0], 70]]);
    expect(await layoutsOn(small.session, small.back.candidates[0]?.plane as { n: Vec3; d: number })).toBe(3);

    // A bar whose hooked wall is 100 × 12: the cut side goes first all the same (a connector fits it by the analysis's
    // measure, `fit` 2), and no hook of the board does. The analysis's own first side takes three layouts.
    const thin = await cutOff(hooksOnThinSide());
    expect(side(thin.back.candidates[0])).toEqual([[0, -1, 0], 10]);
    expect(thin.back.candidates[0]).toMatchObject({ cut: 2, fit: 2, contactArea: expect.closeTo(1200, 0) });
    expect(await layoutsOn(thin.session, thin.back.candidates[0]?.plane as { n: Vec3; d: number })).toBe(0);
    const thinOwn = withoutCut(thin.back);
    expect(side(thinOwn.candidates[0])).toEqual([[0, 0, -1], 6]);
    expect(await layoutsOn(thin.session, thinOwn.candidates[0]?.plane as { n: Vec3; d: number })).toBe(3);

    // A plate with a peg on its front: before the removal its first side takes no hook and its 10 × 60 end does;
    // after it the plate's back, where the hooks were, is first and takes three layouts.
    const peg = await cutOff(hooksNoSeat());
    expect(side(peg.before.candidates[0])).toEqual([[0, 0, 1], 30]);
    expect(peg.before.candidates[0]).toMatchObject({ fit: 1, contactArea: expect.closeTo(1000, 0) });
    const end = peg.before.candidates.find((c) => c.plane.n[0] < -0.9);
    expect(side(end)).toEqual([[-1, 0, 0], 50]);
    expect(end?.contactArea).toBeCloseTo(600, 0);
    expect(peg.back.candidates[0]).toMatchObject({ fit: 3, contactArea: expect.closeTo(6000, 0) });
    // It is the analysis's own first side there (`cut: 0`): the mark is the reason the card gives.
    expect(peg.back.candidates[0]?.cut).toBe(0);
    expect(side(peg.back.candidates[0])).toEqual([[0, -1, 0], 10]);
    expect(await layoutsOn(peg.session, peg.back.candidates[0]?.plane as { n: Vec3; d: number })).toBe(3);
    const fresh = createSession();
    await fresh.load({ file: fileOf(binaryStl(hooksNoSeat())), name: 'part.stl' }, context());
    expect(await layoutsOn(fresh, peg.before.candidates[0]?.plane as { n: Vec3; d: number })).toBe(0);
    expect(await layoutsOn(fresh, (end as NonNullable<typeof end>).plane)).toBe(3);
    expect(liveHandles()).toBe(0);
  });

  it('19. a cut that carries the lips: their top is the first way up on the cut side, and nowhere else', async () => {
    /** The first ways up on `plane`, in the analysis's order. */
    const ups = async (session: ReturnType<typeof createSession>, plane: { n: Vec3; d: number }): Promise<number[][]> => (await session.up({ plane }, context())).candidates.map((c) => tidy(c.u));
    const [UP, DOWN, RIGHT, LEFT] = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]];
    /** The part loaded and its find. */
    async function hung(mesh: ModelData['mesh']) {
      const session = createSession();
      await session.load({ file: fileOf(binaryStl(mesh)), name: 'part.stl' }, context());
      const found = await session.mounts({}, context());
      expect(found).toMatchObject({ tier: 'sure', matched: 2, surface: { plane: BACK } });
      return { session, found: found as NonNullable<typeof found> };
    }

    // A shelf hooked upside down against its file: the lips stand above their stems, so down on the board is +Z.
    const { session, found } = await hung(hooksRisen());
    expect(found.down).toEqual([0, 0, 1]);
    expect(await ups(session, BACK)).toEqual([UP, RIGHT, LEFT, DOWN]);
    const cleaned = await session.removeMount({ plane: found.surface.plane, down: found.down }, context());
    expect(cleaned.removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    const back = await session.back({}, context());
    expect(side(back.candidates[0])).toEqual([[0, -1, 0], 10]);
    expect(back.candidates[0]).toMatchObject({ cut: 2, fit: 3 });
    expect(await ups(session, BACK)).toEqual([DOWN, UP, RIGHT, LEFT]);
    expect(await layoutsOn(session, BACK)).toBe(3);

    // The same cut without the lips: the file's up on the cut side, and every other side the same in both.
    const plain = (await hung(hooksRisen())).session;
    expect((await plain.removeMount({ plane: found.surface.plane }, context())).removed).toStrictEqual({ bodies: [0], plane: BACK });
    expect(await plain.back({}, context())).toEqual(back);
    expect(await ups(plain, BACK)).toEqual([UP, RIGHT, LEFT, DOWN]);
    expect(back.candidates).toHaveLength(4);
    for (const { plane } of back.candidates.slice(1)) expect(await session.up({ plane }, context())).toEqual(await plain.up({ plane }, context()));
    // The lips' result is the plain one reordered: the same four, the same confidence.
    const [lipped, own] = [await session.up({ plane: BACK }, context()), await plain.up({ plane: BACK }, context())];
    expect(lipped).toEqual({ candidates: [own.candidates[3], own.candidates[0], own.candidates[1], own.candidates[2]], confidence: own.confidence });

    // The lips are a direction: a unit change leaves them, a body toggle keeps them, and a replay carries them.
    expect((await session.setUnit({ unit: 'cm' }, context())).removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 100 }, down: [0, 0, 1] });
    expect(await ups(session, { n: [0, -1, 0], d: 100 })).toEqual([DOWN, UP, RIGHT, LEFT]);
    expect((await session.setUnit({ unit: 'mm' }, context())).removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    expect(await ups(session, BACK)).toEqual([DOWN, UP, RIGHT, LEFT]);
    await session.setBodies({ included: [true] }, context());
    const toggled = session.current() as ModelData;
    expect(toggled.removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    expect(await ups(session, BACK)).toEqual([DOWN, UP, RIGHT, LEFT]);
    const replayed = createSession();
    expect((await replayed.load({ model: structuredClone(toggled) }, context())).removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    expect(await ups(replayed, BACK)).toEqual([DOWN, UP, RIGHT, LEFT]);

    // Lips that hang as the file stands change nothing: the sides and every way up are those of a cut without them.
    const [withLips, without] = [await hung(hooksOnSmallSide()), await hung(hooksOnSmallSide())];
    expect(withLips.found.down).toEqual([0, 0, -1]);
    expect((await withLips.session.removeMount({ plane: BACK, down: withLips.found.down }, context())).removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, -1] });
    await without.session.removeMount({ plane: BACK }, context());
    const sides = await withLips.session.back({}, context());
    expect(sides).toEqual(await without.session.back({}, context()));
    for (const { plane } of sides.candidates) expect(await withLips.session.up({ plane }, context())).toEqual(await without.session.up({ plane }, context()));
    expect(await ups(withLips.session, BACK)).toEqual([UP, RIGHT, LEFT, DOWN]);
    expect(liveHandles()).toBe(0);
  });

  /** A session holding `withOldHooksTwoBodies()`: the hooked Slab (body 0) and, beside it, a Box that never had a
   *  connector and whose −Y face lies on the Slab's hooked wall's plane (BACK). */
  async function slabAndBox() {
    const { mesh, bodies } = await withOldHooksTwoBodies();
    const session = createSession();
    const loaded = await session.load({ file: fileOf(objFile(mesh, bodies)), name: 'two.obj' }, context());
    expect(loaded.bodies.map((b) => [b.name, b.included])).toEqual([['Slab', true], ['Box', true]]);
    return session;
  }
  const sideOf = (c: { plane: { n: Vec3; d: number } } | undefined): unknown => c && [c.plane.n.map((x) => Math.round(x) + 0), Math.round(1e3 * c.plane.d) / 1e3];

  it('18. analyze.mounts scans the included bodies only: connectors on a body left out are not found', async () => {
    const session = await slabAndBox();
    const found = await session.mounts({}, context());
    expect(found).toMatchObject({ tier: 'sure', matched: 4, surface: { plane: BACK } });
    // The hooked Slab left out: the Box has no connector, so there is nothing to find or to offer a cut of.
    await session.setBodies({ included: [false, true] }, context());
    expect(await session.mounts({}, context())).toBeNull();
    // The Box left out instead: the Slab's connectors as before, on a surface without the Box's 20 × 20 face on that plane.
    await session.setBodies({ included: [true, false] }, context());
    const slabOnly = await session.mounts({}, context());
    expect(slabOnly).toMatchObject({ tier: 'sure', matched: 4, surface: { plane: BACK } });
    expect((found?.surface.area ?? NaN) - (slabOnly?.surface.area ?? NaN)).toBeCloseTo(400, 3);
    await session.setBodies({ included: [true, true] }, context());
    expect(await session.mounts({}, context())).toEqual(found);
  });

  it('19. the cut side goes first only while a body that was cut there is included', async () => {
    // The Box alone, never cut: the analysis's own order, which a removal on the Slab must not change.
    const alone = await slabAndBox();
    await alone.setBodies({ included: [false, true] }, context());
    const own = await alone.back({}, context());
    expect(sideOf(own.candidates[0])).toEqual([[0, 0, -1], 10]);
    expect(own.candidates.map(sideOf)).toContainEqual([[0, -1, 0], 10]);

    const session = await slabAndBox();
    const cleaned = await session.removeMount({ plane: BACK }, context());
    expect(cleaned.removed).toEqual({ bodies: [0], plane: BACK });
    const both = await session.back({}, context());
    expect(sideOf(both.candidates[0])).toEqual([[0, -1, 0], 10]);
    expect(both.candidates[0]?.cut).toBeGreaterThanOrEqual(0);

    // The Slab left out: the Box has a side on the cut plane, and it was never cut. Its sides are the analysis's own.
    const patch = await session.setBodies({ included: [false, true] }, context());
    expect(session.current()?.removed).toEqual({ bodies: [0], plane: BACK });
    expect(patch.bodies.map((b) => b.included)).toEqual([false, true]);
    const box = await session.back({}, context());
    expect(box.candidates.some((c) => c.cut !== undefined)).toBe(false);
    expect(box).toEqual(own);

    // The Slab back in, with the Box or without it: its cut side is first again.
    for (const included of [[true, true], [true, false]]) {
      await session.setBodies({ included }, context());
      const back = await session.back({}, context());
      expect(sideOf(back.candidates[0]), String(included)).toEqual([[0, -1, 0], 10]);
      expect(back.candidates[0]?.cut, String(included)).toBeGreaterThanOrEqual(0);
    }
    expect(liveHandles()).toBe(0);
  });

  it('the lips go with the cut side: with the body that was cut left out, another body’s side on that plane keeps its own way up', async () => {
    const tops = async (session: ReturnType<typeof createSession>): Promise<number[][]> => (await session.up({ plane: BACK }, context())).candidates.map((c) => c.u.map((x) => Math.round(x) + 0));
    // The Box alone, never cut: its own ways up on the plane the Slab will be cut at.
    const alone = await slabAndBox();
    await alone.setBodies({ included: [false, true] }, context());
    const own = await alone.up({ plane: BACK }, context());
    expect(own.candidates[0]?.u.map((x) => Math.round(x) + 0)).toEqual([0, 0, 1]);

    // The Slab cut with lips that hung the other way up: on the cut side their top is first.
    const session = await slabAndBox();
    expect((await session.removeMount({ plane: BACK, down: [0, 0, 1] }, context())).removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    expect((await tops(session))[0]).toEqual([0, 0, -1]);

    // The Slab left out: `removed` keeps the lips, and the Box's side on that plane is not where they hung.
    await session.setBodies({ included: [false, true] }, context());
    expect(session.current()?.removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, 1] });
    expect((await session.back({}, context())).candidates.some((c) => c.cut !== undefined)).toBe(false);
    expect(await session.up({ plane: BACK }, context())).toEqual(own);

    // The Slab back in, with the Box or without it: the lips' top is first again.
    for (const included of [[true, true], [true, false]]) {
      await session.setBodies({ included }, context());
      expect((await tops(session))[0], String(included)).toEqual([0, 0, -1]);
    }
    expect(liveHandles()).toBe(0);
  });
});

async function createSessionWithSlab() {
  const session = createSession({ pacer: (tick) => tick });
  await session.load({ file: fileOf(binaryStl(await slab())), name: 'slab.stl' }, context());
  return session;
}

// Finding the slots cut into a part (DESIGN §8.1): the session op over analysis/recess.ts. The number in the name is
// the R1c1 plan's acceptance item.
describe('workers/session: analyze.recesses (§8.1)', () => {
  it('13. analyze.recesses finds the slotted wall, changes nothing and stops at any check', async () => {
    await expect(settled(() => createSession().recesses({}, context()))).rejects.toMatchObject({ code: 'internal', message: 'No model is loaded.' });

    // `slab` with two exit slots cut by slotCut into its back, seated at (±12.5, 10) [own].
    const session = createSession({ pacer: (tick) => tick });
    await session.load({ file: fileOf(binaryStl(await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 }))), name: 'slotted.stl' }, context());
    await session.setFrame({ plane: { n: [0, -1, 0], d: 10 }, upM: [0, 0, 1], pad: null }, context());
    const before = session.state();
    const counting = context();
    const found = await session.recesses({}, counting);
    // The stage is said once, with no fraction.
    expect(counting.stages).toEqual(['detect']);
    expect(counting.fracs).toEqual([null]);
    expect(found).toMatchObject({ kind: 'slot', tier: 'sure', confidence: 0.9, pitch: 25, others: 0 });
    const slots = [...(found?.slots ?? [])].sort((p, q) => p.at[0] - q.at[0]);
    expect(slots).toHaveLength(2);
    for (const [k, slot] of slots.entries()) {
      expectClose(slot.at, [k === 0 ? -12.5 : 12.5, -10, 10], 2);
      expectClose(slot.axis, [0, 0, 1], 4);
      expect(slot).toMatchObject({ up: true, open: true });
      expect(slot.scale).toBeCloseTo(1, 3);
    }
    // The surface is the one a click on the slotted wall marks (−Y, d 10).
    const wall = await session.ray({ originM: [40, -100, 0], dirM: [0, 1, 0] }, context());
    expect(found?.surface).toEqual(await session.surfaceAt({ tri: wall?.tri ?? -1 }, context()));
    expect(found?.surface.plane).toEqual({ n: [0, -1, 0], d: 10 });
    // The slots are in the slab itself: there is no level behind them, and no surface a cut would take them off at.
    expect(found?.standsOn).toBeNull();

    // Every pace point is a check here: the op stops at each of them, as the other reading ops do, and holds no handle.
    expect(counting.checks()).toBeGreaterThan(30);
    for (let k = 1; k <= counting.checks(); k++) {
      await expect(session.recesses({}, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(liveHandles(), `check ${k}`).toBe(0);
    }
    expect(await session.recesses({}, context())).toEqual(found);
    // None of it changed the session: the same state object, its mount kept.
    expect(session.state()).toBe(before);
    expect(session.state()?.mount).not.toBeNull();
    // The scan for what stands out has nothing to say of this part.
    expect(await session.mounts({}, context())).toBeNull();
  });
});

// Both finds in one call (DESIGN §8.1): the session op over analysis/existing.ts. The number in the name is the R1c2a
// plan's acceptance item.
describe('workers/session: analyze.existing (§8.1)', () => {
  it('18. analyze.existing answers both finds, changes nothing and stops at any check', async () => {
    await expect(settled(() => createSession().existing({}, context()))).rejects.toMatchObject({ code: 'internal', message: 'No model is loaded.' });

    const parts: [name: string, mesh: ModelData['mesh'], mount: boolean, recess: boolean][] = [
      ['hooked', await withOldHooks(), true, false],
      ['slotted', await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 }), false, true],
      ['a backer', await withMulticonnectBacker('multiboard', 'slab'), false, true],
      ['plain', await slab(), false, false],
      ['a hook alone', await withSkadisHook(), true, false],
    ];
    for (const [name, mesh, mount, recess] of parts) {
      const framed = async (): Promise<ReturnType<typeof createSession>> => {
        const made = createSession({ pacer: (tick) => tick });
        await made.load({ file: fileOf(binaryStl(mesh)), name: `${name}.stl` }, context());
        await made.setFrame({ plane: { n: [0, 0, 1], d: 30 }, upM: [0, 1, 0], pad: null }, context());
        return made;
      };
      const session = await framed();
      const before = session.state();
      const counting = context();
      const found = await session.existing({}, counting);
      expect(found, name).toEqual({ mount: await session.mounts({}, context()), recess: await session.recesses({}, context()) });
      expect([found.mount !== null, found.recess !== null], name).toEqual([mount, recess]);
      // The backer's plate stands on the slab's back, 6.5 thick; slots in the slab itself stand on nothing.
      if (name === 'a backer') expect(found.recess?.standsOn).toMatchObject({ plane: { n: [0, -1, 0], d: 10 }, depth: 6.5 });
      else if (recess) expect(found.recess?.standsOn, name).toBeNull();
      // The stage is said first, with no fraction; then how far the finds are, at each tick of the pace (every pace
      // point here), from 0, never back and under 1 to the end.
      expect(new Set(counting.stages), name).toEqual(new Set(['detect']));
      expect(counting.fracs[0], name).toBeNull();
      const fracs = counting.fracs.slice(1) as number[];
      expect(fracs.length, name).toBeGreaterThan(10);
      expect(fracs.every((frac, k) => typeof frac === 'number' && frac >= (fracs[k - 1] ?? 0) && frac < 1), name).toBe(true);
      expect(fracs[0], name).toBe(0);

      // Every pace point is a check here: the op stops at each of them, as the other reading ops do, and holds no handle.
      expect(counting.checks(), name).toBeGreaterThan(10);
      // A session of its own for each check: asked again, a session reads the fits it kept (R1e1), with fewer checks.
      for (let k = 1; k <= counting.checks(); k++) {
        const fresh = await framed();
        const kept = fresh.state();
        await expect(fresh.existing({}, context(k)), `${name}, check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
        expect(liveHandles(), `${name}, check ${k}`).toBe(0);
        expect(fresh.state(), `${name}, check ${k}`).toBe(kept);
        expect(await fresh.existing({}, context()), `${name}, after check ${k}`).toEqual(found);
        expect(fresh.state(), `${name}, after check ${k}`).toBe(kept);
      }
      // The scan asked again reads the fits the session kept: it stops at each check it still has, and at each check of
      // the list asked after it, which reads the scan's basis and levels.
      const warm = context();
      await session.existing({}, warm);
      expect(warm.checks(), `${name}, warm`).toBeGreaterThan(0);
      const listed = context();
      const list = await (await framed().then(async (s) => (await s.existing({}, context()), s))).surfaces({}, listed);
      for (const [what, checks] of [['scan', warm.checks()], ['list', listed.checks()]] as const) {
        for (let k = 1; k <= checks; k++) {
          const again = await framed();
          await again.existing({}, context());
          const held = again.state();
          const op = async (ctx: OpContext): Promise<unknown> => (what === 'scan' ? again.existing({}, ctx) : again.surfaces({}, ctx));
          await expect(op(context(k)), `${name}, warm ${what}, check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
          expect(liveHandles(), `${name}, warm ${what}, check ${k}`).toBe(0);
          expect(await op(context()), `${name}, warm ${what}, after check ${k}`).toEqual(what === 'scan' ? found : list);
          expect(again.state(), `${name}, warm ${what}, check ${k}`).toBe(held);
        }
      }
      expect(await session.existing({}, context()), name).toEqual(found);
      // None of it changed the session: the same state object, its mount kept.
      expect(session.state(), name).toBe(before);
      expect(session.state()?.mount, name).not.toBeNull();
    }
  });

  const BACK = { n: [0, -1, 0] as Vec3, d: 10 };
  const loadedStl = async (mesh: ModelData['mesh']): Promise<ReturnType<typeof createSession>> => {
    const session = createSession();
    await session.load({ file: fileOf(binaryStl(mesh)), name: 'part.stl' }, context());
    return session;
  };

  it('21. the plate comes off at the surface it stands on, and nothing is found after', async () => {
    const session = await loadedStl(await withMulticonnectBacker('multiboard', 'slab'));
    const { mount, recess } = await session.existing({}, context());
    expect(mount).toBeNull();
    const plane = recess?.standsOn?.plane as typeof BACK;
    expect(plane).toEqual(BACK);
    expect(await session.removal({ plane }, context())).toMatchObject({ blocked: null, pieces: 1, depth: 6.5 });
    const cleaned = await session.removeMount({ plane }, context());
    // This cut is sent without a way down, so it carries none.
    expect(cleaned.removed).toStrictEqual({ bodies: [0], plane });
    expect(cleaned.mesh.indices.length / 3).toBe(12);
    expect(await session.existing({}, context())).toEqual({ mount: null, recess: null });
  });

  it('22. hooks, then the plate on the other face', async () => {
    const FRONT = { n: [0, 1, 0] as Vec3, d: 10 };
    const session = await loadedStl(await hooksAcrossPlate());
    const first = await session.existing({}, context());
    expect(first.mount).toMatchObject({ tier: 'sure', surface: { plane: BACK } });
    expect(first.recess?.standsOn?.plane).toEqual(FRONT);
    // The hooks first, with a way down given here (`withOldHooks` has no lips): the plate is still found, and comes
    // off in one piece at its own back.
    const hooksOff = await session.removeMount({ plane: BACK, down: [0, 0, -1] }, context());
    expect(hooksOff.removed).toEqual({ bodies: [0], plane: BACK, down: [0, 0, -1] });
    const second = await session.existing({}, context());
    expect(second.mount).toBeNull();
    expect(second.recess?.standsOn?.plane).toEqual(FRONT);
    expect(await session.removal({ plane: FRONT }, context())).toMatchObject({ blocked: null, pieces: 1, depth: 6.5 });
    // The last cut decides. It is sent bare here on purpose: its plane, and no way down (test 20's rule); the page sends
    // a plate's slots' way with it (`foundMount.test`, `oldMount.test`).
    const plateOff = await session.removeMount({ plane: FRONT }, context());
    expect(plateOff.removed).toStrictEqual({ bodies: [0], plane: FRONT });
    expect(plateOff.mesh.indices.length / 3).toBe(32);
    expect(await session.existing({}, context())).toEqual({ mount: null, recess: null });

    // Hooks and a plate standing on one plane: the one cut at the hooks' wall takes both.
    const beside = await loadedStl(await hooksBesidePlate());
    const both = await beside.existing({}, context());
    expect(both.mount).toMatchObject({ tier: 'sure', surface: { plane: BACK } });
    expect(both.recess?.standsOn?.plane).toEqual(BACK);
    expect(await beside.removal({ plane: BACK }, context())).toMatchObject({ blocked: null, pieces: 5 });
    expect((await beside.removeMount({ plane: BACK }, context())).mesh.indices.length / 3).toBe(32);
    expect(await beside.existing({}, context())).toEqual({ mount: null, recess: null });

    // A plate that is a body of its own is not offered; with that body left out there are no slots to find.
    const { mesh, bodies } = await plateAsBody();
    const apart = createSession();
    await apart.load({ file: fileOf(objFile(mesh, bodies)), name: 'part.obj' }, context());
    const whole = await apart.existing({}, context());
    expect(whole.recess).not.toBeNull();
    expect(whole.recess?.standsOn).toBeNull();
    await apart.setBodies({ included: [true, false] }, context());
    expect((await apart.existing({}, context())).recess).toBeNull();
  });

  /** What hooks by themselves say (§8.1 step 7b). */
  const HOOK = { tier: 'maybe', confidence: 0.7, matched: 1, others: 0 };
  const round4 = (v: readonly number[] | null | undefined): number[] => (v ?? [NaN]).map((x) => Math.round(x * 1e4) / 1e4 + 0);

  it('23. one hook of skadify’s own comes off with its way down, and nothing is found after', async () => {
    const session = await loadedStl(await withSkadisHook());
    const { mount, recess } = await session.existing({}, context());
    expect(mount).toMatchObject(HOOK);
    expect(recess).toBeNull();
    if (!mount?.down) throw new Error('no way down');
    expect(leadOf(mount, recess)).toEqual({ kind: 'mount', surface: mount.surface, tier: 'maybe', down: mount.down });
    expect(leadOf(mount, recess)?.surface).toBe(mount.surface);
    const { plane } = mount.surface;
    const preview = await session.removal({ plane }, context());
    expect([preview.blocked, preview.pieces, Math.round(preview.depth * 100) / 100]).toEqual([null, 1, 9.8]);
    const cleaned = await session.removeMount({ plane, down: mount.down }, context());
    expect(cleaned.mesh.indices.length / 3).toBe(12);
    expect(cleaned.volume).toBeCloseTo(36_000, 3);
    expect(cleaned.removed?.bodies).toEqual([0]);
    expect(round4(cleaned.removed?.down)).toEqual([0, 0, -1]);
    // The cut side is the first side, and the lips' top the first way up on it.
    const back = (await session.back({}, context())).candidates[0];
    if (!back) throw new Error('no side');
    expect(round4(back.plane.n)).toEqual([0, -1, 0]);
    expect(back.plane.d).toBeCloseTo(10, 6);
    expect(round4((await session.up({ plane: back.plane }, context())).candidates[0]?.u)).toEqual([0, 0, 1]);
    expect(await session.existing({}, context())).toEqual({ mount: null, recess: null });
  });

  it('24. the whole way round: a part with one own hook is re-made for Multiboard, and that plate is found and comes off, written on its side too', async () => {
    const session = await loadedStl(await withSkadisHook());
    const first = await session.existing({}, context());
    const lead = leadOf(first.mount, first.recess);
    expect([lead?.kind, lead?.tier]).toEqual(['mount', 'maybe']);
    if (!lead?.down) throw new Error('no way down');
    await session.removeMount({ plane: lead.surface.plane, down: lead.down }, context());
    const back = (await session.back({}, context())).candidates[0];
    if (!back) throw new Error('no side');
    const up = (await session.up({ plane: back.plane }, context())).candidates[0];
    if (!up) throw new Error('no way up');
    const mount = await session.setFrame({ plane: back.plane, upM: up.u, pad: null }, context());
    const frame = { plane: mount.frame.planeM, upM: mount.frame.upM };
    const { suggestions } = await session.suggest({ frame, systemId: 'multiboard', connectorId: 'auto', attach: 'auto', params: {} }, context());
    const card = suggestions[0];
    if (!card) throw new Error('no card');
    expect([card.patternId, card.placement.items.length]).toEqual(['one', 1]);
    const file = await session.encode({ frame, build: { placement: card.placement, removal: null, pad: null, margin: 0, orientation: 'original' }, format: 'stl', orientation: 'original', baseName: 'p.stl' }, context());

    // The file skadify wrote, dropped again: the plate is found, leads, and comes off at the surface it stands on.
    const again = createSession();
    const plated = await again.load({ file: fileOf(file.bytes), name: file.fileName }, context());
    expect(plated.mesh.indices.length / 3).toBe(436);
    expect(plated.volume).toBeCloseTo(38658.958, 2);
    const second = await again.existing({}, context());
    expect(second.mount).toBeNull();
    expect(second.recess).toMatchObject({ tier: 'sure', standsOn: { plane: { n: [0, -1, 0], d: 10 } } });
    expect(second.recess?.slots).toHaveLength(1);
    const plate = leadOf(second.mount, second.recess);
    expect(plate).toMatchObject({ kind: 'recess', tier: 'sure', down: [0, 0, -1] });
    expect(plate?.surface).toBe(second.recess?.standsOn);
    if (!plate?.down) throw new Error('no lead with a way down');
    // What the page sends: the plane, and the way the plate's slots hung.
    const bare = await again.removeMount({ plane: plate.surface.plane, down: plate.down }, context());
    expect(bare.removed).toEqual({ bodies: [0], plane: { n: [0, -1, 0], d: 10 }, down: [0, 0, -1] });
    expect(bare.mesh.indices.length / 3).toBe(12);
    expect(bare.volume).toBeCloseTo(36_000, 1);
    expect(await again.existing({}, context())).toEqual({ mount: null, recess: null });

    // The same build written on its side, dropped again: the file's +Z is not the part's top, and the slots say so.
    const laid = await session.encode({ frame, build: { placement: card.placement, removal: null, pad: null, margin: 0, orientation: 'on-side' }, format: 'stl', orientation: 'on-side', baseName: 'p.stl' }, context());
    const side = createSession();
    expect((await side.load({ file: fileOf(laid.bytes), name: laid.fileName }, context())).mesh.indices.length / 3).toBe(436);
    const third = await side.existing({}, context());
    expect(third.mount).toBeNull();
    expect(third.recess?.slots).toHaveLength(1);
    expect(round4(third.recess?.standsOn?.plane.n)).toEqual([0, 1, 0]);
    expect(third.recess?.standsOn?.plane.d).toBeCloseTo(0, 4);
    const onSide = leadOf(third.mount, third.recess);
    expect(onSide).toMatchObject({ kind: 'recess', tier: 'sure' });
    expect(round4(onSide?.down)).toEqual([-1, 0, 0]);
    if (!onSide?.down) throw new Error('no lead with a way down');
    const cut = await side.removeMount({ plane: onSide.surface.plane, down: onSide.down }, context());
    expect(cut.mesh.indices.length / 3).toBe(12);
    expect(round4(cut.removed?.down)).toEqual([-1, 0, 0]);
    const cutSide = (await side.back({}, context())).candidates[0];
    if (!cutSide) throw new Error('no side');
    expect(round4(cutSide.plane.n)).toEqual(round4(onSide.surface.plane.n));
    expect(cutSide.plane.d).toBeCloseTo(onSide.surface.plane.d, 4);
    expect(round4((await side.up({ plane: cutSide.plane }, context())).candidates[0]?.u)).toEqual([1, 0, 0]);
    // The same bytes cut with no way down: the file's +Z, which is not the part's top. The reason for the slots' way.
    const fourth = createSession();
    await fourth.load({ file: fileOf(laid.bytes), name: laid.fileName }, context());
    await fourth.removeMount({ plane: onSide.surface.plane }, context());
    const bareSide = (await fourth.back({}, context())).candidates[0];
    if (!bareSide) throw new Error('no side');
    expect(round4((await fourth.up({ plane: bareSide.plane }, context())).candidates[0]?.u)).toEqual([0, 0, 1]);
  });

  it('25. hooks alone never come before a plate, and hooks alone on two walls are not answered', async () => {
    for (const sys of ['multiboard', 'opengrid'] as const) {
      const session = await loadedStl(await loneHookAcrossPlate(sys));
      const { mount, recess } = await session.existing({}, context());
      expect(mount, sys).toMatchObject(HOOK);
      expect(round4(mount?.surface.plane.n), sys).toEqual([0, -1, 0]);
      expect(recess?.standsOn ?? null, sys).not.toBeNull();
      const lead = leadOf(mount, recess);
      expect(lead, sys).toMatchObject({ kind: 'recess', tier: 'sure', down: [0, 0, -1] });
      expect(lead?.surface, sys).toBe(recess?.standsOn);
      expect(round4(lead?.surface.plane.n), sys).toEqual([0, 1, 0]);
      if (!lead) throw new Error('no lead');
      // With the plate off, the hook on the other face is what is left to say, hedged.
      await session.removeMount({ plane: lead.surface.plane }, context());
      const after = await session.existing({}, context());
      expect(after.mount, sys).toMatchObject(HOOK);
      expect(after.recess, sys).toBeNull();
    }
    const both = await loadedStl(await hooksOnTwoWalls());
    expect(await both.existing({}, context())).toEqual({ mount: null, recess: null });
  });

  it('26. the plate’s slots say the way up: skadify’s own plate in every pose of its file', async () => {
    const dot3 = (a: readonly number[], b: readonly number[]): number => (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
    const degOff = (a: readonly number[], b: readonly number[]): number => (Math.acos(Math.max(-1, Math.min(1, dot3(a, b)))) * 180) / Math.PI;
    /** The part's top in the file: R·(0, 0, 1). */
    const topOf = (R: readonly (readonly number[])[]): Vec3 => [R[0]?.[2] ?? 0, R[1]?.[2] ?? 0, R[2]?.[2] ?? 0];
    const near = (got: readonly number[] | null | undefined, want: readonly number[], eps: number, label: string): void => {
      if (!got) throw new Error(`${label}: nothing`);
      for (let k = 0; k < 3; k++) expect(Math.abs((got[k] ?? NaN) - (want[k] ?? NaN)), label).toBeLessThan(eps);
    };
    /** The file loaded, scanned and cut at its lead, with the lead's way down or bare; then the cut side's ways up. */
    const cutOf = async (mesh: ModelData['mesh'], withDown: boolean) => {
      const session = await loadedStl(mesh);
      const { mount, recess } = await session.existing({}, context());
      const lead = leadOf(mount, recess);
      if (!lead?.down) throw new Error('no lead with a way down');
      const { plane } = lead.surface;
      const cleaned = await session.removeMount(withDown ? { plane, down: lead.down } : { plane }, context());
      const back = await session.back({}, context());
      const first = back.candidates[0];
      if (!first) throw new Error('no side');
      const ups = [];
      for (const { plane: side } of back.candidates) ups.push(await session.up({ plane: side }, context()));
      const up = ups[0];
      if (!up) throw new Error('no way up');
      return { lead, plane, cleaned, back, first, ups, up };
    };
    for (const sys of ['multiboard', 'opengrid'] as const) {
      const base = await withMulticonnectBacker(sys, 'slab');
      for (const { name, R, t } of POSES) {
        const label = `${sys} ${name}`;
        const top = topOf(R);
        const mesh = posed(base, R, t);
        const { lead, plane, cleaned, first, up } = await cutOf(mesh, true);
        expect(lead, label).toMatchObject({ kind: 'recess', tier: 'sure' });
        near(lead.down, top.map((x) => -x), 1e-6, label);
        // The cut keeps it, in its plane.
        near(cleaned.removed?.down, top.map((x) => -x), 1e-6, label);
        expect(Math.abs(dot3(cleaned.removed?.down ?? [NaN], plane.n)), label).toBeLessThan(1e-9);
        // The cut side is the first side.
        near(first.plane.n, plane.n, 1e-6, label);
        expect(first.plane.d, label).toBeCloseTo(plane.d, 4);
        const offs = up.candidates.map(({ u }) => degOff(u, top));
        if (name === 'arbitrary') {
          // Choose, not build (§6.7): the file's four candidates are the file's, and the slots pick the nearest.
          expect(offs[0], label).toBeLessThan(12.2);
          for (const other of offs.slice(1)) expect(other, label).toBeGreaterThan(offs[0] ?? NaN);
        } else {
          near(up.candidates[0]?.u, top, 1e-6, label);
        }
        // The same file cut with no way down: the file's own first, which is the part's top only as hung.
        const bare = await cutOf(mesh, false);
        expect('down' in (bare.cleaned.removed ?? {}), label).toBe(false);
        const bareOff = degOff(bare.up.candidates[0]?.u ?? [NaN], top);
        if (name === 'natural' || name === 'onBack(up+Y)') near(bare.up.candidates[0]?.u, top, 1e-6, label);
        else if (name === 'onBack(up-Y)' || name === 'upsideDown') expect(bareOff, label).toBeCloseTo(180, 3);
        else if (name === 'onSide(up+X)') expect(bareOff, label).toBeCloseTo(90, 3);
        else expect(bareOff, label).toBeGreaterThan(90);
      }
    }

    // The limit: a file turned about the back's normal. Where the slots' top is more than 30° from every one of the
    // file's four candidates nothing moves, object for object; where one is within 30° it goes first.
    const base = await withMulticonnectBacker('multiboard', 'slab');
    const about = (deg: number): [Vec3, Vec3, Vec3] => {
      const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      return [[c, 0, s], [0, 1, 0], [-s, 0, c]];
    };
    const at40 = posed(base, about(40), [0, 0, 0]);
    const [with40, bare40] = [await cutOf(at40, true), await cutOf(at40, false)];
    near(with40.lead.down, topOf(about(40)).map((x) => -x), 1e-6, '40°');
    expect(with40.cleaned.removed?.down).toBeDefined();
    expect(with40.back).toEqual(bare40.back);
    expect(with40.ups).toEqual(bare40.ups);
    expect(round4(with40.up.candidates[0]?.u)).toEqual([0, 0, 1]);
    // 50°: the file's first is no longer the nearest (another is 40° off), and still nothing moves.
    // 220° (upside down and 40° more): the first is 140° off, the nearest 40°, and nothing moves either.
    for (const deg of [50, 220]) {
      const mesh = posed(base, about(deg), [0, 0, 0]);
      const [slots, bare] = [await cutOf(mesh, true), await cutOf(mesh, false)];
      near(slots.cleaned.removed?.down, topOf(about(deg)).map((x) => -x), 1e-6, `${deg}°`);
      expect(slots.back, `${deg}°`).toEqual(bare.back);
      expect(slots.ups, `${deg}°`).toEqual(bare.ups);
      expect(round4(slots.up.candidates[0]?.u), `${deg}°`).toEqual([0, 0, 1]);
      const offs = slots.up.candidates.map(({ u }) => degOff(u, topOf(about(deg))));
      expect(offs[0], `${deg}°`).toBeCloseTo(deg === 50 ? 50 : 140, 3);
      expect(Math.min(...offs), `${deg}°`).toBeCloseTo(40, 3);
    }
    const at80 = posed(base, about(80), [0, 0, 0]);
    expect(round4((await cutOf(at80, true)).up.candidates[0]?.u)).toEqual([1, 0, 0]);
    expect(round4((await cutOf(at80, false)).up.candidates[0]?.u)).toEqual([0, 0, 1]);
  });

  it('27. slots before an opening: a plate built against the bin’s opening', async () => {
    const mesh = await plated(await binOnPlate(), { systemId: 'multiboard', plane: { n: [0, -1, 0], d: 4 }, upM: [0, 0, -1], slots: 2 });
    const cutSideUp = async (withDown: boolean) => {
      const session = await loadedStl(mesh);
      const { mount, recess } = await session.existing({}, context());
      const lead = leadOf(mount, recess);
      expect(lead).toMatchObject({ kind: 'recess', tier: 'sure' });
      expect(round4(lead?.down)).toEqual([0, 0, 1]);
      if (!lead?.down) throw new Error('no lead with a way down');
      const { plane } = lead.surface;
      await session.removeMount(withDown ? { plane, down: lead.down } : { plane }, context());
      const side = (await session.back({}, context())).candidates[0];
      if (!side) throw new Error('no side');
      expect(round4(side.plane.n)).toEqual(round4(plane.n));
      expect(side.plane.d).toBeCloseTo(plane.d, 4);
      return session.up({ plane: side.plane }, context());
    };
    // The plate's way wins over the opening's, as lips do: the opening is no longer what the first way up keeps up.
    const slots = await cutSideUp(true);
    expect(round4(slots.candidates[0]?.u)).toEqual([0, 0, -1]);
    expect('opening' in slots).toBe(false);
    // Without it the opening says the way up, as before.
    const bare = await cutSideUp(false);
    expect(round4(bare.candidates[0]?.u)).toEqual([0, 0, 1]);
    expect(bare.opening).toBe(true);
  });

  it('28. a hook and its tab of skadify’s own, built on its side at the loosest fit: asked first, both come off, nothing after', async () => {
    const session = await loadedStl(await withSkadisHookAndTab(0.1, 0.4));
    const { mount, recess } = await session.existing({}, context());
    expect(mount).toMatchObject({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    expect(recess).toBeNull();
    const lead = leadOf(mount, recess);
    expect(lead).toEqual({ kind: 'mount', surface: mount?.surface, tier: 'sure', down: mount?.down });
    if (!lead) throw new Error('no lead');
    const pre = await session.removal({ plane: lead.surface.plane }, context());
    expect([pre.pieces, Math.round(pre.depth * 10) / 10, pre.blocked]).toEqual([2, 9.8, null]);
    const next = await session.removeMount({ plane: lead.surface.plane, down: lead.down }, context());
    expect(next.mesh.indices.length / 3).toBe(12);
    expect(next.volume).toBeCloseTo(36000, 3);
    expect(await session.existing({}, context())).toEqual({ mount: null, recess: null });
  });
});

// R1i (DESIGN §8.3 rule 5): the cut's cap rule is not asked at the back of a plate this session's own find answered
// for the model object it is asked about; any other plane and any other model keep every rule. The letters are the
// R1i plan's tests.
describe('workers/session: the cut at a found plate’s back (§8.3 rule 5)', () => {
  type S = ReturnType<typeof createSession>;
  type P = { n: Vec3; d: number };
  const BACK: P = { n: [0, -1, 0], d: 10 };
  /** Every pace point is a check, so a context counts them. */
  const paced = { pacer: (tick: () => Promise<void>) => tick };
  const stl = (mesh: ModelData['mesh'], name = 'part.stl') => ({ file: fileOf(binaryStl(mesh)), name });
  /** A session holding `mesh`, not scanned. */
  async function holding(mesh: ModelData['mesh'], options: Parameters<typeof createSession>[0] = {}): Promise<{ session: S; loaded: ModelData }> {
    const session = createSession(options);
    return { session, loaded: await session.load(stl(mesh), context()) };
  }
  /** A session that was sent the model and no scan, as a respawned worker is (§4.3). */
  async function replayed(model: ModelData, options: Parameters<typeof createSession>[0] = {}): Promise<S> {
    const session = createSession(options);
    await session.load({ model }, context());
    return session;
  }
  const answer = async (session: S, plane: P): Promise<string> => {
    const { blocked, pieces, depth } = await session.removal({ plane }, context());
    return blocked ?? `${pieces} piece, ${depth.toFixed(2)}`;
  };
  /** The pace points and checks of `build.removal` at `plane` on a session made with `paced`. */
  const checksOf = async (session: S, plane: P): Promise<number> => {
    const counting = context();
    await session.removal({ plane }, counting);
    return counting.checks();
  };
  /** The +X side face of a peg of `withOldHooks`, as a click marks it: n = +X, 167.2 mm² under a cap of 1 200. */
  const pegSide = async (session: S): Promise<P> => {
    const hit = await session.ray({ originM: [100, -15, 20], dirM: [-1, 0, 0] }, context());
    const marked = await session.surfaceAt({ tri: hit?.tri ?? -1 }, context());
    expect(marked?.plane.n).toEqual([1, 0, 0]);
    expect(marked?.area).toBeCloseTo(167.2, 3);
    return marked?.plane as P;
  };
  /** `BACK` tilted by `deg` about X, through the back's centre on a part moved `by` along Z, or with the back's `d`. */
  const tilted = (deg: number, about: 'centre' | 'd', by: number): P => {
    const a = (deg * Math.PI) / 180;
    const n: Vec3 = [0, -Math.cos(a), Math.sin(a)];
    return { n, d: about === 'd' ? BACK.d : n[1] * -10 + n[2] * by };
  };

  it('m. plateOnSmallSlab: asked at its back, shown, cut, and nothing is found after', async () => {
    const { session } = await holding(await plateOnSmallSlab());
    const { mount, recess } = await session.existing({}, context());
    expect(mount).toBeNull();
    const back = recess?.standsOn?.plane as P;
    expect(back).toEqual(BACK);
    const shown = context();
    const preview = await session.removal({ plane: back }, shown);
    expect(shown.stages).toEqual(['boolean']);
    expect(preview).toMatchObject({ blocked: null, pieces: 1 });
    expect(preview.depth).toBeCloseTo(6.5, 5);
    expect(preview.removed?.indices.length).toBe(3 * 420);
    const cleaned = await session.removeMount({ plane: back }, context());
    expect(cleaned.mesh.indices.length / 3).toBe(12);
    expect(cleaned.volume).toBeCloseTo(25200, 2);
    expect(cleaned.bodies).toMatchObject([{ solid: true, included: true }]);
    expect(cleaned.removed).toStrictEqual({ bodies: [0], plane: back });
    expect(await session.existing({}, context())).toEqual({ mount: null, recess: null });
    // The cleaned part is another model: nothing stands past the old back, and a plane through the slab is refused by
    // the cap rule, as on any part.
    expect(await answer(session, back)).toBe('nothing');
    expect(await answer(session, { n: [0, -1, 0], d: 5 })).toBe('too-much');
    expect(liveHandles()).toBe(0);
  });

  it('n. a cut that is not the found back keeps the cap rule, wherever the part lies', async () => {
    for (const by of [150, 500]) {
      const { session } = await holding(translated(await plateOnSmallSlab(), [0, 0, by]));
      const back = (await session.existing({}, context())).recess?.standsOn?.plane as P;
      expect(back, `${by}`).toEqual(BACK);
      const before = session.state();
      expect(await answer(session, back), `${by}`).toBe('1 piece, 6.50');
      // Beside the back: within WALL_DIST it is the back, 0.06 from it another surface.
      expect(await answer(session, { n: back.n, d: back.d + 0.04 }), `${by}`).toBe('1 piece, 6.46');
      expect(await answer(session, { n: back.n, d: back.d - 0.04 }), `${by}`).toBe('1 piece, 6.54');
      for (const off of [0.06, -0.06, 0.1, 2]) expect(await answer(session, { n: back.n, d: back.d + off }), `${by}, d ${off}`).toBe('too-much');
      // Tilted about the back's own centre: the back while it stays within WALL_DIST of it over the part.
      for (const deg of [0.01, 0.05, 0.1]) expect(await answer(session, tilted(deg, 'centre', by)), `${by}, ${deg}° about the centre`).toMatch(/^1 piece, 6\.5[0-4]$/);
      for (const deg of [0.5, 0.9]) expect(await answer(session, tilted(deg, 'centre', by)), `${by}, ${deg}° about the centre`).toBe('too-much');
      // Tilted with the back's own `d`, which the list's rule would take for the same surface under 1°: away from the
      // origin it is another plane at the part. (`nothing` where the tilt carries the plane clear of the part.)
      for (const deg of [0.05, 0.1, 0.5, 0.9, 1.1, -0.5, -0.9, -1.1]) expect(['too-much', 'nothing'], `${by}, ${deg}° with the back’s d`).toContain(await answer(session, tilted(deg, 'd', by)));
      expect(await answer(session, { n: [1, 0, 0], d: 10 }), `${by}, +X`).toBe('too-much');
      // The cut itself holds the same line as its preview.
      await expect(session.removeMount({ plane: { n: back.n, d: back.d + 0.1 } }, context()), `${by}`).rejects.toMatchObject({ code: 'internal', detail: { blocked: 'too-much' } });
      await expect(session.removeMount({ plane: tilted(0.5, 'centre', by) }, context()), `${by}`).rejects.toMatchObject({ code: 'internal', detail: { blocked: 'too-much' } });
      expect(session.state(), `${by}`).toBe(before);
    }
    expect(liveHandles()).toBe(0);
  });

  it('o. a replayed session makes the find itself: it cuts at the found back, and stops at any check of the find or the cut', async () => {
    const { session: scanned, loaded } = await holding(await plateOnSmallSlab(), paced);
    await scanned.existing({}, context());
    const scannedCtx = context();
    const cleaned = await scanned.removeMount({ plane: BACK }, scannedCtx);
    expect(cleaned.mesh.indices.length / 3).toBe(12);

    // No scan was sent to this one: the preview and the cut answer as the scanned session's.
    const replay = await replayed(loaded, paced);
    expect(await answer(replay, BACK)).toBe('1 piece, 6.50');
    const probe = await replayed(loaded, paced);
    const counting = context();
    expect(await probe.removeMount({ plane: BACK }, counting)).toEqual(cleaned);
    // The find runs under the op's own pace: its pace points are checks of the cut.
    expect(counting.checks()).toBeGreaterThan(scannedCtx.checks() + 30);
    for (let k = 1; k <= counting.checks(); k++) {
      const session = await replayed(loaded, paced);
      const before = session.state();
      await expect(session.removeMount({ plane: BACK }, context(k)), `check ${k}`).rejects.toMatchObject({ code: 'cancelled' });
      expect(session.state(), `check ${k}`).toBe(before);
      expect(liveHandles(), `check ${k}`).toBe(0);
      if (k % 16 === 1 || k > counting.checks() - 12) expect(await session.removeMount({ plane: BACK }, context()), `after check ${k}`).toEqual(cleaned);
    }
  });

  it('p. the scan keeps the find: a cut after analyze.existing or analyze.recesses pays for none, a replayed session for one', async () => {
    const mesh = await plateOnSmallSlab();
    const { session: byExisting, loaded } = await holding(mesh, paced);
    await byExisting.existing({}, context());
    const { session: byRecesses } = await holding(mesh, paced);
    expect((await byRecesses.recesses({}, context()))?.standsOn?.plane).toEqual(BACK);
    // The first asking at the kept back reads once whether the gate answered it only by leaving the cap rule out (one
    // pass over the part's triangles, here one pace point); after it the cut pays for nothing.
    const asked = await checksOf(byExisting, BACK);
    const kept = await checksOf(byExisting, BACK);
    expect(asked).toBe(kept + 1);
    expect(await checksOf(byExisting, BACK)).toBe(kept);
    expect(await checksOf(byRecesses, BACK)).toBe(asked);
    expect(await checksOf(byRecesses, BACK)).toBe(kept);
    expect(await answer(byRecesses, BACK)).toBe('1 piece, 6.50');
    const replay = await replayed(loaded, paced);
    const first = await checksOf(replay, BACK);
    expect(first).toBeGreaterThan(asked + 30);
    // Made once: the second asking reads what the first kept.
    expect(await checksOf(replay, BACK)).toBe(kept);
    // A cut the cap rule does not refuse waits for no find: the slot wall (`nothing`), on a session that never scanned.
    const idle = await replayed(loaded, paced);
    expect(await answer(idle, { n: [0, -1, 0], d: 16.5 })).toBe('nothing');
    expect(await checksOf(idle, { n: [0, -1, 0], d: 16.5 })).toBeLessThanOrEqual(kept);
    expect(await checksOf(idle, BACK)).toBe(first);

    // A scan that found no plate is kept too: a click the cap rule refuses on a scanned part with no slots pays for no
    // find, by either scan; the unscanned session pays for one (s).
    const hooks = await withOldHooks();
    const unscanned = await holding(hooks, paced);
    const side = await pegSide(unscanned.session);
    const paid = await checksOf(unscanned.session, side);
    const bare = await checksOf(unscanned.session, side);
    expect(paid).toBeGreaterThan(bare + 30);
    const scans: ((session: S) => Promise<unknown>)[] = [async (session) => session.existing({}, context()), async (session) => session.recesses({}, context())];
    for (const [k, scan] of scans.entries()) {
      const { session } = await holding(hooks, paced);
      await scan(session);
      expect(await checksOf(session, side), `scan ${k}`).toBe(bare);
      expect(await answer(session, side), `scan ${k}`).toBe('too-much');
    }
  });

  // The invariant is of the scans: each writes after its last check. On a miss the cut's own find is kept inside
  // `cutAt`, before `build.removal`'s last check, so a cut cancelled at that check has kept it: the find is complete
  // and of the model object itself, and the next asking reads it (o's last checks answer the same afterwards).
  it('q. a cancelled scan keeps nothing', async () => {
    const mesh = await plateOnSmallSlab();
    const { session: replayLike, loaded } = await holding(mesh, paced);
    const first = await checksOf(replayLike, BACK);
    const scans: [string, (session: S, ctx: OpContext) => Promise<unknown>][] = [
      ['existing', async (session, ctx) => session.existing({}, ctx)],
      ['recesses', async (session, ctx) => session.recesses({}, ctx)],
    ];
    for (const [name, scan] of scans) {
      const counting = context();
      const whole = await replayed(loaded, paced);
      await scan(whole, counting);
      expect(await checksOf(whole, BACK), name).toBeLessThan(first);
      // Stopped at its last check, the scan has answered nothing and the session has kept nothing of it: the cut
      // makes the find itself, as on a session that was never scanned, and answers the same.
      const session = await replayed(loaded, paced);
      await expect(scan(session, context(counting.checks())), name).rejects.toMatchObject({ code: 'cancelled' });
      expect(await checksOf(session, BACK), name).toBe(first);
      expect(await answer(session, BACK), name).toBe('1 piece, 6.50');
    }
  });

  it('r. a find that fails on a miss leaves the cap rule standing, throws nothing, and is made again at the next asking', async () => {
    /** A pacer that throws `fail()` at its `at`-th pace point once armed; it counts from the arming. */
    const faulty = (fail: () => Error) => {
      let [n, at] = [0, Infinity];
      return {
        options: { pacer: (tick: () => Promise<void>) => async () => {
          if (++n === at) throw fail();
          await tick();
        } }, // prettier-ignore
        arm: (k: number) => void ([n, at] = [0, k]),
        paces: () => n,
      };
    };
    const hooked = await holding(await withOldHooks());
    const side = await pegSide(hooked.session);
    // [the part, the plane, the answer, the pace points of the one read of the found back (none where no plate is found)]
    const rows: [name: string, model: ModelData, plane: P, then: string, read: number][] = [
      ['plateOnSmallSlab at its back', (await holding(await plateOnSmallSlab())).loaded, BACK, '1 piece, 6.50', 1],
      ['withOldHooks at a peg’s side face', hooked.loaded, side, 'too-much', 0],
    ];
    // Any failure of the find answers no, an error of the app's own or any other.
    const fails: [kind: string, fail: () => Error, shape: object][] = [
      ['an AppError', () => new AppError('internal', 'A fault in the find.'), { code: 'internal', message: 'A fault in the find.' }],
      ['a plain Error', () => new Error('A fault in the find.'), { message: 'A fault in the find.' }],
    ];
    for (const [kind, fail, shape] of fails) {
      for (const [part, model, plane, then, read] of rows) {
        const name = `${part}, ${kind}`;
        const counter = faulty(fail);
        const whole = await replayed(model, counter.options);
        counter.arm(Infinity);
        expect(await answer(whole, plane), name).toBe(then);
        const paces = counter.paces();
        expect(paces, name).toBeGreaterThan(30);
        // Asked again, everything is kept: the cut's own pace points.
        counter.arm(Infinity);
        expect(await answer(whole, plane), name).toBe(then);
        const cutOnly = counter.paces();
        let [swallowed, thrown, inRead] = [0, 0, 0];
        for (let k = 1; k <= paces; k++) {
          const fault = faulty(fail);
          const session = await replayed(model, fault.options);
          const before = session.state();
          fault.arm(k);
          const got = await answer(session, plane).catch((e: unknown) => e);
          if (got instanceof Error) {
            // One of the cut's own pace points: the fault is the op's, as before R1i.
            expect(got, `${name}, pace ${k}`).toMatchObject(shape);
            expect(got instanceof AppError, `${name}, pace ${k}`).toBe(kind === 'an AppError');
            thrown++;
          } else {
            // One of the find's, or of the read of the found back: no found plate is known, so the cap rule answers.
            expect(got, `${name}, pace ${k}`).toBe('too-much');
            swallowed++;
          }
          expect(session.state(), `${name}, pace ${k}`).toBe(before);
          expect(liveHandles(), `${name}, pace ${k}`).toBe(0);
          // Nothing was kept of what failed: asked again, with no scan between, it is made again and answers. A fault
          // in the find has the whole find made again; a fault in the read of the found back, the read alone.
          fault.arm(Infinity);
          expect(await answer(session, plane), `${name}, after pace ${k}`).toBe(then);
          if (!(got instanceof Error)) {
            expect([paces, cutOnly + read], `${name}, after pace ${k}`).toContain(fault.paces());
            if (fault.paces() !== paces) inRead++;
          }
        }
        expect(swallowed, name).toBeGreaterThan(30);
        expect(thrown, name).toBeGreaterThan(0);
        expect(swallowed + thrown, name).toBe(paces);
        expect(inRead, name).toBe(read);
        expect(thrown, name).toBe(cutOnly);
      }
    }
  });

  it('s. no scan was ever run: a hand-marked plane that is the plate’s back is cut, any other keeps the cap rule', async () => {
    const replay = await replayed((await holding(await plateOnSmallSlab())).loaded, paced);
    expect(await answer(replay, { n: [0, -1, 0], d: 10.1 })).toBe('too-much');
    expect(await answer(replay, { n: [1, 0, 0], d: 10 })).toBe('too-much');
    expect(await answer(replay, BACK)).toBe('1 piece, 6.50');
    expect((await replay.removeMount({ plane: BACK }, context())).mesh.indices.length / 3).toBe(12);
    // A part with hooks and no slots: the find is paid for the click on a peg's side face, finds no slots, and the cap
    // rule answers as it always did.
    const hooked = await holding(await withOldHooks(), paced);
    const side = await pegSide(hooked.session);
    const paid = await checksOf(hooked.session, side);
    expect(await answer(hooked.session, side)).toBe('too-much');
    expect(await checksOf(hooked.session, side)).toBeLessThan(paid - 30);
    await expect(hooked.session.removeMount({ plane: side }, context())).rejects.toMatchObject({ code: 'internal', detail: { blocked: 'too-much' } });
    expect(await answer(hooked.session, BACK)).toBe('4 piece, 10.60');
  });

  it('t. the find is the model’s: another part, another unit and other bodies never read it', async () => {
    const { session } = await holding(await plateOnSmallSlab());
    expect((await session.existing({}, context())).recess?.standsOn?.plane).toEqual(BACK);
    expect(await answer(session, BACK)).toBe('1 piece, 6.50');
    // The same session is given a part with no slots and the same planes: the 30 × 20 × 42 slab with a plain box
    // 60 × 6.5 × 50 on its back. Its cap (3 000) is over its wall (1 260), and no plate was found on it.
    const plain = join(await box(30, 20, 42), translated(await box(60, 6.5, 50), [0, -13.25, 0]));
    await session.load(stl(plain), context());
    expect(await answer(session, BACK)).toBe('too-much');
    expect(await session.existing({}, context())).toEqual({ mount: null, recess: null });
    expect(await answer(session, BACK)).toBe('too-much');

    // Another unit is another model. As inches the part is 25.4 times the size and its slots are no Multiconnect
    // slots: the old plane is a plane through the slab (over half the part past it), the scaled one has the cap over
    // the wall and no found plate. Back in mm, with no scan, the session makes the find and cuts.
    const unit = (await holding(await plateOnSmallSlab())).session;
    expect((await unit.existing({}, context())).recess?.standsOn?.plane).toEqual(BACK);
    await unit.setUnit({ unit: 'inch' }, context());
    expect(await answer(unit, BACK)).toBe('too-much');
    expect(await answer(unit, { n: BACK.n, d: 254 })).toBe('too-much');
    expect((await unit.existing({}, context())).recess).toBeNull();
    expect(await answer(unit, { n: BACK.n, d: 254 })).toBe('too-much');
    await unit.setUnit({ unit: 'mm' }, context());
    expect(await answer(unit, BACK)).toBe('1 piece, 6.50');

    // Two bodies: the plated slab as Part and a box beside it, behind the back's plane, as Other. With Part left out
    // nothing stands past the old plane (a lone body that does not cross it: `nothing`, not `too-much`); with Other
    // left out, and no scan of that model, the plate comes off.
    const plateTris = (await plateOnSmallSlab()).indices.length / 3;
    const two = createSession();
    const both = await two.load({ file: fileOf(objFile(join(await plateOnSmallSlab(), translated(await box(10, 10, 10), [40, 0, 0])), [{ name: 'Part', triStart: 0 }, { name: 'Other', triStart: plateTris }])), name: 'two.obj' }, context());
    expect(both.bodies.map(({ solid, included }) => [solid, included])).toEqual([[true, true], [true, true]]);
    expect((await two.existing({}, context())).recess?.standsOn?.plane).toEqual(BACK);
    expect(await answer(two, BACK)).toBe('1 piece, 6.50');
    await two.setBodies({ included: [false, true] }, context());
    expect(await answer(two, BACK)).toBe('nothing');
    await two.setBodies({ included: [true, false] }, context());
    expect(await answer(two, BACK)).toBe('1 piece, 6.50');

    // A body put back in after the scan: Other is a box 40 × 40 × 40 that crosses the back's plane by 6. Scanned with
    // it left out, the plate's back is found and cut; with it put back in, and no scan, the find of that model is
    // made for the asking and answers none (the box passes through the level), so the cap rule stands.
    const crossing = createSession();
    await crossing.load({ file: fileOf(objFile(join(await plateOnSmallSlab(), translated(await box(40, 40, 40), [80, 4, 0])), [{ name: 'Part', triStart: 0 }, { name: 'Other', triStart: plateTris }])), name: 'two.obj' }, context());
    await crossing.setBodies({ included: [true, false] }, context());
    expect((await crossing.existing({}, context())).recess?.standsOn?.plane).toEqual(BACK);
    expect(await answer(crossing, BACK)).toBe('1 piece, 6.50');
    await crossing.setBodies({ included: [true, true] }, context());
    expect(await answer(crossing, BACK)).toBe('too-much');
    expect((await crossing.existing({}, context())).recess?.standsOn).toBeNull();
    expect(await answer(crossing, BACK)).toBe('too-much');

    // The slots of a body that is left out are not read, by the scan or by the cut's own find: the plated slab as
    // Plate, left out, and beside it as Part the slab with a plain box on its back (cap 3 000 over wall 1 260), on the
    // same plane. Replayed with no scan, the cut at that plane keeps the cap rule.
    const beside = translated(plain, [100, 0, 0]);
    const out = createSession();
    const apart = await out.load({ file: fileOf(objFile(join(await plateOnSmallSlab(), beside), [{ name: 'Plate', triStart: 0 }, { name: 'Part', triStart: plateTris }])), name: 'two.obj' }, context());
    expect(apart.bodies.map(({ solid, included }) => [solid, included])).toEqual([[true, true], [true, true]]);
    await out.setBodies({ included: [false, true] }, context());
    const unscanned = await replayed(out.current() as ModelData);
    expect(await answer(unscanned, BACK)).toBe('too-much');
    expect(await unscanned.existing({}, context())).toEqual({ mount: null, recess: null });
    expect(await answer(unscanned, BACK)).toBe('too-much');

    // Another unit, with a back that is the same plane in both: the part moved 10 along Y, its back at d = 0. Scanned
    // and cut in mm; as inches, with no scan, the plane is no found plate's back.
    const zero: P = { n: [0, -1, 0], d: 0 };
    const scaled = (await holding(translated(await plateOnSmallSlab(), [0, 10, 0]))).session;
    const at = (await scaled.existing({}, context())).recess?.standsOn?.plane as P;
    expect(at.n).toEqual([0, -1, 0]);
    expect(at.d).toBeCloseTo(0, 6);
    expect(await answer(scaled, zero)).toBe('1 piece, 6.50');
    await scaled.setUnit({ unit: 'inch' }, context());
    expect(await answer(scaled, zero)).toBe('too-much');
    expect(liveHandles()).toBe(0);
  });

  it('u. Put them back, and plates on opposite faces', async () => {
    const { session, loaded } = await holding(await plateOnSmallSlab());
    const back = (await session.existing({}, context())).recess?.standsOn?.plane as P;
    const cleaned = await session.removeMount({ plane: back }, context());
    // "Put them back" loads the model the page kept from before the cut (§8.4), and the page does not scan again.
    await session.load({ model: loaded }, context());
    expect(await answer(session, back)).toBe('1 piece, 6.50');
    expect(await session.removeMount({ plane: back }, context())).toEqual(cleaned);

    // A second plate on the opposite face: the first comes off, the scan then answers the second, and it comes off.
    const twice = await holding(await plated(await plateOnSmallSlab(), { systemId: 'multiboard', plane: { n: [0, 1, 0], d: 10 }, upM: [0, 0, 1], slots: 1 }));
    const seen: P[] = [];
    for (let round = 0; round < 3; round++) {
      const plane = (await twice.session.existing({}, context())).recess?.standsOn?.plane;
      if (!plane) break;
      seen.push(plane);
      expect(await answer(twice.session, plane), `round ${round}`).toBe('1 piece, 6.50');
      await twice.session.removeMount({ plane }, context());
    }
    expect(seen.map(({ n, d }) => [n[1], d]).sort()).toEqual([[-1, 10], [1, 10]]);
    expect(twice.session.current()?.mesh.indices.length).toBe(3 * 12);
    expect(twice.session.current()?.volume).toBeCloseTo(25200, 2);
    expect(await twice.session.existing({}, context())).toEqual({ mount: null, recess: null });
  });

  it('v. sure hooks and a capped plate on one part: the hooks lead, and the plate’s back is still the found back', async () => {
    // `withOldHooks` and, 100 beside it and 5 forward, `plateOnSmallSlab` turned half round: its plate faces +Y.
    const mesh = join(await withOldHooks(), translated(posed(await plateOnSmallSlab(), [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], [0, 0, 0]), [100, 5, 0]));
    const { session } = await holding(mesh);
    const found = await session.existing({}, context());
    expect(found.mount?.tier).toBe('sure');
    expect(leadOf(found.mount, found.recess)).toMatchObject({ kind: 'mount', tier: 'sure' });
    const back = found.recess?.standsOn?.plane as P;
    expect(back).toEqual({ n: [0, 1, 0], d: 15 });
    expect(await answer(session, back)).toBe('1 piece, 6.50');
    expect(await answer(session, { n: [0, -1, 0], d: 10 })).toBe('4 piece, 10.60');
    expect(await answer(session, await pegSide(session))).toBe('too-much');
    expect(await answer(session, { n: [0, 1, 0], d: 15.1 })).toBe('too-much');
  });

  // The cap rule is left out only at a back the gate answered by leaving it out. A back the cap rule lets through
  // (skadify's own plate on a slab: the wall is larger than the cap) is cut as before R1i, and a plane beside it keeps
  // the cap rule as before R1i too: 0.04 deeper no wall lies in the plane, so the cap is over it.
  it('w. beside a found back that the cap rule lets through, the cap rule stands', async () => {
    const backer = await withMulticonnectBacker('multiboard', 'slab');
    const { session, loaded } = await holding(backer, paced);
    const back = (await session.existing({}, context())).recess?.standsOn?.plane as P;
    expect(back).toEqual(BACK);
    const sessions: [string, S][] = [['scanned', session], ['replayed', await replayed(loaded, paced)]];
    for (const [name, each] of sessions) {
      expect(await answer(each, back), name).toBe('1 piece, 6.50');
      // In front of the back the slab's face is still the wall of the cut (within 2 · WALL_DIST under the plane).
      expect(await answer(each, { n: back.n, d: back.d + 0.04 }), name).toBe('1 piece, 6.46');
      expect(await answer(each, { n: back.n, d: back.d + 0.06 }), name).toBe('1 piece, 6.44');
      for (const off of [-0.02, -0.04, -0.06]) expect(await answer(each, { n: back.n, d: back.d + off }), `${name}, d ${off}`).toBe('too-much');
      await expect(each.removeMount({ plane: { n: back.n, d: back.d - 0.04 } }, context()), name).rejects.toMatchObject({ code: 'internal', detail: { blocked: 'too-much' } });
    }
    // Whether the gate left the cap rule out is read once, at the first asking beside the back, and kept.
    const fresh = await replayed(loaded, paced);
    await fresh.existing({}, context());
    const beside: P = { n: back.n, d: back.d - 0.04 };
    const first = await checksOf(fresh, beside);
    expect(await checksOf(fresh, beside)).toBe(first - 1);
    expect(await checksOf(fresh, beside)).toBe(first - 1);
    expect(liveHandles()).toBe(0);
  });

  // What the session keeps of a find is its own copy: nothing done to an answer in the same process changes what the
  // cut trusts.
  it('x. the kept back is a copy of the answer’s plane', async () => {
    const scans: ((session: S) => Promise<{ n: Vec3; d: number } | undefined>)[] = [
      async (session) => (await session.existing({}, context())).recess?.standsOn?.plane,
      async (session) => (await session.recesses({}, context()))?.standsOn?.plane,
    ];
    for (const [k, scan] of scans.entries()) {
      const { session } = await holding(await plateOnSmallSlab());
      const plane = await scan(session);
      expect(plane, `scan ${k}`).toEqual(BACK);
      if (!plane) continue;
      plane.d = 5;
      plane.n[1] = 1;
      expect(await answer(session, BACK), `scan ${k}`).toBe('1 piece, 6.50');
      expect(await answer(session, { n: [0, -1, 0], d: 5 }), `scan ${k}`).toBe('too-much');
    }
  });
});
