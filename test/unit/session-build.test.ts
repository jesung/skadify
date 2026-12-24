// The build and export ops of the session (DESIGN §4.4, §6.11, §10): the frame check, the kept build and when it is
// rebuilt, 'auto', the file names, a respawn giving the same bytes, and the coupons without a model.
import { describe, expect, it, vi } from 'vitest';
import type { Vec3 } from '../../src/geom/types';
import { LIMITS } from '../../src/io/limits';
import { parse3mf } from '../../src/io/threemf/read';
import { parseStl } from '../../src/io/stl';
import type { ExportRequest } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Placement } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { NO_PACE } from '../../src/geom/pace';
import { SUPPORT_MARGIN } from '../../src/geom/tolerances';
import { Arena, manifold, toManifold } from '../../src/geom/manifoldBridge';
import { binaryStl, objFile, slab, withOldHooks, withOldHooksTwoBodies } from '../fixtures/gen';

const builds = vi.hoisted(() => vi.fn());
vi.mock('../../src/build/apply', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/build/apply')>();
  return {
    ...real,
    applyBuild: async (...args: Parameters<typeof real.applyBuild>) => {
      builds();
      return real.applyBuild(...args);
    },
  };
});

const ctx = (): OpContext & { stages: string[] } => {
  const stages: string[] = [];
  return { stages, progress: (s) => void stages.push(s), yield: async () => {}, check: () => {} };
};
const settled = <T>(op: () => T | Promise<T>): Promise<T> => Promise.resolve().then(op);
const plane = { n: [0, -1, 0] as Vec3, d: 10 };
const frame = { plane, upM: [0, 0, 1] as Vec3 };
const GOLDEN: Placement = {
  kind: 'points',
  systemId: 'skadis',
  connectorId: 'skadis.hook',
  attach: 'fused',
  params: {},
  standoff: 0,
  t: [20, 0],
  items: [
    { site: [-2, 1], role: 'primary' },
    { site: [0, 1], role: 'primary' },
    { site: [-1, -1], role: 'secondary' },
    { site: [1, -1], role: 'secondary' },
  ],
};
const build = { placement: GOLDEN, removal: null, pad: null, margin: 0 };
const request = (over: Partial<ExportRequest> = {}): ExportRequest => ({ frame, build, format: '3mf-merged', orientation: 'auto', baseName: 'slab.stl', ...over });

async function slabSession() {
  const session = createSession();
  await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx());
  await session.setFrame({ ...frame, pad: null }, ctx());
  return session;
}

