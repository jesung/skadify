// The surface a slotted wall's plate stands on (DESIGN §8.1, §11.2): the nearest level behind the slots, and the gate
// that restates the cut's refusals for the raw mesh, held to `cutAt` itself on every plane asked here. The numbers in
// the names are the R1c2b plan's acceptance items; the tests without a number hold limits that are not items of it.
// 3b, 3c, `sameBack` and the plate on two blocks are R1i's: the cut's cap rule is not asked at a found plate's back.
// Every part is loaded through a session, so the mesh is the welded one the worker holds, and the template is the
// session's.
import { readFileSync } from 'node:fs';
import type { Manifold } from 'manifold-3d';
import { describe, expect, it } from 'vitest';
import { detectRecesses, type CutBasis, type SlotTemplate } from '../../src/analysis/recess';
import { cutRead, cutRefusal, levelBehind, sameBack, type CutRead } from '../../src/analysis/standsOn';
import { surfaceAt, surfaces } from '../../src/analysis/surface';
import { cutAt, type Cut } from '../../src/build/removeMount';
import { Arena, manifold, meshOfManifold, toManifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { BEHIND_DIST, FLAT_EPS, HULL_CONTACT_DIST, RECESS_TOL, REMOVE_MIN_VOLUME, WALL_DIST } from '../../src/geom/tolerances';
import { triData } from '../../src/geom/triData';
import type { Body, MarkedSurface, ModelData, Plane, TriMesh, Vec3 } from '../../src/geom/types';
import type { FoundRecess } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import { MULTICONNECT_PITCHES, SLOT_HALF, SLOT_PARAMS } from '../../src/systems/multiconnect';
import { createSession } from '../../src/workers/session';
import { binaryStl, box, join, meshOf, mulberry32, objFile, open, slab, slotFloorHeavier, slotHalf, slotWallThird, slotWithFlange, slotWithPeg, translated, withProfileSlot } from '../fixtures/gen';
import { posed, POSES } from '../fixtures/zoo';
import {
  plateAsBody,
  plateAsShell,
  plateOnBedFace,
  plateOnBinLaid,
  plateOnNarrowSlab,
  plateOnSmallSlab,
  plateOnThinBin,
  plated,
  plateUnderPost,
  slottedBinWall,
  steppedSlots,
  withMulticonnectBacker,
  withMulticonnectSlots,
} from './mountFixtures';
import { rigid, type M3 } from './rigid';

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
/** The slot the session looks for: skadify's own, over the tolerances the UI offers. */
const TEMPLATE: SlotTemplate = { half: SLOT_HALF, scale: [SLOT_PARAMS[0]?.min ?? 0, SLOT_PARAMS[0]?.max ?? 0], pitches: MULTICONNECT_PITCHES };
/** How far behind the wall the deepest floor looked for lies: what `detectRecesses` gives `plateBack` as `behind`. */
const BEHIND = Math.max(...SLOT_HALF.map(([, e]) => e)) * TEMPLATE.scale[1] + RECESS_TOL;
/** The back of `slab`, and of the parts made of it. */
const BACK: Plane = { n: [0, -1, 0], d: 10 };

/** The part as a session holds it: a mesh as a binary STL, or as an OBJ of the bodies given. */
const loaded = async (mesh: TriMesh, bodies?: readonly Pick<Body, 'name' | 'triStart'>[]): Promise<ModelData> =>
  createSession().load(bodies ? { file: objFile(mesh, bodies).slice().buffer, name: 'part.obj' } : { file: binaryStl(mesh).slice().buffer, name: 'part.stl' }, ctx);
/** The triangles of the included bodies, as the session's ops read them. */
const included = ({ bodies }: ModelData): Uint32Array => Uint32Array.from(bodies.flatMap((b) => (b.included ? Array.from({ length: b.triCount }, (_, k) => b.triStart + k) : [])));
/** What the session gives the gate. */
const basisOf = ({ volume, bodies }: ModelData): CutBasis => ({ volume, bodies });
/** The recess find as the session asks it, and without the model's volume and bodies. */
const find = (model: ModelData): Promise<FoundRecess | null> => detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE, { cut: basisOf(model) });
const findBare = (model: ModelData): Promise<FoundRecess | null> => detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE);
const cut = async (model: ModelData, plane: Plane): Promise<Cut> => cutAt(await manifold(), model, plane, NO_PACE);
const gate = (model: ModelData, plane: Plane): Promise<string | null> => cutRefusal(model.mesh, plane, basisOf(model), NO_PACE);
/** The cut and the gate at the back of a plate found by its slots: the cap rule is not asked there (§8.3 rule 5). */
const cutFound = async (model: ModelData, plane: Plane): Promise<Cut> => cutAt(await manifold(), model, plane, NO_PACE, () => {}, async () => true);
const gateFound = (model: ModelData, plane: Plane): Promise<string | null> => cutRefusal(model.mesh, plane, basisOf(model), NO_PACE, true);
/** What the gate reads of a cut at `plane`, with the session's basis. */
const read = (model: ModelData, plane: Plane): Promise<CutRead> => cutRead(model.mesh, plane, basisOf(model), NO_PACE);
/** The nearest level behind `wall`, fitted as `plateBack` fits it, whatever the gate says of it; null when none. */
async function levelFit(model: ModelData, wall: Plane): Promise<MarkedSurface | null> {
  const tris = included(model);
  const seed = await levelBehind(model.mesh, tris, await triData(model.mesh, NO_PACE), wall, BEHIND, NO_PACE);
  return seed === null ? null : surfaceAt(model.mesh, tris, seed, NO_PACE);
}
/** `plane` as it lies on a part moved by R, then t. */
function posedPlane({ n, d }: Plane, R: M3, t: Vec3): Plane {
  const m: Vec3 = [R[0][0] * n[0] + R[0][1] * n[1] + R[0][2] * n[2], R[1][0] * n[0] + R[1][1] * n[1] + R[1][2] * n[2], R[2][0] * n[0] + R[2][1] * n[1] + R[2][2] * n[2]];
  return { n: m, d: d + m[0] * t[0] + m[1] * t[1] + m[2] * t[2] };
}
function expectPlane(got: Plane | undefined, want: Plane, eps: number, name: string): void {
  for (const k of [0, 1, 2]) expect(Math.abs((got?.n[k] ?? NaN) - (want.n[k] ?? NaN)), name).toBeLessThanOrEqual(eps);
  expect(Math.abs((got?.d ?? NaN) - want.d), name).toBeLessThanOrEqual(eps);
}

/**
 * What stands past `plane`, measured by manifold-3d and not by the gate's sums: the area of the cut's cap and the
 * volume that comes off, of the model's shells as one solid (`joined`, what the cut measures) or each shell alone and
 * summed (the raw mesh); and the area of the model's triangles lying in the plane and facing as it does.
 */
