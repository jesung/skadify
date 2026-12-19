// build.apply (DESIGN §6.11, §11.2): the slab golden fused into one solid of the expected volume, bodies by overlap,
// a connector off the part, non-solid bodies, overlapping shells, cancels, and no handle or heap left behind.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BuildRequest } from '../../src/build/apply';
import { transformPoint } from '../../src/geom/mat4';
import type { Pace } from '../../src/geom/pace';
import type { TriMesh, Vec2, Vec3 } from '../../src/geom/types';
import { SUPPORT_MARGIN } from '../../src/geom/tolerances';
import type { OpContext } from '../../src/rpc/server';
import { indicesOf, reduce, type Points } from '../../src/systems/lattice';
import { SKADIS } from '../../src/systems/skadis';
import type { ManifoldApi, Placement } from '../../src/systems/types';
import type { Session } from '../../src/workers/session';
import { binaryStl, box, gridCube, hollowCube, join, objFile, open, slab, translated, twoBodies, TWO_BODIES } from '../fixtures/gen';

// Every WebAssembly instance's memory, patched before the bridge initialises (as manifold-heap.test).
const memories: WebAssembly.Memory[] = [];
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = (async (...args: Parameters<typeof instantiate>) => {
  const result: unknown = await instantiate(...args);
  const instance = result instanceof WebAssembly.Instance ? result : (result as WebAssembly.WebAssemblyInstantiatedSource).instance;
  memories.push(...Object.values(instance.exports).filter((x) => x instanceof WebAssembly.Memory));
  return result;
}) as typeof instantiate;

let bridge: typeof import('../../src/geom/manifoldBridge');
let apply: typeof import('../../src/build/apply');
let coupon: typeof import('../../src/build/coupon');
let sessions: typeof import('../../src/workers/session');
let heap: WebAssembly.Memory;
let m: ManifoldApi;