describe('workers/session: build.apply, export.encode, coupon.build', () => {
  it('refuses without a model, without a frame and with another frame', async () => {
    await expect(settled(() => createSession().apply({ frame, build }, ctx()))).rejects.toMatchObject({ code: 'internal' });
    const session = createSession();
    await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx());
    await expect(settled(() => session.encode(request(), ctx()))).rejects.toMatchObject({ code: 'internal', message: 'No mount frame is set.' });
    await session.setFrame({ ...frame, pad: null }, ctx());
    const other = { ...frame, upM: [1, 0, 0] as Vec3 };
    await expect(settled(() => session.apply({ frame: other, build }, ctx()))).rejects.toMatchObject({ message: 'The mount frame has changed.' });
  });

  it('encodes the kept build; rebuilds after a new frame, for another placement and in a fresh session, with the same bytes', async () => {
    const session = await slabSession();
    builds.mockClear();
    const applied = ctx();
    const summary = await session.apply({ frame, build }, applied);
    expect(applied.stages).toEqual(['boolean', 'verify']);
    expect(builds).toHaveBeenCalledTimes(1);
    const encoded = ctx();
    const first = await session.encode(request(), encoded);
    expect(encoded.stages).toEqual(['encode']);
    expect(builds).toHaveBeenCalledTimes(1);
    expect(first.fileName).toBe('slab-skadis-hook.3mf');
    expect(first.mime).toBe('model/3mf');
    // A structured clone of the request names the same build.
    await session.encode(structuredClone(request()), ctx());
    expect(builds).toHaveBeenCalledTimes(1);

    await session.setFrame({ ...frame, pad: null }, ctx());
    const again = await session.encode(request(), ctx());
    expect(builds).toHaveBeenCalledTimes(2);
    expect(Buffer.from(again.bytes).equals(Buffer.from(first.bytes))).toBe(true);
    await session.encode(request({ build: { ...build, placement: { ...GOLDEN, items: GOLDEN.items.slice(0, 2) } } }), ctx());
    expect(builds).toHaveBeenCalledTimes(3);

    const respawned = await slabSession();
    const fresh = await respawned.encode(request(), ctx());
    expect(builds).toHaveBeenCalledTimes(4);
    expect(Buffer.from(fresh.bytes).equals(Buffer.from(first.bytes))).toBe(true);

    // Read back: one manifold part of the built volume.
    const read = await parse3mf(first.bytes, LIMITS, NO_PACE);
    expect(read.bodies).toHaveLength(1);
    expect(summary.volumeAfter as number).toBeCloseTo(120_969.419, 1);
    const arena = new Arena();
    try {
      const part = toManifold(arena, await manifold(), read.mesh);
      expect(part.status()).toBe('NoError');
      const components = part.decompose();
      expect(components).toHaveLength(1);
      for (const c of components) c.delete();
      expect(Math.abs(part.volume() / (summary.volumeAfter as number) - 1)).toBeLessThan(1e-5);
    } finally {
      arena.dispose();
    }
  });

  it('17. the 3MF names the removal (§8.3, owner decision 20)', async () => {
    const SAID = ' · old connectors removed';
    const names = async (bytes: Uint8Array): Promise<string[]> => (await parse3mf(bytes, LIMITS, NO_PACE)).bodies.map((b) => b.name);
    const spread = { ...build, placement: { ...GOLDEN, params: { spacing: 0.3 } } };
    /** A session holding `withOldHooksTwoBodies()` with the slab's old connectors cut off and the frame set. The cube
     *  is left out, so the frame is the slab's and GOLDEN fits; it is written to the file all the same. */
    const cleaned = async () => {
      const { mesh, bodies } = await withOldHooksTwoBodies();
      const session = createSession();
      await session.load({ file: objFile(mesh, bodies).slice().buffer, name: 'two.obj' }, ctx());
      await session.setBodies({ included: [true, false] }, ctx());
      await session.removeMount({ plane }, ctx());
      await session.setFrame({ ...frame, pad: null }, ctx());
      return session;
    };
    const session = await cleaned();
    expect(session.current()?.removed).toEqual({ bodies: [0], plane });
    // The cut body says so; the cube, which was not cut, is named as it was.
    const first = await session.encode(request({ baseName: 'two.obj' }), ctx());
    expect(await names(first.bytes)).toEqual([`Slab${SAID}`, 'Box']);
    expect(first.fileName).toBe('two-skadis-hook.3mf');
    // Spread, the Spacing suffix follows it on every object.
    expect(await names((await session.encode(request({ baseName: 'two.obj', build: spread }), ctx())).bytes)).toEqual([`Slab${SAID} · Spacing +0.3%`, 'Box · Spacing +0.3%']);
    // Equal requests give equal bytes, from the kept build and from a session that ran the removal again.
    const same = await session.encode(structuredClone(request({ baseName: 'two.obj' })), ctx());
    expect(Buffer.from(same.bytes).equals(Buffer.from(first.bytes))).toBe(true);
    const again = await (await cleaned()).encode(request({ baseName: 'two.obj' }), ctx());
    expect(Buffer.from(again.bytes).equals(Buffer.from(first.bytes))).toBe(true);
    // A replayed model (a respawn) names it too: the note rides the model.
    const replayed = createSession();
    await replayed.load({ model: structuredClone(session.current() as NonNullable<ReturnType<typeof session.current>>) }, ctx());
    await replayed.setFrame({ ...frame, pad: null }, ctx());
    expect(Buffer.from((await replayed.encode(request({ baseName: 'two.obj' }), ctx())).bytes).equals(Buffer.from(first.bytes))).toBe(true);

    // The download loaded back, its new hooks cut off again: a name that has the suffix keeps one.
    const back = createSession();
    const reloaded = await back.load({ file: first.bytes.slice().buffer, name: 'two-skadis-hook.3mf' }, ctx());
    expect(reloaded.bodies.map((b) => b.name)).toEqual([`Slab${SAID}`, 'Box']);
    await back.setBodies({ included: [true, false] }, ctx());
    expect((await back.removal({ plane }, ctx())).pieces).toBe(4);
    await back.removeMount({ plane }, ctx());
    await back.setFrame({ ...frame, pad: null }, ctx());
    expect(await names((await back.encode(request({ build: spread }), ctx())).bytes)).toEqual([`Slab${SAID} · Spacing +0.3%`, 'Box · Spacing +0.3%']);
    expect(await names((await back.encode(request(), ctx())).bytes)).toEqual([`Slab${SAID}`, 'Box']);

    // An STL has no names: its bytes carry no word of the removal.
    const stl = await session.encode(request({ baseName: 'two.obj', format: 'stl' }), ctx());
    const text = new TextDecoder('latin1').decode(stl.bytes);
    expect(text).not.toContain('removed');
    expect(text).not.toContain('Slab');
    // The slab with its new hooks (withSkadisHooks's 868 triangles) and the cube's 12.
    expect((await parseStl(stl.bytes, 1e6, NO_PACE)).mesh.indices.length / 3).toBe(868 + 12);

    // One body from an STL: its name as for a slab never cut, and the words after it.
    const bare = createSession();
    await bare.load({ file: binaryStl(await slab()).slice().buffer, name: 'hooked.stl' }, ctx());
    await bare.setFrame({ ...frame, pad: null }, ctx());
    const uncut = await names((await bare.encode(request(), ctx())).bytes);
    expect(uncut).toHaveLength(1);
    expect(uncut[0]).not.toContain('removed');
    const hooked = createSession();
    await hooked.load({ file: binaryStl(await withOldHooks()).slice().buffer, name: 'hooked.stl' }, ctx());
    await hooked.removeMount({ plane }, ctx());
    await hooked.setFrame({ ...frame, pad: null }, ctx());
    const cut = await names((await hooked.encode(request(), ctx())).bytes);
    expect(cut).toEqual([`${uncut[0]}${SAID}`]);
  });

  it('writes a build bound to an orientation only in that orientation (owner decision 32)', async () => {
    const session = await slabSession();
    const onSide = { ...build, margin: SUPPORT_MARGIN, orientation: 'on-side' as const };
    const file = await session.encode(request({ build: onSide, orientation: 'on-side' }), ctx());
    expect(file.bytes.length).toBeGreaterThan(0);
    // The slab's file is upright, so Auto keeps it as it is: not the orientation the build was made for.
    for (const orientation of ['as-hung', 'original', 'auto'] as const) {
      await expect(session.encode(request({ build: onSide, orientation }), ctx())).rejects.toMatchObject({ code: 'internal' });
    }
    const hung = { ...build, margin: 0, orientation: 'as-hung' as const };
    expect((await session.encode(request({ build: hung, orientation: 'as-hung' }), ctx())).bytes.length).toBeGreaterThan(0);
  });

  it("resolves 'auto' to the build's default and names an STL", async () => {
    const session = await slabSession();
    const auto = await session.encode(request({ format: 'stl' }), ctx());
    const original = await session.encode(request({ format: 'stl', orientation: 'original' }), ctx());
    const side = await session.encode(request({ format: 'stl', orientation: 'on-side' }), ctx());
    expect(auto.fileName).toBe('slab-skadis-hook.stl');
    expect(auto.mime).toBe('model/stl');
    // Auto prints as in the file (P1): the side print stays a choice.
    expect(Buffer.from(auto.bytes).equals(Buffer.from(original.bytes))).toBe(true);
    expect(Buffer.from(auto.bytes).equals(Buffer.from(side.bytes))).toBe(false);
    expect((await parseStl(side.bytes, 1e6, NO_PACE)).mesh.indices.length).toBe((await parseStl(auto.bytes, 1e6, NO_PACE)).mesh.indices.length);
  });

  it('builds the coupons with no model', async () => {
    const c = ctx();
    const file = await createSession().coupon({ systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, fitXy: 0 }, c);
    expect(c.stages).toEqual(['connectors', 'encode']);
    expect(file.fileName).toBe('skadify-fit-test-skadis.3mf');
    expect((await parse3mf(file.bytes, LIMITS, NO_PACE)).bodies).toHaveLength(8);
  });

  /**
   * The width of the connector material in an STL: the vertices behind the back (`behind`), in two columns along
   * `axis` split at their largest gap, each column's extent (the hook and tab of a column share it).
   */
  const widths = async (bytes: Uint8Array, behind: (y: number) => boolean, axis: 0 | 2): Promise<number[]> => {
    const P = (await parseStl(bytes, 1e6, NO_PACE)).mesh.positions;
    const v: number[] = [];
    for (let i = 0; i < P.length; i += 3) if (behind(P[i + 1] ?? NaN)) v.push(P[i + axis] ?? NaN);
    v.sort((a, b) => a - b);
    let cut = 1;
    for (let i = 1; i < v.length; i++) if ((v[i] ?? 0) - (v[i - 1] ?? 0) > (v[cut] ?? 0) - (v[cut - 1] ?? 0)) cut = i;
    return [v.slice(0, cut), v.slice(cut)].map((c) => (c.at(-1) ?? NaN) - (c[0] ?? NaN));
  };

  it('a download carries the width its request names (§6.12): narrower rebuilds, measured in each file', async () => {
    const session = await slabSession();
    builds.mockClear();
    // As in the file the back is y_M = −10 and the width runs along x_M; on its side the file keeps y_W (the pieces
    // behind y = 0) and the width stands along z.
    const upright = (b: Uint8Array) => widths(b, (y) => y < -10.5, 0);
    const lying = (b: Uint8Array) => widths(b, (y) => y > 0.5, 2);
    expect((await session.apply({ frame, build }, ctx())).widthMargin).toBe(0);
    const narrow = { ...build, margin: SUPPORT_MARGIN };
    for (const w of await upright((await session.encode(request({ format: 'stl', build: narrow, orientation: 'original' }), ctx())).bytes)) expect(w).toBeCloseTo(4.2, 4);
    expect(builds).toHaveBeenCalledTimes(2);
    for (const w of await lying((await session.encode(request({ format: 'stl', build: narrow, orientation: 'on-side' }), ctx())).bytes)) expect(w).toBeCloseTo(4.2, 4);
    expect(builds).toHaveBeenCalledTimes(2);
    for (const w of await lying((await session.encode(request({ format: 'stl', orientation: 'on-side' }), ctx())).bytes)) expect(w).toBeCloseTo(4.6, 4);
    expect(builds).toHaveBeenCalledTimes(3);
  });
});
