// Finding the connectors a part already has (DESIGN §8.1, §11.2): the wall a part's own Skadis-style connectors stand
// on, in any pose; other designs' connectors; what is only a maybe; the cut that agrees with the count; and, above all,
// nothing on a part that has no connectors. The numbers in the names are the R1b1 plan's acceptance items; the tests
// without a number pin the rules and limits found while building it. Fixtures marked [own] are built by skadis.ts,
// [boxes] are plain boxes of gen.ts, [third-party] are gen.ts's reading of another design's numbers, [shells] are
// closed boxes put together by hand. Every part is loaded through a session, so the mesh is the welded one the worker
// holds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sampleMesh } from '../../src/app/sampleShapes';
import { ahead, confidenceOf, detectMounts, hasLip, latticeFit, planeAxes, scanWalls, slotLike, type Measures, type Piece, type Ranked, type Seat, type Wall } from '../../src/analysis/detectMount';
import { MAX_BEYOND, surfaceAt, wallLevels } from '../../src/analysis/surface';
import { cutAt } from '../../src/build/removeMount';
import { triNormal } from '../../src/geom/contact';
import { manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE, PACE_EVERY } from '../../src/geom/pace';
import { BEHIND_DIST, DETECT_DEPTH, DETECT_MAX_TRIS, DETECT_PARALLEL_DEG, DETECT_PITCH_TOL, DETECT_SHALLOW_DEG, MIN_WALL_AREA } from '../../src/geom/tolerances';
import { triData } from '../../src/geom/triData';
import type { Body, ModelData, TriMesh, Vec2, Vec3 } from '../../src/geom/types';
import type { FoundMount } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { SKADIS } from '../../src/systems/skadis';
import { createSession } from '../../src/workers/session';
import {
  big,
  bigMesh,
  bigWithPegs,
  binaryStl,
  binOnPlate,
  box,
  cubby,
  cup,
  edgeSharingCubes,
  gridCube,
  gussetShelf,
  holder,
  hollowCube,
  invertedT,
  join,
  mulberry32,
  notchSlab,
  objFile,
  oldHooksBridging,
  oldHooksBridgingLoose,
  peakedTop,
  pegBox,
  pegField,
  quartered,
  refanned,
  roundDish,
  shelfLip,
  shells,
  slab,
  slopedTop,
  sphere,
  topHeavy,
  tower,
  translated,
  tray,
  trayDrafted,
  trayShallow,
  traySquare,
  wideTopT,
  withCornerPegs,
  withEndPegs,
  withFannedHook,
  withFannedPegs,
  withFlaredPegs,
  withOldHooks,
  withOldHooksLip,
  withOldHooksRough,
  withOldHooksShells,
  withOldHooksTwoBodies,
  withPegsAt,
  withRoundPins,
  withStackedTabs,
  withThirdPartyPegs,
  withVertexOn,
} from '../fixtures/gen';
import { holdOutParts, posed, POSES, zooParts } from '../fixtures/zoo';
import { withSkadisHooks } from './mountFixtures';
import { rigid, type M3 } from './rigid';

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
const LATTICE = SKADIS.lattice as Points;
const DEG = Math.PI / 180;
const BACK: Vec3 = [0, -1, 0];
const angle = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;

type Source = TriMesh | Uint8Array | { mesh: TriMesh; bodies: Pick<Body, 'name' | 'triStart' | 'triCount'>[] };

/** The part as a session holds it: a mesh as a binary STL, STL bytes as they are, bodies as an OBJ. */
async function loaded(source: Source): Promise<{ session: ReturnType<typeof createSession>; model: ModelData }> {
  const session = createSession();
  const [bytes, name] = source instanceof Uint8Array ? [source, 'part.stl'] : 'bodies' in source ? [objFile(source.mesh, source.bodies), 'part.obj'] : [binaryStl(source), 'part.stl'];
  return { session, model: await session.load({ file: bytes.slice().buffer, name }, ctx) };
}
/** The triangles of the included bodies, as the session's ops read them. */
const included = ({ bodies }: ModelData): Uint32Array => Uint32Array.from(bodies.flatMap((b) => (b.included ? Array.from({ length: b.triCount }, (_, k) => b.triStart + k) : [])));
const find = (model: ModelData): Promise<FoundMount | null> => detectMounts(model.mesh, included(model), LATTICE, NO_PACE);
const found = async (source: Source): Promise<FoundMount | null> => find((await loaded(source)).model);
/** What the answer says, without its surface. */
const said = (f: FoundMount | null): Omit<FoundMount, 'surface'> | null => f && { tier: f.tier, confidence: f.confidence, matched: f.matched, others: f.others };

/** The first triangle of `mesh` facing `n` (within 1°) whose three vertices have n·v within `eps` of `d`. */
function triOn(mesh: Pick<TriMesh, 'positions' | 'indices'>, n: Vec3, d: number, eps = 1e-3): number {
  const { positions: P, indices: I } = mesh;
  for (let t = 0; t < I.length / 3; t++) {
    const m = triNormal(mesh, t);
    if (!m || angle(m, n) > 1) continue;
    const on = [0, 1, 2].every((j) => {
      const q = 3 * (I[3 * t + j] ?? 0);
      return Math.abs(n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0) - d) <= eps;
    });
    if (on) return t;
  }
  throw new Error(`no triangle on ${n} at ${d}`);
}

/** manifold's rotate([x, y, z]) of a vector: about X, then Y, then Z, degrees. */
function rotated([x, y, z]: Vec3, [rx, ry, rz]: Vec3): Vec3 {
  [y, z] = [y * Math.cos(rx * DEG) - z * Math.sin(rx * DEG), y * Math.sin(rx * DEG) + z * Math.cos(rx * DEG)];
  [x, z] = [x * Math.cos(ry * DEG) + z * Math.sin(ry * DEG), -x * Math.sin(ry * DEG) + z * Math.cos(ry * DEG)];
  [x, y] = [x * Math.cos(rz * DEG) - y * Math.sin(rz * DEG), x * Math.sin(rz * DEG) + y * Math.cos(rz * DEG)];
  return [x, y, z];
}

/** The scan's wall facing `n` at offset `d`, with its pieces. */
async function wallAt(model: ModelData, n: Vec3, d: number): Promise<{ wall: Wall; pieces: Piece[] }> {
  const scan = await scanWalls(model.mesh, included(model), NO_PACE);
  const at = scan.find(({ wall }) => angle(wall.n, n) < 0.1 && Math.abs(wall.d - d) < 0.05);
  if (!at) throw new Error(`no wall on ${n} at ${d}`);
  return at;
}
/** How far each corner of triangle `t` is past the plane (n, d). */
function pastOf({ positions: P, indices: I }: Pick<TriMesh, 'positions' | 'indices'>, t: number, n: Vec3, d: number): number[] {
  return [0, 1, 2].map((j) => {
    const q = 3 * (I[3 * t + j] ?? 0);
    return n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0) - d;
  });
}
/** The included triangles standing on the plane (a corner more than BEHIND_DIST past it) and their share of the
 *  included area, counted here without the scan. */