beforeAll(async () => {
  bridge = await import('../../src/geom/manifoldBridge');
  apply = await import('../../src/build/apply');
  coupon = await import('../../src/build/coupon');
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
const L = SKADIS.lattice as Points;

/** A session holding `bytes`, with the bodies `included` and the frame of the back plane −Y at y = −10, up +Z. */
async function sessionOf(bytes: Uint8Array, name: string, included?: boolean[], plane = { n: [0, -1, 0] as Vec3, d: 10 }, upM: Vec3 = [0, 0, 1]): Promise<Session> {
  const session = sessions.createSession();
  await session.load({ file: bytes.slice().buffer, name }, ctx);
  if (included) await session.setBodies({ included }, ctx);
  await session.setFrame({ plane, upM, pad: null }, ctx);
  return session;
}

const build = (session: Session, placement: Placement, pace: Pace = NO_PACE, margin = 0) => {
  const s = session.state();
  if (!s?.mount) throw new Error('no mount');
  return apply.applyBuild(m, s.model, s.bodyProps, s.mount, { placement, removal: null, pad: null, margin }, pace);
};

/** search.test's golden on slab: hooks at W (±40, 20), tabs at (±40, −20), t = (20, 0). */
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

/** Primary hooks at the W points `at`, which must lie on one lattice. */
function hooksAt(at: Vec2[]): Placement {
  const t = reduce(at[0] as Vec2, L);
  return { ...GOLDEN, t, items: at.map((p) => ({ site: indicesOf(L, t, p), role: 'primary' as const })) };
}

/** The W point of a model point, on the session's frame. */
const toW = (session: Session, p: Vec3): Vec2 => {
  const w = transformPoint(session.state()?.mount?.frame.T_WM as Float64Array, p);
  return [w[0], w[2]];
};

/** The volume of a closed mesh, by signed tetrahedra (float64). */
function volumeOf({ positions: P, indices: I }: TriMesh): number {
  let v = 0;
  const at = (k: number): Vec3 => [P[3 * k] ?? 0, P[3 * k + 1] ?? 0, P[3 * k + 2] ?? 0];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [at(I[t] ?? 0), at(I[t + 1] ?? 0), at(I[t + 2] ?? 0)];
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
}

/** A 20 mm cube centred at (90, 0, 0) without its top two triangles: open. */
async function openBox(): Promise<TriMesh> {
  const { positions, indices } = translated(await box(20, 20, 20), [90, 0, 0]);
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [...indices.subarray(i, i + 3)];
    if (!corners.every((v) => positions[3 * v + 2] === 10)) kept.push(...corners);
  }
  return { positions, indices: Uint32Array.from(kept) };
}

// The hook (§7.2.1): 4.6 · (5.9 · 6.3 + 4.5 · 11.3 − 2²/2 − 0.5 · 1.0/2) = 4.6 · 85.77 = 394.542, less its 0.5 edge
// chamfers, 2 · (8.9 · 0.5²/2 − 0.5³/3) on the top edges and 2 · (9.8 · 0.5²/2 − 0.5³) on the back edges: 390.200333.
// Less its hollow core (owner decision 24): six 16-gon pins of 0.3, 8 · 0.15² · sin(π/8) per mm, two each 9.3, 9.3 and
// 8.35 long: 3.712795, so 386.487538. Embedded: 4.6 · 0.6 · 6.3 less the top edges' 2 · 0.6 · 0.5²/2. The tab is
// 4.6 · 28.58 = 131.468. At the 4.7 width (until owner decision 30) the slab golden was 120,990.837.
const CORE = 8 * 0.15 ** 2 * Math.sin(Math.PI / 8) * 2 * (9.3 + 9.3 + 8.35);
const HOOK_OUT = 4.6 * 85.77 - 2 * (8.9 * 0.125 - 0.125 / 3) - 2 * (9.8 * 0.125 - 0.125) - CORE - (4.6 * 0.6 * 6.3 - 2 * 0.6 * 0.125);
const TAB_OUT = 131.468 - 4.6 * 0.6 * 5.8;

describe('build/apply (§6.11)', () => {
  it('slab + the golden placement: one solid of 120,969.419 mm³, side print recommended, auto as in the file', async () => {
    const session = await sessionOf(binaryStl(await slab()), 'slab.stl');
    const { summary, parts } = await build(session, GOLDEN);
    expect(parts).toHaveLength(1);
    expect(summary.volumeBefore).toBeCloseTo(120_000, 6);
    expect(120_000 + 2 * HOOK_OUT + 2 * TAB_OUT).toBeCloseTo(120_969.419, 3);
    expect(summary.volumeAfter as number).toBeCloseTo(120_969.419, 1);
    expect(Math.abs((summary.volumeAfter as number) / 120_969.419 - 1)).toBeLessThan(1e-3);
    expect(volumeOf(parts[0]?.mesh as TriMesh)).toBeCloseTo(summary.volumeAfter as number, 0);
    expect(summary.warnings).toEqual([]);
    expect(summary.triangles).toBe((parts[0]?.mesh.indices.length ?? 0) / 3);
    expect(summary.orientation).toMatchObject({ auto: 'original', autoWhy: null, autoReason: null, printability: 0, recommend: 'on-side' });
    const arena = new bridge.Arena();
    const solid = bridge.toManifold(arena, m, parts[0]?.mesh as TriMesh);
    expect(solid.status()).toBe('NoError');
    expect(solid.genus()).toBe(-12); // the two hooks' six closed core voids each (owner decision 24)
    const comps = solid.decompose();
    expect(comps).toHaveLength(1);
    for (const c of comps) c.delete();
    arena.dispose();
    expect(bridge.liveHandles()).toBe(0);
  });

  it('made narrower (§6.12): the margin echoed, the advice unchanged; only SUPPORT_MARGIN, so the removed 0.1 opt-in is refused', async () => {
    const session = await sessionOf(binaryStl(await slab()), 'slab.stl');
    const set = await build(session, GOLDEN);
    const narrow = await build(session, GOLDEN, NO_PACE, SUPPORT_MARGIN);
    // Outside the part each piece is w · (profile area − EMBED · its height) less chamfers that do not depend on w:
    // 21.418 mm³ less per 0.1 mm.
    expect(0.1 * 2 * (85.77 - 0.6 * 6.3 + 131.468 / 4.6 - 0.6 * 5.8)).toBeCloseTo(21.418, 9);
    expect(narrow.summary.volumeAfter as number).toBeCloseTo(120_969.419 - 4 * 21.418, 1);
    expect([set.summary.widthMargin, narrow.summary.widthMargin]).toEqual([0, SUPPORT_MARGIN]);
    expect(narrow.summary.orientation).toEqual(set.summary.orientation);
    expect(set.summary.orientation).toMatchObject({ widens: { original: false, 'on-side': true, 'as-hung': false } });
    expect(set.summary.orientation.width).toBeCloseTo(4.6, 9);
    for (const margin of [0.1, 0.05, 0.2, -0.1]) await expect(build(session, GOLDEN, NO_PACE, margin)).rejects.toMatchObject({ code: 'internal' });
    expect(bridge.liveHandles()).toBe(0);
  });

  it('made SUPPORT_MARGIN 0.4 narrower (owner decision 32): 4 × 21.418 mm³ less; widthAt per orientation; orientation binds the margin', async () => {
    const session = await sessionOf(binaryStl(await slab()), 'slab.stl');
    const s = session.state();
    if (!s?.mount) throw new Error('no mount');
    const { model, bodyProps, mount } = s;
    const at = (margin: number, orientation?: 'original' | 'on-side' | 'as-hung') =>
      apply.applyBuild(m, model, bodyProps, mount, { placement: GOLDEN, removal: null, pad: null, margin, ...(orientation ? { orientation } : {}) }, NO_PACE);
    expect(SUPPORT_MARGIN).toBe(0.4);
    const narrow = await at(SUPPORT_MARGIN, 'on-side');
    expect(narrow.summary.volumeAfter as number).toBeCloseTo(120_969.419 - 4 * 21.418, 1);
    expect(narrow.summary.widthMargin).toBe(0.4);
    const { widthAt } = narrow.summary.orientation;
    expect(widthAt.original).toBeCloseTo(4.6, 9);
    expect(widthAt['as-hung']).toBeCloseTo(4.6, 9);
    expect(widthAt['on-side']).toBeCloseTo(4.2, 9);
    // The slab's file is upright: on its side the supports touch the hooks' sides, as hung and as in the file they do not.
    expect((await at(0, 'as-hung')).summary.widthMargin).toBe(0);
    expect((await at(0, 'original')).summary.widthMargin).toBe(0);
    for (const [margin, o] of [[0, 'on-side'], [SUPPORT_MARGIN, 'as-hung'], [SUPPORT_MARGIN, 'original'], [0.1, 'on-side']] as const) {
      await expect(at(margin, o)).rejects.toMatchObject({ code: 'internal' });
    }
    expect(bridge.liveHandles()).toBe(0);
  });

  it('is deterministic: two builds give the same positions and indices', async () => {
    const session = await sessionOf(binaryStl(await slab()), 'slab.stl');
    const [a, b] = [await build(session, GOLDEN), await build(session, GOLDEN)];
    expect(Buffer.from(a.parts[0]?.mesh.positions.buffer as ArrayBuffer).equals(Buffer.from(b.parts[0]?.mesh.positions.buffer as ArrayBuffer))).toBe(true);
    expect(a.parts[0]?.mesh.indices).toEqual(b.parts[0]?.mesh.indices);
  });

  it('assigns each item to the body it overlaps (twoBodies), and writes a body left out as it is', async () => {
    const bytes = objFile(await twoBodies(), TWO_BODIES);
    const session = await sessionOf(bytes, 'two.obj');
    // The Box is centred at x_M = 90, the slab spans x_M ∈ [−50, 50]: one hook on each, 80 mm apart on one row.
    const boxSite = toW(session, [90, -10, 0]);
    const placement = hooksAt([boxSite, [boxSite[0] + 80, boxSite[1]]]);
    const { parts, summary } = await build(session, placement);
    expect(parts.map((p) => p.name)).toEqual(['Slab', 'Box']);
    expect(volumeOf(parts[0]?.mesh as TriMesh)).toBeCloseTo(120_000 + HOOK_OUT, 1);
    expect(volumeOf(parts[1]?.mesh as TriMesh)).toBeCloseTo(8_000 + HOOK_OUT, 1);
    expect(summary.volumeAfter as number).toBeCloseTo(128_000 + 2 * HOOK_OUT, 1);

    // The Box left out: the hook on the slab only, the Box written as its own triangles.
    const without = await sessionOf(bytes, 'two.obj', [true, false]);
    const slabSite = toW(without, [0, -10, 0]);
    const built = await build(without, hooksAt([slabSite]));
    const model = without.state()?.model;
    const own = bridge.bodyMesh(model?.mesh as TriMesh, model?.bodies[1] as NonNullable<typeof model>['bodies'][number]);
    expect(built.parts[1]?.mesh.positions).toEqual(own.positions);
    expect(built.parts[1]?.mesh.indices).toEqual(own.indices);
    expect(volumeOf(built.parts[0]?.mesh as TriMesh)).toBeCloseTo(120_000 + HOOK_OUT, 1);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('a connector beyond the part is connector-detached, naming it, with no handle left', async () => {
    const session = await sessionOf(binaryStl(await slab()), 'slab.stl');
    // Items 0 and 1 on the slab; item 2 at x_W = 100, 50 mm past its edge.
    const placement = hooksAt([[-20, 20], [20, 20], [100, 20]]);
    await expect(build(session, placement)).rejects.toMatchObject({ code: 'connector-detached', detail: { item: 2 } });
    expect(bridge.liveHandles()).toBe(0);
    // With two bodies, the same check comes from the overlap.
    const two = await sessionOf(objFile(await twoBodies(), TWO_BODIES), 'two.obj');
    const far = toW(two, [0, -10, 0]);
    await expect(build(two, hooksAt([far, [far[0], far[1] + 80]]))).rejects.toMatchObject({ code: 'connector-detached', detail: { item: 1 } });
    expect(bridge.liveHandles()).toBe(0);
  });

  it('refuses a non-solid body that would receive connectors, and writes one that receives none', async () => {
    const opened = await sessionOf(binaryStl(await open()), 'open.stl');
    expect(opened.state()?.model.bodies[0]?.solid).toBe(false);
    await expect(build(opened, GOLDEN)).rejects.toMatchObject({ code: 'not-solid' });

    const mesh = join(await slab(), await openBox());
    const bytes = objFile(mesh, TWO_BODIES);
    const session = await sessionOf(bytes, 'two.obj');
    expect(session.state()?.model.bodies.map((b) => b.solid)).toEqual([true, false]);
    const onSlab = toW(session, [0, -10, 0]);
    const { parts, summary } = await build(session, hooksAt([onSlab]));
    expect(volumeOf(parts[0]?.mesh as TriMesh)).toBeCloseTo(120_000 + HOOK_OUT, 1);
    expect(parts[1]?.mesh.indices.length).toBe(30);
    expect(summary.volumeAfter).toBeNull();
    const onBox = toW(session, [90, -10, 0]);
    await expect(build(session, hooksAt([onBox]))).rejects.toMatchObject({ code: 'not-solid' });
    expect(bridge.liveHandles()).toBe(0);
  });

  it('unions overlapping shells of one body first; a void stays with its shell', async () => {
    // Two 20 mm cubes 10 mm apart in x, as one STL body: 12,000 mm³ once unioned. Back −Y at y = −10.
    const cubes = join(gridCube(1, 20), translated(gridCube(1, 20), [10, 0, 0]));
    const session = await sessionOf(binaryStl(cubes), 'cubes.stl');
    const site = toW(session, [5, -10, 0]);
    const { parts, summary } = await build(session, hooksAt([site]));
    expect(summary.warnings).toEqual([{ code: 'shells-merged', severity: 'info', detail: { body: 0 } }]);
    expect(volumeOf(parts[0]?.mesh as TriMesh)).toBeCloseTo(12_000 + HOOK_OUT, 1);

    const hollow = await sessionOf(binaryStl(hollowCube()), 'hollow.stl');
    const centre = toW(hollow, [0, -10, 0]);
    const done = await build(hollow, hooksAt([centre]));
    expect(done.summary.warnings).toEqual([]);
    expect(volumeOf(done.parts[0]?.mesh as TriMesh)).toBeCloseTo(7_000 + HOOK_OUT, 1);
    expect(bridge.liveHandles()).toBe(0);
  });

  it('a cancel at any pace leaves no handle', async () => {
    const session = await sessionOf(objFile(await twoBodies(), TWO_BODIES), 'two.obj');
    const boxSite = toW(session, [90, -10, 0]);
    const placement = hooksAt([boxSite, [boxSite[0] + 80, boxSite[1]]]);
    let total = 0;
    await build(session, placement, async () => void total++);
    expect(total).toBeGreaterThan(4);
    for (let k = 1; k <= total; k++) {
      let calls = 0;
      const pace: Pace = async () => {
        if (++calls === k) throw new Error('cancelled');
      };
      await expect(build(session, placement, pace), `pace ${k}`).rejects.toThrow('cancelled');
      expect(bridge.liveHandles(), `pace ${k}`).toBe(0);
    }
  });

  it('leaves the WASM heap flat over repeated builds, failed, cancelled and coupon builds included', async () => {
    const session = await sessionOf(binaryStl(await slab()), 'slab.stl');
    const detachedPlacement = hooksAt([[-20, 20], [100, 20]]);
    const runs: [string, () => Promise<unknown>][] = [
      ['built', () => build(session, GOLDEN)],
      ['detached', () => build(session, detachedPlacement).catch(() => null)],
      [
        'cancelled',
        () => {
          let calls = 0;
          return build(session, GOLDEN, async () => {
            if (++calls === 2) throw new Error('cancelled');
          }).catch(() => null);
        },
      ],
      ['coupons', () => coupon.couponParts(m, { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, fitXy: 0 }, NO_PACE)],
    ];
    for (const [name, run] of runs) {
      const sizes: number[] = [];
      for (let i = 0; i < 12; i++) {
        await run();
        sizes.push(heap.buffer.byteLength);
      }
      expect(sizes[11], name).toBe(sizes[1]);
      expect(bridge.liveHandles(), name).toBe(0);
    }
  }, 60_000);

  it('buildKey: equal requests give equal keys whatever their key order', () => {
    const a: BuildRequest = { placement: GOLDEN, removal: null, pad: null, margin: 0 };
    const b = { margin: 0, pad: null, removal: null, placement: { ...GOLDEN, params: {} } } as BuildRequest;
    expect(apply.buildKey(a)).toBe(apply.buildKey(b));
    expect(apply.buildKey(a)).not.toBe(apply.buildKey({ ...a, placement: { ...GOLDEN, t: [21, 0] } }));
    expect(apply.buildKey(a)).not.toBe(apply.buildKey({ ...a, margin: SUPPORT_MARGIN }));
  });
});