async function past(model: ModelData, plane: Plane, joined = true): Promise<{ cap: number; removed: number; wall: number }> {
  const m = await manifold();
  const arena = new Arena();
  const [nx, ny, nz] = plane.n;
  const s = (P: Float32Array, q: number): number => nx * (P[3 * q] ?? 0) + ny * (P[3 * q + 1] ?? 0) + nz * (P[3 * q + 2] ?? 0) - plane.d;
  /** The summed area of the mesh's triangles within FLAT_EPS of the plane (`facing`: only those whose normal is n's). */
  const inPlane = ({ positions: P, indices: I }: TriMesh, facing: boolean): number => {
    let area = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] ?? 0, I[t + 1] ?? 0, I[t + 2] ?? 0];
      if (Math.max(Math.abs(s(P, a)), Math.abs(s(P, b)), Math.abs(s(P, c))) > (facing ? 2 * WALL_DIST : FLAT_EPS)) continue;
      const [u, v] = [[0, 1, 2].map((k) => (P[3 * b + k] ?? 0) - (P[3 * a + k] ?? 0)), [0, 1, 2].map((k) => (P[3 * c + k] ?? 0) - (P[3 * a + k] ?? 0))] as [number[], number[]];
      const x = [(u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0), (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0), (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0)] as const;
      const len = Math.hypot(...x);
      if (!facing || x[0] * nx + x[1] * ny + x[2] * nz > 0.999 * len) area += len / 2;
    }
    return area;
  };
  try {
    const shells = arena.add(toManifold(arena, m, model.mesh)).decompose().map((c) => arena.add(c));
    const solids: Manifold[] = joined && shells.length > 1 ? [arena.add(m.Manifold.union(shells))] : shells;
    let [cap, removed] = [0, 0];
    for (const solid of solids) {
      const out = arena.add(solid.splitByPlane(plane.n, plane.d)[0] as Manifold);
      removed += out.volume();
      cap += inPlane(meshOfManifold(out), false);
    }
    return { cap, removed, wall: inPlane(model.mesh, true) };
  } finally {
    arena.dispose();
  }
}

/** `slab` with a box standing out of its back at the middle: `w` × `w` across, `out` past the back, one solid. */
const slabWith = (w: number, out: number): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 20, 60], true)).add(keep(keep(Manifold.cube([w, out + 1, w], true)).translate([0, -9.5 - out / 2, 0])))));

/** `slab` scaled to 30 × 20 × 42 and, on its back as a second shell, the one-slot plate 60 × 6.5 × 50 that is larger
 *  than it: the cut's cap is the plate's 3 000 mm², the back it was marked on 1 260. */
const largerPlateAsShell = async (): Promise<TriMesh> =>
  join(posed(await slab(), [[0.3, 0, 0], [0, 1, 0], [0, 0, 0.7]], [0, 0, 0]), translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 6.5, 50] }), [0, -13.25, 0]));

/** A plate with the footprint of the back it stands on, 100 × 60, as a second shell sunk 0.5 into `slab`: the cut's
 *  cap and the back it is marked on are both 6 000 mm². */
const equalPlateAsShell = async (): Promise<TriMesh> => join(await slab(), translated(await withMulticonnectSlots([[0, 10]], { plate: [100, 7, 60] }), [0, -13, 0]));

/** Two blocks 60 × 20 × 60, 10 apart, joined by nothing but a slotted boss 60 × 6.5 × 50 across their backs: one
 *  solid, and all of what joins the blocks is past the plane of their backs. */
const bossBridging = async (): Promise<TriMesh> => {
  const boss = translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 7.5, 50] }), [0, -12.75, 0]);
  return meshOf(({ Manifold, Mesh }, keep) => {
    const block = (x: number): Manifold => keep(keep(Manifold.cube([60, 20, 60], true)).translate([x, 0, 0]));
    const joined = keep(keep(block(-35).add(block(35))).add(keep(new Manifold(new Mesh({ numProp: 3, vertProperties: boss.positions, triVerts: boss.indices }).merge()))));
    // What the boss has inside the blocks' backs is taken out between them.
    return keep(joined.subtract(keep(keep(Manifold.cube([10, 3, 62], true)).translate([0, -8.5, 0]))));
  });
};

/** The meshes as one solid (a union by manifold-3d). */
const union = async (...parts: TriMesh[]): Promise<TriMesh> => {
  const m = await manifold();
  const arena = new Arena();
  try {
    return meshOfManifold(arena.add(m.Manifold.union(parts.map((mesh) => toManifold(arena, m, mesh)))));
  } finally {
    arena.dispose();
  }
};

/** A one-slot plate 60 × 6.5 × 50 as a shell on the end (10 × 10) of a stick 200 long: the cap 3 000 over a back of 100. */
const plateOnStick = async (): Promise<TriMesh> => join(translated(await box(10, 200, 10), [0, 90, 0]), translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 6.5, 50] }), [0, -13.25, 0]));
/** A slotted boss 60 × 50 standing 12.5 out of a body 64 × 30 × 54, clear of its edges: one solid, back n = −Y, d = 0. */
const thickBoss = async (): Promise<TriMesh> => union(translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 13, 50] }), [0, -6, 0]), translated(await box(64, 30, 54), [0, 15, 0]));
/** A block 60 × 40 × 80 with a slot in its own −Y wall (d = 20) and, on its +X side, a tab whose 5 × 4 face looks −Y
 *  6.5 behind that wall (`y` −7.5) or 18 behind (`y` 4): one solid. */
const blockWithTab = async (y: -7.5 | 4): Promise<TriMesh> => union(await withProfileSlot(slotHalf(), { plate: [60, 40, 80] }), translated(await box(6, 12, 4), [32, y, 0]));
/** `plateOnSmallSlab` with a lip 30 × 3 along the lower edge of its back, 1.5 proud of it: a level inside the plate's
 *  thickness, 5 behind the slots. One solid. */
const platedWithLip = async (): Promise<TriMesh> => union(await plateOnSmallSlab(), translated(await box(30, 3, 3), [0, -10, -19.5]));
/** `plateOnSmallSlab` and a loose shell 10 × (6 + `under`) × 10 beside it that stands 6 past the back's plane and
 *  reaches `under` under it. */
const platedWithLoose = async (under = 0): Promise<TriMesh> => join(await plateOnSmallSlab(), translated(await box(10, 6 + under, 10), [40, -13 + under / 2, 0]));
/** `plateOnSmallSlab` and a second shell: 40 × 40 × 40 crossing the back's plane by 6, or 40 × 6.2 × 40 with 0.2 under it. */
const platedWithCrossing = async (): Promise<TriMesh> => join(await plateOnSmallSlab(), translated(await box(40, 40, 40), [80, 4, 0]));
const platedWithNearlyPast = async (): Promise<TriMesh> => join(await plateOnSmallSlab(), translated(await box(40, 6.2, 40), [80, -12.9, 0]));
/** A one-slot plate 50 × 6.5 × 50 as a shell lying face to face on the backs of two block shells 20 × 20 × 60, 4 apart. */
const plateOnTwoBlocks = async (): Promise<TriMesh> =>
  join(join(translated(await box(20, 20, 60), [-12, 0, 0]), translated(await box(20, 20, 60), [12, 0, 0])), translated(await withMulticonnectSlots([[0, 10]], { plate: [50, 6.5, 50] }), [0, -13.25, 0]));

/** `mesh` with every triangle that passes through `plane` cut along it: the same solid in another tessellation, with
 *  an edge loop in the plane. An edge is cut at one point for both its triangles, so the mesh stays closed. */
function splitAlong({ positions, indices }: TriMesh, { n, d }: Plane): TriMesh {
  const P = [...positions];
  const I: number[] = [];
  const h = (q: number): number => {
    const at = n[0] * (P[3 * q] ?? 0) + n[1] * (P[3 * q + 1] ?? 0) + n[2] * (P[3 * q + 2] ?? 0) - d;
    return Math.abs(at) < 1e-6 ? 0 : at;
  };
  const cuts = new Map<string, number>();
  const cutOf = (a: number, b: number): number => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    let q = cuts.get(`${lo}:${hi}`);
    if (q === undefined) {
      const f = h(lo) / (h(lo) - h(hi));
      q = P.length / 3;
      for (const k of [0, 1, 2]) P.push((P[3 * lo + k] ?? 0) + f * ((P[3 * hi + k] ?? 0) - (P[3 * lo + k] ?? 0)));
      cuts.set(`${lo}:${hi}`, q);
    }
    return q;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
    const hs = v.map(h);
    if (!(Math.max(...hs) > 0 && Math.min(...hs) < 0)) {
      I.push(...v);
      continue;
    }
    const [past, under]: [number[], number[]] = [[], []];
    for (const j of [0, 1, 2]) {
      const [a, b, ha, hb] = [v[j] ?? 0, v[(j + 1) % 3] ?? 0, hs[j] ?? 0, hs[(j + 1) % 3] ?? 0];
      if (ha >= 0) past.push(a);
      if (ha <= 0) under.push(a);
      if ((ha > 0 && hb < 0) || (ha < 0 && hb > 0)) {
        const q = cutOf(a, b);
        past.push(q);
        under.push(q);
      }
    }
    for (const side of [past, under]) for (let j = 1; j + 1 < side.length; j++) I.push(side[0] ?? 0, side[j] ?? 0, side[j + 1] ?? 0);
  }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I) };
}