async function standingOn(model: ModelData, n: Vec3, d: number): Promise<{ tris: number[]; share: number }> {
  const N = await triData(model.mesh, NO_PACE);
  const all = [...included(model)];
  const tris = all.filter((t) => Math.max(...pastOf(model.mesh, t, n, d)) > BEHIND_DIST);
  const area = (list: readonly number[]): number => list.reduce((sum, t) => sum + (N[4 * t + 3] ?? 0), 0);
  return { tris, share: area(tris) / area(all) };
}
const unit = (v: Vec3): Vec3 => [v[0] / Math.hypot(...v), v[1] / Math.hypot(...v), v[2] / Math.hypot(...v)];
/** `slab`'s box for `shells`. */
const SLAB: [Vec3, Vec3] = [[-50, -10, -30], [50, 10, 30]];
/** A plate with `count` plain fins 4.6 × 12 reaching 6 in one row, `pitch` apart [shells]. */
const comb = (count: number, pitch: number): TriMesh => shells([[[-20, -10, -30], [pitch * (count - 1) + 20, 10, 30]], ...Array.from({ length: count }, (_, k) => pegBox(pitch * k, 0, { reach: 6 }))]);
/** A typed array that calls `read` whenever one of its elements is read. */
function counted<T extends Uint32Array | Float32Array>(array: T, read: () => void): T {
  return new Proxy(array, {
    get(target, key) {
      if (typeof key === 'string' && key.charCodeAt(0) >= 48 && key.charCodeAt(0) <= 57) read();
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
const seatsOf = (pieces: readonly Piece[]): Seat[] => pieces.filter(slotLike).map(({ measures }) => ({ axis: (measures as Measures).axis, at: (measures as Measures).at, lip: hasLip(measures as Measures) }));

/** Acceptance 1's parts [boxes]: four connectors on the lattice, each with its hooked wall. */
const FOUR: [name: string, make: () => Promise<Source> | Source, n: Vec3, d: number, eps?: number][] = [
  ['withOldHooks', () => withOldHooks(), BACK, 10],
  ['withOldHooks tilted [17, 23, 5]', () => withOldHooks([17, 23, 5]), rotated(BACK, [17, 23, 5]), 10],
  ['withOldHooks turned [0, 90, 0]', () => withOldHooks([0, 90, 0]), BACK, 10],
  ['withOldHooks turned [0, 37, 0]', () => withOldHooks([0, 37, 0]), BACK, 10],
  ['withOldHooksRough', () => withOldHooksRough(), BACK, 10.03, 0.07],
  ['withOldHooksShells', () => withOldHooksShells(), BACK, 10],
  ['withOldHooksTwoBodies', () => withOldHooksTwoBodies(), BACK, 10],
  ['bigWithPegs(752)', () => bigWithPegs(752), BACK, 4],
  ['bigWithPegs(2000)', () => bigWithPegs(2000), BACK, 4],
  ['bigWithPegs(20 000)', () => bigWithPegs(20_000), BACK, 4],
];
const SURE_4: Omit<FoundMount, 'surface'> = { tier: 'sure', confidence: 0.9, matched: 4, others: 0 };

describe('analysis/detectMount: the connectors a part already has (§8.1)', () => {
  it.each(FOUR)('1. four on the lattice: %s', async (_name, make, n, d, eps = 1e-3) => {
    const { model } = await loaded(await make());
    const answer = await find(model);
    expect(said(answer)).toEqual(SURE_4);
    // The surface is what a click on the hooked wall gives, not the scan's own plane.
    expect(angle(answer?.surface.plane.n ?? [0, 0, 1], n)).toBeLessThan(0.01);
    expect(Math.abs((answer?.surface.plane.d ?? NaN) - d)).toBeLessThan(1e-3);
    expect(answer?.surface).toEqual(await surfaceAt(model.mesh, included(model), triOn(model.mesh, n, d, eps), NO_PACE));
  });

  it('2. every pose gives the same answer', async () => {
    const parts: [string, TriMesh, Omit<FoundMount, 'surface'>][] = [
      ['withOldHooks [boxes]', await withOldHooks(), { tier: 'sure', confidence: 0.9, matched: 4, others: 0 }],
      ['withSkadisHooks [own]', await withSkadisHooks(), { tier: 'sure', confidence: 0.9, matched: 4, others: 0 }],
      ['withThirdPartyPegs [third-party]', await withThirdPartyPegs(), { tier: 'sure', confidence: 0.75, matched: 2, others: 0 }],
    ];
    for (const [name, mesh, natural] of parts) {
      for (const pose of POSES) expect(said(await found(posed(mesh, pose.R, pose.t))), `${name}, ${pose.name}`).toEqual(natural);
    }
  });

  it('3. a hollow hook is one piece [own]', async () => {
    const { model } = await loaded(await withSkadisHooks());
    expect(said(await find(model))).toEqual(SURE_4);
    const { wall, pieces } = await wallAt(model, BACK, 10);
    expect(pieces).toHaveLength(4);
    // Past the wall the mesh has 16 components over shared vertices: the four pieces and the 12 closed voids of the
    // two hooks' cores, counted here without the scan. The voids are no piece, matched or other.
    const { positions: P, indices: I } = model.mesh;
    const past = (q: number): number => wall.n[0] * (P[3 * q] ?? 0) + wall.n[1] * (P[3 * q + 1] ?? 0) + wall.n[2] * (P[3 * q + 2] ?? 0) - wall.d;
    const standing = [...included(model)].filter((t) => [0, 1, 2].some((j) => past(I[3 * t + j] ?? 0) > BEHIND_DIST));
    const group = new Map<number, number>();
    const root = (v: number): number => (group.get(v) === undefined || group.get(v) === v ? v : root(group.get(v) as number));
    for (const t of standing) for (const j of [1, 2]) group.set(root(I[3 * t + j] ?? 0), root(I[3 * t] ?? 0));
    expect(new Set(standing.map((t) => root(I[3 * t] ?? 0))).size).toBe(16);
    expect(pieces.reduce((n, p) => n + p.tris.length, 0)).toBeLessThan(standing.length);
    // The two hooks carry a lip; the two tabs do not.
    const lipped = pieces.filter((p) => p.measures && hasLip(p.measures));
    expect(lipped).toHaveLength(2);
    for (const { measures } of lipped) {
      expect(Math.abs((measures?.length ?? NaN) - 11.3)).toBeLessThan(0.05);
      expect(Math.abs((measures?.neck ?? NaN) - 6.3)).toBeLessThan(0.05);
    }
    for (const p of pieces.filter((q) => !lipped.includes(q))) expect(Math.abs((p.measures?.neck ?? NaN) - 5.8)).toBeLessThan(0.05);
  });

  it('4. third-party pegs [third-party]: a pair with a lip is sure', async () => {
    const { model } = await loaded(await withThirdPartyPegs());
    const answer = await find(model);
    expect(said(answer)).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    expect(answer?.surface.plane).toEqual({ n: [0, -1, 0], d: 10 });
    const { pieces } = await wallAt(model, BACK, 10);
    expect(pieces).toHaveLength(2);
    for (const p of pieces) {
      expect(slotLike(p) && p.measures && hasLip(p.measures)).toBe(true);
      expect(p.depth).toBeCloseTo(10.6, 4);
      expect(p.measures?.width).toBeCloseTo(4.6, 4);
      expect(p.measures?.neck).toBeCloseTo(14.4, 4);
      expect(p.measures?.length).toBeCloseTo(19.2, 4);
    }
  });

  it('5. stacked tabs are a maybe [third-party], on the wall and not on the lower tabs’ tips', async () => {
    const { model } = await loaded(await withStackedTabs());
    const answer = await find(model);
    expect(said(answer)).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    expect(answer?.surface.plane).toEqual({ n: [0, -1, 0], d: 10 });
    for (const p of (await wallAt(model, BACK, 10)).pieces) {
      expect(p.measures && [slotLike(p), hasLip(p.measures), p.depth, p.measures.neck, p.measures.length]).toEqual([true, false, expect.closeTo(12, 4), expect.closeTo(12, 4), expect.closeTo(12, 4)]);
    }
    // The lower tabs' tips (d 16) carry the same evidence on a smaller wall, the upper tabs standing 6 past them.
    const tips = await wallAt(model, BACK, 16);
    expect(tips.wall.area).toBeCloseTo(2 * 4.6 * 6, 3);
    expect(tips.pieces.filter(slotLike)).toHaveLength(2);
    expect((await latticeFit(seatsOf(tips.pieces), LATTICE, NO_PACE))?.members).toHaveLength(2);
  });

  it('6. the wall, not the lip [boxes]', async () => {
    const { model } = await loaded(await withOldHooksLip());
    const answer = await find(model);
    // The two pegs are matched; the lip with both tabs standing on it is the one other piece.
    expect(said(answer)).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 1 });
    expect(answer?.surface.plane).toEqual({ n: [0, -1, 0], d: 10 });
    // On the lip's own face (d 18) the pegs' tips stand 2.6: under DETECT_DEPTH, so not measured.
    const face = await wallAt(model, BACK, 18);
    expect(face.pieces.map((p) => [Math.round(10 * p.depth) / 10, p.measures])).toEqual([[2.6, null], [2.6, null]]);
  });

  it('7. a flared root [boxes]: measured a quarter of the way up, not at the wall', async () => {
    const { model } = await loaded(await withFlaredPegs());
    expect(said(await find(model))).toEqual(SURE_4);
    const { pieces } = await wallAt(model, BACK, 10);
    expect(pieces).toHaveLength(4);
    for (const p of pieces) {
      expect(Math.abs((p.measures?.width ?? NaN) - 4.6)).toBeLessThan(0.05);
      expect(p.measures?.neck).toBeCloseTo(12, 4);
    }
  });

  it('8. the cut agrees: accepted at the found plane, its pieces the matched and the others', async () => {
    const parts: [string, () => Promise<Source> | Source, number][] = [
      ...FOUR.map(([name, make]): [string, () => Promise<Source> | Source, number] => [name, make, 4]),
      ['withSkadisHooks', withSkadisHooks, 4],
      ['withThirdPartyPegs', withThirdPartyPegs, 2],
      ['withStackedTabs', withStackedTabs, 2],
      ['withOldHooksLip', withOldHooksLip, 3],
      ['withFlaredPegs', withFlaredPegs, 4],
    ];
    const m = await manifold();
    for (const [name, make, pieces] of parts) {
      const { model } = await loaded(await make());
      const answer = await find(model);
      expect((answer?.matched ?? NaN) + (answer?.others ?? NaN), name).toBe(pieces);
      const cut = await cutAt(m, model, answer?.surface.plane ?? { n: BACK, d: NaN }, NO_PACE);
      expect(cut.blocked, name).toBeNull();
      expect(cut.blocked === null && cut.pieces, name).toBe(pieces);
    }
  });

  it('wherever the part lies: a piece flush with the part’s own faces is one piece, and its own', async () => {
    // Where a piece is flush with a face of the part the two are one polygon to a mesher, and its triangles reach from
    // the piece to vertices behind the wall. Such a triangle must not open the piece's volume, or the pieces counted
    // would move with the part's place, and must not join two pieces through a vertex behind the wall.
    // Each with its pieces' volumes past the wall: withOldHooksLip's two pegs and its lip with both tabs on it.
    const parts: [string, TriMesh, Omit<FoundMount, 'surface'>, number[]][] = [
      ['withOldHooksLip [boxes]', await withOldHooksLip(), { tier: 'maybe', confidence: 0.6, matched: 2, others: 1 }, [585.12, 585.12, 100 * 6 * 8 + 2 * 184]],
      ['withCornerPegs [boxes]', await withCornerPegs(), SURE_4, [552, 552, 552, 552]],
      ['withFannedPegs [by hand]', withFannedPegs(), { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 }, [220.8, 220.8]],
      // And where the triangles of the flush faces fold over each other, or a flush face leans (the next test).
      ['withFannedPegs(100, 80) [by hand]', withFannedPegs(100, 80), { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 }, [220.8, 220.8]],
      ['withEndPegs [by hand]', withEndPegs(), { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 }, [220.8, 220.8]],
      ['withEndPegs(−12) [by hand]', withEndPegs(-12), { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 }, [202.4, 202.4]],
    ];
    const HERE: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const random = mulberry32(11);
    const moves: { name: string; R: M3; t: Vec3 }[] = [
      ...POSES,
      ...([[0, 0, 200], [150, 0, 150], [300, 0, 0], [-300, 0, 0], [0, 0, -300], [5000, 0, 3000]] as Vec3[]).map((t) => ({ name: `moved by ${t.join()}`, R: HERE, t })),
      // Turned and moved up to 400 mm from the origin.
      ...Array.from({ length: 6 }, (_, k) => {
        const { R, t } = rigid(random);
        return { name: `seeded motion ${k}`, R, t: [4 * t[0], 4 * t[1], 4 * t[2]] as Vec3 };
      }),
    ];
    const m = await manifold();
    for (const [name, mesh, natural, volumes] of parts) {
      // The premise: a triangle of a piece on the wall reaches 19 mm or more behind it.
      const { model: asMade } = await loaded(mesh);
      const { pieces } = await wallAt(asMade, BACK, 10);
      expect(Math.min(...pieces.flatMap((piece) => piece.tris.flatMap((t) => pastOf(asMade.mesh, t, BACK, 10)))), name).toBeLessThan(-19);
      for (const move of moves) {
        const { model } = await loaded(posed(mesh, move.R, move.t));
        const answer = await find(model);
        expect(said(answer), `${name}, ${move.name}`).toEqual(natural);
        const cut = await cutAt(m, model, answer?.surface.plane ?? { n: BACK, d: NaN }, NO_PACE);
        expect(cut.blocked === null && cut.pieces, `${name}, ${move.name}`).toBe(natural.matched + natural.others);
        // Each piece's volume is its own, closed on the wall: to 0.05 mm³, and 6 m from the origin to 0.5.
        const far = Math.hypot(...move.t) > 1000;
        const on = (await scanWalls(model.mesh, included(model), NO_PACE)).find(({ wall }) => angle(wall.n, answer?.surface.plane.n ?? BACK) < 0.1 && Math.abs(wall.d - (answer?.surface.plane.d ?? NaN)) < 0.05);
        const measured = (on?.pieces ?? []).map((piece) => piece.volume).sort((a, b) => a - b);
        expect(measured, `${name}, ${move.name}`).toHaveLength(volumes.length);
        for (const [k, volume] of volumes.entries()) expect(Math.abs((measured[k] ?? NaN) - volume), `${name}, ${move.name}`).toBeLessThan(far ? 0.5 : 0.05);
      }
    }
    // Far from the origin a float32 position is coarse (0.002 mm at 20 m), and the volume is summed from a point under
    // the piece, not under the model's origin, so that this is all it loses: withCornerPegs in 40 seeded poses up to
    // 20 m away, each peg to 1 mm³ of its 552 (from under the origin: 15 mm³ off).
    const distant = mulberry32(5);
    for (let k = 0; k < 40; k++) {
      const { R, t } = rigid(distant);
      const { model } = await loaded(posed(parts[1]?.[1] as TriMesh, R, [200 * t[0], 200 * t[1], 200 * t[2]]));
      expect(said(await find(model)), `distant pose ${k}`).toEqual(SURE_4);
      const volumes = (await scanWalls(model.mesh, included(model), NO_PACE)).flatMap(({ pieces }) => pieces.filter(slotLike).map((piece) => piece.volume));
      expect(volumes.length, `distant pose ${k}`).toBeGreaterThanOrEqual(4);
      for (const volume of volumes) expect(Math.abs(volume - 552), `distant pose ${k}`).toBeLessThan(1);
    }

    // withFannedPegs: its two pegs share a vertex, the middle of the bar's front edge, 20 mm behind the wall, and are
    // two pieces all the same, each 4.6 × 12 and 4 deep.
    const { model } = await loaded(withFannedPegs());
    const { pieces } = await wallAt(model, BACK, 10);
    const corners = pieces.map((piece) => new Set(piece.tris.flatMap((t) => [0, 1, 2].map((j) => model.mesh.indices[3 * t + j] ?? -1))));
    expect(pieces).toHaveLength(2);
    expect([...(corners[0] ?? [])].filter((v) => corners[1]?.has(v)).map((v) => [...model.mesh.positions.slice(3 * v, 3 * v + 3)])).toEqual([[6, 10, 0], [-6, 10, 0]]);
    for (const piece of pieces) expect([slotLike(piece), piece.depth, piece.measures?.width, piece.measures?.neck]).toEqual([true, expect.closeTo(4, 4), expect.closeTo(4.6, 4), expect.closeTo(12, 4)]);
  });

  it('whatever the triangles of a flat face: a piece is measured by its surface’s own corners, and its volume ends at the wall [by hand]', async () => {
    const PAIR: Omit<FoundMount, 'surface'> = { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 };
    /** Each piece on the hooked wall, by where it is along Z: slot-like, with a lip, then its depth, width, section
     *  length, length, volume and the place the lattice fit gives it along Z. */
    const measured = async (model: ModelData): Promise<unknown[][]> =>
      (await wallAt(model, BACK, 10)).pieces
        .map(({ depth, volume, measures: m }) => [m !== null && slotLike({ tris: [], depth, volume, measures: m }), m !== null && hasLip(m), depth, m?.width, m?.neck, m?.length, volume, m?.at[0]])
        .sort((a, b) => (a[7] as number) - (b[7] as number));
    const piece = (lip: boolean, depth: number, neck: number, length: number, volume: number, z: number): unknown[] => [true, lip, expect.closeTo(depth, 4), expect.closeTo(4.6, 4), expect.closeTo(neck, 4), expect.closeTo(length, 4), expect.closeTo(volume, 2), expect.closeTo(z, 4)];
    /** The triangles of the mesh's flat face x = `x` that are turned over: facing −X where the face looks to +X. */
    const turnedOver = ({ mesh }: ModelData, x: number): number[] => {
      const onFace = (t: number): boolean => [0, 1, 2].every((j) => Math.abs((mesh.positions[3 * (mesh.indices[3 * t + j] ?? 0)] ?? NaN) - x) < 1e-4);
      return Array.from({ length: mesh.indices.length / 3 }, (_, t) => t).filter((t) => onFace(t) && (triNormal(mesh, t)?.[0] ?? 0) < 0);
    };

    // 1. Folded through a vertex behind the wall. withFannedPegs made 200 long, its pegs at z = ±80: of each peg's two
    // triangles that reach the middle of the front edge, one is turned over, and their shared edge, from a tip corner
    // (4 past the wall) to that vertex (20 behind it), is at z = ±72.01 a quarter of the way up: 5.69 outside the peg,
    // over the air. It is an edge inside one flat face, where the outline does not turn, so it is no corner of it.
    const long = (await loaded(withFannedPegs(100, 80))).model;
    expect(turnedOver(long, 6)).toHaveLength(2);
    expect(turnedOver((await loaded(withFannedPegs())).model, 6)).toEqual([]);
    expect(await measured(long)).toEqual([piece(false, 4, 12, 12, 220.8, -80), piece(false, 4, 12, 12, 220.8, 80)]);
    expect(said(await find(long))).toEqual(PAIR);

    // The same bar as given, each X face a plain fan from each of its thirteen points in turn; every one of them
    // folds. From a point behind the wall (the front's two corners and its middle) the pegs are two pieces, measured
    // as they are. From a point on the wall or past it the fan's triangles tie the two pegs into one piece of 441.6,
    // or all stand on the wall, which is then a section and no wall: nothing is found (§8.1, known limits).
    for (let from = 0; from < 13; from++) {
      const { model } = await loaded(withFannedPegs(30, 20, from));
      expect(turnedOver(model, 6).length, `fanned from ${from}`).toBeGreaterThan(0);
      const pieces = (await scanWalls(model.mesh, included(model), NO_PACE)).filter(({ wall }) => angle(wall.n, BACK) < 0.1 && Math.abs(wall.d - 10) < 0.05).flatMap((on) => on.pieces);
      if ([0, 11, 12].includes(from)) {
        expect(await measured(model), `fanned from ${from}`).toEqual([piece(false, 4, 12, 12, 220.8, -20), piece(false, 4, 12, 12, 220.8, 20)]);
        expect(said(await find(model)), `fanned from ${from}`).toEqual(PAIR);
      } else {
        const fromTip = [3, 4, 7, 8].includes(from);
        expect(pieces.map((p) => [slotLike(p), Math.round(10 * p.volume) / 10]), `fanned from ${from}`).toEqual(fromTip ? [] : [[false, 441.6]]);
        expect((await standingOn(model, BACK, 10)).share > MAX_BEYOND, `fanned from ${from}`).toBe(fromTip);
        expect(await find(model), `fanned from ${from}`).toBeNull();
      }
    }

    // 2. Folded with no vertex behind the wall. withFannedHook's L-shaped faces are fanned from the lip's free tip
    // corner, and the edge from there to the neck's root corner is at z = 12 a quarter of the way up: 2 mm under the
    // neck, over the air. Read as a corner it would make the section 14 long with its middle at z = 19, a millimetre
    // off the lattice. The section is the neck's, 12 long about z = 20; what stands above it is the lip's 20.
    const hooked = (await loaded(withFannedHook())).model;
    expect(turnedOver(hooked, 2.3)).toHaveLength(1);
    expect(Math.max(...[...hooked.mesh.positions].filter((_, k) => k % 3 === 1).filter((y) => y < -9.9))).toBe(-10);
    expect(await measured(hooked)).toEqual([piece(false, 10, 12, 12, 552, -20), piece(true, 10, 12, 20, 699.2, 20)]);
    expect(said(await find(hooked))).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });

    // 3. Not folded, and the only edges through two corners of each section go behind the wall. withEndPegs' end
    // faces have no vertex where they pass the wall: their edges run from a peg's tip straight to the bar's front, so
    // an edge is not left out for where it ends. Leaning, an end face is not square to the wall either, and the
    // piece's volume ends where the face passes the wall, not under the face's far corner: with the front 12 shorter
    // at each end a peg is 10 long at the wall and 12 at its tip (202.4 mm³); 26 shorter, 7.67 and 12 (180.93 mm³),
    // and 3.25 longer above its section than in it, which reads as a lip.
    for (const [lean, tip, neck, volume, said2] of [[0, 46, 12, 220.8, PAIR], [-12, 46.75, 10.5, 202.4, PAIR], [-26, 47.625, 8.75, 180.9333, { tier: 'sure', confidence: 0.75, matched: 2, others: 0 }]] as const) {
      const { model } = await loaded(withEndPegs(lean));
      const { positions: P } = model.mesh;
      const atWall = Array.from({ length: P.length / 3 }, (_, q) => q).filter((q) => P[3 * q + 1] === -10).map((q) => Math.abs(P[3 * q + 2] ?? NaN));
      expect(Math.max(...atWall), `lean ${lean}`).toBeCloseTo(tip - 12, 4);
      expect(await measured(model), `lean ${lean}`).toEqual([piece(lean === -26, 4, neck, 12, volume, -40), piece(lean === -26, 4, neck, 12, volume, 40)]);
      expect(said(await find(model)), `lean ${lean}`).toEqual(said2);
    }

    // 4. and 5.: a flat face may carry vertices of its own, on its inner edges, and on a folded face such a vertex can
    // lie over the air beside the piece as an edge can. Each part below is read as it is made and then wherever it
    // lies: the six file poses and six seeded motions up to 400 mm, the answer and each piece on the answered wall.
    const random = mulberry32(23);
    const moves = [...POSES, ...Array.from({ length: 6 }, () => rigid(random)).map(({ R, t }) => ({ R, t: [4 * t[0], 4 * t[1], 4 * t[2]] as Vec3 }))];
    /** `sizes`: each piece's width, section length and length, in any order. */
    const everywhere = async (name: string, mesh: TriMesh, answer: Omit<FoundMount, 'surface'>, sizes: [number, number, number][]): Promise<void> => {
      const order = (list: number[][]): number[][] => list.sort((a, b) => Math.round(100 * (a[1] ?? 0)) - Math.round(100 * (b[1] ?? 0)) || (a[2] ?? 0) - (b[2] ?? 0));
      for (const [k, { R, t }] of moves.entries()) {
        const { model } = await loaded(posed(mesh, R, t));
        const answered = await find(model);
        expect(said(answered), `${name}, move ${k}`).toEqual(answer);
        const on = (await scanWalls(model.mesh, included(model), NO_PACE)).find(({ wall }) => angle(wall.n, answered?.surface.plane.n ?? BACK) < 0.1 && Math.abs(wall.d - (answered?.surface.plane.d ?? NaN)) < 0.05);
        const got = order((on?.pieces ?? []).map(({ measures: m }) => [m?.width ?? NaN, m?.neck ?? NaN, m?.length ?? NaN]));
        expect(got, `${name}, move ${k}`).toEqual(order(sizes.map((size) => [...size])).map((size) => size.map((x) => expect.closeTo(x, 2))));
      }
    };
    /** The vertices of the model at `x`: [how far past the wall y = −10, z]. */
    const vertsAt = ({ mesh: { positions: P } }: ModelData, x: number): [number, number][] =>
      Array.from({ length: P.length / 3 }, (_, q): [number, number, number] => [P[3 * q] ?? NaN, -10 - (P[3 * q + 1] ?? NaN), P[3 * q + 2] ?? NaN]).filter(([px]) => Math.abs(px - x) < 1e-4).map(([, past, z]) => [past, z]);
    const PEG: [number, number, number] = [4.6, 12, 12];

    // 4. One vertex more on the folded faces' inner edge of 1. (from the middle of the front edge to a peg's far tip
    // corner), on both X faces, and nothing else changed. At 0.9 of the way it is 1.6 past the wall and at z = 74.07,
    // 3.63 outside the peg, over the air: above the measured height, where every vertex was once taken for a point of
    // the piece (the peg then 8.23 wide). At 0.875 it is at the measured height exactly, z = 72.01, where it was
    // both a vertex above and an end of the section (10.29 wide). At 0.5 it is behind the wall, at 0.95 inside the
    // peg. All its triangles are in the one face's plane, so it is a corner of nothing.
    const bar = withFannedPegs(100, 80);
    for (const [along, past, z] of [[0.9, 1.6, 74.07], [0.875, 1, 72.0125], [0.5, -8, 41.15], [0.95, 2.8, 78.185]] as const) {
      const split = [6, -6].reduce((mesh, x) => withVertexOn(mesh, [x, 10, 0], [x, -14, 82.3], along), bar);
      const { model } = await loaded(split);
      expect(model.mesh.positions.length / 3, `vertex at ${along}`).toBe(28);
      expect(vertsAt(model, 6).filter(([h, at]) => Math.abs(h - past) < 1e-4 && Math.abs(at - z) < 1e-4), `vertex at ${along}`).toHaveLength(1);
      expect(await measured(model), `vertex at ${along}`).toEqual([piece(false, 4, 12, 12, 220.8, -80), piece(false, 4, 12, 12, 220.8, 80)]);
      await everywhere(`vertex at ${along}`, split, PAIR, [PEG, PEG]);
    }

    // 5. Fanned, then cut finer. Three pegs on `slab`, the first flush with its +X face, which is then one polygon of
    // eight corners with the peg's two faces in its plane; fanned from the peg's tip corner (50, −20, 14) it folds,
    // and by itself that reads right: no edge of the fan is a crease. With every triangle then cut in four, the
    // middle of the fan's edge to the slab's corner (50, −10, −30) is a vertex at (50, −15, −8): 5 past the wall and
    // 22 under the peg, over the air (the peg then 34 long, a lip, and an other). Cut in four twice there are six, one
    // of them at the measured height (2.5 past the wall, at z = 3).
    const side = await withPegsAt([[47.7, 20], [7.7, 20], [27.7, 0]]);
    const THREE: Omit<FoundMount, 'surface'> = { tier: 'sure', confidence: 0.8, matched: 3, others: 0 };
    const three = [piece(false, 10, 12, 12, 552, 0), piece(false, 10, 12, 12, 552, 20), piece(false, 10, 12, 12, 552, 20)];
    const fan = refanned(side, [1, 0, 0], 50, [50, -20, 14]);
    for (const [name, mesh, overAir] of [['as made', side, 0], ['fanned', fan, 0], ['fanned, in four', quartered(fan), 1], ['fanned, in four twice', quartered(fan, 2), 6], ['as made, in four twice', quartered(side, 2), 0]] as const) {
      const { model } = await loaded(mesh);
      expect(turnedOver(model, 50).length > 0, name).toBe(mesh !== side && name !== 'as made, in four twice');
      // Past the wall, on the +X face's plane and not on the peg (z ∈ [14, 26]).
      expect(vertsAt(model, 50).filter(([past, z]) => past > BEHIND_DIST && (z < 14 || z > 26)), name).toHaveLength(overAir);
      if (overAir > 0) expect(vertsAt(model, 50), name).toContainEqual([5, -8]);
      if (overAir > 1) expect(vertsAt(model, 50), name).toContainEqual([2.5, 3]);
      expect(await measured(model), name).toEqual(three);
      await everywhere(name, mesh, THREE, [PEG, PEG, PEG]);
    }

    // And the folded parts of 1. and 2. cut finer. On the bar cut in four three times the inner edge has a vertex at
    // 0.875, the measured height; on the hook cut in four twice one at (±2.3, −12.5, 12), at the measured height too
    // (a quarter of 10) and 2 under the neck.
    const barCut = (await loaded(quartered(bar, 3))).model;
    expect(vertsAt(barCut, 6).filter(([past, z]) => past === 1 && z > 72 && z < 72.02)).toHaveLength(1);
    expect(await measured(barCut)).toEqual([piece(false, 4, 12, 12, 220.8, -80), piece(false, 4, 12, 12, 220.8, 80)]);
    await everywhere('the bar, in four three times', quartered(bar, 3), PAIR, [PEG, PEG]);
    const hookCut = (await loaded(quartered(withFannedHook(), 2))).model;
    expect(vertsAt(hookCut, 2.3)).toContainEqual([2.5, 12]);
    expect(await measured(hookCut)).toEqual([piece(false, 10, 12, 12, 552, -20), piece(true, 10, 12, 20, 699.2, 20)]);
    await everywhere('the hook, in four twice', quartered(withFannedHook(), 2), { tier: 'sure', confidence: 0.75, matched: 2, others: 0 }, [PEG, [4.6, 12, 20]]);
  });

  it('9. nothing on a part without connectors: every part, every pose', async () => {
    const parts: [string, TriMesh][] = [
      // The 28 of the plan: the zoo, the hold-out set and the three shipped samples (168 cases).
      ...[...(await zooParts()), ...(await holdOutParts())].map(({ name, mesh }): [string, TriMesh] => [name, mesh]),
      ...(['planter', 'headphone-hanger', 'tray'] as const).map((shape): [string, TriMesh] => [`sampleMesh(${shape})`, sampleMesh(shape)]),
      // And every other connector-free shape gen.ts makes.
      ['slab', await slab()],
      ['binOnPlate', await binOnPlate()],
      ['tray', await tray()],
      ['holder', await holder()],
      ['sphere', await sphere()],
      ['cup', await cup()],
      ['roundDish', await roundDish()],
      ['bigMesh(2000)', await bigMesh(2000)],
      ['notchSlab', await notchSlab()],
      ['invertedT', await invertedT()],
      ['wideTopT', await wideTopT()],
      ['tower', await tower()],
      ['slopedTop', await slopedTop()],
      ['peakedTop', await peakedTop()],
      ['topHeavy', await topHeavy()],
      ['trayShallow', await trayShallow()],
      ['traySquare', await traySquare()],
      ['trayDrafted', await trayDrafted()],
      ['shelfLip', await shelfLip()],
      ['cubby', await cubby()],
      ['gussetShelf', await gussetShelf()],
      ['box(44, 12, 34)', await box(44, 12, 34)],
      ['gridCube(4)', gridCube(4)],
      ['hollowCube', hollowCube()],
      ['edgeSharingCubes', edgeSharingCubes()],
    ];
    expect(parts.slice(0, 28).map(([name]) => name)).toEqual(expect.arrayContaining(['binOnPlate', 'pegPlate', 'Lbracket', 'sample:planter', 'sampleMesh(tray)']));
    let cases = 0;
    for (const [name, mesh] of parts) {
      for (const pose of POSES) {
        const { model } = await loaded(posed(mesh, pose.R, pose.t));
        expect(await find(model), `${name}, ${pose.name}`).toBeNull();
        // And by a margin: not one piece standing on any wall of them is slot-like.
        const slots = (await scanWalls(model.mesh, included(model), NO_PACE)).flatMap(({ pieces }) => pieces.filter(slotLike));
        expect(slots, `${name}, ${pose.name}`).toEqual([]);
        cases++;
      }
    }
    expect(cases).toBe(6 * (28 + 25));
    // big(2000) as the file it is, and the two committed 3MF archives.
    expect(await found(await big(2000))).toBeNull();
    for (const name of ['tiny.3mf', 'tiny-bambu.3mf']) {
      const session = createSession();
      const bytes = new Uint8Array(readFileSync(new URL(`../fixtures/static/${name}`, import.meta.url)));
      const model = await session.load({ file: bytes.slice().buffer, name }, ctx);
      expect(await find(model), name).toBeNull();
    }
  });

  it('10. look-alikes stay silent', async () => {
    const silent: [string, TriMesh][] = [
      ['four ribs off the lattice at (±30, ±15), reaching 6', await withPegsAt([[-30, 15], [30, 15], [-30, -15], [30, -15]], { reach: 6 })],
      ['two pegs 35 apart', await withPegsAt([[-17.5, 0], [17.5, 0]])],
      ['two ribs 4.6 × 40, 40 apart', await withPegsAt([[-20, 0], [20, 0]], { h: 40 })],
      ['one peg alone', await withPegsAt([[0, 0]])],
      ['pegs 3.0 wide at (±40, 20)', await withPegsAt([[-40, 20], [40, 20]], { w: 3 })],
      ['pegs 5.2 wide at (±40, 20)', await withPegsAt([[-40, 20], [40, 20]], { w: 5.2 })],
      ['one 24.8 mm square boss reaching 3.4', await withPegsAt([[0, 0]], { w: 24.8, h: 24.8, reach: 3.4 })],
      ['round pins Ø 5.8 at 25.4', await withRoundPins(5.8, 25.4)],
      ['round pins Ø 4.6, 40 apart', await withRoundPins(4.6, 40)],
      ['oldHooksBridging', await oldHooksBridging()],
      ['oldHooksBridgingLoose', await oldHooksBridgingLoose()],
      ['two pegs 40 apart, one turned 90° [shells]', shells([SLAB, pegBox(-20, 0), pegBox(20, 0, { turnDeg: 90 })])],
      ['two pegs 40 apart, one turned 3° [shells]', shells([SLAB, pegBox(-20, 0), pegBox(20, 0, { turnDeg: 3 })])],
      ['two pegs 40 apart reaching 21', await withPegsAt([[-20, 0], [20, 0]], { reach: 21 })],
    ];
    for (const [name, mesh] of silent) expect(await found(mesh), name).toBeNull();
    // Each for the reason its name gives, not for want of a wall: the pieces are there and measured.
    const piecesOf = async (mesh: TriMesh): Promise<Piece[]> => (await wallAt((await loaded(mesh)).model, BACK, 10)).pieces;
    // Off the lattice: four slot-like pieces, no two of them a lattice vector apart (60 and 30 are none).
    const off = await piecesOf(silent[0]?.[1] as TriMesh);
    expect(off.filter(slotLike)).toHaveLength(4);
    expect(await latticeFit(seatsOf(off), LATTICE, NO_PACE)).toBeNull();
    expect((await piecesOf(silent[2]?.[1] as TriMesh)).map((p) => [slotLike(p), p.measures?.width, p.measures?.length])).toEqual([[false, expect.closeTo(4.6, 4), expect.closeTo(40, 4)], [false, expect.closeTo(4.6, 4), expect.closeTo(40, 4)]]);
    for (const [k, width] of [[4, 3], [5, 5.2]] as const) expect((await piecesOf(silent[k]?.[1] as TriMesh)).map((p) => [slotLike(p), p.measures?.width])).toEqual([[false, expect.closeTo(width, 4)], [false, expect.closeTo(width, 4)]]);
    // A round pin of slot width: 4.59 across its 48 flats, and as long as it is wide, under DETECT_NECK_LENGTH.
    for (const p of await piecesOf(silent[8]?.[1] as TriMesh)) {
      expect(slotLike(p)).toBe(false);
      expect(p.measures?.width).toBeCloseTo(4.59, 2);
      expect(p.measures?.neck).toBeCloseTo(4.59, 2);
    }
    // Turned pegs: both are slot-like and 40 apart, and silent only because their narrow axes are not one direction
    // (DETECT_PARALLEL_DEG). Turned by less than that they fit.
    for (const k of [11, 12]) {
      const turned = await piecesOf(silent[k]?.[1] as TriMesh);
      expect(turned.filter(slotLike)).toHaveLength(2);
      expect(await latticeFit(seatsOf(turned), LATTICE, NO_PACE)).toBeNull();
    }
    expect(DETECT_PARALLEL_DEG).toBe(2);
    expect(said(await found(shells([SLAB, pegBox(-20, 0), pegBox(20, 0, { turnDeg: 1.5 })])))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    const turnedBy = (deg: number): Seat[] => [{ axis: [1, 0], at: [0, 0], lip: false }, { axis: [Math.cos(deg * DEG), Math.sin(deg * DEG)], at: [40, 0], lip: false }];
    expect((await latticeFit(turnedBy(1.9), LATTICE, NO_PACE))?.members).toEqual([0, 1]);
    expect(await latticeFit(turnedBy(-1.9), LATTICE, NO_PACE)).not.toBeNull();
    expect(await latticeFit(turnedBy(2.1), LATTICE, NO_PACE)).toBeNull();
    expect(await latticeFit(turnedBy(-2.1), LATTICE, NO_PACE)).toBeNull();
    // Too deep for a slot: past DETECT_DEPTH a piece is an "other" and is not measured. At 20 it still is.
    expect(DETECT_DEPTH[1]).toBe(20);
    expect((await piecesOf(silent[13]?.[1] as TriMesh)).map((p) => [slotLike(p), p.depth, p.measures])).toEqual([[false, expect.closeTo(21, 4), null], [false, expect.closeTo(21, 4), null]]);
    expect(said(await found(await withPegsAt([[-20, 0], [20, 0]], { reach: 20 })))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
  });

  it('11. the collisions, pinned: plain ribs of slot width on the lattice', async () => {
    // No measure tells these from pegs (§8.1, known limits). A pair is only ever a maybe.
    expect(said(await found(await withPegsAt([[-20, 0], [20, 0]], { reach: 6 })))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    // Three in one row test only the lattice's a: a maybe as well, not sure.
    expect(said(await found(await withPegsAt([[-40, 0], [0, 0], [40, 0]], { reach: 6 })))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 3, others: 0 });
    // Three on two lattice directions read sure.
    expect(said(await found(await withPegsAt([[-20, -10], [20, -10], [0, 10]], { reach: 6 })))).toEqual({ tier: 'sure', confidence: 0.8, matched: 3, others: 0 });
    // A row stays a maybe however long it is [shells]: four, five and fifty in one row.
    for (const n of [4, 5, 50]) expect(said(await found(pegField(n))), `${n} in a row`).toEqual({ tier: 'maybe', confidence: 0.6, matched: n, others: 0 });
    // One more on the next row is a second lattice direction.
    expect(said(await found(pegField(51)))).toEqual({ tier: 'sure', confidence: 0.9, matched: 51, others: 0 });
    // A comb of plain fins: whatever its pitch, the fins 40 apart are a row on the lattice. A maybe, with the fins
    // between them as others; never sure.
    expect(said(await found(comb(5, 40)))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 5, others: 0 });
    expect(said(await found(comb(7, 20)))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 4, others: 3 });
    expect(said(await found(comb(13, 10)))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 4, others: 9 });
    expect(said(await found(comb(16, 8)))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 4, others: 12 });
    // Fins off the lattice do not count against the ones on it: a grid of fins 20 apart both ways has every other
    // fin on the lattice, on two directions, and reads sure.
    const grid = shells([[[-20, -10, -20], [100, 10, 60]], ...Array.from({ length: 15 }, (_, k) => pegBox(20 * (k % 5), 20 * Math.floor(k / 5), { reach: 6 }))]);
    expect(said(await found(grid))).toEqual({ tier: 'sure', confidence: 0.9, matched: 8, others: 7 });
    // Pins of few sides and near-square bosses pass for slot-like where a round pin of 48 sides does not (test 10):
    // a six-sided pin Ø 5.4 is 4.68 across its flats and 5.4 across its corners, a boss 4.9 × 5.0 is as it says.
    const hexagons = await withRoundPins(5.4, 40, 10, 6);
    for (const p of (await wallAt((await loaded(hexagons)).model, BACK, 10)).pieces) expect([slotLike(p), p.measures?.width, p.measures?.neck]).toEqual([true, expect.closeTo(4.677, 2), expect.closeTo(5.4, 2)]);
    expect(said(await found(hexagons))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    expect(said(await found(await withPegsAt([[-20, 0], [20, 0]], { w: 4.9, h: 5 })))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
  });

  it('12. the lattice’s tolerance', async () => {
    const pegs = (dx: number): Promise<TriMesh> => withPegsAt([[-40 + dx, 20], [40 + dx, 20], [-40, -20], [40, -20]]);
    // The upper two moved 0.3 mm along x, inside DETECT_PITCH_TOL (0.75): still four on one lattice.
    expect(DETECT_PITCH_TOL).toBeGreaterThan(0.3);
    expect(said(await found(await pegs(0.3)))).toEqual(SURE_4);
    // Moved 1.0 mm, the upper two are off the lower two's lattice: each pair fits itself only.
    expect(DETECT_PITCH_TOL).toBeLessThan(1);
    expect(said(await found(await pegs(1)))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 2 });
    // Five on a staggered patch of the lattice: (0, 0), ±a, b and b − a.
    expect(said(await found(await withPegsAt([[-20, 20], [20, 20], [0, 0], [-40, 0], [40, 0]])))).toEqual({ tier: 'sure', confidence: 0.9, matched: 5, others: 0 });
  });

  it('13. hook and tab fit by their section, not their box [own]', async () => {
    const { model } = await loaded(await withSkadisHooks());
    const { wall, pieces } = await wallAt(model, BACK, 10);
    const seats = seatsOf(pieces);
    expect(seats).toHaveLength(4);
    /** How far a hook and a tab are apart along the slot, by `at`. */
    const apart = (by: readonly Seat[]): number => {
      const hook = by.find((s) => s.lip) as Seat;
      const [xx, xy] = hook.axis;
      const along = by.filter((s) => !s.lip).map((tab) => Math.abs((tab.at[1] - hook.at[1]) * xx - (tab.at[0] - hook.at[0]) * xy));
      return Math.min(...along);
    };
    // By the middle of the quarter-depth section: 39.75 apart, on the lattice's 40.
    expect(apart(seats)).toBeCloseTo(39.75, 2);
    expect(Math.abs(apart(seats) - 40)).toBeLessThan(DETECT_PITCH_TOL);
    expect((await latticeFit(seats, LATTICE, NO_PACE))?.members).toHaveLength(4);
    // By the middle of each piece's box: 37.25 apart, so a hook and a tab are on no common lattice, and each pair
    // fits itself only.
    const [u, v] = planeAxes(wall.n);
    const { positions: P, indices: I } = model.mesh;
    const boxed = pieces.filter(slotLike).map((piece): Seat => {
      const { axis } = piece.measures as Measures;
      const long: Vec2 = [-axis[1], axis[0]];
      let [a0, a1, l0, l1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const t of piece.tris) {
        for (let j = 0; j < 3; j++) {
          const q = 3 * (I[3 * t + j] ?? 0);
          const p: Vec3 = [P[q] ?? 0, P[q + 1] ?? 0, P[q + 2] ?? 0];
          const [x, y] = [u[0] * p[0] + u[1] * p[1] + u[2] * p[2], v[0] * p[0] + v[1] * p[1] + v[2] * p[2]];
          [a0, a1] = [Math.min(a0, x * axis[0] + y * axis[1]), Math.max(a1, x * axis[0] + y * axis[1])];
          [l0, l1] = [Math.min(l0, x * long[0] + y * long[1]), Math.max(l1, x * long[0] + y * long[1])];
        }
      }
      const [across, along] = [(a0 + a1) / 2, (l0 + l1) / 2];
      return { axis, at: [across * axis[0] + along * long[0], across * axis[1] + along * long[1]], lip: hasLip(piece.measures as Measures) };
    });
    expect(apart(boxed)).toBeCloseTo(37.25, 2);
    expect(Math.abs(apart(boxed) - 40)).toBeGreaterThan(DETECT_PITCH_TOL);
    expect((await latticeFit(boxed, LATTICE, NO_PACE))?.members).toHaveLength(2);
  });

  it('14. the evidence table', () => {
    expect(confidenceOf(4, false, true)).toEqual({ confidence: 0.9, tier: 'sure' });
    expect(confidenceOf(4, true, false)).toEqual({ confidence: 0.9, tier: 'sure' });
    expect(confidenceOf(7, false, true)).toEqual({ confidence: 0.9, tier: 'sure' });
    expect(confidenceOf(3, false, true)).toEqual({ confidence: 0.8, tier: 'sure' });
    expect(confidenceOf(3, true, false)).toEqual({ confidence: 0.8, tier: 'sure' });
    expect(confidenceOf(2, true, false)).toEqual({ confidence: 0.75, tier: 'sure' });
    // One row with no lip is no more lattice evidence than a pair, however many are in it.
    expect(confidenceOf(2, false, false)).toEqual({ confidence: 0.6, tier: 'maybe' });
    expect(confidenceOf(3, false, false)).toEqual({ confidence: 0.6, tier: 'maybe' });
    expect(confidenceOf(4, false, false)).toEqual({ confidence: 0.6, tier: 'maybe' });
    expect(confidenceOf(50, false, false)).toEqual({ confidence: 0.6, tier: 'maybe' });
    expect(confidenceOf(1, true, false)).toBeNull();
    expect(confidenceOf(0, false, false)).toBeNull();
  });

  it('15. only included triangles, the same answer twice, paced, and no manifold', async () => {
    // The connectors are the Slab's: with it left out there is only the cube.
    const { session, model } = await loaded(await withOldHooksTwoBodies());
    expect(said(await find(model))).toEqual(SURE_4);
    await session.setBodies({ included: [false, true] }, ctx);
    const boxOnly = session.current() as ModelData;
    expect(included(boxOnly)).toHaveLength(12);
    expect(await find(boxOnly)).toBeNull();

    const hooked = (await loaded(await withOldHooks())).model;
    const once = await find(hooked);
    expect(await find(hooked)).toEqual(once);

    // Each pass over the triangles paces at least once per PACE_EVERY of them: the normals, the binning and the
    // levelling, the walls' offsets, the standing pass.
    const large = (await loaded(await bigWithPegs(20_000))).model;
    let paces = 0;
    expect(said(await detectMounts(large.mesh, included(large), LATTICE, async () => void paces++))).toEqual(SURE_4);
    expect(paces).toBeGreaterThanOrEqual(5 * Math.ceil(20_000 / PACE_EVERY));

    // And each pass by itself, the per-wall work too: between two paces the scan visits at most PACE_EVERY of the
    // included triangles and reads at most six corners of each of PACE_EVERY triangles. Counted on a part whose wall
    // has 17 392 standing triangles [shells]: 1 000 pegs, and a cube of 9 408 triangles that is one piece of 7 392,
    // so the vertex numbering, the joining, the volumes and one piece's section each run past PACE_EVERY.
    const field = (await loaded(join(pegField(1000), translated(gridCube(28, 8), [10, -13.4, 10])))).model;
    const reads = { tris: 0, corners: 0 };
    const most = { tris: 0, corners: 0 };
    const total = { tris: 0, corners: 0 };
    const stretch = async (): Promise<void> => {
      for (const key of ['tris', 'corners'] as const) {
        most[key] = Math.max(most[key], reads[key]);
        total[key] += reads[key];
        reads[key] = 0;
      }
    };
    const mesh = { positions: field.mesh.positions, indices: counted(field.mesh.indices, () => void reads.corners++) };
    const scan = await scanWalls(mesh, counted(included(field), () => void reads.tris++), stretch);
    await stretch();
    const back = scan.find(({ wall }) => angle(wall.n, BACK) < 0.1 && Math.abs(wall.d - 10) < 0.05);
    expect(back?.pieces).toHaveLength(1001);
    expect(back?.pieces.map((piece) => piece.tris.length).sort((a, b) => b - a).slice(0, 2)).toEqual([7392, 10]);
    expect(back?.pieces.reduce((sum, piece) => sum + piece.tris.length, 0)).toBe(17_392);
    expect(most.tris).toBeLessThanOrEqual(PACE_EVERY);
    expect(most.corners).toBeLessThanOrEqual(6 * PACE_EVERY);
    // Not for want of reading: three passes over all 21 420 included triangles and one over the walls' own, and the
    // corners of the mesh's triangles many times over.
    expect(included(field)).toHaveLength(21_420);
    expect(total.tris).toBeGreaterThan(3 * 21_420 + PACE_EVERY);
    expect(total.corners).toBeGreaterThan(40 * PACE_EVERY);

    // The lattice fit paces once per PACE_EVERY pairs of seats: 200 seats in a row, 40 000 pairs.
    const row = Array.from({ length: 200 }, (_, k): Seat => ({ axis: [1, 0], at: [40 * k, 0], lip: false }));
    let pairs = 0;
    expect((await latticeFit(row, LATTICE, async () => void pairs++))?.members).toHaveLength(200);
    expect(pairs).toBe(Math.ceil((200 * 200) / PACE_EVERY));

    // A pace that throws ends the call, wherever it falls: in the passes, among a wall's pieces, in the lattice fit
    // and in the fit of the wall found.
    for (const part of [hooked, (await loaded(await withSkadisHooks())).model]) {
      let count = 0;
      await detectMounts(part.mesh, included(part), LATTICE, async () => void count++);
      expect(count).toBeGreaterThan(30);
      for (let k = 1; k <= count; k++) {
        let calls = 0;
        const pace = async (): Promise<void> => {
          if (++calls === k) throw new Error('cancelled');
        };
        await expect(detectMounts(part.mesh, included(part), LATTICE, pace), `pace ${k}`).rejects.toThrow('cancelled');
      }
    }

    // It can run unasked only because it holds no manifold call (§4.4): nothing of manifold-3d or src/build is imported,
    // and src/systems gives it types only.
    const source = readFileSync(new URL('../../src/analysis/detectMount.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gm)].map((m) => ({ type: m[1] !== undefined, from: m[2] ?? '' }));
    expect(imports.map((i) => i.from)).toEqual(['../geom/pace', '../geom/tolerances', '../geom/triData', '../geom/types', '../rpc/protocol', '../systems/lattice', './surface']);
    expect(imports.filter((i) => /manifold|\/build\//.test(i.from))).toEqual([]);
    expect(imports.filter((i) => i.from.includes('/systems/') || i.from.includes('/rpc/')).every((i) => i.type)).toBe(true);
    expect(source).not.toMatch(/\bimport\(/);
  });

  it('a wall flat only to tolerance is found; of a rougher one neither the wall nor a facet of it [by hand]', async () => {
    // ± 0.04 mm: within what analyze.surfaceAt takes for one flat wall (WALL_DIST about its mean plane, §8.3).
    const fine = (await loaded(withOldHooksRough(0.04))).model;
    const answer = await find(fine);
    expect(said(answer)).toEqual(SURE_4);
    expect(answer?.surface.plane.n).toEqual(BACK);
    expect(answer?.surface.plane.d).toBeCloseTo(10.04, 4);

    // ± 0.06: the scan sees the four on the wall's level, but a click there marks no surface, so the answer is null.
    // No other wall is tried.
    const coarse = (await loaded(withOldHooksRough(0.06))).model;
    const level = await wallAt(coarse, BACK, 10.06);
    expect(level.pieces.filter(slotLike)).toHaveLength(4);
    expect(await surfaceAt(coarse.mesh, included(coarse), level.wall.tri, NO_PACE)).toBeNull();
    expect(await find(coarse)).toBeNull();

    // ± 0.25 and ± 0.4: the wall's facets are levels of their own, 2° to 6° off −Y, and a click on one marks a
    // surface. Two pegs stand on such a facet, and so does the rest of the wall, which leaves the facet's plane at a
    // shallow angle: the scan drops every one of them (DETECT_SHALLOW_DEG), and answers nothing.
    for (const rough of [0.25, 0.4]) {
      const { model } = await loaded(withOldHooksRough(rough));
      const { levels } = await wallLevels(model.mesh, included(model), await triData(model.mesh, NO_PACE), NO_PACE);
      const facets = levels.filter((facet) => facet.area >= MIN_WALL_AREA && angle(unit(facet.normal), BACK) > 2 && angle(unit(facet.normal), BACK) < DETECT_SHALLOW_DEG);
      expect(facets.length, `± ${rough}`).toBeGreaterThanOrEqual(8);
      const marked = await Promise.all(facets.map((facet) => surfaceAt(model.mesh, included(model), facet.tri, NO_PACE)));
      expect(marked.filter((surface) => surface !== null).length, `± ${rough}`).toBeGreaterThanOrEqual(4);
      const scan = await scanWalls(model.mesh, included(model), NO_PACE);
      expect(scan.filter(({ wall }) => angle(wall.n, BACK) < 45), `± ${rough}`).toEqual([]);
      expect(await find(model), `± ${rough}`).toBeNull();
    }
  });

  it('a section through the part is no wall: too many triangles on it, too much of the area, too small a level', async () => {
    // DETECT_MAX_TRIS [shells]: ten triangles of each peg stand on the wall. 2 000 pegs are exactly the cap, and found.
    const most = DETECT_MAX_TRIS / 10;
    const full = (await loaded(pegField(most))).model;
    expect((await standingOn(full, BACK, 10)).tris).toHaveLength(DETECT_MAX_TRIS);
    expect((await wallAt(full, BACK, 10)).pieces).toHaveLength(most);
    expect(said(await find(full))).toEqual({ tier: 'sure', confidence: 0.9, matched: most, others: 0 });
    // One peg more, and the wall is dropped.
    const over = (await loaded(pegField(most + 1))).model;
    expect((await standingOn(over, BACK, 10)).tris).toHaveLength(DETECT_MAX_TRIS + 10);
    expect((await scanWalls(over.mesh, included(over), NO_PACE)).filter(({ wall }) => angle(wall.n, BACK) < 0.1)).toEqual([]);
    expect(await find(over)).toBeNull();

    // MAX_BEYOND: topHeavy's plate has a face of 5 000 mm² (n = +Y, d = 5) that its block stands on, and the block is
    // more than half of the part's area. The face is a candidate level; the wall is dropped.
    const FRONT: Vec3 = [0, 1, 0];
    const heavy = (await loaded(await topHeavy())).model;
    const candidates = await wallLevels(heavy.mesh, included(heavy), await triData(heavy.mesh, NO_PACE), NO_PACE);
    expect(candidates.levels.filter((face) => angle(unit(face.normal), FRONT) < 0.1).map((face) => face.area)).toEqual([6000, 5000]);
    const block = await standingOn(heavy, FRONT, 5);
    expect(block.tris.length).toBeGreaterThan(0);
    expect(block.tris.length).toBeLessThan(DETECT_MAX_TRIS);
    expect(block.share).toBeGreaterThan(MAX_BEYOND);
    const walls = await scanWalls(heavy.mesh, included(heavy), NO_PACE);
    expect(walls.filter(({ wall }) => angle(wall.n, FRONT) < 0.1)).toEqual([]);
    // The block's own face (n = −Y, d = −4) has the plate standing on it, under half of the area: kept.
    const plate = await standingOn(heavy, BACK, -4);
    expect(plate.share).toBeGreaterThan(0.2);
    expect(plate.share).toBeLessThan(MAX_BEYOND);
    expect(walls.filter(({ wall }) => angle(wall.n, BACK) < 0.1 && Math.abs(wall.d + 4) < 0.05)).toHaveLength(1);

    // MIN_WALL_AREA [shells]: a stud 2.5 × 2.5 reaching 1.9, and on its tip a stud 1.5 × 1.5 reaching 1.2 further.
    // The first stud's tip (6.25 mm², d = 11.9) is the −Y direction's second level and the second stud stands on it,
    // but it is too small to be a wall.
    const studs = (await loaded(shells([SLAB, pegBox(0, 0, { w: 2.5, h: 2.5, reach: 1.9 }), pegBox(0, 0, { w: 1.5, h: 1.5, reach: 3.1 })]))).model;
    const tips = await wallLevels(studs.mesh, included(studs), await triData(studs.mesh, NO_PACE), NO_PACE);
    const backs = tips.levels.filter((face) => angle(unit(face.normal), BACK) < 0.1).map((face) => face.area);
    expect(backs).toEqual([6000, expect.closeTo(6.25, 4)]);
    expect(backs[1]).toBeLessThan(MIN_WALL_AREA);
    expect((await standingOn(studs, BACK, 11.9)).tris).toHaveLength(10);
    const kept = await scanWalls(studs.mesh, included(studs), NO_PACE);
    expect(kept.map(({ wall }) => [wall.n, wall.d, wall.area])).toEqual([[BACK, 10, 6000]]);
  });

  it('which set and which wall are answered: the better evidence, then the more matched, then the larger wall', async () => {
    // Between two walls (step 8).
    const ranked = (confidence: number, matched: number, area: number, tri: number): Ranked => ({ confidence, matched, wall: { area, tri } });
    const steps: [name: string, first: Ranked, second: Ranked][] = [
      ['the higher confidence, whatever else', ranked(0.75, 2, 10, 9), ranked(0.6, 5, 9000, 0)],
      ['then the more matched', ranked(0.6, 3, 10, 9), ranked(0.6, 2, 9000, 0)],
      ['then the larger wall', ranked(0.6, 2, 1200, 9), ranked(0.6, 2, 1000, 0)],
      ['then the lower triangle', ranked(0.6, 2, 1000, 3), ranked(0.6, 2, 1000, 7)],
    ];
    for (const [name, first, second] of steps) {
      expect(ahead(first, second), name).toBe(true);
      expect(ahead(second, first), name).toBe(false);
      expect(ahead(first, first), name).toBe(false);
    }

    // Between two sets on one wall (step 6): a pair with a lip (0.75) before a plain row of three (0.60), though the
    // row is the larger set.
    const seat = (x: number, y: number, lip: boolean): Seat => ({ axis: [1, 0], at: [x, y], lip });
    const seats = [seat(0, 0, false), seat(40, 0, false), seat(80, 0, false), seat(10, 7, true), seat(50, 7, true)];
    expect((await latticeFit(seats.slice(0, 3), LATTICE, NO_PACE))?.members).toEqual([0, 1, 2]);
    expect(await latticeFit(seats, LATTICE, NO_PACE)).toEqual({ members: [3, 4], lip: true, spread: false });
    // And of two sets rated alike, the larger: a row of three before a pair.
    expect((await latticeFit([seat(10, 7, false), seat(50, 7, false), ...seats.slice(0, 3)], LATTICE, NO_PACE))?.members).toEqual([2, 3, 4]);

    // In a part [shells]: `slab` with a foot 50 × 20 under it. Two pegs stand on the foot's bottom (n = −Z, d = 45, a
    // level of 1 000 mm²) and two on the slab's +X face (d = 50, 1 200 mm²): a plain pair each. The foot's bottom is
    // scanned first, its direction being the heavier, and the larger wall is answered.
    const twoWalls = shells([SLAB, [[-50, -10, -45], [0, 10, -29.4]], [[-47.3, -6, -55], [-42.7, 6, -44.4]], [[-7.3, -6, -55], [-2.7, 6, -44.4]], [[49.4, -2.3, 14], [60, 2.3, 26]], [[49.4, -2.3, -26], [60, 2.3, -14]]]);
    const { model } = await loaded(twoWalls);
    const pairs: [n: Vec3, d: number, area: number, matched: number | undefined][] = [];
    for (const { wall, pieces } of await scanWalls(model.mesh, included(model), NO_PACE)) {
      const fit = await latticeFit(seatsOf(pieces), LATTICE, NO_PACE);
      if (fit) pairs.push([wall.n, wall.d, wall.area, fit.members.length]);
    }
    expect(pairs).toEqual([[[0, 0, -1], 45, 1000, 2], [[1, 0, 0], 50, 1200, 2]]);
    const answer = await find(model);
    expect(said(answer)).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    expect(answer?.surface.plane).toEqual({ n: [1, 0, 0], d: 50 });
  });
});
