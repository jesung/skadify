// Finding the connectors a part already has (DESIGN §8.1, §11.2): the wall a part's own Skadis-style connectors stand
// on, in any pose; other designs' connectors; what is only a maybe; the cut that agrees with the count; and, above all,
// nothing on a part that has no connectors. The numbers in the names are the R1b1 plan's acceptance items, and from 16
// on R1b3's (the scan after its first test on parts published by others: a slack on the bands, the lip as a longer
// section higher up, the lip band, the caps, a site counted once), 26 R1c2a's (the basis given), 31 to 41 R1f1's (hooks by
// themselves, §8.1 step 7b) and 42 to 47 R1f3a's (skadify's own tab as its own hook's mate, step 5b); the tests without
// a number pin the rules and limits found while building them. [by hand] are closed shells written out vertex by vertex. Fixtures marked [own] are built by skadis.ts,
// [boxes] are plain boxes of gen.ts, [third-party] are gen.ts's reading of another design's numbers, [shells] are
// closed boxes put together by hand. Every part is loaded through a session, so the mesh is the welded one the worker
// holds.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitSteps } from '../../src/app/fitValue';
import { sampleMesh } from '../../src/app/sampleShapes';
import { ahead, ALONE, confidenceOf, detectMounts, hasLip, hooksAlone, latticeFit, lipsDown, mateLike, ownHook, planeAxes, SCAN_SHARE, scanWalls, slotLike, type Measures, type Piece, type Ranked, type Seat, type Wall } from '../../src/analysis/detectMount';
import { MAX_BEYOND, surfaceAt, wallLevels } from '../../src/analysis/surface';
import { cutAt } from '../../src/build/removeMount';
import { triNormal } from '../../src/geom/contact';
import { manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE, PACE_EVERY } from '../../src/geom/pace';
import {
  BEHIND_DIST,
  DETECT_DEPTH,
  DETECT_LIP_NECK,
  DETECT_LIP_STRONG,
  DETECT_LIP_WIDTH,
  DETECT_MATE_WIDTH,
  DETECT_MAX_PIECES,
  DETECT_MAX_TRIS,
  DETECT_MAX_WORK,
  DETECT_OWN_HOOK,
  DETECT_OWN_TAB,
  DETECT_OWN_TOL,
  DETECT_PARALLEL_DEG,
  DETECT_PITCH_TOL,
  DETECT_SHALLOW_DEG,
  DETECT_SLACK,
  DETECT_WIDTH,
  MIN_WALL_AREA,
  SUPPORT_MARGIN,
} from '../../src/geom/tolerances';
import { triData } from '../../src/geom/triData';
import type { Body, ModelData, TriMesh, Vec2, Vec3 } from '../../src/geom/types';
import type { FoundMount } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { connectorOf, effectiveParams, GLOBAL_PARAMS } from '../../src/systems/registry';
import { HOOK_PARAMS, hookProfile, seat, SKADIS, SKADIS_PARAMS, tabProfile } from '../../src/systems/skadis';
import type { ConnectorDef } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import {
  big,
  bigWithPegs,
  binaryStl,
  binOnPlate,
  box,
  facetedWithBall,
  gridCube,
  hookAlone,
  hookAndRib,
  hookOnRoughWall,
  hooksApart,
  hooksDoubled,
  hooksFine,
  hooksMeasuredWidths,
  hooksOnSmallSide,
  hooksOnTheBound,
  hooksOnTwoFeet,
  hooksOpposed,
  hooksRisen,
  hooksShortStem,
  hooksSlotWide,
  hooksTurned,
  inches,
  join,
  lippedHook,
  meshOf,
  mulberry32,
  objFile,
  open,
  oldHooksBridging,
  oldHooksBridgingLoose,
  pegBox,
  pegField,
  prongRow,
  quartered,
  refanned,
  reversed,
  ribsAt,
  scaled,
  shells,
  slab,
  soup,
  topHeavy,
  type HookShape,
  translated,
  tray,
  TWO_BODIES,
  twoBodies,
  withCornerPegs,
  withEndPegs,
  withFannedHook,
  withFannedPegs,
  withFlaredPegs,
  withHeadedTabs,
  withLeaningBars,
  withLeaningPins,
  withLippedHooks,
  withOldHooks,
  withOldHooksAndOpen,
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
import { sampleBinMesh } from '../fixtures/sampleBin';
import { natural, posed, POSES } from '../fixtures/zoo';
import { withSkadisHook, withSkadisHookAndTab, withSkadisHooks, withSkadisSpread } from './mountFixtures';
import { plainParts } from './plainParts';
import { rigid, rot, type M3 } from './rigid';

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
const said = (f: FoundMount | null): Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'> | null => f && { tier: f.tier, confidence: f.confidence, matched: f.matched, others: f.others };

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
/** A plate 160 × 20 × 80 for `withLippedHooks`: the one `withLeaningPins` stands its pins on. */
const WIDE_PLATE: [Vec3, Vec3] = [[-80, -10, -40], [80, 10, 40]];
/** Sites on `slab`'s −Y face: a pair 40 apart; four on 80 × 40; four on 40 × 40. */
const PAIR: [number, number][] = [[-20, 0], [20, 0]];
const FOUR_WIDE: [number, number][] = [[-40, -20], [40, -20], [-40, 20], [40, 20]];
const FOUR_SQUARE: [number, number][] = [[-20, -20], [20, -20], [-20, 20], [20, 20]];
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
const SURE_4: Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'> = { tier: 'sure', confidence: 0.9, matched: 4, others: 0 };
/** What hooks by themselves say (§8.1 step 7b): `matched` of them, and the wall's `others`. */
const HOOK = (matched: number, others = 0): Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'> => ({ tier: 'maybe', confidence: 0.7, matched, others });
/** What a lipped pair on the lattice says. */
const SURE_PAIR: Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'> = { tier: 'sure', confidence: 0.75, matched: 2, others: 0 };
/** A vector to four places. */
const round4 = (v: readonly number[] | null | undefined): number[] => (v ?? [NaN]).map((x) => Math.round(x * 1e4) / 1e4 + 0);
/** Half a turn about Z. */
const HALF_Z: M3 = [[-1, 0, 0], [0, -1, 0], [0, 0, 1]];

// R1f3a: skadify's own hook and tab as drawn by hand (what `hookAndRib` draws by default), and two hooks `d` apart.
const OWN_HOOK = { reach: 9.8, lip: 4.5, hang: 5 };
const OWN_TAB = { h: 5.8, reach: 4.5 };
const own = (): Partial<HookShape> => OWN_HOOK;
const WIDE240: [Vec3, Vec3] = [[-120, -10, -30], [120, 10, 30]];
const WIDE260: [Vec3, Vec3] = [[-130, -10, -60], [130, 10, 60]];
/** An own hook drawn by hand about (x, z) of a plate 260 × 120 and an own tab 40 across from it, each as `shape` says. */
const ownAt = (x: number, z: number, hook: Partial<HookShape> = {}, rib: { w?: number; h?: number; reach?: number } = {}, w = 4.6): TriMesh => {
  const stem = hook.stem ?? 6.3;
  return join(withLippedHooks([{ x0: x - w / 2, x1: x + w / 2, z0: z - stem / 2, stem, ...OWN_HOOK, ...hook }], 0, WIDE260), shells([pegBox(x + 40, z, { w: 4.1, ...OWN_TAB, ...rib })]));
};
const apartBy = (d: number, plate: readonly [Vec3, Vec3] | undefined = undefined, shape: (k: number) => Partial<HookShape> = () => ({})): TriMesh =>
  withLippedHooks([-d / 2, d / 2].map((x, k) => ({ x0: x - 2.3, x1: x + 2.3, z0: 0, stem: 6.3, ...shape(k) })), 0, plate);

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
    const parts: [string, TriMesh, Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'>][] = [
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

  it('a flare that ends on the quarter [boxes]: under the section, wherever the part lies', async () => {
    // `withFlaredPegs` with the flare `flare` high under a peg reaching `reach`. A flare a quarter of the reach high
    // has its top on the height the piece is measured at, and float32 puts that top a few millionths to either side
    // of it by where the part lies in its file: only what is DETECT_SLACK or more above the height counts as above
    // it, so the top is under the section at every place and the stem is what is measured.
    const flared = (reach: number, flare: number): Promise<TriMesh> =>
      meshOf(({ Manifold }, keep) =>
        FOUR_WIDE.flatMap(([x, z]) => [
          keep(keep(Manifold.cube([4.6, reach + 0.6, 12])).translate([x - 2.3, -10 - reach, z - 6])),
          keep(keep(Manifold.cube([6.6, flare + 0.6, 14])).translate([x - 3.3, -10 - flare, z - 7])),
        ]).reduce((a, b) => keep(a.add(b)), keep(Manifold.cube([100, 20, 60], true))),
      );
    const places: Vec3[] = [[0, 0, 0], [0.1, 0.1, 0.1], [3.3, 7.7, 1.1], [100.3, -50.7, 20.9], [0, 33.3, 0], [0, 0.3, 0], [0, -0.7, 0]];
    const parts: [reach: number, flare: number, answer: typeof SURE_4 | null][] = [
      [10, 2.5, SURE_4],
      [8, 2, SURE_4],
      [12, 3, SURE_4],
      // Clear of the height by more than the slack, the answers are as they were: under it found, over it not.
      [10, 2.4, SURE_4],
      [10, 2.6, null],
    ];
    for (const [reach, flare, answer] of parts) {
      const mesh = await flared(reach, flare);
      for (const d of places) {
        const { model } = await loaded(translated(mesh, d));
        expect(said(await find(model)), `flare ${flare} on a reach of ${reach} at ${d}`).toEqual(answer);
        // The widths say which outline was measured: the stem's 4.6 or the flare's 6.6.
        const { pieces } = await wallAt(model, BACK, 10 - d[1]);
        expect(pieces.map((p) => Math.round(10 * (p.measures?.width ?? NaN)) / 10), `flare ${flare} on a reach of ${reach} at ${d}`).toEqual(Array(4).fill(answer ? 4.6 : 6.6));
      }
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
    const parts: [string, TriMesh, Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'>, number[]][] = [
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
    const PAIR: Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'> = { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 };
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
    const everywhere = async (name: string, mesh: TriMesh, answer: Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'>, sizes: [number, number, number][]): Promise<void> => {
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
    const THREE: Pick<FoundMount, 'tier' | 'confidence' | 'matched' | 'others'> = { tier: 'sure', confidence: 0.8, matched: 3, others: 0 };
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
    const parts = await plainParts();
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
      // R1b3: plain pieces at and under the lip band's low end and at the slot's own width. Without a lip of
      // DETECT_LIP_STRONG the plain band is all there is: 4.2 to 4.95.
      ['pegs 3.9 wide, 40 apart', await withPegsAt(PAIR, { w: 3.9 })],
      ['pegs 4.0 wide, 40 apart', await withPegsAt(PAIR, { w: 4 })],
      ['pegs 5.0 wide, 40 apart', await withPegsAt(PAIR, { w: 5 })],
      ['plain tabs 4.0 × 8 reaching 5, a pair', await withPegsAt(PAIR, { w: 4, h: 8, reach: 5 })],
      ['plain tabs 4.0 × 8 reaching 5, four on 80 × 40', await withPegsAt(FOUR_WIDE, { w: 4, h: 8, reach: 5 })],
      ['feet 4.0 × 6 reaching 3, four on 80 × 40', await withPegsAt(FOUR_WIDE, { w: 4, h: 6, reach: 3 })],
      ['fins 4.0 × 12 on a 3 × 3 grid at 20', await withPegsAt([-20, 0, 20].flatMap((x) => [-20, 0, 20].map((z): [number, number] => [x, z])), { w: 4, h: 12 })],
      ['fins 4.1 × 10 reaching 6, four on 40 × 40', await withPegsAt(FOUR_SQUARE, { w: 4.1, h: 10, reach: 6 })],
      // A tab with a small head: a stem 5.0 × 3.5 reaching 6 and a head 2 thick that is 2 longer (as an L here; a T
      // with 1 mm over each side measures the same lip). A lip of 2 is a lip, and does not open the lip band [by hand].
      ['tabs 5.0 wide, stem 3.5, a head 2 longer', withLippedHooks(PAIR.map(([x]) => ({ x0: x - 2.5, x1: x + 2.5, z0: 0, stem: 3.5, reach: 6, lip: 2, hang: 2 })), 0, WIDE_PLATE)],
      // A head that stands over both ends of its stem is 4 longer from 2 a side on, and is no hook: the lip that
      // opens the lip band is to one side (rows 23 to 29). T-tabs, buttons, bosses with a flange.
      ['T-tabs 5.0 wide, stem 6, a head 2 over each end', await withHeadedTabs(PAIR, { w: 5, over: 2 })],
      ['T-tabs 5.0 wide, stem 6, a head 3 over each end', await withHeadedTabs(PAIR, { w: 5, over: 3 })],
      ['T-tabs 5.05 wide, stem 3.5, a head 3.9 over each end', await withHeadedTabs(PAIR, { w: 5.05, stem: 3.5, over: 3.9 })],
      ['T-tabs 4.0 wide, stem 6, a head 2 over each end', await withHeadedTabs(PAIR, { w: 4, over: 2 })],
      ['T-tabs 4.6 wide, stem 3.5, a head 2 over each end', await withHeadedTabs(PAIR, { w: 4.6, stem: 3.5, over: 2 })],
      ['bosses 5.0 square with a flange 2 over two sides, four on 80 × 40', await withHeadedTabs(FOUR_WIDE, { w: 5, stem: 5, over: 2 })],
      ['tabs 5.0 wide, a head 3 over one end and 1 over the other', await withHeadedTabs(PAIR, { w: 5, over: 3, under: 1 })],
    ];
    for (const [name, mesh] of silent) expect(await found(mesh), name).toBeNull();
    // What is measured of the T-tab: a section higher up 4 longer than the stem's, a lip by DETECT_LIP, and 2 of it
    // to each side. The same head all to one side (an L) opens the band: that is a hook's shape (test 11).
    for (const p of (await wallAt((await loaded(silent[23]?.[1] as TriMesh)).model, BACK, 10)).pieces) {
      expect([p.measures?.width, p.measures?.neck, p.measures?.head, p.measures?.hang].map((x) => Math.round(1e4 * (x ?? NaN)) / 1e4)).toEqual([5, 6, 10, 2]);
      expect([slotLike(p), p.measures && hasLip(p.measures)]).toEqual([false, true]);
    }
    for (const p of (await wallAt((await loaded(silent[29]?.[1] as TriMesh)).model, BACK, 10)).pieces) expect([p.measures?.head, p.measures?.hang, slotLike(p)].map((x) => (typeof x === 'number' ? Math.round(1e4 * x) / 1e4 : x))).toEqual([10, 3, false]);
    expect(said(await found(await withHeadedTabs(PAIR, { w: 5, over: 4, under: 0 })))).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    expect(await found(await withHeadedTabs(PAIR, { w: 5, over: 3.9, under: 0 }))).toBeNull();
    // The tab's head is a lip, and the piece is still not slot-like.
    for (const p of (await wallAt((await loaded(silent[22]?.[1] as TriMesh)).model, BACK, 10)).pieces) expect([slotLike(p), p.measures && hasLip(p.measures), p.measures?.width, p.measures?.neck]).toEqual([false, true, 5, 3.5]);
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

    // R1b3. A size drawn on a bound of the plain band answers the same wherever on the part it is drawn (DETECT_SLACK):
    // 4.95 is stored as 4.9500008 at x = ±20 and as 4.9499969 at x = ±40, 4.2 as 4.2000008 and 4.1999969. Until the
    // slack the first was a maybe at ±40 only and the second at ±20 only.
    const MAYBE_2 = { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 };
    for (const w of [4.95, 4.2]) for (const x of [20, 40]) expect(said(await found(await withPegsAt([[-x, 0], [x, 0]], { w }))), `plain pegs ${w} wide at ±${x}`).toEqual(MAYBE_2);
    // The cost, on record: four plain fins drawn at exactly 4.95 on two lattice directions are sure wherever they
    // stand (they were at ±40 only).
    expect(said(await found(await withPegsAt(FOUR_SQUARE, { w: 4.95, reach: 6 })))).toEqual(SURE_4);
    expect(said(await found(await withPegsAt(FOUR_WIDE, { w: 4.95 })))).toEqual(SURE_4);
    // Hooks of another rack drawn at Skadis sizes [by hand]: J-hooks with a lip of DETECT_LIP_STRONG or more on the
    // lattice are sure. No measure tells them from Skadis hooks, and keeping them out would lose real hooks drawn 4.99
    // wide (test 19).
    const jHooks = (xs: readonly number[], w: number, shape: { stem: number; reach: number; lip: number; hang: number }): TriMesh => withLippedHooks(xs.map((x) => ({ x0: x - w / 2, x1: x + w / 2, z0: 0, ...shape })), 0, WIDE_PLATE);
    expect(said(await found(jHooks([-40, 0, 40], 5, { stem: 5, reach: 15, lip: 4, hang: 6 })))).toEqual({ tier: 'sure', confidence: 0.8, matched: 3, others: 0 });
    expect(said(await found(jHooks([-20, 20], 4.6, { stem: 4, reach: 12, lip: 3, hang: 5 })))).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    // A head that stands 4 or more over one end of its stem is a hook by every measure, whatever stands over the
    // other end: T-tabs with 4 over each end, and a head 6 over one end and 1 over the other. With less than 4 over
    // either end they are silent (test 10).
    const SURE_2 = { tier: 'sure', confidence: 0.75, matched: 2, others: 0 };
    expect(said(await found(await withHeadedTabs(PAIR, { w: 5, over: 4 })))).toEqual(SURE_2);
    expect(said(await found(await withHeadedTabs(PAIR, { w: 5.05, stem: 3.5, over: 4.5 })))).toEqual(SURE_2);
    expect(said(await found(await withHeadedTabs(PAIR, { w: 5, over: 6, under: 1 })))).toEqual(SURE_2);
    // Inside the plain band a head changes only the tier, as it did before R1b3: T-tabs 4.6 wide with a stem of 6 and
    // a head 1 over each end are a pair with a lip (DETECT_LIP is the whole of it, 2), sure.
    expect(said(await found(await withHeadedTabs(PAIR, { w: 4.6, over: 1 })))).toEqual(SURE_2);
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

  it('16. a hook on the band’s lower bound: 4.2 as drawn, 4.1999969 as stored', async () => {
    const { model } = await loaded(hooksOnTheBound());
    const { pieces } = await wallAt(model, BACK, 10);
    expect(pieces).toHaveLength(2);
    for (const p of pieces) {
      // The X faces are at ±37.9 and ±42.1: the difference of the two float32 coordinates is under 4.2.
      expect(p.measures?.width).toBeLessThan(4.2);
      expect(4.2 - (p.measures?.width ?? NaN)).toBeLessThan(1e-5);
      expect([slotLike(p), p.measures && hasLip(p.measures)]).toEqual([true, true]);
      expect(p.measures?.neck).toBeCloseTo(6.3, 4);
      expect(p.measures?.length).toBeCloseTo(14.3, 4);
    }
    const answer = await find(model);
    expect(said(answer)).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    expect(answer?.surface.plane).toEqual({ n: [0, -1, 0], d: 10 });
  });

  it('17. skadify’s own hooks are found however they were built [own]', async () => {
    // Adjust's value (0, the loosest 0.1, the tightest −0.15), flat and on supports (SUPPORT_MARGIN 0.4 off the width).
    const built: [fitXy: number, margin: number, width: number][] = [[0, 0, 4.6], [0, 0.4, 4.2], [0.1, 0, 4.4], [0.1, 0.4, 4.0], [-0.15, 0, 4.9], [-0.15, 0.4, 4.5]];
    for (const [fitXy, margin, width] of built) {
      const name = `fitXy ${fitXy}, margin ${margin}`;
      const { model } = await loaded(await withSkadisHooks(fitXy, margin));
      const { pieces } = await wallAt(model, BACK, 10);
      expect(pieces, name).toHaveLength(4);
      for (const p of pieces) expect(p.measures?.width, name).toBeCloseTo(width, 4);
      const lipped = pieces.filter((p) => p.measures && hasLip(p.measures));
      expect(lipped, name).toHaveLength(2);
      if (width !== 4.0) {
        expect(said(await find(model)), name).toEqual(SURE_4);
        continue;
      }
      // At 4.0 the two hooks are in the lip band (lip 5.0) and the two plain tabs are their mates (step 5b): all four.
      const tabs = pieces.filter((p) => !lipped.includes(p));
      expect(lipped.map(slotLike), name).toEqual([true, true]);
      expect(lipped.map(mateLike), name).toEqual([false, false]);
      expect(tabs.map(slotLike), name).toEqual([false, false]);
      expect(tabs.map(mateLike), name).toEqual([true, true]);
      expect(said(await find(model)), name).toEqual(SURE_4);
    }
  });

  it('18. under a strong lip the stem may be short: 4.0 and 3.5 are found, 3.4 is not; a lip under 4 does not open the band', async () => {
    const SURE_2 = { tier: 'sure', confidence: 0.75, matched: 2, others: 0 };
    expect([DETECT_LIP_NECK, DETECT_LIP_STRONG]).toEqual([3.5, 4]);
    expect(said(await found(hooksShortStem(4)))).toEqual(SURE_2);
    expect(said(await found(hooksShortStem(3.5)))).toEqual(SURE_2);
    expect(await found(hooksShortStem(3.4))).toBeNull();
    // What is measured: 4.5 wide, the stem's section 4 long, 12 long with the lip.
    for (const p of (await wallAt((await loaded(hooksShortStem(4))).model, BACK, 10)).pieces) {
      expect([p.measures?.width, p.measures?.neck, p.measures?.length, p.measures?.head]).toEqual([4.5, 4, 12, 12]);
    }
    // A lip of 3.9 or of 2 is a lip (DETECT_LIP), and the short stem keeps the piece out all the same.
    for (const hang of [3.9, 2]) {
      const short = (await loaded(hooksShortStem(4, hang))).model;
      expect(await find(short), `hang ${hang}`).toBeNull();
      expect((await wallAt(short, BACK, 10)).pieces.map((p) => [slotLike(p), p.measures && hasLip(p.measures)]), `hang ${hang}`).toEqual([[false, true], [false, true]]);
    }
    expect(said(await found(hooksShortStem(4, 4)))).toEqual(SURE_2);
    // Without a lip a section of 4 is a round pin's: plain pegs 4.6 × 4.0 stay silent.
    expect(await found(await withPegsAt(PAIR, { w: 4.6, h: 4 }))).toBeNull();
  });

  it('19. under a strong lip the hook may be as wide as the slot and as narrow as 4.0; a plain piece keeps 4.2 to 4.95', async () => {
    const SURE_2 = { tier: 'sure', confidence: 0.75, matched: 2, others: 0 };
    for (const w of [4.99, 5, 5.05, 4.0]) expect(said(await found(hooksSlotWide(w))), `${w} wide`).toEqual(SURE_2);
    for (const w of [5.1, 3.9]) expect(await found(hooksSlotWide(w)), `${w} wide`).toBeNull();
    // The lip that opens the band is DETECT_LIP_STRONG, to the tenth.
    expect(await found(hooksSlotWide(4.99, 3.9))).toBeNull();
    expect(said(await found(hooksSlotWide(4.99, 4)))).toEqual(SURE_2);
    // The same pieces without a lip are plain pegs outside the plain band.
    expect(await found(hooksSlotWide(4.99, 0))).toBeNull();
    expect(await found(hooksSlotWide(5, 0))).toBeNull();
    // Three hooks at widths measured on a part published by another: two of them outside the plain band.
    const measured = (await loaded(hooksMeasuredWidths())).model;
    expect((await wallAt(measured, BACK, 10)).pieces.map((p) => Math.round(1e4 * (p.measures?.width ?? NaN)) / 1e4)).toEqual([4.9927, 4.9927, 4.8911]);
    expect(said(await find(measured))).toEqual({ tier: 'sure', confidence: 0.8, matched: 3, others: 0 });
    // Plain pieces at the slot's own width and at the lip band's low end stay silent.
    expect(await found(await withPegsAt(PAIR, { w: 5 }))).toBeNull();
    expect(await found(await withPegsAt(PAIR, { w: 5, h: 5 }))).toBeNull();
    expect(await found(await withPegsAt(PAIR, { w: 4 }))).toBeNull();
    // A round pin Ø 5.0 is as long as it is wide, however many sides it has: not slot-like.
    for (const sides of [96, 360]) {
      const pins = (await loaded(await withRoundPins(5, 40, 10, sides))).model;
      expect((await wallAt(pins, BACK, 10)).pieces.map(slotLike), `${sides} sides`).toEqual([false, false]);
      expect(await find(pins), `${sides} sides`).toBeNull();
    }
  });

  it('20. a lip is a longer section higher up: a lean is none', async () => {
    const MAYBE_2 = { tier: 'maybe', confidence: 0.6, matched: 2, others: 0 };
    const leaning: [name: string, mesh: TriMesh, maybe: boolean][] = [];
    for (const dia of [4, 4.6, 5]) for (const lean of [15, 20, 30, 45]) leaning.push([`pins Ø ${dia} leaning ${lean}°`, await withLeaningPins(PAIR, dia, lean), dia === 4.6 && lean >= 30]);
    for (const w of [4, 5]) leaning.push([`bars ${w} × ${w} leaning 30°`, await withLeaningBars(PAIR, w, w, 30), false]);
    for (const [name, mesh, maybe] of leaning) {
      const { model } = await loaded(mesh);
      const { pieces } = await wallAt(model, BACK, 10);
      expect(pieces, name).toHaveLength(2);
      for (const p of pieces) {
        const m = p.measures as Measures;
        // The silhouette is 2 mm or more longer than the section, which the scan once read as a lip; every section
        // of a leaning pin is one length.
        expect(m.length - m.neck, name).toBeGreaterThanOrEqual(2);
        expect(Math.abs(m.head - m.neck), name).toBeLessThan(0.01);
        expect(hasLip(m), name).toBe(false);
      }
      // Ø 4.6 leaning 30° or more has a section over 5 long: plain pieces of slot width, a maybe (they were sure).
      expect(said(await find(model)), name).toEqual(maybe ? MAYBE_2 : null);
    }

    // A hook's lip, measured: the longer section less the stem's is what the lip hangs, and all of it is past one
    // end of the stem's section [by hand].
    for (const hang of [2, 4, 6, 8]) {
      const { pieces } = await wallAt((await loaded(withLippedHooks([{ x0: -2.3, x1: 2.3, z0: 10, stem: 6, hang }]))).model, BACK, 10);
      expect(pieces.map((p) => [(p.measures?.head ?? NaN) - (p.measures?.neck ?? NaN), p.measures?.hang])).toEqual([[expect.closeTo(hang, 5), expect.closeTo(hang, 5)]]);
    }
    // A lean reaches past one end of its section and is no longer: the first alone is no lip either.
    for (const p of (await wallAt((await loaded(await withLeaningPins(PAIR, 5, 45))).model, BACK, 10)).pieces) {
      expect(p.measures?.hang).toBeGreaterThan(4);
      expect([slotLike(p), hasLip(p.measures as Measures)]).toEqual([false, false]);
    }
    expect(lippedHook({ x0: 0, x1: 1, z0: 0, stem: 1 }).indices).toHaveLength(60);
    // The three heights (0.6, 0.75 and 0.9 of the depth) see a lip 2 thick on a reach of 12: it begins at 0.83.
    const SURE_2 = { tier: 'sure', confidence: 0.75, matched: 2, others: 0 };
    const thin = (lip: number, reach = 12, w = 4.6): TriMesh => withLippedHooks([-40, 40].map((x) => ({ x0: x - w / 2, x1: x + w / 2, z0: 14, stem: 6, reach, lip, hang: 6 })));
    expect(said(await found(thin(2)))).toEqual(SURE_2);
    // A lip a tenth of the depth thick has its underside on the top height. Each height is cut DETECT_SLACK above
    // itself, so such a lip is cut through whatever float32 made of the two numbers: seen at every reach. (Cut on the
    // height itself, 12 / 1.2 and 6 / 0.6 were seen and 10 / 1, 7.5 / 0.75, 8 / 0.8, 15 / 1.5 and 20 / 2 were not.)
    for (const [reach, lip] of [[10, 1], [12, 1.2], [6, 0.6], [7.5, 0.75], [8, 0.8], [15, 1.5], [20, 2]] as const) {
      const tenth = (await loaded(thin(lip, reach))).model;
      for (const p of (await wallAt(tenth, BACK, 10)).pieces) expect([p.measures?.neck, p.measures?.head, p.measures?.hang, hasLip(p.measures as Measures)], `reach ${reach}, lip ${lip}`).toEqual([6, 12, 6, true]);
      expect(said(await find(tenth)), `reach ${reach}, lip ${lip}`).toEqual(SURE_2);
      // As wide as the slot it is found by that lip alone.
      expect(said(await found(thin(lip, reach, 4.99))), `4.99 wide, reach ${reach}, lip ${lip}`).toEqual(SURE_2);
    }
    // The known limit, pinned: a lip thinner than that (1 on a reach of 12, from 0.917 of the depth; 0.99 on 10;
    // 1.99 on 20) lies above every height and is not seen. The pieces count as plain: a pair of them is a maybe
    // inside the plain band, and silent outside it.
    for (const [reach, lip] of [[12, 1], [10, 0.99], [20, 1.99]] as const) {
      const unseen = (await loaded(thin(lip, reach))).model;
      for (const p of (await wallAt(unseen, BACK, 10)).pieces) expect([p.measures?.length, p.measures?.neck, p.measures?.head, p.measures?.hang, p.measures && hasLip(p.measures)], `reach ${reach}, lip ${lip}`).toEqual([12, 6, 6, 0, false]);
      expect(said(await find(unseen)), `reach ${reach}, lip ${lip}`).toEqual(MAYBE_2);
      expect(await found(thin(lip, reach, 4.99)), `4.99 wide, reach ${reach}, lip ${lip}`).toBeNull();
    }
  });

  it('21. hooks with fine fillets: the wall is a back, not a section', async () => {
    // Hooks of 5 120 triangles each [by hand]: 23 040 stand on the wall, over the cap this rule had (20 000), and
    // they are a small share of the part's area, as on the part this was met on (0.094 there).
    const fine = (await loaded(hooksFine(5, 4))).model;
    const standing = await standingOn(fine, BACK, 10);
    expect(standing.tris).toHaveLength(23_040);
    expect(standing.tris.length).toBeGreaterThan(20_000);
    expect(standing.share).toBeLessThan(0.1);
    expect(said(await find(fine))).toEqual({ tier: 'sure', confidence: 0.9, matched: 5, others: 0 });
    // 20 480 triangles a hook: two of them, then five, just under DETECT_MAX_TRIS.
    const two = (await loaded(hooksFine(2))).model;
    expect((await standingOn(two, BACK, 10)).tris).toHaveLength(36_484);
    expect(said(await find(two))).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    const five = (await loaded(hooksFine(5))).model;
    expect((await standingOn(five, BACK, 10)).tris).toHaveLength(91_210);
    expect(91_210).toBeLessThan(DETECT_MAX_TRIS);
    expect(said(await find(five))).toEqual({ tier: 'sure', confidence: 0.9, matched: 5, others: 0 });
    // Six are over it: the wall is a section, and nothing is found.
    const six = (await loaded(hooksFine(6))).model;
    expect((await standingOn(six, BACK, 10)).tris.length).toBeGreaterThan(DETECT_MAX_TRIS);
    expect((await scanWalls(six.mesh, included(six), NO_PACE)).filter(({ wall }) => angle(wall.n, BACK) < 0.1 && Math.abs(wall.d - 10) < 0.05)).toEqual([]);
    expect(await find(six)).toBeNull();
  });

  it('22. two pieces on one lattice site count once', async () => {
    // Two lipped hooks 80 apart and a plain peg on each one's site [by hand]: four slot-like pieces, two sites.
    const { model } = await loaded(hooksDoubled());
    const { pieces } = await wallAt(model, BACK, 10);
    expect(pieces.map(slotLike)).toEqual([true, true, true, true]);
    expect(said(await find(model))).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 2 });
    // In the fit: the second seat on a site is no member, whichever seat is the anchor.
    const seat = (x: number, y: number, lip: boolean): Seat => ({ axis: [1, 0], at: [x, y], lip });
    const doubled = [seat(0, 0, true), seat(80, 0, true), seat(0, 0.4, false), seat(80, 0.4, false)];
    expect(await latticeFit(doubled, LATTICE, NO_PACE)).toEqual({ members: [0, 1], lip: true, spread: false });
    // The seat left out gives no evidence either: the plain pair's own set has no lip, and a third seat on a taken
    // site does not make a row of three.
    expect(await latticeFit(doubled.slice(2), LATTICE, NO_PACE)).toEqual({ members: [0, 1], lip: false, spread: false });
    expect((await latticeFit([seat(0, 0, false), seat(40, 0, false), seat(40, 0.5, false)], LATTICE, NO_PACE))?.members).toEqual([0, 1]);
    // A site off the anchor's row counts once too: two seats at b do not make the set spread twice over.
    expect(await latticeFit([seat(0, 0, false), seat(40, 0, false), seat(20, 20, false), seat(20, 20.5, false)], LATTICE, NO_PACE)).toEqual({ members: [0, 1, 2], lip: false, spread: true });
  });

  it('23. the bands give 0.005 mm and no more', () => {
    expect(DETECT_SLACK).toBe(0.005);
    /** A piece by its measures: a plain peg 4.6 × 6 reaching 10 unless said; `lip` is how much longer it is higher up,
     *  and `hang` how much of that is past one end of its section (all of it unless said). */
    const piece = ({ width = 4.6, neck = 6, lip = 0, hang = lip, depth = 10, length = neck + lip }: { width?: number; neck?: number; lip?: number; hang?: number; depth?: number; length?: number }): Piece => ({
      tris: [],
      depth,
      volume: 100,
      measures: { width, neck, length, head: neck + lip, hang, sense: [0, 0], axis: [1, 0], at: [0, 0] },
    });
    // Each bound with the piece that tests it: `out` is the direction that leaves the band.
    const bounds: [name: string, at: number, out: 1 | -1, make: (x: number) => Piece][] = [
      ['width 4.2, plain', 4.2, -1, (width) => piece({ width })],
      ['width 4.95, plain', 4.95, 1, (width) => piece({ width })],
      ['width 4.0, under a lip', 4, -1, (width) => piece({ width, lip: 6 })],
      ['width 5.05, under a lip', 5.05, 1, (width) => piece({ width, lip: 6 })],
      ['section 5, plain', 5, -1, (neck) => piece({ neck })],
      ['section 3.5, under a lip', 3.5, -1, (neck) => piece({ neck, lip: 6 })],
      ['section 15.5, plain', 15.5, 1, (neck) => piece({ neck })],
      ['section 15.5, under a lip', 15.5, 1, (neck) => piece({ neck, lip: 6 })],
      ['length 30', 30, 1, (length) => piece({ neck: 12, lip: 6, length })],
      ['depth 3', 3, -1, (depth) => piece({ depth })],
      ['depth 20', 20, 1, (depth) => piece({ depth })],
      // The lip that opens the lip band, on a piece 5.0 wide (outside the plain band): 4 longer higher up, and 4 of
      // it past one end of the section. Each bound with the other measure well inside.
      ['lip 4, the lip band', 4, -1, (lip) => piece({ width: 5, lip, hang: 8 })],
      ['4 of the lip to one side, the lip band', 4, -1, (hang) => piece({ width: 5, lip: 8, hang })],
    ];
    for (const [name, at, out, make] of bounds) {
      expect(slotLike(make(at)), name).toBe(true);
      expect(slotLike(make(at - out * 0.006)), `${name}, 0.006 inside`).toBe(true);
      expect(slotLike(make(at + out * 0.004)), `${name}, 0.004 outside`).toBe(true);
      expect(slotLike(make(at + out * 0.006)), `${name}, 0.006 outside`).toBe(false);
    }
    // A lip is DETECT_LIP (2), with the same slack.
    const lipped = (lip: number): boolean => hasLip(piece({ lip }).measures as Measures);
    expect([lipped(2), lipped(2.006), lipped(1.996), lipped(1.994)]).toEqual([true, true, true, false]);
  });

  it('24. nothing the suites drop gains a find', async () => {
    // What the scan says of each sample and of each generated part the browser tests drop, as it said before R1b3
    // changed its rules (filled from the scan as it was at R1b2): the tier, the matched count and the wall. Not here:
    // the two parts of 1 000 000 triangles the perf tests drop (`bigWithPegs(752)` is the same part, smaller), and
    // the three parts R1b3 made for its own browser tests, which are meant to be found (session.test 17), and the part
    // R1f1 made for its journey, session.test 23, and the part R1f3a made for its journey, session.test 28.
    type Was = null | [tier: FoundMount['tier'], matched: number, n: Vec3, d: number];
    const BACK_10 = (tier: FoundMount['tier'], matched: number): Was => [tier, matched, BACK, 10];
    const sheet = { positions: Float32Array.of(-1, 0, -0.5, 1, 0, -0.5, 0, 0, 0.5), indices: Uint32Array.of(0, 1, 2) };
    const lid = await open();
    const parts: [name: string, source: Source | [bytes: Uint8Array, file: string], was: Was][] = [
      ['sample: planter', sampleMesh('planter'), null],
      ['sample: headphone-hanger', sampleMesh('headphone-hanger'), null],
      ['sample: tray', sampleMesh('tray'), null],
      ['sampleBin', sampleBinMesh(), null],
      ['binOnPlate', await binOnPlate(), null],
      ['box(200, 20, 160)', await box(200, 20, 160), null],
      ['box(40, 40, 40)', await box(40, 40, 40), null],
      ['box(8, 4, 8)', await box(8, 4, 8), null],
      ['tray', await tray(), null],
      ['slab', await slab(), null],
      ['slab at 0.18', scaled(await slab(), 0.18), null],
      ['slab, reversed', reversed(await slab()), null],
      ['a slab with a window', await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([160, 20, 120], true)).subtract(keep(Manifold.cube([40, 40, 40], true))))), null],
      ['inches', await inches(), null],
      ['inches with an open sheet', { mesh: join(await inches(), sheet), bodies: [{ name: 'Slab', triStart: 0, triCount: 12 }, { name: 'Sheet', triStart: 12, triCount: 1 }] }, null],
      ['open', lid, null],
      ['open beside a slab, in inches', { mesh: scaled(join(lid, translated(await slab(), [150, 0, 0])), 1 / 25.4), bodies: [{ name: 'Lid', triStart: 0, triCount: lid.indices.length / 3 }, { name: 'Slab', triStart: lid.indices.length / 3, triCount: 12 }] }, null],
      ['soup', await soup(), null],
      ['twoBodies', { mesh: await twoBodies(), bodies: [...TWO_BODIES] }, null],
      ['twoBodies in inches', { mesh: scaled(await twoBodies(), 1 / 25.4), bodies: [...TWO_BODIES] }, null],
      ['withOldHooks', await withOldHooks(), BACK_10('sure', 4)],
      ['withOldHooksAndOpen', await withOldHooksAndOpen(), BACK_10('sure', 4)],
      ['withOldHooksLip', await withOldHooksLip(), BACK_10('maybe', 2)],
      ['withStackedTabs', await withStackedTabs(), BACK_10('maybe', 2)],
      ['withThirdPartyPegs', await withThirdPartyPegs(), BACK_10('sure', 2)],
      ['bigWithPegs(752)', await bigWithPegs(752), ['sure', 4, BACK, 4]],
      ...(['withSkadisHooks.stl', 'tiny.3mf', 'tiny-bambu.3mf'] as const).map((file): [string, [Uint8Array, string], Was] => [
        `static/${file}`,
        [new Uint8Array(readFileSync(new URL(`../fixtures/static/${file}`, import.meta.url))), file],
        file === 'withSkadisHooks.stl' ? BACK_10('sure', 4) : null,
      ]),
    ];
    for (const [name, source, was] of parts) {
      let model: ModelData;
      if (Array.isArray(source)) model = await createSession().load({ file: source[0].slice().buffer, name: source[1] }, ctx);
      else ({ model } = await loaded(source));
      const answer = await find(model);
      expect(answer && [answer.tier, answer.matched, answer.surface.plane.n, answer.surface.plane.d], name).toEqual(was);
    }
  });

  it('25. the scan says how far it is: from 0 to under 1, never back, and the same answer with and without', async () => {
    // Told at the pace points the scan has anyway (test 15 counts those): the large part's passes each run past
    // PACE_EVERY, so its fraction moves within the passes' share; a small part's moves from share to share.
    const parts: [name: string, source: Source, tier: FoundMount['tier'] | null, large: boolean][] = [
      ['bigWithPegs(20_000)', await bigWithPegs(20_000), 'sure', true],
      ['withOldHooks', await withOldHooks(), 'sure', false],
      ['slab', await slab(), null, false],
    ];
    for (const [name, source, tier, large] of parts) {
      const { model } = await loaded(source);
      const told: number[] = [];
      const answer = await detectMounts(model.mesh, included(model), LATTICE, NO_PACE, (frac) => void told.push(frac));
      expect(answer, name).toEqual(await find(model));
      expect(answer?.tier ?? null, name).toBe(tier);
      expect(told.length, name).toBeGreaterThan(0);
      expect(told[0], name).toBe(0);
      expect(told.every((frac) => frac >= 0 && frac < 1), name).toBe(true);
      expect(told.every((frac, k) => k === 0 || frac >= (told[k - 1] ?? 0)), name).toBe(true);
      if (large) expect(new Set(told).size, name).toBeGreaterThan(2);
      // The walls alone say the same, as far as they go: the scan's first fractions.
      const walls: number[] = [];
      expect(await scanWalls(model.mesh, included(model), NO_PACE, (frac) => void walls.push(frac)), name).toEqual(await scanWalls(model.mesh, included(model), NO_PACE));
      expect(walls, name).toEqual(told.slice(0, walls.length));
    }
  });

  it('26. given the basis, the scan answers the same and starts its fraction where the passes it skipped end', async () => {
    const parts: [name: string, source: Source, tier: FoundMount['tier'] | null][] = [
      ['bigWithPegs(20_000)', await bigWithPegs(20_000), 'sure'],
      ['withOldHooks', await withOldHooks(), 'sure'],
      ['slab', await slab(), null],
    ];
    for (const [name, source, tier] of parts) {
      const { model } = await loaded(source);
      const tris = included(model);
      const N = await triData(model.mesh, NO_PACE);
      const basis = { N, levels: await wallLevels(model.mesh, tris, N, NO_PACE) };
      const kept = structuredClone(basis.levels);
      const paces = { alone: 0, given: 0 };
      const alone = await detectMounts(model.mesh, tris, LATTICE, async () => void paces.alone++);
      expect(alone?.tier ?? null, name).toBe(tier);
      const told: number[] = [];
      expect(await detectMounts(model.mesh, tris, LATTICE, async () => void paces.given++, (frac) => void told.push(frac), basis), name).toEqual(alone);
      expect(await detectMounts(model.mesh, tris, LATTICE, NO_PACE, undefined, basis), name).toEqual(alone);
      // The basis is read, not built and not written to: the paces of its three passes are not made.
      const [all, own] = [model.mesh.indices.length / 3, tris.length];
      expect(paces.alone - paces.given, name).toBe(Math.ceil(all / PACE_EVERY) + 2 * Math.ceil(own / PACE_EVERY));
      expect(basis.levels, name).toEqual(kept);
      // The fraction starts where those passes would have ended, and from there is the scan's own.
      expect(told[0], name).toBe((SCAN_SHARE.passes * (all + 2 * own)) / (all + 4 * own));
      expect(told.every((frac, k) => frac < 1 && frac >= (told[k - 1] ?? 0)), name).toBe(true);
      const whole: number[] = [];
      await detectMounts(model.mesh, tris, LATTICE, NO_PACE, (frac) => void whole.push(frac));
      expect(told, name).toEqual(whole.slice(whole.length - told.length));
      expect(whole.length - told.length, name).toBe(Math.ceil(all / PACE_EVERY) + 2 * Math.ceil(own / PACE_EVERY));
      // The walls alone, the same way.
      const walls: number[] = [];
      expect(await scanWalls(model.mesh, tris, NO_PACE, (frac) => void walls.push(frac), basis), name).toEqual(await scanWalls(model.mesh, tris, NO_PACE));
      expect(walls, name).toEqual(told.slice(0, walls.length));
    }
  });

  it('27. the way down is the lips’: it turns with the part', async () => {
    /** A `down` is a unit direction in the answer's own plane. */
    const sound = (f: FoundMount | null, name: string): Vec3 => {
      const down = f?.down ?? [NaN, NaN, NaN];
      expect(Math.abs(Math.hypot(...down) - 1), name).toBeLessThan(1e-9);
      const n = f?.surface.plane.n ?? [NaN, NaN, NaN];
      expect(Math.abs(down[0] * n[0] + down[1] * n[1] + down[2] * n[2]), name).toBeLessThan(1e-9);
      return down;
    };
    const near = (a: Vec3, b: Vec3): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    // Every lipped fixture hangs its lips to −Z; withFannedHook has one lipped piece of its two; hooksRisen's stand up.
    const parts: [string, TriMesh, Vec3][] = [
      ['withSkadisHooks [own]', await withSkadisHooks(), [0, 0, -1]],
      ['withThirdPartyPegs [third-party]', await withThirdPartyPegs(), [0, 0, -1]],
      ['hooksOnTheBound [by hand]', hooksOnTheBound(), [0, 0, -1]],
      ['hooksOnSmallSide [by hand]', hooksOnSmallSide(), [0, 0, -1]],
      ['withFannedHook [by hand]', withFannedHook(), [0, 0, -1]],
      ['hooksRisen [by hand]', hooksRisen(), [0, 0, 1]],
    ];
    for (const [name, mesh, down] of parts) expect(near(sound(await found(mesh), name), down), name).toBeLessThan(1e-6);
    // In each pose it is the natural pose's, turned: within 1e-6 (the corners are float32; 7e-8 as measured).
    for (const [name, mesh] of parts.slice(0, 2)) {
      for (const pose of POSES) expect(near(sound(await found(posed(mesh, pose.R, pose.t)), `${name}, ${pose.name}`), rot(pose.R, [0, 0, -1])), `${name}, ${pose.name}`).toBeLessThan(1e-6);
    }
  });

  it('28. no way down without lips, when they disagree, or on a head that stands to both sides', async () => {
    // Plain pegs: no lip.
    expect(await found(await withOldHooks())).toMatchObject({ down: null });
    // Two lipped hooks, one hanging and one standing [by hand]: they are found, and say nothing.
    const opposed = await found(hooksOpposed());
    expect(said(opposed)).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 0 });
    expect(opposed?.surface.plane).toEqual({ n: [0, -1, 0], d: 10 });
    expect(opposed?.down).toBeNull();
    // A T: the head 4 over each end of its stem. A lip by its length, and no side.
    expect(await found(await withHeadedTabs(PAIR, { w: 5, over: 4 }))).toMatchObject({ tier: 'sure', down: null });
    // The tie's two sides: 2 further over one end says that end, 1.5 does not. Such a piece has a lip and no vote.
    expect((await found(await withHeadedTabs(PAIR, { w: 5, over: 5, under: 3 })))?.down).toEqual([0, 0, 1]);
    expect(await found(await withHeadedTabs(PAIR, { w: 5, over: 5, under: 3.5 }))).toMatchObject({ tier: 'sure', down: null });
  });

  it('29. lipsDown: one voice or none', () => {
    /** A piece by its lip (how much longer it is higher up), the side its lip says and its narrow axis. */
    const of = (lip: number, sense: Vec2, axis: Vec2 = [1, 0]): Measures => ({ width: 4.6, neck: 6, length: 6 + lip, head: 6 + lip, hang: lip, sense, axis, at: [0, 0] });
    expect(lipsDown([])).toBeNull();
    expect(lipsDown([of(8, [0, -1]), of(8, [0, -1]), of(8, [0, -1])])).toEqual([0, -1]);
    // The narrow axes of two members may point opposite ways: the sides are directions, and agree.
    expect(lipsDown([of(8, [0, -1], [1, 0]), of(8, [0, -1], [-1, 0])])).toEqual([0, -1]);
    // One against three is no answer, wherever it stands in the list.
    expect(lipsDown([of(8, [0, -1]), of(8, [0, -1]), of(8, [0, -1]), of(8, [0, 1])])).toBeNull();
    expect(lipsDown([of(8, [0, 1]), of(8, [0, -1]), of(8, [0, -1]), of(8, [0, -1])])).toBeNull();
    expect(lipsDown([of(8, [0, -1]), of(8, [1, 0])])).toBeNull();
    // A lip that says no side does not vote, and neither does a side on a piece without a lip.
    expect(lipsDown([of(8, [0, 0]), of(8, [0, 0])])).toBeNull();
    expect(lipsDown([of(8, [0, 0]), of(8, [0, 1])])).toEqual([0, 1]);
    expect(lipsDown([of(0, [0, 1]), of(1.9, [0, 1])])).toBeNull();
    expect(lipsDown([of(0, [0, 1]), of(8, [0, -1])])).toEqual([0, -1]);
    // Two lips 2° apart: the unit mean.
    const [c, s] = [Math.cos(DEG), Math.sin(DEG)];
    const mean = lipsDown([of(8, [s, -c]), of(8, [-s, -c])]);
    expect(mean?.[0]).toBeCloseTo(0, 12);
    expect(mean?.[1]).toBeCloseTo(-1, 12);
    expect(Object.is(mean?.[0], -0)).toBe(false);
  });

  /** Two hooks 4.6 wide 80 apart, and one 8 wide between them: for test 30. */
  const HANGING: HookShape[] = [-40, 40].map((x) => ({ x0: x - 2.3, x1: x + 2.3, z0: 14, stem: 6.3 }));
  const WIDE: HookShape = { x0: -4, x1: 4, z0: 14, stem: 6.3 };

  it('30. the way down is not part of the choice', async () => {
    // Test 22's part: the same set and wall are answered, and the two lipped members say the way.
    const answer = await found(hooksDoubled());
    expect(said(answer)).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 2 });
    expect(answer?.down).toEqual([0, 0, -1]);
    // The lips read are the matched pieces' own [by hand]: a hook 8 wide, too wide for a slot, stands first on the wall
    // with its lip up. It is counted among the others and has no say.
    const wide = await found(withLippedHooks([{ ...WIDE, rise: true }, ...HANGING]));
    expect(said(wide)).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 1 });
    expect(wide?.down).toEqual([0, 0, -1]);
    // The same wide hook with its lip down, and the two that match standing: theirs again.
    const risen = await found(withLippedHooks([WIDE, ...HANGING.map((h) => ({ ...h, rise: true }))]));
    expect(said(risen)).toEqual({ tier: 'sure', confidence: 0.75, matched: 2, others: 1 });
    expect(risen?.down).toEqual([0, 0, 1]);
  });

  it('31. one hook by itself is found as a maybe, and its lip says the way down: skadify’s own, in every pose [own]', async () => {
    const mesh = await withSkadisHook();
    const f = await found(mesh);
    expect(said(f)).toEqual(HOOK(1));
    expect(round4(f?.surface.plane.n)).toEqual([0, -1, 0]);
    expect(f?.surface.plane.d).toBeCloseTo(10, 6);
    expect(round4(f?.down)).toEqual([0, 0, -1]);
    for (const pose of POSES) {
      const g = await found(posed(mesh, pose.R, pose.t));
      expect(said(g), pose.name).toEqual(HOOK(1));
      expect(round4(natural(pose.R, g?.surface.plane.n ?? [NaN, NaN, NaN])), pose.name).toEqual([0, -1, 0]);
      expect(round4(natural(pose.R, g?.down ?? [NaN, NaN, NaN])), pose.name).toEqual([0, 0, -1]);
    }
    // Adjust's six fits, with and without the support margin: widths 4.0 to 4.9.
    for (const fitXy of [0.1, 0.05, 0, -0.05, -0.1, -0.15]) {
      for (const margin of [0, 0.4]) expect(said(await found(await withSkadisHook(fitXy, margin))), `${fitXy} ${margin}`).toEqual(HOOK(1));
    }
  });

  it('32. a hook whose tab is under the plain band: the tab is the hook’s mate and the two are a pair, as with the tab in band [own]', async () => {
    expect(said(await found(await withSkadisHookAndTab(0.1, 0.4)))).toEqual(SURE_PAIR);
    expect(said(await found(await withSkadisHookAndTab(0.05, 0.4)))).toEqual(SURE_PAIR);
    expect(said(await found(await withSkadisHookAndTab(0, 0.4)))).toEqual(SURE_PAIR);
    expect(said(await found(await withSkadisHookAndTab()))).toEqual(SURE_PAIR);
  });

  it('33. hooks off the lattice: Spacing’s own row [own], and any distance [by hand]', async () => {
    // Inside the pitch tolerance the row is the lattice's.
    expect(said(await found(await withSkadisSpread(0.9)))).toEqual(SURE_PAIR);
    for (const pct of [1.0, 1.5]) {
      const f = await found(await withSkadisSpread(pct));
      expect(said(f), String(pct)).toEqual(HOOK(2));
      expect(round4(f?.down), String(pct)).toEqual([0, 0, -1]);
    }
    expect(said(await found(hooksApart([-16.5, 16.5])))).toEqual(HOOK(2));
    expect(said(await found(hooksApart([-33, 0, 33])))).toEqual(HOOK(3));
    // A plain peg 33 from the hook is an other; 40 from it the two are a pair on the lattice.
    expect(said(await found(join(hooksApart([-20]), shells([pegBox(13, 3)]))))).toEqual(HOOK(1, 1));
    expect(said(await found(join(hooksApart([-20]), shells([pegBox(20, 3)]))))).toEqual(SURE_PAIR);
  });

  it('34. what is no hook by itself stays silent, one at a time; the bounds are the lip band’s', async () => {
    const silent: [string, TriMesh][] = [
      ['a plain peg', await withPegsAt([[0, 0]])],
      ['a lip of 3.9', hookAlone({ hang: 3.9 })],
      ['a lip of 2', hookAlone({ hang: 2 })],
      ['5.2 wide', hookAlone({ w: 5.2 })],
      ['3.9 wide', hookAlone({ w: 3.9 })],
      ['a stem of 3.4', hookAlone({ stem: 3.4 })],
      ['reaching 21', hookAlone({ reach: 21 })],
      ['a T-tab, 4 over each end', await withHeadedTabs([[0, 0]], { w: 4.6, over: 4 })],
      ['an L-tab, 3.9 over one end', await withHeadedTabs([[0, 0]], { w: 4.6, over: 3.9, under: 0 })],
      ['a bar leaning 30°', await withLeaningBars([[0, 0]], 4.6, 8, 30)],
      ['a bar leaning 45°', await withLeaningBars([[0, 0]], 4.6, 8, 45)],
      ['a pin leaning 30°', await withLeaningPins([[0, 0]], 4.6, 30)],
      ['two hooks 33 apart, lips opposed', hooksApart([-16.5, 16.5], (k) => ({ rise: k === 1 }))],
      ['two hooks 33 apart, one turned 10°', hooksTurned(10)],
    ];
    for (const [name, mesh] of silent) expect(await found(mesh), name).toBeNull();
    const hooks: [string, TriMesh][] = [
      ['a lip of 4.0', hookAlone({ hang: 4 })],
      ['4.0 wide', hookAlone({ w: 4.0 })],
      ['5.05 wide', hookAlone({ w: 5.05 })],
      ['a stem of 3.5', hookAlone({ stem: 3.5 })],
    ];
    for (const [name, mesh] of hooks) expect(said(await found(mesh)), name).toEqual(HOOK(1));
    expect(said(await found(hooksTurned(1.5)))).toEqual(HOOK(2));
  });

  it('35. hooksAlone: by the measures', () => {
    const M = (over: Partial<Measures> = {}): Measures => ({ width: 4.6, neck: 6.3, length: 11.3, head: 11.3, hang: 5, sense: [0, -1], axis: [1, 0], at: [0, 0], ...over });
    const turned = (deg: number): Measures => M({ axis: [Math.cos(deg * DEG), Math.sin(deg * DEG)], sense: [-Math.sin(deg * DEG), -Math.cos(deg * DEG)] });
    expect(hooksAlone([])).toBeNull();
    expect(hooksAlone([M({ head: 6.3, hang: 0, sense: [0, 0] })])).toBeNull();
    expect(hooksAlone([M()])).toEqual({ members: [0], down: [0, -1] });
    // A lip of DETECT_LIP_STRONG to one side, with the bands' slack: both the longer section and the reach past one end.
    expect(hooksAlone([M({ head: 10.29, hang: 3.99 })])).toBeNull();
    expect(hooksAlone([M({ head: 10.3, hang: 3.996 })])).toEqual({ members: [0], down: [0, -1] });
    expect(hooksAlone([M({ head: 14.3, hang: 3.9 })])).toBeNull();
    expect(hooksAlone([M({ head: 14.3, hang: 4, sense: [0, 0] })])).toBeNull();
    // What is no hook is no member and has no veto.
    expect(hooksAlone([M({ head: 6.3, hang: 0, sense: [0, 0] }), M({ at: [33, 0] }), M({ head: 14.3, hang: 4, sense: [0, 0], at: [50, 0] }), M({ at: [70, 0] })])).toEqual({ members: [1, 3], down: [0, -1] });
    // Narrow axes within DETECT_PARALLEL_DEG of the first's; the way down is the mean, not the first's.
    expect(hooksAlone([M(), turned(1.9)])?.members).toEqual([0, 1]);
    expect(hooksAlone([M(), turned(1.9)])?.down[0]).toBeLessThan(-0.01);
    expect(hooksAlone([M(), turned(2.1)])).toBeNull();
    // An axis has no direction; lips that hang opposite ways are none.
    expect(hooksAlone([M(), M({ axis: [-1, 0] })])?.members).toEqual([0, 1]);
    expect(hooksAlone([M(), M({ sense: [0, 1] })])).toBeNull();
    expect(ALONE).toEqual({ confidence: 0.7, tier: 'maybe' });
  });

  it('36. the order: a sure set on any wall, then hooks alone on one wall, then a set that is a maybe; hooks alone on two walls are none', async () => {
    const pegs = shells([pegBox(0, 3), pegBox(40, 3)]);
    const slabPegs = join(hooksApart([]), pegs);
    /** A second slab behind the first, its hooks on +Y. */
    const flip = (m: TriMesh): TriMesh => translated(posed(m, HALF_Z, [0, 0, 0]), [0, 20, 0]);
    expect(said(await found(slabPegs))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    // One wall: two plain pegs and a hook off their lattice: the hook's, the pegs others.
    expect(said(await found(join(hooksApart([-33]), pegs)))).toEqual(HOOK(1, 2));
    // Two walls: three hooks alone on −Y, a lipped pair on the lattice on +Y: the lattice's.
    const sure = await found(join(hooksApart([-33, 0, 33]), flip(hooksApart([-20, 20]))));
    expect(said(sure)).toEqual(SURE_PAIR);
    expect(round4(sure?.surface.plane.n)).toEqual([0, 1, 0]);
    // Two walls: one hook alone on −Y, two plain pegs (a maybe) on +Y: the hook's wall.
    const hook = await found(join(hooksApart([0]), flip(slabPegs)));
    expect(said(hook)).toEqual(HOOK(1));
    expect(round4(hook?.surface.plane.n)).toEqual([0, -1, 0]);
    // Hooks alone on both walls: none. With a maybe set beside one of them: the set's, as before the rule.
    expect(await found(join(hooksApart([0]), flip(hooksApart([-33, 0, 33]))))).toBeNull();
    const set = await found(join(hooksApart([0]), flip(join(hooksApart([-33]), pegs))));
    expect(said(set)).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 1 });
    expect(set?.down).toBeNull();
  });

  it('37. the fraction on a find of one hook: from 0 to under 1, never back, the same answer', async () => {
    const { model } = await loaded(await withSkadisHook());
    const told: number[] = [];
    const answer = await detectMounts(model.mesh, included(model), LATTICE, NO_PACE, (frac) => void told.push(frac));
    expect(said(answer)).toEqual(HOOK(1));
    expect(answer).toEqual(await find(model));
    expect(told.length).toBeGreaterThan(0);
    expect(told[0]).toBe(0);
    expect(told.every((frac) => frac >= 0 && frac < 1)).toBe(true);
    expect(told.every((frac, k) => k === 0 || frac >= (told[k - 1] ?? 0))).toBe(true);
  });

  it('38. known limits of hooks alone, pinned as what the rule answers and not as what is wanted', async () => {
    // A hook upside down in its file: found, and its way down is its lip's.
    const risen = await found(hookAlone({ rise: true }));
    expect([said(risen), round4(risen?.down)]).toEqual([HOOK(1), [0, 0, 1]]);
    // A tab with a head 4 over one end and 2 over the other: the lip band's own rule takes it for a hook.
    expect(said(await found(await withHeadedTabs([[0, 0]], { w: 4.6, over: 4, under: 2 })))).toEqual(HOOK(1));
    // A key rack's row of prongs, no connector: said hedged, with the way down along the tips, which point up.
    const rack = await found(prongRow());
    expect([said(rack), round4(rack?.down)]).toEqual([HOOK(3), [0, 0, 1]]);
  });

  it('39. a wall is a level, not a region: hooks on two feet of one back are one wall’s; and where the hooks’ wall gives no surface, the set they came before is answered [by hand]', async () => {
    // A back in two coplanar regions, a hook on each, 33 apart: one wall of the scan (the two feet's 2 × 42 × 60), and
    // one surface of the cut.
    const feet = (await loaded(hooksOnTwoFeet())).model;
    const back = await wallAt(feet, BACK, 10);
    expect([back.wall.area, back.pieces.length]).toEqual([5040, 2]);
    const pair = await find(feet);
    expect(said(pair)).toEqual(HOOK(2));
    expect(pair?.surface).toMatchObject({ plane: { n: BACK, d: 10 }, area: 5040 });
    expect(round4(pair?.down)).toEqual([0, 0, -1]);

    // A hook on a wall too rough to be a surface (± 0.1: the scan sees one level of it, a click there marks nothing),
    // and two plain pegs on another wall, a maybe that was answered before step 7b: it still is.
    const rough = (await loaded(hookOnRoughWall())).model;
    const level = await wallAt(rough, BACK, 10.1);
    expect(hooksAlone(level.pieces.filter(slotLike).map(({ measures }) => measures as Measures))?.members).toEqual([0]);
    expect(await surfaceAt(rough.mesh, included(rough), level.wall.tri, NO_PACE)).toBeNull();
    const walls = await scanWalls(rough.mesh, included(rough), NO_PACE);
    expect(walls.filter(({ pieces }) => hooksAlone(pieces.filter(slotLike).map(({ measures }) => measures as Measures)))).toHaveLength(1);
    const told: number[] = [];
    const set = await detectMounts(rough.mesh, included(rough), LATTICE, NO_PACE, (frac) => void told.push(frac));
    expect(said(set)).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    expect(set?.surface.plane).toEqual({ n: [1, 0, 0], d: 50 });
    expect(set?.down).toBeNull();
    expect(set).toEqual(await find(rough));
    // The second fit moves the fraction neither back nor to 1.
    expect(told.every((frac, k) => frac >= 0 && frac < 1 && (k === 0 || frac >= (told[k - 1] ?? 0)))).toBe(true);
    // With no set behind them the answer is none, as for any find whose wall gives no surface.
    expect(await found(join(withOldHooksRough(0.1, []), lippedHook({ x0: -2.3, x1: 2.3, z0: 0, stem: 6.3 })))).toBeNull();
  });

  it('40. known limits of the one-wall count, pinned as what the rule answers and not as what is wanted: a hook is counted once for every level of its facing it stands past [by hand]', async () => {
    /** The walls on which hooks by themselves are seen, as [d, their count]. */
    const seen = async (mesh: TriMesh): Promise<number[][]> => {
      const { model } = await loaded(mesh);
      const walls = await scanWalls(model.mesh, included(model), NO_PACE);
      return walls.flatMap(({ wall, pieces }) => {
        const hooks = hooksAlone(pieces.filter(slotLike).map(({ measures }) => measures as Measures));
        return hooks ? [[Math.round(wall.d * 100) / 100, hooks.members.length]] : [];
      });
    };
    /** A raised pad `w` × `w / 2` (20 × 10) on `slab`'s −Y face, `h` high, beside the hook: a label's. */
    const pad = (h: number, w = 20, l = w / 2): TriMesh => shells([[[-40, -10 - h, -25], [-40 + w, -10, -25 + l]]]);
    // A flat back with a second level of its facing: the hook stands on the back and past the pad's face, so two walls
    // see it and it is not said. One hook, and two off the lattice.
    for (const h of [1, 0.4]) {
      const mesh = join(hookAlone(), pad(h));
      expect(await seen(mesh), String(h)).toEqual([[10, 1], [10 + h, 1]]);
      expect(await found(mesh), String(h)).toBeNull();
    }
    expect(await found(join(hooksApart([-16.5, 16.5]), pad(1)))).toBeNull();
    // Not a second wall: a pad inside one level of the back (0.04 high), and one lighter than the hook's own faces (7 × 7).
    expect(said(await found(join(hookAlone(), pad(0.04))))).toEqual(HOOK(1));
    expect(said(await found(join(hookAlone(), pad(1, 7, 7))))).toEqual(HOOK(1, 1));
    // A set on the lattice is chosen by `ahead`, not counted: two hooks 40 apart beside the pad are said as before.
    expect(said(await found(join(hooksApart([-20, 20]), pad(1))))).toEqual({ ...SURE_PAIR, others: 1 });
    // A back rough by ± 0.04 is three levels to the scan and one surface to a click: the hook on it is not said.
    const rough = join(withOldHooksRough(0.04, []), lippedHook({ x0: -2.3, x1: 2.3, z0: 0, stem: 6.3 }));
    expect(await seen(rough)).toHaveLength(3);
    expect(await found(rough)).toBeNull();
    expect(said(await found(join(withOldHooksRough(0.03, []), lippedHook({ x0: -2.3, x1: 2.3, z0: 0, stem: 6.3 }))))).toEqual(HOOK(1));
  });

  it('41. the piece cap stands before both questions: a wall with more slot-like pieces than DETECT_MAX_PIECES is asked for no hooks by themselves either [shells]', async () => {
    // One lipped hook between the pegs of `pegField`'s first two rows, off their lattice by 10.
    const hook = lippedHook({ x0: 7.7, x1: 12.3, z0: 4, stem: 6.3 });
    // 499 pegs and the hook are the cap: fitted, the pegs' set sure and the hook an other.
    expect(said(await found(join(pegField(DETECT_MAX_PIECES - 1), hook)))).toEqual({ tier: 'sure', confidence: 0.9, matched: DETECT_MAX_PIECES - 1, others: 1 });
    // 501 pegs and the hook: the wall has its 502 slot-like pieces, one of them a hook by itself, and nothing is said.
    const over = (await loaded(join(pegField(DETECT_MAX_PIECES + 1), hook))).model;
    const slots = (await wallAt(over, BACK, 10)).pieces.filter(slotLike);
    expect(slots).toHaveLength(DETECT_MAX_PIECES + 2);
    expect(hooksAlone(slots.map(({ measures }) => measures as Measures))?.members).toHaveLength(1);
    expect(await find(over)).toBeNull();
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

  it('a section through the part is no wall: too many triangles on it, too many pieces, too much work over all walls, too much of the area, too small a level', async () => {
    // DETECT_MAX_TRIS: by the counts of test 21 [by hand]. Five hooks of 20 480 triangles leave 91 210 standing and
    // are found; six leave more than the cap, and the wall is dropped where the pass finds that out.
    expect(DETECT_MAX_TRIS).toBe(100_000);

    // DETECT_MAX_PIECES [shells]: the lattice fit is quadratic in pieces, so a wall with more slot-like pieces than
    // the cap is not fitted. 500 pegs are exactly the cap, and found.
    expect(DETECT_MAX_PIECES).toBe(500);
    const full = (await loaded(pegField(DETECT_MAX_PIECES))).model;
    expect((await wallAt(full, BACK, 10)).pieces.filter(slotLike)).toHaveLength(DETECT_MAX_PIECES);
    expect(said(await find(full))).toEqual({ tier: 'sure', confidence: 0.9, matched: DETECT_MAX_PIECES, others: 0 });
    // One peg more: the wall is still a wall, with its 501 pieces measured, and it is not fitted.
    const over = (await loaded(pegField(DETECT_MAX_PIECES + 1))).model;
    expect((await standingOn(over, BACK, 10)).tris).toHaveLength(10 * (DETECT_MAX_PIECES + 1));
    expect((await wallAt(over, BACK, 10)).pieces.filter(slotLike)).toHaveLength(DETECT_MAX_PIECES + 1);
    expect(await find(over)).toBeNull();

    // DETECT_MAX_WORK [by hand]: a faceted back in two tiers with a fine ball on it. With a ball of 19 000 triangles
    // nine walls pass every other rule, each with most of the ball standing on it, and all nine are measured.
    const standingIn = (scan: Awaited<ReturnType<typeof scanWalls>>): number[] => scan.map(({ pieces }) => pieces.reduce((sum, piece) => sum + piece.tris.length, 0));
    const coarse = (await loaded(facetedWithBall(19_000))).model;
    const nine = await scanWalls(coarse.mesh, included(coarse), NO_PACE);
    expect(nine).toHaveLength(9);
    expect(standingIn(nine).reduce((a, b) => a + b, 0)).toBeLessThan(DETECT_MAX_WORK);
    expect(await find(coarse)).toBeNull();
    // With a ball of 95 000 the walls that pass every other rule (nine again, of other facets: the ball's own area
    // moves which directions are the heaviest) hold 494 362 standing triangles between them. The lightest are measured
    // until the next would take the total past the bound: four of them, in the walls' own order.
    expect(DETECT_MAX_WORK).toBe(200_000);
    const dense = (await loaded(facetedWithBall())).model;
    expect(included(dense)).toHaveLength(94_972);
    // The candidate walls, made here as the scan makes them: each level of MIN_WALL_AREA or more, as the plane of its
    // mean normal through its highest vertex. Those with something standing that pass the triangle cap, MAX_BEYOND
    // and the shallow rule are the ones only the work bound can leave out.
    const tris = included(dense);
    const N = await triData(dense.mesh, NO_PACE);
    const { levels, levelOfTri } = await wallLevels(dense.mesh, tris, N, NO_PACE);
    const { positions: P, indices: I } = dense.mesh;
    const passing: { n: Vec3; d: number; standing: number }[] = [];
    for (const level of levels.filter((face) => face.area >= MIN_WALL_AREA)) {
      const n = unit(level.normal);
      let d = -Infinity;
      tris.forEach((t, k) => {
        if (levelOfTri[k] !== level.id) return;
        for (let j = 0; j < 3; j++) {
          const q = 3 * (I[3 * t + j] ?? 0);
          d = Math.max(d, n[0] * (P[q] ?? 0) + n[1] * (P[q + 1] ?? 0) + n[2] * (P[q + 2] ?? 0));
        }
      });
      const { tris: standing, share } = await standingOn(dense, n, d);
      // Shallow: what touches the wall and faces within DETECT_SHALLOW_DEG of it, as the scan sums it.
      const shallow = standing
        .filter((t) => Math.min(...pastOf(dense.mesh, t, n, d)) <= BEHIND_DIST && n[0] * (N[4 * t] ?? 0) + n[1] * (N[4 * t + 1] ?? 0) + n[2] * (N[4 * t + 2] ?? 0) >= Math.cos(DETECT_SHALLOW_DEG * DEG))
        .reduce((sum, t) => sum + (N[4 * t + 3] ?? 0), 0);
      if (standing.length > 0 && standing.length <= DETECT_MAX_TRIS && share <= MAX_BEYOND && shallow < MIN_WALL_AREA) passing.push({ n, d, standing: standing.length });
    }
    expect(passing).toHaveLength(9);
    expect(passing.reduce((sum, w) => sum + w.standing, 0)).toBe(494_362);
    const measured = await scanWalls(dense.mesh, tris, NO_PACE);
    expect(measured).toHaveLength(4);
    expect(standingIn(measured).reduce((a, b) => a + b, 0)).toBe(150_997);
    const isMeasured = (w: { n: Vec3; d: number }): boolean => measured.some(({ wall }) => angle(wall.n, w.n) < 0.01 && Math.abs(wall.d - w.d) < 1e-6);
    const [taken, left] = [passing.filter(isMeasured), passing.filter((w) => !isMeasured(w))];
    expect([taken.length, left.length]).toEqual([4, 5]);
    expect(taken.reduce((sum, w) => sum + w.standing, 0)).toBeLessThanOrEqual(DETECT_MAX_WORK);
    // Each wall measured has no more standing than any wall left out, and the lightest left out would not have fitted.
    expect(Math.max(...taken.map((w) => w.standing))).toBeLessThanOrEqual(Math.min(...left.map((w) => w.standing)));
    expect(taken.reduce((sum, w) => sum + w.standing, 0) + Math.min(...left.map((w) => w.standing))).toBeGreaterThan(DETECT_MAX_WORK);
    // In the walls' own order, not the order they were measured in.
    expect(measured.map(({ wall }) => wall.d)).toEqual(taken.map((w) => w.d));
    expect(await find(dense)).toBeNull();

    // Over the bound nothing is said, also of real hooks [by hand]: five fine hooks (91 210 standing) on a plate that
    // has fine bosses on two other faces. With bosses on one face the hooked wall is measured second and found; with
    // bosses on two it is the heaviest of three walls, the one the bound leaves out, and the part is silent.
    const boss = (lo: Vec3, hi: Vec3): TriMesh => quartered(shells([[lo, hi]]), 6);
    const front = [boss([10, 9.4, 0], [40, 20, 30]), boss([100, 9.4, 0], [130, 20, 30])];
    const top = [boss([10, -5, 49.4], [40, 5, 60]), boss([100, -5, 49.4], [130, 5, 60])];
    const hooked = hooksFine(5);
    const second = (await loaded(front.reduce(join, hooked))).model;
    expect(said(await find(second))).toEqual({ tier: 'sure', confidence: 0.9, matched: 5, others: 0 });
    const third = (await loaded([...front, ...top].reduce(join, hooked))).model;
    const loads = [(await standingOn(third, [0, 1, 0], 10)).tris.length, (await standingOn(third, [0, 0, 1], 50)).tris.length, (await standingOn(third, BACK, 10)).tris.length];
    expect(loads[2]).toBe(91_210);
    expect(Math.max(loads[0] ?? NaN, loads[1] ?? NaN)).toBeLessThan(91_210);
    expect((loads[0] ?? NaN) + (loads[1] ?? NaN)).toBeLessThanOrEqual(DETECT_MAX_WORK);
    expect(loads.reduce((a, b) => a + b, 0)).toBeGreaterThan(DETECT_MAX_WORK);
    const bounded = await scanWalls(third.mesh, included(third), NO_PACE);
    const has = (n: Vec3, d: number): boolean => bounded.some(({ wall }) => angle(wall.n, n) < 0.1 && Math.abs(wall.d - d) < 0.05);
    expect([has([0, 1, 0], 10), has([0, 0, 1], 50), has(BACK, 10)]).toEqual([true, true, false]);
    expect(await find(third)).toBeNull();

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

  it('42. skadify’s own tab under the plain band is its hook’s mate: counted with it, in every pose [own]', async () => {
    for (const fitXy of [0.1, 0.05]) {
      const mesh = await withSkadisHookAndTab(fitXy, 0.4);
      const f = await found(mesh);
      expect(said(f), String(fitXy)).toEqual(SURE_PAIR);
      expect(round4(f?.surface.plane.n)).toEqual([0, -1, 0]);
      expect(f?.surface.plane.d).toBeCloseTo(10, 3);
      expect(round4(f?.down)).toEqual([0, 0, -1]);
      for (const { name, R, t } of POSES) {
        const g = await found(posed(mesh, R, t));
        expect(said(g), name).toEqual(SURE_PAIR);
        expect(round4(natural(R, g?.surface.plane.n as Vec3)), name).toEqual([0, -1, 0]);
        expect(round4(natural(R, g?.down as Vec3)), name).toEqual([0, 0, -1]);
      }
    }
    // [slotLike, mateLike, ownHook] of the hooked wall's two pieces: under the band the tab is a mate; in band it is slot-like, as it was.
    const kinds = async (fitXy: number, margin: number) => {
      const { model } = await loaded(await withSkadisHookAndTab(fitXy, margin));
      const wall = (await scanWalls(model.mesh, included(model), NO_PACE)).find(({ wall }) => wall.n[1] < -0.99 && Math.abs(wall.d - 10) < 0.05);
      return wall?.pieces.map((p) => [slotLike(p), mateLike(p), ownHook(p)]).sort();
    };
    expect(await kinds(0.1, 0.4)).toEqual([[false, true, false], [true, false, true]]);
    expect(await kinds(0, 0)).toEqual([[true, false, false], [true, false, true]]);
    for (const [fitXy, margin] of [[0.1, 0.4], [0.05, 0.4], [0, 0.4], [0, 0]] as const) expect(said(await found(await withSkadisHooks(fitXy, margin))), `${fitXy}`).toEqual(SURE_4);
  });

  it('43. a mate is a piece of the own tab’s shape beside a hook of the own hook’s shape, on its lattice [by hand]', async () => {
    for (const w of [4.0, 4.1, 4.19]) expect(said(await found(hookAndRib({ w }))), String(w)).toEqual(SURE_PAIR);
    // Within DETECT_OWN_TOL of each of the four numbers, and not past it.
    for (const [rib, hook] of [[{ reach: 4.54 }, {}], [{ reach: 4.46 }, {}], [{ h: 5.84 }, {}], [{ h: 5.76 }, {}], [{}, { reach: 9.84 }], [{}, { reach: 9.76 }], [{}, { stem: 6.34 }], [{}, { stem: 6.26 }]] as const) expect(said(await found(hookAndRib(rib, hook))), JSON.stringify([rib, hook])).toEqual(SURE_PAIR);
    for (const [rib, hook] of [[{ reach: 4.56 }, {}], [{ reach: 4.44 }, {}], [{ h: 5.86 }, {}], [{ h: 5.74 }, {}], [{}, { reach: 9.86 }], [{}, { reach: 9.74 }], [{}, { stem: 6.36 }], [{}, { stem: 6.24 }]] as const) expect(said(await found(hookAndRib(rib, hook))), JSON.stringify([rib, hook])).toEqual(HOOK(1, 1));
    // Drawn exactly DETECT_OWN_TOL off one number a piece is own wherever on the wall it stands: the bound gives DETECT_SLACK.
    for (const [x, z] of [[-20, 0], [33.1, -22.9]] as const) {
      expect(said(await found(ownAt(x, z))), `${x}`).toEqual(SURE_PAIR);
      for (const [hook, rib] of [[{ reach: 9.85 }, {}], [{ reach: 9.75 }, {}], [{ stem: 6.35 }, {}], [{ stem: 6.25 }, {}], [{}, { reach: 4.55 }], [{}, { reach: 4.45 }], [{}, { h: 5.85 }], [{}, { h: 5.75 }]] as const) expect(said(await found(ownAt(x, z, hook, rib))), JSON.stringify([x, hook, rib])).toEqual(SURE_PAIR);
    }
    // An own hook is slot-like: a lipped piece 9.8 deep on a section of 6.3 that is 5.2 wide is none, and takes no mate.
    const hooked = async (w: number) => {
      const { model } = await loaded(ownAt(-20, 0, {}, {}, w));
      return (await wallAt(model, BACK, 10)).pieces.map((p) => [slotLike(p), mateLike(p), ownHook(p)]).sort();
    };
    expect(await hooked(5.0)).toEqual([[false, true, false], [true, false, true]]);
    expect(await hooked(5.2)).toEqual([[false, false, false], [false, true, false]]);
    expect(await found(ownAt(-20, 0, {}, {}, 5.2))).toBeNull();
    // The width's low end, and past the plain band's high end (between the two the piece is slot-like, a pair as it
    // was); a place off the lattice, a rib and a hook as others draw them, a lip on the mate.
    expect(said(await found(hookAndRib({ w: 3.99 })))).toEqual(HOOK(1, 1));
    for (const w of [4.96, 5.0]) expect(said(await found(hookAndRib({ w }))), String(w)).toEqual(HOOK(1, 1));
    expect(said(await found(hookAndRib({ x: 13 })))).toEqual(HOOK(1, 1));
    expect(said(await found(hookAndRib({ h: 12, reach: 10 })))).toEqual(HOOK(1, 1));
    expect(said(await found(hookAndRib({ w: 4.0, h: 10, reach: 5 })))).toEqual(HOOK(1, 1));
    expect(said(await found(hookAndRib({}, { reach: 10, lip: 4, hang: 8 })))).toEqual(HOOK(1, 1));
    expect(said(await found(join(hooksApart([-20], own), lippedHook({ x0: 17.95, x1: 22.05, z0: 0.25, stem: 5.8, reach: 4.5, lip: 2, hang: 2 }))))).toEqual(HOOK(1, 1));
    // The fixtures draw what is asked of them: `hookAndRib()` is an own hook and a mate 4.1 wide, and `ribsAt` with
    // the own tab's shape draws mates, so the rows below are of mate-shaped pieces.
    const drawn = async (mesh: TriMesh) => {
      const { model } = await loaded(mesh);
      return (await wallAt(model, BACK, 10)).pieces.map((p) => [slotLike(p), mateLike(p), ownHook(p), ...round4([p.measures?.width ?? NaN])]).sort();
    };
    expect(await drawn(hookAndRib())).toEqual([[false, true, false, 4.1], [true, false, true, 4.6]]);
    expect(await drawn(ribsAt([[-20, 3, 4.1], [20, 3, 4.1]], OWN_TAB))).toEqual([[false, true, false, 4.1], [false, true, false, 4.1]]);
    expect(await drawn(ribsAt([[-20, 3, 4.1], [20, 3, 4.1]]))).toEqual([[false, false, false, 4.1], [false, false, false, 4.1]]);
    // No own hook: mates are nothing, alone or with plain pieces; plain pieces say what they said.
    expect(await found(ribsAt([[-20, 3, 4.1], [20, 3, 4.1]], OWN_TAB))).toBeNull();
    expect(await found(ribsAt([[-20, 3, 4.1], [20, 3, 4.1], [0, -17, 4.1], [40, -17, 4.1]], OWN_TAB))).toBeNull();
    expect(await found(join(ribsAt([[-20, 3]]), shells([pegBox(20, 3, { w: 4.1, ...OWN_TAB })])))).toBeNull();
    expect(said(await found(join(ribsAt([[-40, 3], [0, 3]]), shells([pegBox(40, 3, { w: 4.1, ...OWN_TAB })]))))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 1 });
    expect(said(await found(join(ribsAt([[-40, 3], [0, 3], [-20, -17]]), shells([pegBox(40, 3, { w: 4.1, ...OWN_TAB })]))))).toEqual({ tier: 'sure', confidence: 0.8, matched: 3, others: 1 });
    // On the plain band's low end a piece of the own tab's shape is slot-like and no mate: two of them are the pair they were.
    expect(said(await found(ribsAt([[-20, 3, 4.2], [20, 3, 4.2]], OWN_TAB)))).toEqual({ tier: 'maybe', confidence: 0.6, matched: 2, others: 0 });
    // A hook whose lip is under DETECT_LIP_STRONG is no own hook: it takes no mate (and is no hook by itself).
    expect(await found(hookAndRib({}, { hang: 3.9 }))).toBeNull();
    // Two mates and one own hook on two lattice directions: three. Beside a hook 10 deep they are two others.
    const two = shells([pegBox(20, -16.85, { w: 4.1, ...OWN_TAB }), pegBox(-20, -16.85, { w: 4.1, ...OWN_TAB })]);
    expect(said(await found(join(hooksApart([0], own), two)))).toEqual({ tier: 'sure', confidence: 0.8, matched: 3, others: 0 });
    expect(said(await found(join(hooksApart([0]), two)))).toEqual(HOOK(1, 2));
    // On a wall with an own hook, pieces of the own tab's shape off its lattice are nothing among themselves, on two
    // lattice directions too; and beside a hook 10 deep on that wall, 40 across from it, such a piece is an other.
    const off = (at: readonly (readonly [number, number])[]) => shells(at.map(([x, z]) => pegBox(x, z, { w: 4.1, ...OWN_TAB })));
    expect(said(await found(join(hooksApart([-20], own), off([[7, 5], [47, 5], [27, 25]]))))).toEqual(HOOK(1, 3));
    expect(said(await found(join(join(hooksApart([-20], own), lippedHook({ x0: 4.7, x1: 9.3, z0: 1.85, stem: 6.3 })), off([[47, 5]]))))).toEqual(HOOK(2, 1));
  });

  it('44. latticeFit: a mate is no anchor and fits only under an own hook, at the lattice’s offset as any seat does', async () => {
    const S = (x: number, z: number, o: Partial<Seat> = {}): Seat => ({ axis: [1, 0], at: [x, z], lip: false, ...o });
    const fit = async (seats: Seat[]) => (await latticeFit(seats, LATTICE, NO_PACE))?.members ?? null;
    const hook: Partial<Seat> = { lip: true, own: true };
    const mate: Partial<Seat> = { mate: true };
    expect(await fit([S(0, 0, mate), S(40, 0, mate)])).toBeNull();
    expect(await fit([S(0, 0), S(40, 0, mate)])).toBeNull();
    expect(await fit([S(0, 0, { lip: true }), S(40, 0, mate)])).toBeNull();
    expect(await fit([S(0, 0, hook), S(40, 0, mate)])).toEqual([0, 1]);
    expect(await fit([S(40, 0, mate), S(0, 0, hook)])).toEqual([1, 0]);
    expect(await fit([S(0, 0), S(40, 0), S(80, 0, mate)])).toEqual([0, 1]);
    expect(await fit([S(0, 0), S(40, 0, hook), S(80, 0, mate)])).toEqual([1, 0, 2]);
    // The pitch tolerance is the one it was, across and along, for a mate as for a second hook: nothing follows Spacing.
    for (const o of [mate, hook, {}]) for (const [d, yes] of [[39.26, true], [39.24, false], [40.74, true], [40.76, false], [80.74, true], [80.76, false]] as const) {
      expect(await fit([S(0, 0, hook), S(d, 0, o)]), `${d}`).toEqual(yes ? [0, 1] : null);
      expect(await fit([S(0, 0, hook), S(-d, 0, o)]), `−${d}`).toEqual(yes ? [0, 1] : null);
    }
    expect(await fit([S(0, 0, hook), S(20, 20.74, mate)])).toEqual([0, 1]);
    expect(await fit([S(0, 0, hook), S(20, 20.76, mate)])).toBeNull();
    // One site counts once, the first seat on it in the input's order: a mate before a slot-like seat, too.
    expect(await fit([S(0, 0, hook), S(40, 0, mate), S(40.3, 0)])).toEqual([0, 1]);
    expect(await fit([S(0, 0, hook), S(40.3, 0), S(40, 0, mate)])).toEqual([0, 1]);
  });

  it('45. Spacing is not followed: skadify’s own shapes off the lattice by more than the pitch tolerance are what they were [by hand]', async () => {
    // Two hooks of the own hook’s shape: a pair inside the tolerance, hooks alone past it, as hooks 10 deep are (test 33).
    for (const [d, sure] of [[39.1, false], [39.3, true], [40.7, true], [40.8, false], [41.3, false]] as const) {
      expect(said(await found(apartBy(d, undefined, own))), String(d)).toEqual(sure ? SURE_PAIR : HOOK(2));
      expect(said(await found(apartBy(d))), String(d)).toEqual(sure ? SURE_PAIR : HOOK(2));
    }
    for (const d of [158.5, 162.4]) expect(said(await found(apartBy(d, WIDE240, own))), String(d)).toEqual(HOOK(2));
    // A mate 40.7 across from its hook is its pair; 40.8 across it is an other, as Spacing +1.0 % leaves a tab 80 from its hook.
    expect(said(await found(hookAndRib({ x: 20.7 })))).toEqual(SURE_PAIR);
    expect(said(await found(hookAndRib({ x: 20.8 })))).toEqual(HOOK(1, 1));
    expect(said(await found(hookAndRib({ x: 20.8, w: 4.6 })))).toEqual(HOOK(1, 1));
  });

  it('46. what the scan knows of skadify’s own pieces is the registry’s: the hook’s and the tab’s depth and section, the narrowest tab; and no screen sets what they are made of', () => {
    const def = connectorOf(SKADIS, 'skadis.hook') as ConnectorDef;
    const q = effectiveParams(SKADIS, def, {}).params;
    const ys = (p: readonly (readonly [number, number])[]) => Math.max(...p.map(([y]) => y));
    const zs = (p: readonly (readonly [number, number])[]) => Math.max(...p.map(([, z]) => z)) - Math.min(...p.map(([, z]) => z));
    expect(DETECT_OWN_HOOK.depth).toBeCloseTo(def.rearDepth(q), 9);
    expect(DETECT_OWN_HOOK.depth).toBeCloseTo(ys(hookProfile(q)), 9);
    expect(DETECT_OWN_HOOK.neck).toBeCloseTo(seat(q).zT - seat(q).zSeat, 9);
    expect(DETECT_OWN_TAB.depth).toBeCloseTo(ys(tabProfile(q)), 9);
    expect(DETECT_OWN_TAB.neck).toBeCloseTo(zs(tabProfile(q)), 9);
    // Adjust moves the width only: the four are the same at every fit it offers.
    const four = (over: Record<string, number>): number[] => {
      const f = effectiveParams(SKADIS, def, over).params;
      return [ys(hookProfile(f)), seat(f).zT - seat(f).zSeat, ys(tabProfile(f)), zs(tabProfile(f))].map((x) => Math.round(x * 1e9) / 1e9);
    };
    for (const fitXy of [0.1, 0.05, -0.05, -0.1, -0.15]) expect(four({ fitXy }), String(fitXy)).toEqual([9.8, 6.3, 4.5, 5.8]);
    expect(DETECT_OWN_TOL).toBe(0.05);
    expect(DETECT_MATE_WIDTH[0]).toBe(DETECT_LIP_WIDTH[0]);
    expect(DETECT_MATE_WIDTH[1]).toBe(DETECT_WIDTH[0]);
    expect(Math.min(...fitSteps('skadis')) - SUPPORT_MARGIN).toBeCloseTo(DETECT_MATE_WIDTH[0], 9);
    expect(Math.max(...fitSteps('skadis'))).toBeLessThanOrEqual(DETECT_WIDTH[1]);
    // The four are made of five params and of no other the registry has: each of these at an end of its range moves one.
    const made = [...GLOBAL_PARAMS, ...SKADIS_PARAMS, ...HOOK_PARAMS].filter((d) => [d.min, d.max].some((v) => four({ [d.key]: v }).join() !== '9.8,6.3,4.5,5.8')).map((d) => d.key).sort();
    expect(made).toEqual(['boardT', 'clearT', 'lipT', 'neckH', 'tabClear']);
    // And no screen sets one: no line of code under src/app, src/ui, src/pages or src/viewer names any of the five
    // (comment lines aside). A screen that sets one makes own output the shape test does not take: this fails then,
    // and DETECT_OWN_HOOK and DETECT_OWN_TAB have to follow the params before it may pass again.
    const named = new RegExp(`\\b(${made.join('|')})\\b`);
    const walked = ['app', 'ui', 'pages', 'viewer'].map((dir) => (readdirSync(new URL(`../../src/${dir}/`, import.meta.url), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`));
    // The walk found code in each of the four: one file or more a directory.
    expect(walked.map((of) => of.length > 0)).toEqual([true, true, true, true]);
    const files = walked.flat();
    const naming = files.flatMap((f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8').split('\n').filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line) && named.test(line)).map((line) => `${f}: ${line.trim()}`));
    expect(naming).toEqual([]);
  });

  it('47. known limits of the mate, pinned as what the rule answers and not as what is wanted', async () => {
    // A copy of the own shapes drawn by hand is taken for them, wherever on the lattice the tab stands: 40 straight above its hook, too.
    expect(said(await found(hookAndRib({ x: -20, z: 43.15 })))).toEqual(SURE_PAIR);
    // A barb under DETECT_LIP (2) is no lip: a piece of the own tab's size with a barb of 1 is a mate (with a barb of 2 it is none, test 43).
    expect(said(await found(join(hooksApart([-20], own), lippedHook({ x0: 17.95, x1: 22.05, z0: 0.25, stem: 5.8, reach: 4.5, lip: 2, hang: 1 }))))).toEqual(SURE_PAIR);
    // On a wall with an own hook its mates count toward DETECT_MAX_PIECES: 499 pegs and an own hook are fitted, with a rib that is no mate too; with one mate more the wall is not, and nothing is said.
    const rib = shells([pegBox(30, 10, { w: 4.1, h: 12, reach: 4.5 })]);
    const mate = shells([pegBox(30, 10, { w: 4.1, ...OWN_TAB })]);
    const field = join(pegField(DETECT_MAX_PIECES - 1), lippedHook({ x0: 7.7, x1: 12.3, z0: 4, stem: 6.3, ...OWN_HOOK }));
    expect(said(await found(join(field, rib)))).toEqual({ tier: 'sure', confidence: 0.9, matched: DETECT_MAX_PIECES - 1, others: 2 });
    expect(await found(join(field, mate))).toBeNull();
    // A wall with no own hook has no mates and is capped as it was: a hook 10 deep and the same piece, and the piece with no hook at all.
    expect(said(await found(join(join(pegField(DETECT_MAX_PIECES - 1), lippedHook({ x0: 7.7, x1: 12.3, z0: 4, stem: 6.3 })), mate)))).toEqual({ tier: 'sure', confidence: 0.9, matched: DETECT_MAX_PIECES - 1, others: 2 });
    expect(said(await found(join(pegField(DETECT_MAX_PIECES), mate)))).toEqual({ tier: 'sure', confidence: 0.9, matched: DETECT_MAX_PIECES, others: 1 });
    // The cap stands before the hooks by themselves, too (test 41): an own hook with 499 pieces of the tab's shape off
    // its lattice is the hedged hook it was, and with 500 its wall is over the cap and nothing is said.
    const fins = (n: number) => join(withLippedHooks([{ x0: -102.3, x1: -97.7, z0: 46.85, stem: 6.3, ...OWN_HOOK }], 0, WIDE260), shells(Array.from({ length: n }, (_, k) => pegBox(-124 + 5 * (k % 50), -55 + 7 * Math.floor(k / 50), { w: 4.1, ...OWN_TAB }))));
    expect(said(await found(fins(DETECT_MAX_PIECES - 1)))).toEqual(HOOK(1, DETECT_MAX_PIECES - 1));
    expect(await found(fins(DETECT_MAX_PIECES))).toBeNull();
    // A mate has no vote in the way down, but its count can decide which set is answered, and that set's lips say the
    // way down or none. Two hooks 10 deep on one row; on another, 10 off their lattice, two own hooks whose lips are
    // opposed: the first pair is answered, with its way down. With a mate beside the opposed pair their set is three
    // and is answered, and its lips say no way down (as two opposed hooks alone say none: `hooksOpposed`).
    const rows = (tab: boolean) => join(withLippedHooks([{ x0: -92.3, x1: -87.7, z0: 26.85, stem: 6.3 }, { x0: -52.3, x1: -47.7, z0: 26.85, stem: 6.3 }, { x0: -32.3, x1: -27.7, z0: -13.15, stem: 6.3, ...OWN_HOOK }, { x0: 7.7, x1: 12.3, z0: -13.15, stem: 6.3, ...OWN_HOOK, rise: true }], 0, WIDE260), shells(tab ? [pegBox(50, -10, { w: 4.1, ...OWN_TAB })] : []));
    const [bare, mated] = [await found(rows(false)), await found(rows(true))];
    expect([said(bare), round4(bare?.down)]).toEqual([{ tier: 'sure', confidence: 0.75, matched: 2, others: 2 }, [0, 0, -1]]);
    expect([said(mated), mated?.down]).toEqual([{ tier: 'sure', confidence: 0.8, matched: 3, others: 2 }, null]);
  });
});