/** Sixty seeded rigid motions, off every axis. */
const SEEDED: readonly { R: M3; t: Vec3 }[] = (() => {
  const r = mulberry32(20261225);
  return Array.from({ length: 60 }, () => rigid(r));
})();

/** The parts of tests 1 to 5, by name, each loaded once. */
const MAKERS: Record<string, () => Promise<ModelData>> = {
  'backer(multiboard, slab)': async () => loaded(await withMulticonnectBacker('multiboard', 'slab')),
  'backer(opengrid, slab)': async () => loaded(await withMulticonnectBacker('opengrid', 'slab')),
  'backer(multiboard, binOnPlate)': async () => loaded(await withMulticonnectBacker('multiboard', 'binOnPlate')),
  'backer(opengrid, binOnPlate)': async () => loaded(await withMulticonnectBacker('opengrid', 'binOnPlate')),
  plateOnBedFace: async () => loaded(await plateOnBedFace()),
  plateOnBinLaid: async () => loaded(await plateOnBinLaid()),
  plateOnSmallSlab: async () => loaded(await plateOnSmallSlab()),
  plateAsBody: async () => {
    const { mesh, bodies } = await plateAsBody();
    return loaded(mesh, bodies);
  },
  slotWallThird: async () => loaded(await slotWallThird()),
  'two slots at 25 in slab': async () => loaded(await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 })),
  'withProfileSlot(slotHalf())': async () => loaded(await withProfileSlot(slotHalf())),
  slotFloorHeavier: async () => loaded(await slotFloorHeavier()),
  slotWithPeg: async () => loaded(await slotWithPeg()),
  slotWithFlange: async () => loaded(await slotWithFlange()),
  plateOnThinBin: async () => loaded(await plateOnThinBin()),
  plateOnNarrowSlab: async () => loaded(await plateOnNarrowSlab()),
  'plateAsShell()': async () => loaded(await plateAsShell()),
  'plateAsShell(0.5)': async () => loaded(await plateAsShell(0.5)),
  plateUnderPost: async () => loaded(await plateUnderPost()),
  'steppedSlots(12)': async () => loaded(await steppedSlots(12)),
  'steppedSlots(30)': async () => loaded(await steppedSlots(30)),
};
/** The parts of R1i's tests 3, 3b and 3c that are not among those of tests 1 to 5 (test 6 counts over `MAKERS`). */
const OTHERS: Record<string, () => Promise<ModelData>> = {
  'a plate alone': async () => loaded(await withMulticonnectSlots([[0, 10]], { plate: [60, 6.5, 50] })),
  'a plate shell on a body 10 × 4 × 10': async () => loaded(join(translated(await box(10, 4, 10), [0, -8, 0]), translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 6.5, 50] }), [0, -13.25, 0]))),
  'a one-slot plate built on a 30 × 2 × 42 sliver': async () =>
    loaded(await plated(posed(await slab(), [[0.3, 0, 0], [0, 0.1, 0], [0, 0, 0.7]], [0, 0, 0]), { systemId: 'multiboard', plane: { n: [0, -1, 0], d: 1 }, upM: [0, 0, 1], slots: 1 })),
  largerPlateAsShell: async () => loaded(await largerPlateAsShell()),
  'a plate shell on the end of a stick': async () => loaded(await plateOnStick()),
  'a thick slotted boss': async () => loaded(await thickBoss()),
  'plateOnSmallSlab and a loose shell wholly past its back': async () => loaded(await platedWithLoose()),
  slottedBinWall: async () => loaded(await slottedBinWall()),
  'a block with a tab 6.5 behind': async () => loaded(await blockWithTab(-7.5)),
  'a block with a tab 18 behind': async () => loaded(await blockWithTab(4)),
  'plateOnSmallSlab with a lip on its back': async () => loaded(await platedWithLip()),
  'a second shell crossing the back’s plane by 6': async () => loaded(await platedWithCrossing()),
  'a second body crossing the back’s plane by 6': async () => loaded(await platedWithCrossing(), [{ name: 'Part', triStart: 0 }, { name: 'Other', triStart: 436 }]),
  // The crossing body left out (session.setBodies): only the included bodies are read.
  'a second body crossing the back’s plane by 6, left out': async () => {
    const session = createSession();
    await session.load({ file: objFile(await platedWithCrossing(), [{ name: 'Part', triStart: 0 }, { name: 'Other', triStart: 436 }]).slice().buffer, name: 'part.obj' }, ctx);
    await session.setBodies({ included: [true, false] }, ctx);
    return session.current() as ModelData;
  },
  'a second shell 0.2 under the back’s plane': async () => loaded(await platedWithNearlyPast()),
  'a second body 0.2 under the back’s plane': async () => loaded(await platedWithNearlyPast(), [{ name: 'Part', triStart: 0 }, { name: 'Other', triStart: 436 }]),
};
const made = new Map<string, Promise<ModelData>>();
function part(name: string): Promise<ModelData> {
  const make = MAKERS[name] ?? OTHERS[name];
  if (!make) throw new Error(`no part ${name}`);
  let model = made.get(name);
  if (!model) made.set(name, (model = make()));
  return model;
}

describe('analysis/standsOn: the surface a slotted plate stands on (§8.1)', () => {
  it('1. skadify’s own plate: the surface it stands on, and the cut there takes it off in one piece', async () => {
    for (const [name, d] of [['backer(multiboard, slab)', 10], ['backer(opengrid, slab)', 10], ['backer(multiboard, binOnPlate)', 4], ['backer(opengrid, binOnPlate)', 4]] as const) {
      const model = await part(name);
      const found = await find(model);
      expectPlane(found?.standsOn?.plane, { n: [0, -1, 0], d }, 1e-6, name);
      expect((found?.surface.plane.d ?? NaN) - (found?.standsOn?.plane.d ?? NaN), name).toBeCloseTo(6.5, 6);
      expect(found?.standsOn?.depth, name).toBeCloseTo(6.5, 6);
      expect(await cut(model, found?.standsOn?.plane as Plane), name).toMatchObject({ blocked: null, pieces: 1, depth: 6.5 });
      // Nothing else of the answer is moved by asking for it.
      expect({ ...found, standsOn: null }, name).toEqual(await findBare(model));
    }
  });

  it('2. it turns with the part', async () => {
    const turned = async (mesh: TriMesh, each: (name: string, model: ModelData, back: Plane) => Promise<void>): Promise<void> => {
      for (const { name, R, t } of POSES) await each(name, await loaded(posed(mesh, R, t)), posedPlane(BACK, R, t));
    };
    for (const [what, mesh] of [['the backer on slab', await withMulticonnectBacker('multiboard', 'slab')], ['plateAsShell()', await plateAsShell()]] as const) {
      await turned(mesh, async (pose, model, back) => {
        const name = `${what}, ${pose}`;
        const found = await find(model);
        expectPlane(found?.standsOn?.plane, back, 1e-4, name);
        const plane = found?.standsOn?.plane as Plane;
        expect(await cut(model, plane), name).toMatchObject({ blocked: null, pieces: 1 });
        expect(await gate(model, plane), name).toBeNull();
      });
    }
    // Answered in every pose too (R1i): the plate's footprint is larger than what is left of the back beside it, so
    // the cut's cap rule refuses there by itself, and it is not asked at the back of a plate found by its slots,
    // which stands wholly on that back.
    await turned(await plateOnSmallSlab(), async (pose, model, back) => {
      const name = `plateOnSmallSlab, ${pose}`;
      const found = await find(model);
      expectPlane(found?.standsOn?.plane, back, 1e-4, name);
      const plane = found?.standsOn?.plane as Plane;
      expect(await read(model, plane), name).toEqual({ blocked: null, capped: true, through: false });
      const off = await cutFound(model, plane);
      expect(off, name).toMatchObject({ blocked: null, pieces: 1 });
      expect(off.depth, name).toBeCloseTo(6.5, 4);
      expect((await cut(model, plane)).blocked, name).toBe('too-much');
      expect(await gate(model, plane), name).toBe('too-much');
      expect(await gateFound(model, plane), name).toBeNull();
    });
  });

  it('3. where the cut refuses at the level behind, nothing is answered (forks 1 and 5)', async () => {
    // [the part, how far behind the slot wall its nearest level is (null: none), why the cut refuses there, and the
    // rule: what the gate reads as `blocked`, which a found plate's back does not lift, or 'cap' where the cap rule
    // alone refuses and stands because something of the part passes through the level (test 3c)]
    const rows: [name: string, level: number | null, why: 'too-much' | 'removes-body' | null, rule: 'too-much' | 'removes-body' | 'cap' | null][] = [
      ['plateOnBedFace', null, null, null],
      ['plateOnBinLaid', 67.5, 'too-much', 'too-much'],
      ['plateAsBody', 6.5, 'removes-body', 'removes-body'],
      ['slotWallThird', 6, 'too-much', 'cap'],
      ['two slots at 25 in slab', null, null, null],
      ['withProfileSlot(slotHalf())', null, null, null],
      ['slotFloorHeavier', null, null, null],
      ['slotWithPeg', null, null, null],
      ['slotWithFlange', null, null, null],
      // The plate is the whole part: its back faces the other way, and no level lies behind its slots.
      ['a plate alone', null, null, null],
      // The plate is most of the part: more than half would come off (the volume half of `too-much`).
      ['a plate shell on a body 10 × 4 × 10', 6.5, 'too-much', 'too-much'],
      ['a one-slot plate built on a 30 × 2 × 42 sliver', 6.5, 'too-much', 'too-much'],
    ];
    for (const [name, level, why, rule] of rows) {
      const model = await part(name);
      const bare = await findBare(model);
      expect(bare, name).not.toBeNull();
      const wall = bare?.surface.plane as Plane;
      const fit = await levelFit(model, wall);
      if (level === null) expect(fit, name).toBeNull();
      else {
        // The cut's own answer first.
        expect(wall.d - (fit?.plane.d ?? NaN), name).toBeCloseTo(level, 4);
        expect((await cut(model, fit?.plane as Plane)).blocked, name).toBe(why);
        const got = await read(model, fit?.plane as Plane);
        if (rule === 'cap') expect(got, name).toEqual({ blocked: null, capped: true, through: true });
        else {
          // Refused by a rule that is not the cap rule: at a found plate's back as anywhere.
          expect(got.blocked, name).toBe(rule);
          expect((await cutFound(model, fit?.plane as Plane)).blocked, name).toBe(rule);
          expect(await gateFound(model, fit?.plane as Plane), name).toBe(rule);
        }
      }
      const found = await find(model);
      expect(found?.standsOn, name).toBeNull();
      expect(found, name).toEqual(bare);
    }
    // The plate alone, by hand: at its own back the cut would take the whole body, and 1 mm behind its middle over
    // half of it, at a found plate's back as anywhere. (Through its middle the slotted half is under half of it, and
    // the cap rule alone refuses.)
    const alone = await part('a plate alone');
    for (const found of [cut, cutFound]) {
      expect((await found(alone, { n: [0, -1, 0], d: -3.25 })).blocked).toBe('removes-body');
      expect((await found(alone, { n: [0, -1, 0], d: -1 })).blocked).toBe('too-much');
    }
    expect((await cut(alone, { n: [0, -1, 0], d: 0 })).blocked).toBe('too-much');
    expect(await read(alone, { n: [0, -1, 0], d: 0 })).toEqual({ blocked: null, capped: true, through: true });
    // The sliver: 2 659 of 5 179 mm³ would come off, and the cap is over the wall too.
    const sliver = await part('a one-slot plate built on a 30 × 2 × 42 sliver');
    const most = await past(sliver, { n: [0, -1, 0], d: 1 });
    expect(most.removed / (sliver.volume ?? NaN)).toBeGreaterThan(0.5);
    expect(most.removed / (sliver.volume ?? NaN)).toBeCloseTo(0.513, 2);
    expect(most.cap).toBeGreaterThan(most.wall);

    // Which rule refuses. The bin laid down: the cap is well under the wall, and over nine tenths would come off.
    const laid = await part('plateOnBinLaid');
    const rim = (await levelFit(laid, (await findBare(laid))?.surface.plane as Plane))?.plane as Plane;
    const off = await past(laid, rim);
    expect(off.cap).toBeCloseTo(642, 0);
    expect(off.wall).toBeCloseTo(4958, 0);
    expect(off.removed / (laid.volume ?? NaN)).toBeCloseTo(0.918, 2);
    // The plate as a body of its own: neither bound is passed, and the cut would take the whole body.
    const own = await part('plateAsBody');
    const whole = await past(own, BACK, false);
    expect(whole.cap).toBeCloseTo(3000, 1);
    expect(whole.wall).toBeCloseTo(6000, 1);
    expect(whole.removed / (own.volume ?? NaN)).toBeCloseTo(0.124, 2);
  });

  // R1i: the cut's cap rule (the cap over the wall it is marked on) is not asked at the back of a plate found by its
  // slots, and the gate answers that back where what comes off stands wholly on it. No thickness test (fork 2).
  it('3b. a plate that stands wholly on a back smaller than its footprint is answered', async () => {
    // [the part, the back its plate stands on, the pieces that come off and how far they stand out, the share left]
    const rows: [name: string, back: Plane, pieces: number, depth: number, left: number][] = [
      ['plateOnSmallSlab', BACK, 1, 6.5, 0.905],
      ['largerPlateAsShell', BACK, 1, 6.5, 0.596],
      ['a plate shell on the end of a stick', BACK, 1, 6.5, 0.54],
      ['a thick slotted boss', { n: [0, -1, 0], d: 0 }, 1, 12.5, 0.747],
      ['plateOnSmallSlab and a loose shell wholly past its back', BACK, 2, 6.5, 0.885],
    ];
    for (const [name, back, pieces, depth, left] of rows) {
      const model = await part(name);
      const found = await find(model);
      expectPlane(found?.standsOn?.plane, back, 1e-6, name);
      const plane = found?.standsOn?.plane as Plane;
      expect(found?.standsOn?.depth, name).toBeCloseTo(depth, 4);
      expect(await read(model, plane), name).toEqual({ blocked: null, capped: true, through: false });
      const off = await cutFound(model, plane);
      expect(off, name).toMatchObject({ blocked: null, pieces });
      expect(off.depth, name).toBeCloseTo(depth, 4);
      expect(1 - (await past(model, plane)).removed / (model.volume ?? NaN), name).toBeCloseTo(left, 2);
      // By default the cut holds its cap rule there, as does the gate: only a found plate's back is let through.
      expect((await cut(model, plane)).blocked, name).toBe('too-much');
      expect(await gate(model, plane), name).toBe('too-much');
      expect(await gateFound(model, plane), name).toBeNull();
      expect({ ...found, standsOn: null }, name).toEqual(await findBare(model));
    }
    // A body that crosses the back's plane by 6, left out: only the included bodies are read, so nothing passes
    // through and the back is answered and cut as plateOnSmallSlab's own (3c has the body included: silent).
    const apart = await part('a second body crossing the back’s plane by 6, left out');
    expect(apart.bodies.map(({ included }) => included)).toEqual([true, false]);
    const alone = await find(apart);
    expectPlane(alone?.standsOn?.plane, BACK, 1e-6, 'left out');
    expect(await read(apart, BACK)).toEqual({ blocked: null, capped: true, through: false });
    expect(await read({ ...apart, bodies: apart.bodies.map((body) => ({ ...body, included: true })) }, BACK)).toMatchObject({ capped: true, through: true });
    expect(await cutFound(apart, alone?.standsOn?.plane as Plane)).toMatchObject({ blocked: null, pieces: 1 });
    expect((await cut(apart, BACK)).blocked).toBe('too-much');
    // The small slab: the cap is over the wall, and under a tenth comes off.
    const small = await part('plateOnSmallSlab');
    const few = await past(small, BACK);
    expect(few.cap).toBeCloseTo(674.6, 1);
    expect(few.wall).toBeCloseTo(585.4, 1);
    expect(few.removed / (small.volume ?? NaN)).toBeCloseTo(0.095, 2);
    // The larger plate shell and the stick: 3 000 over 1 260, and over 100.
    expect(Math.round((await past(await part('a plate shell on the end of a stick'), BACK)).wall)).toBe(100);
    expect(Math.round((await past(await part('a plate shell on the end of a stick'), BACK)).cap)).toBe(3000);
  });

  // The fence of R1i: "a found plate" is what stands wholly on the level behind the slots. Where a triangle of the part
  // passes through that level (a wall of the part itself, the plate's own side, another shell or body), the cap rule
  // stands and nothing is answered, as before R1i: the cut, let through there, would go through the part.
  it('3c. where something of the part passes through the level the cap rule stands: nothing is answered', async () => {
    // [the part, how far behind the slot wall the level is, what the cut would take were the cap rule not asked there:
    // the pieces and the share of the part left]
    const rows: [name: string, level: number, pieces: number, left: number][] = [
      ['slottedBinWall', 6.5, 1, 0.555],
      ['a block with a tab 6.5 behind', 6.5, 1, 0.848],
      ['a block with a tab 18 behind', 18, 1, 0.558],
      ['plateOnSmallSlab with a lip on its back', 5, 1, 0.94],
      ['a second shell crossing the back’s plane by 6', 6.5, 2, 0.867],
      ['a second body crossing the back’s plane by 6', 6.5, 2, 0.867],
      ['a second shell 0.2 under the back’s plane', 6.5, 2, 0.676],
      ['a second body 0.2 under the back’s plane', 6.5, 2, 0.676],
      ['slotWallThird', 6, 2, 0.865],
    ];
    for (const [name, level, pieces, left] of rows) {
      const model = await part(name);
      const bare = await findBare(model);
      expect(bare, name).not.toBeNull();
      const wall = bare?.surface.plane as Plane;
      const fit = await levelFit(model, wall);
      expect(wall.d - (fit?.plane.d ?? NaN), name).toBeCloseTo(level, 4);
      const plane = fit?.plane as Plane;
      const found = await find(model);
      expect(found?.standsOn, name).toBeNull();
      expect(found, name).toEqual(bare);
      expect(await read(model, plane), name).toEqual({ blocked: null, capped: true, through: true });
      expect((await cut(model, plane)).blocked, name).toBe('too-much');
      expect(await gate(model, plane), name).toBe('too-much');
      // What the gate holds back: with the cap rule not asked, the cut goes through the part.
      expect(await cutFound(model, plane), name).toMatchObject({ blocked: null, pieces });
      expect(1 - (await past(model, plane)).removed / (model.volume ?? NaN), name).toBeCloseTo(left, 2);
    }

    // The bound of "passes through" is the cut's own bound of a wall's triangles, 2 · WALL_DIST under the plane: a
    // loose shell that stands on the back's plane and reaches 0.09 under it comes off with the plate, 0.11 is a shell
    // the plane passes through.
    expect(2 * WALL_DIST).toBeCloseTo(0.1, 12);
    const near = await loaded(await platedWithLoose(0.09));
    const nearFound = await find(near);
    expectPlane(nearFound?.standsOn?.plane, BACK, 1e-6, '0.09 under');
    expect(await read(near, BACK)).toEqual({ blocked: null, capped: true, through: false });
    expect(await cutFound(near, nearFound?.standsOn?.plane as Plane)).toMatchObject({ blocked: null, pieces: 2 });
    const far = await loaded(await platedWithLoose(0.11));
    expect((await find(far))?.standsOn).toBeNull();
    expect(await read(far, BACK)).toEqual({ blocked: null, capped: true, through: true });

    // The other bound is the cut's own "crosses", BEHIND_DIST past the plane, which is how rough a wall may be: a nub
    // 2 × 2 on the slab's back, flush with its corner, makes the slab's side faces end 0.15 past the back's plane,
    // and they do not pass through it; with the nub 0.25 high they do.
    expect([0.15 <= BEHIND_DIST, 0.25 > BEHIND_DIST]).toEqual([true, true]);
    const rough = await loaded(await union(await plateOnSmallSlab(), translated(await box(2, 1.15, 2), [-14, -9.575, -20])));
    expectPlane((await find(rough))?.standsOn?.plane, BACK, 1e-6, 'a nub 0.15 high');
    expect(await read(rough, BACK)).toEqual({ blocked: null, capped: true, through: false });
    const stepped = await loaded(await union(await plateOnSmallSlab(), translated(await box(2, 1.25, 2), [-14, -9.625, -20])));
    expect((await find(stepped))?.standsOn).toBeNull();
    expect(await read(stepped, BACK)).toEqual({ blocked: null, capped: true, through: true });

    // `through` reads the tessellation, not the solid (a limit, §8.1): the block with the tab 6.5 behind, once as
    // manifold-3d meshes it (its side faces span the level) and once with those faces cut along the level. The same
    // solid; in the second no triangle passes through the plane, so it reads as a plate standing on the tab's face,
    // the level is answered, and the cut there takes 6.5 mm off the block's own slotted wall.
    const block = await blockWithTab(-7.5);
    const level: Plane = { n: [0, -1, 0], d: 13.5 };
    const spanning = await loaded(block);
    const splitMesh = splitAlong(block, level);
    const split = await loaded(splitMesh);
    expect(splitMesh.indices.length).toBeGreaterThan(block.indices.length);
    expect([split.bodies.map(({ solid }) => solid), split.volume?.toFixed(2), split.bbox]).toEqual([spanning.bodies.map(({ solid }) => solid), spanning.volume?.toFixed(2), spanning.bbox]);
    expect(await read(spanning, level)).toEqual({ blocked: null, capped: true, through: true });
    expect((await find(spanning))?.standsOn).toBeNull();
    expect(await read(split, level)).toEqual({ blocked: null, capped: true, through: false });
    const asked = await find(split);
    expectPlane(asked?.standsOn?.plane, level, 1e-4, 'split at the level');
    const slice = await cutFound(split, asked?.standsOn?.plane as Plane);
    expect(slice).toMatchObject({ blocked: null, pieces: 1 });
    expect(slice.depth).toBeCloseTo(6.5, 4);
    expect(1 - (await past(split, level)).removed / (split.volume ?? NaN)).toBeCloseTo(0.848, 2);
    expect((await cut(split, level)).blocked).toBe('too-much');
  });

  it('4. any plate the cut can take off (fork 2)', async () => {
    for (const [name, d, depth] of [['plateOnThinBin', 30, 6.5], ['plateOnNarrowSlab', 10, 6.5], ['plateAsShell()', 10, 6.5], ['plateAsShell(0.5)', 10, 6.5], ['plateUnderPost', 10, 10]] as const) {
      const model = await part(name);
      const found = await find(model);
      expectPlane(found?.standsOn?.plane, { n: [0, -1, 0], d }, 1e-6, name);
      expect(await cut(model, found?.standsOn?.plane as Plane), name).toMatchObject({ blocked: null, pieces: 1, depth });
      expect({ ...found, standsOn: null }, name).toEqual(await findBare(model));
    }
    // The thin-walled bin: about a quarter of the part comes off, well under the half the cut allows.
    const bin = await part('plateOnThinBin');
    expect(Math.abs((await past(bin, { n: [0, -1, 0], d: 30 })).removed / (bin.volume ?? NaN) - 0.258)).toBeLessThan(0.01);
    // The narrow slab's back is in strips beside the plate, and the list of surfaces does not have it.
    const narrow = await part('plateOnNarrowSlab');
    expect((await surfaces(narrow.mesh, included(narrow), NO_PACE)).filter(({ plane }) => plane.n[1] < -0.99 && Math.abs(plane.d - 10) < 0.1)).toEqual([]);
  });

  // What the rule answers, not what is wanted of it: the slots are in the part itself, and the cut offered goes
  // through it. Fork 2's answer has no thickness test; the red preview is the guard (§8.1's limits).
  it('5. slots in a thick section in front of a larger face: the rule answers a cut through the part (fork 2; a known limit)', async () => {
    for (const deep of [12, 30] as const) {
      const model = await part(`steppedSlots(${deep})`);
      const found = await find(model);
      expect((found?.surface.plane.d ?? NaN) - (found?.standsOn?.plane.d ?? NaN), `${deep}`).toBeCloseTo(deep - 1, 6);
      expect(await cut(model, found?.standsOn?.plane as Plane), `${deep}`).toMatchObject({ blocked: null, pieces: 1, depth: deep - 1 });
    }
  });

  // Twice on every plane: as the cut answers any plane, and as it answers at the back of a plate found by its slots,
  // where the cap rule is not asked (R1i, §8.3 rule 5). The second is not the first: do not fold them together.
  it('6. the gate is the cut’s own verdict, and at a found plate’s back (the cap rule not asked)', async () => {
    // Every part of tests 1 to 5: at the slot wall, and at the level's fit or, with no level, 6.5 behind the wall.
    const answers = new Map<string | null, number>();
    const answersFound = new Map<string | null, number>();
    for (const name of Object.keys(MAKERS)) {
      const model = await part(name);
      const wall = (await findBare(model))?.surface.plane as Plane;
      const fit = await levelFit(model, wall);
      const planes: [where: string, plane: Plane][] = [['the slot wall', wall], fit ? ['the level', fit.plane] : ['6.5 behind', { n: wall.n, d: wall.d - 6.5 }]];
      for (const [where, plane] of planes) {
        const { blocked } = await cut(model, plane);
        expect(await gate(model, plane), `${name}, ${where}`).toBe(blocked);
        answers.set(blocked, (answers.get(blocked) ?? 0) + 1);
        const { blocked: atPlate } = await cutFound(model, plane);
        expect(await gateFound(model, plane), `${name}, ${where}, a found plate`).toBe(atPlate);
        answersFound.set(atPlate, (answersFound.get(atPlate) ?? 0) + 1);
      }
    }
    // Each of these models has one included body or one crossing body, so the reason is the cut's too. None splits.
    expect(Object.fromEntries([...answers].map(([blocked, n]) => [blocked ?? 'cut', n]))).toEqual({ cut: 14, nothing: 18, 'too-much': 9, 'removes-body': 1 });
    expect(Object.fromEntries([...answersFound].map(([blocked, n]) => [blocked ?? 'cut', n]))).toEqual({ cut: 18, nothing: 18, 'too-much': 5, 'removes-body': 1 });

    // Rule 2 alone (at a bare slot wall the volume answers `nothing` too): a pad 10 × 10 standing 0.4 out of the back,
    // 40 mm³, more than BEHIND_DIST and not more than HULL_CONTACT_DIST.
    const pad = await loaded(await slabWith(10, 0.4));
    expect([0.4 > BEHIND_DIST, 0.4 <= HULL_CONTACT_DIST, 40 >= REMOVE_MIN_VOLUME]).toEqual([true, true, true]);
    expect(await cut(pad, BACK)).toMatchObject({ blocked: 'nothing' });
    expect((await cut(pad, BACK)).depth).toBeCloseTo(0.4, 5);
    expect(await gate(pad, BACK)).toBe('nothing');
    // Rule 5 alone: a pin 0.5 × 0.5 standing 2 out, 0.5 mm³. Deep enough, and under REMOVE_MIN_VOLUME.
    const pin = await loaded(await slabWith(0.5, 2));
    expect((await cut(pin, BACK)).depth).toBeCloseTo(2, 5);
    expect((await past(pin, BACK)).removed).toBeCloseTo(0.5, 3);
    expect(await cut(pin, BACK)).toMatchObject({ blocked: 'nothing' });
    expect(await gate(pin, BACK)).toBe('nothing');

    // The cap rule where a face of the part lies in the cut plane, in the six poses: a face there adds nothing to the
    // cap, however the pose rounds its corners to either side of the plane.
    const larger = await largerPlateAsShell();
    for (const { name, R, t } of POSES) {
      const model = await loaded(posed(larger, R, t));
      const plane = posedPlane(BACK, R, t);
      const { cap, removed, wall } = await past(model, plane);
      expect([Math.round(cap), Math.round(wall), removed < 0.5 * (model.volume ?? NaN)], name).toEqual([3000, 1260, true]);
      expect((await cut(model, plane)).blocked, name).toBe('too-much');
      expect(await gate(model, plane), name).toBe('too-much');
    }

    // The same where the plate's own back is a hair past the plane, as a pose can round it (here 0.0005, by hand): it
    // is in the plane to the cut, which counts it in the cap, and must not be taken off the cap here.
    const lifted = await loaded(join(posed(await slab(), [[0.3, 0, 0], [0, 1, 0], [0, 0, 0.7]], [0, 0, 0]), translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 6.5, 50] }), [0, -13.2505, 0])));
    expect(0.0005 < FLAT_EPS).toBe(true);
    expect((await cut(lifted, BACK)).blocked).toBe('too-much');
    expect(await gate(lifted, BACK)).toBe('too-much');

    // The wall is what lies in the plane and no deeper: beside the same part, a second shell whose 6 000 mm² face
    // looks the plane's way 40 behind it is no part of the wall, and the cap rule decides as it did.
    const deeper = await loaded(join(larger, translated(await slab(), [0, 40, 0])));
    expect(Math.round((await past(deeper, BACK)).wall)).toBe(1260);
    expect((await cut(deeper, BACK)).blocked).toBe('too-much');
    expect(await gate(deeper, BACK)).toBe('too-much');

    // Only a body the cut splits adds to the cap: beside `plateAsShell()`, a second body whose 6 000 mm² face stands
    // 0.1 past the plane (not more than BEHIND_DIST) is left as it is by the cut, and by the gate.
    const beside = join(await plateAsShell(), translated(await slab(), [150, -0.1, 0]));
    const two = await loaded(beside, [{ name: 'Part', triStart: 0 }, { name: 'Beside', triStart: 432 }]);
    expect(two.bodies.map(({ solid, included: on }) => [solid, on])).toEqual([[true, true], [true, true]]);
    expect(await cut(two, BACK)).toMatchObject({ blocked: null, pieces: 1, cut: [0] });
    expect(await gate(two, BACK)).toBeNull();

    // A body of its own with nothing more than FLAT_EPS under the plane is no body kept, to the cut as to the gate:
    // `plateAsBody`'s plate with its back 0.0005 on the kept side of the plane. 0.002 under, a sliver of it is kept by
    // both.
    const partTris = (await slab()).indices.length / 3;
    for (const [under, why] of [[0.0005, 'removes-body'], [0.002, null]] as const) {
      const sunk = await loaded(join(await slab(), translated(await box(60, 6.5, 50), [0, -13.25 + under, 0])), [{ name: 'Part', triStart: 0 }, { name: 'Plate', triStart: partTris }]);
      expect(sunk.bodies.map(({ solid, included: on }) => [solid, on]), `${under}`).toEqual([[true, true], [true, true]]);
      expect((await cut(sunk, BACK)).blocked, `${under}`).toBe(why);
      expect(await gate(sunk, BACK), `${under}`).toBe(why);
    }

    // The limit, by the cut's own number: the gate sums the raw shells. Under the post the plate's 3 000 and the
    // post's 400 are 3 400 where the union's cap is 3 000; neither is over the wall here, and the gate passes.
    const post = await part('plateUnderPost');
    expect((await past(post, BACK, false)).cap).toBeCloseTo(3400, 1);
    expect((await past(post, BACK)).cap).toBeCloseTo(3000, 1);
    expect((await past(post, BACK)).wall).toBeCloseTo(6000, 1);
    expect(await gate(post, BACK)).toBeNull();
  });

  // The cut measures its cap on the halves manifold-3d returns, the gate on the raw triangles: where the cap equals the
  // wall the two round their own way in a pose off the axes, and the gate refuses within its margin so that nothing
  // is offered that the cut then refuses. The cost is a limit (§8.1): on the axes the cut would take this plate.
  it('the cap equal to the wall: nothing is answered in any pose, though the cut may take it (a known limit)', async () => {
    const mesh = await equalPlateAsShell();
    const natural = await loaded(mesh);
    const { cap, wall } = await past(natural, BACK);
    expect([cap, wall].map((area) => Number(area.toFixed(3)))).toEqual([6000, 6000]);
    expect(await cut(natural, BACK)).toMatchObject({ blocked: null, pieces: 1 });
    // The six poses, and four of the seeded ones: in three of them the cut's own cap comes out over the wall and the
    // cut refuses (what the margin is for: without it the gate's sum passes in each of the three), in the fourth the
    // cut takes the plate. The cut's four rows record how manifold-3d 4.0.0 rounds at equality, not a rule of the cut:
    // if one turns with another version of the library, measure it again and rewrite the row (§8.1, the cap's margin).
    // The gate's rows are the rule.
    const refuses: Record<number, 'too-much' | null> = { 21: 'too-much', 25: 'too-much', 29: null, 55: 'too-much' };
    for (const [name, { R, t }, k] of [...POSES.map((pose) => [pose.name, pose, null] as const), ...[21, 25, 29, 55].map((k) => [`seeded ${k}`, SEEDED[k] as { R: M3; t: Vec3 }, k] as const)]) {
      const model = await loaded(posed(mesh, R, t));
      const found = await find(model);
      expect(found, name).not.toBeNull();
      expect(found?.standsOn, name).toBeNull();
      expect(await gate(model, posedPlane(BACK, R, t)), name).toBe('too-much');
      if (k !== null) expect((await cut(model, posedPlane(BACK, R, t))).blocked, name).toBe(refuses[k]);
    }
  });

  // The two poses off the axes in which the cut's own cap read short until it was signed by the plane's normal (§8.3
  // rule 5: its triangles face against the plane, and a test of that on each triangle rounded either way), so that the
  // cut took a plate its cap rule refuses. The gate's sum never had that test. Both hold the rule here now.
  it('off the axes the cap rule holds as written, and a found plate is answered', async () => {
    for (const [name, mesh, k, areas] of [['plateOnSmallSlab', await plateOnSmallSlab(), 44, [675, 585]], ['a larger plate as a shell', await largerPlateAsShell(), 36, [3000, 1260]]] as const) {
      const { R, t } = SEEDED[k] as { R: M3; t: Vec3 };
      const model = await loaded(posed(mesh, R, t));
      const plane = posedPlane(BACK, R, t);
      const { cap, wall } = await past(model, plane);
      expect([Math.round(cap), Math.round(wall)], name).toEqual(areas);
      expect(await gate(model, plane), name).toBe('too-much');
      expect((await cut(model, plane)).blocked, name).toBe('too-much');
      // Both are plates that stand wholly on their back: answered, and cut there as a found plate (R1i).
      const found = await find(model);
      expectPlane(found?.standsOn?.plane, plane, 1e-4, name);
      expect(await read(model, found?.standsOn?.plane as Plane), name).toEqual({ blocked: null, capped: true, through: false });
      expect(await cutFound(model, found?.standsOn?.plane as Plane), name).toMatchObject({ blocked: null, pieces: 1 });
    }
  });

  // What the session asks before the cap rule is let go (§8.3 rule 5): whether the plane asked is the found back over
  // the whole part, measured at the part and not at the origin. The box is `plateOnSmallSlab`'s, 30 × 26.5 × 42.
  it('sameBack: the found back over the whole part, within WALL_DIST, wherever the part lies', () => {
    expect(WALL_DIST).toBe(0.05);
    const rad = (deg: number): number => (deg * Math.PI) / 180;
    for (const by of [0, 150, 500]) {
      // The part moved `by` along Z: the back's plane is its own there (n has no Z), and its centre is (0, −10, by).
      const bbox = { min: [-15, -16.5, -21 + by] as Vec3, max: [15, 10, 21 + by] as Vec3 };
      const same = (plane: Plane): boolean => sameBack(BACK, plane, bbox);
      /** The back tilted about X by `deg`, through its own centre or with its own `d`. */
      const tilted = (deg: number, about: 'centre' | 'd'): Plane => {
        const n: Vec3 = [0, -Math.cos(rad(deg)), Math.sin(rad(deg))];
        return { n, d: about === 'd' ? BACK.d : n[1] * -10 + n[2] * by };
      };
      expect(same(BACK), `${by}`).toBe(true);
      expect(same({ n: [0, -1, 0], d: 10 }), `${by}`).toBe(true);
      for (const [off, is] of [[0.04, true], [-0.04, true], [0.06, false], [-0.06, false], [0.1, false], [2, false]] as const) expect(same({ n: BACK.n, d: BACK.d + off }), `${by}, d ${off}`).toBe(is);
      for (const [deg, is] of [[0.01, true], [0.05, true], [0.1, true], [-0.1, true], [0.5, false], [0.9, false]] as const) expect(same(tilted(deg, 'centre')), `${by}, ${deg}° about the centre`).toBe(is);
      // With the back's own `d` a tilted plane is the back only while the part lies at the origin: 150 mm off it the
      // plane is 0.13 mm from the back at 0.05°, which the list's rule (normals within 1°, offsets within WALL_DIST)
      // would take for the same surface.
      for (const deg of [0.05, 0.1, 0.5, 0.9, 1.1, -0.5, -0.9, -1.1]) expect(same(tilted(deg, 'd')), `${by}, ${deg}° with the back’s d`).toBe(by === 0 && Math.abs(deg) <= 0.1);
      // Tilted about Z through the back's centre (0, −10, by): the part's extent along X counts as its extent along Z.
      for (const [deg, is] of [[0.1, true], [-0.1, true], [0.5, false], [-0.5, false]] as const) {
        const n: Vec3 = [Math.sin(rad(deg)), -Math.cos(rad(deg)), 0];
        expect(same({ n, d: n[1] * -10 }), `${by}, ${deg}° about Z`).toBe(is);
      }
      expect(same({ n: [1, 0, 0], d: 10 }), `${by}, +X`).toBe(false);
      expect(same({ n: [0, 1, 0], d: -10 }), `${by}, the opposite normal`).toBe(false);
    }
  });

  // The gate never restates `splits` (§8.1: "offered, and the preview then refuses"): a plate shell that lies on two
  // block shells is answered in every pose, and the cut there, let through as a found plate's, answers `splits` where
  // manifold-3d joins the three shells into one solid first (the kept blocks are then two pieces of one) and takes the
  // plate in one piece where it leaves them apart. Which it does in a pose is manifold-3d 4.0.0's rounding of faces
  // that touch, not a rule: the rows record it (one of the six poses on the axes, none of the seeded ten).
  it('a plate shell lying on two block shells: answered in every pose, and the cut there may answer splits (a known limit)', async () => {
    const mesh = await plateOnTwoBlocks();
    const answers: Record<string, string[]> = { axes: [], seeded: [] };
    for (const [kind, { R, t }] of [...POSES.map((pose) => ['axes', pose] as const), ...SEEDED.slice(0, 10).map((pose) => ['seeded', pose] as const)]) {
      const model = await loaded(posed(mesh, R, t));
      const found = await find(model);
      expectPlane(found?.standsOn?.plane, posedPlane(BACK, R, t), 1e-4, kind);
      const plane = found?.standsOn?.plane as Plane;
      expect(await read(model, plane), kind).toEqual({ blocked: null, capped: true, through: false });
      const off = await cutFound(model, plane);
      answers[kind]?.push(off.blocked ?? `${off.pieces} piece`);
    }
    expect(answers).toEqual({ axes: ['splits', 'splits', 'splits', 'splits', 'splits', '1 piece'], seeded: Array.from({ length: 10 }, () => 'splits') });
  });

  // What the gate cannot read of the raw mesh: whether what is kept is still one piece. The surface is answered, and
  // the cut there refuses; the marking card then says the cut's own sentence (§8.1's limits).
  it('a boss that alone joins two blocks: a surface is answered and the cut there answers splits (a known limit)', async () => {
    const model = await loaded(await bossBridging());
    expect(model.bodies.map(({ solid }) => solid)).toEqual([true]);
    const found = await find(model);
    expectPlane(found?.standsOn?.plane, BACK, 1e-6, 'the blocks’ backs');
    expect(await gate(model, BACK)).toBeNull();
    expect((await cut(model, BACK)).blocked).toBe('splits');
  });

  it('7. a crossing body with gaps is refused, and a model with no solid body', async () => {
    // `slab`, and `open()` standing 20 to 40 past its back as a second body.
    const session = createSession();
    const model = await session.load({ file: objFile(join(await slab(), translated(await open(), [0, -30, 0])), [{ name: 'Part', triStart: 0 }, { name: 'Open', triStart: 12 }]).slice().buffer, name: 'part.obj' }, ctx);
    expect(model.bodies.map(({ solid, included: on }) => [solid, on])).toEqual([[true, true], [false, true]]);
    expect((await cut(model, BACK)).blocked).toBe('not-solid');
    expect(await gate(model, BACK)).toBe('not-solid');
    // Left out, it is out of the gate as it is out of the cut.
    await session.setBodies({ included: [true, false] }, ctx);
    const without = session.state()?.model as ModelData;
    expect(without.bodies.map(({ included: on }) => on)).toEqual([true, false]);
    expect((await cut(without, BACK)).blocked).toBe('nothing');
    expect(await gate(without, BACK)).toBe('nothing');

    // No solid body: the model has no volume, and the gate does not divide by it.
    const gaps = await loaded(await open());
    expect(gaps.volume).toBeNull();
    const through: Plane = { n: [0, -1, 0], d: 0 };
    expect((await cut(gaps, through)).blocked).toBe('not-solid');
    expect(await gate(gaps, through)).toBe('not-solid');
    // Nor where a basis says every body is solid and gives no volume, which no model does: refused.
    const plated = await loaded(await plateAsShell());
    expect(await cutRefusal(plated.mesh, BACK, basisOf(plated), NO_PACE)).toBeNull();
    expect(await cutRefusal(plated.mesh, BACK, { volume: null, bodies: plated.bodies }, NO_PACE)).toBe('too-much');
  });

  it('8. levelBehind: the nearest level past a slot’s depth, of 9 mm² or more', async () => {
    /** How far behind `wall` the seed's centre lies. */
    const behindOf = ({ mesh: { positions: P, indices: I } }: ModelData, { n, d }: Plane, seed: number | null): number | null =>
      seed === null ? null : -([0, 1, 2].reduce((sum, j) => sum + [0, 1, 2].reduce((h, k) => h + (n[k] ?? 0) * (P[3 * (I[3 * seed + j] ?? 0) + k] ?? 0), 0), 0) / 3 - d);
    const seedOf = async (model: ModelData, wall: Plane, behind: number): Promise<number | null> => levelBehind(model.mesh, included(model), await triData(model.mesh, NO_PACE), wall, behind, NO_PACE);

    // The step 3 behind the wall is no deeper than a slot's floor: the level 6 behind is the one.
    const third = await part('slotWallThird');
    const wall = (await findBare(third))?.surface.plane as Plane;
    expect(BEHIND).toBeCloseTo(4.61, 2);
    expect(behindOf(third, wall, await seedOf(third, wall, BEHIND))).toBeCloseTo(6, 4);
    expect(behindOf(third, wall, await seedOf(third, wall, 2))).toBeCloseTo(3, 4);
    // The nearest only: the plate's own back, not the bin's rim behind it.
    const bin = await part('backer(multiboard, binOnPlate)');
    const face: Plane = { n: [0, -1, 0], d: 10.5 };
    expect(behindOf(bin, face, await seedOf(bin, face, BEHIND))).toBeCloseTo(6.5, 4);
    expect(behindOf(bin, face, await seedOf(bin, face, 6.6))).toBeCloseTo(67.5, 4);
    expect(await seedOf(bin, face, 70)).toBeNull();

    // By hand: three triangles facing −Y, of 8 mm² 5 behind the plane y = 0, of 12.5 mm² 7 behind and of 18 mm² 9
    // behind. The first is under MIN_WALL_AREA and is passed over; the third is never looked at.
    const facing = (y: number, edge: number): number[] => [0, y, 0, edge, y, 0, 0, y, edge];
    const soup = (first: [y: number, edge: number], second: [y: number, edge: number]): TriMesh => ({ positions: Float32Array.from([...facing(...first), ...facing(...second), ...facing(9, 6)]), indices: Uint32Array.from({ length: 9 }, (_, i) => i) });
    const front: Plane = { n: [0, -1, 0], d: 0 };
    const seedIn = async (mesh: TriMesh): Promise<number | null> => levelBehind(mesh, Uint32Array.of(0, 1, 2), await triData(mesh, NO_PACE), front, BEHIND, NO_PACE);
    expect(await seedIn(soup([5, 4], [7, 5]))).toBe(1);
    expect(await seedIn(soup([5, 4.25], [7, 5]))).toBe(0);
    // A level is its triangles together (8 and 2 mm²), and its seed the largest of them.
    expect(await seedIn(soup([5, 2], [5, 4]))).toBe(1);
  });

  it('9. imports', () => {
    // The gate can run unasked only because it holds no manifold call (§4.4): nothing of manifold-3d, src/build or
    // src/systems is imported, and src/rpc gives it a type only.
    const source = readFileSync(new URL('../../src/analysis/standsOn.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gm)].map((m) => ({ type: m[1] !== undefined, from: m[2] ?? '' }));
    expect(imports.map((i) => i.from)).toEqual(['../geom/pace', '../geom/tolerances', '../geom/triData', '../geom/types', '../rpc/protocol', './surface']);
    expect(imports.filter((i) => /manifold|\/build\/|\/systems\//.test(i.from))).toEqual([]);
    expect(imports.filter((i) => i.from.includes('/rpc/')).every((i) => i.type)).toBe(true);
    expect(source).not.toMatch(/\bimport\(/);
    expect(FLAT_EPS).toBe(1e-3);
  });
});
