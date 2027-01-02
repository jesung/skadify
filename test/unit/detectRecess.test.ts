// Finding the slots cut into a part (DESIGN §8.1, §11.2): the wall a part's own Multiconnect slots are cut into, or
// nothing. The numbers in the names are the R1c1 plan's acceptance items, and from 12 on R1c2a's (the rays bounded,
// the candidate axes, the order between walls, the basis given). Fixtures marked [own] are cut by multiconnect.ts's
// own `slotCut` or built by build.apply as the app builds them; those marked [third-party] are cut by
// test/fixtures/gen.ts from the published numbers written out, with nothing of src/systems. Every part is loaded
// through a session, so the mesh is the welded one the worker holds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectMounts } from '../../src/analysis/detectMount';
import { chosen, detectRecesses, recessWalls, slotsOn, type Budget, type RecessWall, type SlotTemplate, type WallAnswer } from '../../src/analysis/recess';
import { surfaceAt, wallLevels } from '../../src/analysis/surface';
import { triNormal } from '../../src/geom/contact';
import { NO_PACE, PACE_EVERY } from '../../src/geom/pace';
import { RECESS_MAX_FLOORS, RECESS_MAX_LOCAL, RECESS_MAX_TRIS, RECESS_MAX_WORK } from '../../src/geom/tolerances';
import { triData, type TriData } from '../../src/geom/triData';
import type { Body, ModelData, TriMesh, Vec3 } from '../../src/geom/types';
import type { FoundRecess, RecessSlot } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { BACKER_T, MULTICONNECT_PITCHES, SLOT_DEPTH, SLOT_HALF, SLOT_PARAMS, SLOT_R } from '../../src/systems/multiconnect';
import { SKADIS } from '../../src/systems/skadis';
import { createSession } from '../../src/workers/session';
import {
  bigMesh,
  binaryStl,
  channelHalf,
  facetedWithBall,
  gridCube,
  join,
  notchSlab,
  objFile,
  quartered,
  slab,
  slotFloorHeavier,
  slotHalf,
  slotWallThird,
  slotWithFlange,
  slotWithPeg,
  sphere,
  T_SLOT_HALF,
  translated,
  withOldHooks,
  withPocketsAt,
  withProfileSlot,
  withProfileSlotRough,
  withThirdPartyPegs,
  withThroughHoles,
} from '../fixtures/gen';
import { posed, POSES } from '../fixtures/zoo';
import { withMulticonnectBacker, withMulticonnectSlots, withSkadisHooks } from './mountFixtures';
import { plainParts } from './plainParts';
import type { M3 } from './rigid';

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
const DEG = Math.PI / 180;
const BACK: Vec3 = [0, -1, 0];
const UP: Vec3 = [0, 0, 1];
const angle = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;
const apart = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The slot the session looks for: skadify's own, over the tolerances the UI offers. */
const TEMPLATE: SlotTemplate = { half: SLOT_HALF, scale: [SLOT_PARAMS[0]?.min ?? 0, SLOT_PARAMS[0]?.max ?? 0], pitches: MULTICONNECT_PITCHES };

type Source = TriMesh | { mesh: TriMesh; bodies: Pick<Body, 'name' | 'triStart' | 'triCount'>[] };

/** The part as a session holds it: a mesh as a binary STL, bodies as an OBJ. */
async function loaded(source: Source): Promise<ModelData> {
  const [bytes, name] = 'bodies' in source ? [objFile(source.mesh, source.bodies), 'part.obj'] : [binaryStl(source), 'part.stl'];
  return createSession().load({ file: bytes.slice().buffer, name }, ctx);
}
/** The triangles of the included bodies, as the session's ops read them. */
const included = ({ bodies }: ModelData): Uint32Array => Uint32Array.from(bodies.flatMap((b) => (b.included ? Array.from({ length: b.triCount }, (_, k) => b.triStart + k) : [])));
const find = (model: ModelData): Promise<FoundRecess | null> => detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE);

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
const TILT: Vec3 = [17, 23, 5];
/** `mesh` turned as manifold's rotate(by) turns it. */
function tilted(mesh: TriMesh, by: Vec3): TriMesh {
  const [a, b, c] = [rotated([1, 0, 0], by), rotated([0, 1, 0], by), rotated([0, 0, 1], by)];
  const R: M3 = [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]];
  return posed(mesh, R, [0, 0, 0]);
}

/** The slots by where they are: along x, then y, then z. */
const sorted = (slots: readonly RecessSlot[]): RecessSlot[] => [...slots].sort((p, q) => p.at[0] - q.at[0] || p.at[1] - q.at[1] || p.at[2] - q.at[2]);

/** A 60 × 8 × 80 plate, wall n = −Y at d = 4, with one closed slot seated at (0, 20). */
const CLOSED_PLATE: Vec3 = [60, 8, 80];
/** Test 1's parts [own]: the seats (x, z) on the wall n = −Y at `d`, whether the slots run out of the lower edge, and
 *  the pitch said. The exit slots are on `slab` (100 × 20 × 60), their channels 41 long from seats at z = 10. */
const CUT: [name: string, seats: [number, number][], d: number, open: boolean, pitch: number | null, make: () => Promise<TriMesh>][] = [
  ['one closed', [[0, 20]], 4, false, null, () => withMulticonnectSlots([[0, 20]], { plate: CLOSED_PLATE })],
  ['one exit', [[0, 10]], 10, true, null, () => withMulticonnectSlots([[0, 10]], { below: 41 })],
  ['two at 25', [[-12.5, 10], [12.5, 10]], 10, true, 25, () => withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 })],
  ['two at 28', [[-14, 10], [14, 10]], 10, true, 28, () => withMulticonnectSlots([[-14, 10], [14, 10]], { below: 41 })],
  ['three at 25', [[-25, 10], [0, 10], [25, 10]], 10, true, 25, () => withMulticonnectSlots([[-25, 10], [0, 10], [25, 10]], { below: 41 })],
];
const FOUND: [name: string, seats: [number, number][], d: number, open: boolean, pitch: number | null, make: () => Promise<Source>, by: Vec3][] = [
  ...CUT.map(([name, ...rest]): (typeof FOUND)[number] => [name, ...rest, [0, 0, 0]]),
  ...CUT.map(([name, seats, d, open, pitch, make]): (typeof FOUND)[number] => [`${name}, tilted [${TILT}]`, seats, d, open, pitch, async () => tilted(await make(), TILT), TILT]),
  [
    'two at 25 on a two-body part',
    [[-12.5, 10], [12.5, 10]],
    10,
    true,
    25,
    async () => {
      const plate = await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 });
      const cube = translated(gridCube(1, 10), [90, 0, 0]);
      const n = plate.indices.length / 3;
      return { mesh: join(plate, cube), bodies: [{ name: 'Plate', triStart: 0, triCount: n }, { name: 'Box', triStart: n, triCount: cube.indices.length / 3 }] };
    },
    [0, 0, 0],
  ],
];

const LATTICE = SKADIS.lattice as Points;
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** `source` moved by R, then t, its bodies kept. */
const moved = (source: Source, R: M3, t: Vec3): Source => ('bodies' in source ? { mesh: posed(source.mesh, R, t), bodies: source.bodies } : posed(source, R, t));

/** The one slot of test 3's and test 8's parts, as it is expected. */
interface Want {
  at: Vec3;
  up: boolean;
  open: boolean;
  scale: number;
  length: number;
}
/** The published profile, written out in gen.ts and not read from multiconnect.ts. */
const PUBLISHED = slotHalf();
/** Test 3's parts [third-party]: one slot of the published profile cut by gen.ts's own literals into the −Y face of a
 *  plate 60 × 8 × 80 (n = −Y, d = 4), seated at (0, 20), its channel 25 long unless it is open. */
const MADE: [name: string, make: () => Promise<TriMesh>, want: Want][] = [
  ['the published profile, 32 segments a turn', () => withProfileSlot(PUBLISHED), { at: [0, -4, 20], up: true, open: false, scale: 1, length: 35.15 }],
  ['two detents', () => withProfileSlot(PUBLISHED, { detents: 2 }), { at: [0, -4, 20], up: true, open: false, scale: 1, length: 35.15 }],
  ['two detents of radius 1.0', () => withProfileSlot(PUBLISHED, { detents: 2, detentR: 1 }), { at: [0, -4, 20], up: true, open: false, scale: 1, length: 35.15 }],
  // The ramp's centre is 25 under the seat: the floor is 10.15 + 25 + 10.15 long, and the way up is towards the true end.
  ['closed with the on-ramp', () => withProfileSlot(PUBLISHED, { ramp: true }), { at: [0, -4, 20], up: true, open: false, scale: 1, length: 45.3 }],
  // Two true ends: no way up, and the slot is said at the floor's middle.
  ['closed with two true round ends', () => withProfileSlot(PUBLISHED, { round: true }), { at: [0, -4, 7.5], up: false, open: false, scale: 1, length: 45.3 }],
  ['1.075 across with the depth unscaled', () => withProfileSlot(slotHalf(1.075, 1)), { at: [0, -4, 20], up: true, open: false, scale: 1.075, length: 25 + 10.15 * 1.075 }],
  // The channel runs out of the plate's lower edge, 60 under the seat.
  ['open to the edge', () => withProfileSlot(PUBLISHED, { open: true }), { at: [0, -4, 20], up: true, open: true, scale: 1, length: 70.15 }],
  // The lower edge is a chevron of 30° and the channel runs out of its point, 30 · tan 30° under the edge's ends: the
  // floor is narrow at its tip as a round end's is, and nothing stands round it there.
  ['open to a pointed edge', () => withProfileSlot(PUBLISHED, { open: true, point: 30 }), { at: [0, -4, 20], up: true, open: true, scale: 1, length: 70.15 + 30 * Math.tan(30 * DEG) }],
];

/** Boxes that leave a pad 19 wide and 0.1 proud down each side of the plate's −Y face. */
const PADS: [Vec3, Vec3][] = [[[-30, -4.1, -40], [-11, 0, 40]], [[11, -4.1, -40], [30, 0, 40]]];
/** The published profile with a rib 4 wide left standing 3.15 tall along the floor's centre line. */
const RIB_HALF: [number, number][] = [[0, 0], [7.65, 0], [7.65, 0.438], [10.15, 2.938], [10.15, 4.15], [2, 4.15], [2, 1], [0, 1]];
/** The published profile with its mouth closed to a slit 7 wide by a lip 0.1 thick at the wall. */
const SLIT_HALF: [number, number][] = [[0, 0], [3.5, 0], [3.5, 0.1], [7.65, 0.1], [7.65, 0.438], [10.15, 2.938], [10.15, 4.15], [0, 4.15]];
/** Test 8's parts: the published slot on a part that has something else, each with its wall's offset. */
const AMONG: [name: string, make: () => Promise<TriMesh>, d: number, want: Want][] = [
  ['a peg standing on the slot wall', () => slotWithPeg(), 4, { at: [0, -4, 20], up: true, open: false, scale: 1, length: 35.15 }],
  ['a flange past the wall', () => slotWithFlange(), 4, { at: [0, -4, 20], up: true, open: false, scale: 1, length: 35.15 }],
  ['the slot wall third by area', () => slotWallThird(), 4, { at: [0, -4, 10], up: true, open: true, scale: 1, length: 50.15 }],
  ['the floor heavier than the face', () => slotFloorHeavier(), 4, { at: [0, -4, 8], up: true, open: true, scale: 1, length: 38.15 }],
  // Two pads 19 × 80 beside the slot stand 0.1 proud of the face it is cut into: 3 040 mm² against the 1 286 left of
  // the face. The floor is a slot's depth behind both, give the tolerance, and it is 4.15 behind the face.
  ['pads 0.1 proud of the wall and larger than what is left of it', () => withProfileSlot(PUBLISHED, { add: PADS }), 4, { at: [0, -4, 20], up: true, open: false, scale: 1, length: 35.15 }],
];

/** Why a part with something like a slot is silent, as far as the passes tell: nothing lies at a slot's depth behind
 *  a wall and faces as it does; or something does, and none of it is as wide and as deep as a slot; or a floor is,
 *  and the rays do not find the profile along it or round an end of it. */
type Why = 'no floor' | 'no width' | 'no profile';
async function whyNot(model: ModelData): Promise<Why | 'found'> {
  const { N, walls } = await recessWalls(model.mesh, included(model), TEMPLATE, NO_PACE);
  let [floors, band, slots] = [0, 0, 0];
  for (const { wall, floors: f, band: b } of walls) {
    [floors, band] = [floors + f.length, band + b.length];
    slots += (await slotsOn(model.mesh, N, wall, f, b, TEMPLATE, NO_PACE)).slots.length;
  }
  return slots > 0 ? 'found' : band > 0 ? 'no profile' : floors > 0 ? 'no width' : 'no floor';
}
/** Sites of the Skadis lattice on `slab`'s back: a row at z = 20 and the staggered row under it. */
const SKADIS_SITES: [number, number][] = [[-40, 20], [0, 20], [40, 20], [-20, 0], [20, 0]];
/** Test 7's parts made for it, each with why it is silent. On the plate of test 3 unless it is `slab`. */
const ALIKE: [name: string, why: Why, reason: string, make: () => Promise<TriMesh>][] = [
  ['the profile at 0.9', 'no floor', 'the wrong-template control: its floor is 3.735 deep, above the shallowest looked for', () => withProfileSlot(slotHalf(0.9))],
  ['the profile at 1.2', 'no floor', 'the wrong-template control: its floor is 4.98 deep, under the deepest looked for', () => withProfileSlot(slotHalf(1.2))],
  ['a straight channel 15.3 wide', 'no width', 'the floor is as wide as the mouth, not as the floor', () => withProfileSlot(channelHalf(15.3))],
  ['a straight channel 20.3 wide', 'no profile', 'no mouth narrower than the floor: the rays across hit at 10.15 at every depth', () => withProfileSlot(channelHalf(20.3))],
  ['a T-slot', 'no profile', 'the side steps out square: the ray across half way down the slope hits at 7.65', () => withProfileSlot(T_SLOT_HALF)],
  ['the profile at half depth', 'no floor', 'its floor is 2.075 deep', () => withProfileSlot(slotHalf(1, 0.5))],
  ['a rail open at both ends', 'no profile', 'no round end', () => withProfileSlot(PUBLISHED, { rail: true })],
  ['3 mm of straight profile', 'no profile', 'the stations 0.5 and 1.75 under the seat pass and no more', () => withProfileSlot(PUBLISHED, { length: 3 })],
  ['pockets 4.6 × 12 on the Skadis lattice', 'no floor', 'they are 6 deep', () => withPocketsAt(SKADIS_SITES)],
  ['the same pockets at a slot’s depth', 'no width', 'a floor 4.6 × 12', () => withPocketsAt(SKADIS_SITES, { depth: 4.15 })],
  ['a pocket 20.3 × 20.3 at a slot’s depth', 'no profile', 'no round end', () => withPocketsAt([[0, 0]], { w: 20.3, h: 20.3, depth: 4.15 })],
  ['Ø 5 holes 40 apart', 'no floor', 'through holes have no floor', () => withThroughHoles([[-20, 0], [20, 0]], 5)],
  ['Ø 12 holes 25 apart', 'no floor', 'through holes have no floor', () => withThroughHoles([[-12.5, 0], [12.5, 0]], 12)],
  ['Ø 12 holes 28 apart', 'no floor', 'through holes have no floor', () => withThroughHoles([[-14, 0], [14, 0]], 12)],
  ['a slot with a plate over its mouth', 'no profile', 'the ray up out of the mouth hits the plate', () => withProfileSlot(PUBLISHED, { open: true, cover: 2 })],
  // What the rays off the centre line and off the mouth's edge would pass: the centre line and the edge are looked at too.
  ['a rib along the floor’s centre line', 'no profile', 'the ray across from side to side, above a detent’s height, hits the rib', () => withProfileSlot(RIB_HALF, { open: true })],
  ['a strip 5 wide over the mouth’s centre line', 'no profile', 'the ray up the centre line hits the strip', () => withProfileSlot(PUBLISHED, { open: true, add: [[[-2.5, -4.6, -40], [2.5, -3.4, 40]]] })],
  ['the mouth closed to a slit 7 wide by a lip 0.1 thick', 'no profile', 'the ray up inside the mouth’s edge hits the lip', () => withProfileSlot(SLIT_HALF, { open: true })],
  // The ramp widens the mouth to about 9.1 above its centre, so the stations there fail: 14 leaves four that pass.
  ['an on-ramp 14 under the seat', 'no profile', 'four stations pass above the ramp’s widened mouth', () => withProfileSlot(PUBLISHED, { ramp: true, length: 14 })],
  // The band's edges: one step of the UI's tolerance outside it, by gen.ts's literals and by slotCut.
  ['the profile at 0.985', 'no width', 'the floor is 19.9955 wide, 0.1 under the narrowest looked for', () => withProfileSlot(slotHalf(0.985))],
  ['the profile at 1.08', 'no width', 'the floor is 21.924 wide, 0.1 over the widest looked for', () => withProfileSlot(slotHalf(1.08))],
  ['slotCut at 0.985 [own]', 'no width', 'as the profile at 0.985', () => withMulticonnectSlots([[0, 20]], { s: 0.985, plate: CLOSED_PLATE })],
  ['slotCut at 1.08 [own]', 'no width', 'as the profile at 1.08', () => withMulticonnectSlots([[0, 20]], { s: 1.08, plate: CLOSED_PLATE })],
];
/** Test 7's parts that the suites had before: a plain part, and parts whose connectors stand out of a wall. */
const ALIKE_BEFORE: typeof ALIKE = [
  ['notchSlab', 'no floor', 'the notch is not at a slot’s depth', async () => notchSlab()],
  ['withOldHooks', 'no width', 'faces of the hooks lie a slot’s depth under the slab’s top; none is as wide as a slot', async () => withOldHooks()],
  ['withSkadisHooks [own]', 'no width', 'as withOldHooks', () => withSkadisHooks()],
  ['withThirdPartyPegs', 'no floor', 'nothing lies at a slot’s depth', async () => withThirdPartyPegs()],
];
/** The accepted neighbour of each band edge among test 7's rows: the scale found, and the floor's length. */
const BESIDE: [name: string, make: () => Promise<TriMesh>, scale: number, length: number][] = [
  ['the profile at 0.99', () => withProfileSlot(slotHalf(0.99)), 0.99, 25 + 10.15 * 0.99],
  ['the profile at 1.075', () => withProfileSlot(slotHalf(1.075)), 1.075, 25 + 10.15 * 1.075],
  ['6.5 mm of straight profile', () => withProfileSlot(PUBLISHED, { length: 6.5 }), 1, 16.65],
  ['an on-ramp 15 under the seat', () => withProfileSlot(PUBLISHED, { ramp: true, length: 15 }), 1, 35.3],
];

/** Counts the reads of an array's elements. */
function counted<T extends Uint32Array | Float32Array>(array: T, read: () => void): T {
  return new Proxy(array, {
    get(target, key) {
      if (typeof key === 'string' && key.charCodeAt(0) >= 48 && key.charCodeAt(0) <= 57) read();
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
/** The plate of test 3 with its closed slot, and beside it a cube of 100 with `n` × `n` squares a face whose −Y face
 *  lies `behind` the slot's wall: 2 n² triangles at that depth that are no part of the slot. */
const besideGrid = async (n: number, behind: number): Promise<TriMesh> => join(await withProfileSlot(PUBLISHED), translated(gridCube(n), [100, 46 + behind, 0]));

/** The answer is one slot on the wall n = −Y at `d`, as `want` says, and its surface is what a click on that wall gives. */
async function expectOne(model: ModelData, d: number, want: Want, name: string): Promise<void> {
  const found = await find(model);
  expect(found, name).toMatchObject({ kind: 'slot', tier: 'sure', confidence: 0.9, pitch: null, others: 0 });
  if (!found) return;
  expect(found.surface.plane, name).toEqual({ n: BACK, d });
  expect(found.surface, name).toEqual(await surfaceAt(model.mesh, included(model), triOn(model.mesh, BACK, d), NO_PACE));
  expect(found.slots, name).toHaveLength(1);
  const slot = found.slots[0];
  if (!slot) return;
  expect(apart(slot.at, want.at), name).toBeLessThanOrEqual(0.05);
  expect(angle(slot.axis, UP), name).toBeLessThan(0.05);
  expect([slot.up, slot.open], name).toEqual([want.up, want.open]);
  expect(Math.abs(slot.scale - want.scale), name).toBeLessThanOrEqual(0.001);
  expect(slot.length, name).toBeCloseTo(want.length, 3);
}

/** The walls of `model` with floors, in `recessWalls`' order, and the mesh's `triData`. */
async function flooredOf(model: ModelData): Promise<{ N: TriData; at: RecessWall[] }> {
  const { N, walls } = await recessWalls(model.mesh, included(model), TEMPLATE, NO_PACE);
  return { N, at: walls.filter(({ floors }) => floors.length > 0) };
}
/** What `slotsOn` answers on one wall of `model`, with `budget` when one is given. */
const onWall = (model: ModelData, N: TriData, { wall, floors, band }: RecessWall, budget?: Budget): Promise<{ slots: RecessSlot[]; others: number }> =>
  slotsOn(model.mesh, N, wall, floors, band, TEMPLATE, NO_PACE, budget && { budget });
/** What the rays of each wall of `model` with floors take of a budget, in `recessWalls`' order: no wall spends it. */
async function costsOf(model: ModelData): Promise<number[]> {
  const { N, at } = await flooredOf(model);
  const costs: number[] = [];
  for (const wall of at) {
    const budget = { left: RECESS_MAX_WORK };
    await onWall(model, N, wall, budget);
    expect(budget.left).toBeGreaterThanOrEqual(0);
    costs.push(RECESS_MAX_WORK - budget.left);
  }
  return costs;
}
/** `slab` with two exit slots 25 apart [own]: test 1's 'two at 25'. */
const twoAt25 = (): Promise<TriMesh> => withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 });
const NOTHING = { slots: [], others: 0 };

describe('analysis/recess: the slots cut into a part (§8.1)', () => {
  // The plate each fixture gets: all four have an upright back (n = −Y, up +Z), so each gets the chamfered plate, whose
  // channels are cut off by the 45° chamfer 6 mm under the seats: a floor 20.3 × 20.3 with a round top, and 6 mm of
  // whole profile (the stations 0.5, 1.75, 3, 4.25 and 5.5 below the seat; from 6 on the mouth's lip is cut away).
  // The plate of a bed-face back (`whole`) does not occur among them and is not covered here.
  it.each([
    ['multiboard', 'slab', 25, 10],
    ['opengrid', 'slab', 28, 10],
    ['multiboard', 'binOnPlate', 25, 4],
    ['opengrid', 'binOnPlate', 28, 4],
  ] as const)('5. skadify’s own backer plate [own]: %s on %s', async (systemId, on, pitch, back) => {
    const model = await loaded(await withMulticonnectBacker(systemId, on));
    const found = await find(model);
    expect(found).toMatchObject({ kind: 'slot', tier: 'sure', confidence: 0.9, pitch, others: 0 });
    if (!found) return;
    // The wall is the board's face, BACKER_T past the back.
    expect(found.surface.plane.n).toEqual(BACK);
    expect(found.surface.plane.d).toBeCloseTo(back + BACKER_T, 4);
    expect(found.surface).toEqual(await surfaceAt(model.mesh, included(model), triOn(model.mesh, BACK, back + BACKER_T), NO_PACE));
    const slots = sorted(found.slots);
    expect(slots).toHaveLength(2);
    for (const slot of slots) {
      expect(slot.up).toBe(true);
      expect(slot.open).toBe(true);
      expect(angle(slot.axis, UP)).toBeLessThan(0.01);
      expect(slot.scale).toBeCloseTo(1, 3);
      // The square floor: as long as it is wide.
      expect(slot.length).toBeCloseTo(2 * SLOT_R, 3);
      expect(slot.at[1]).toBeCloseTo(-(back + BACKER_T), 4);
    }
    // One row, a whole number of pitches apart, about the part's middle.
    const [left, right]: [Vec3, Vec3] = [slots[0]?.at ?? [0, 0, 0], slots[1]?.at ?? [0, 0, 0]];
    expect(left[2]).toBeCloseTo(right[2], 4);
    expect(left[0]).toBeCloseTo(-right[0], 4);
    const steps = (right[0] - left[0]) / pitch;
    expect(steps).toBeCloseTo(Math.round(steps), 4);
    expect(Math.round(steps)).toBeGreaterThanOrEqual(1);

    // The floors are the only ones at a slot's depth, on the one wall that has any; both are slots.
    const { N, walls } = await recessWalls(model.mesh, included(model), TEMPLATE, NO_PACE);
    const floored = walls.filter(({ floors }) => floors.length > 0);
    expect(floored).toHaveLength(1);
    const at = floored[0];
    if (!at) return;
    expect(at.wall.d).toBeCloseTo(back + BACKER_T, 4);
    expect(await slotsOn(model.mesh, N, at.wall, at.floors, at.band, TEMPLATE, NO_PACE)).toEqual({ slots: found.slots, others: 0 });
    // Each floor lies SLOT_DEPTH behind the face.
    for (const t of at.floors) {
      for (let j = 0; j < 3; j++) expect(-(model.mesh.positions[3 * (model.mesh.indices[3 * t + j] ?? 0) + 1] ?? 0)).toBeCloseTo(back + BACKER_T - SLOT_DEPTH, 4);
    }
  });

  it.each(FOUND)('1. a slot cut by slotCut is found: %s [own]', async (_name, seats, d, open, pitch, make, by) => {
    const model = await loaded(await make());
    const found = await find(model);
    expect(found).toMatchObject({ kind: 'slot', tier: 'sure', confidence: 0.9, pitch, others: 0 });
    if (!found) return;
    const n = rotated(BACK, by);
    expect(angle(found.surface.plane.n, n)).toBeLessThan(0.01);
    expect(found.surface).toEqual(await surfaceAt(model.mesh, included(model), triOn(model.mesh, n, d), NO_PACE));
    expect(found.slots).toHaveLength(seats.length);
    for (const [x, z] of seats) {
      const seat = rotated([x, -d, z], by);
      const slot = found.slots.find(({ at }) => apart(at, seat) <= 0.05);
      expect(slot, `a slot at ${x}, ${z}`).toBeDefined();
      if (!slot) continue;
      expect(Math.abs(slot.scale - 1)).toBeLessThanOrEqual(0.01);
      expect(slot.open).toBe(open);
      expect(slot.up).toBe(true);
      expect(angle(slot.axis, rotated(UP, by))).toBeLessThan(0.05);
      // The floor: the round top's radius above the seat, and the channel below it (25 closed; 41 cut off by the
      // slab's lower edge, 40 under the seat).
      expect(slot.length).toBeCloseTo(SLOT_R + (open ? 40 : 25), 3);
    }
  });

  it('2. every tolerance the UI offers [own]', async () => {
    const [tolerance] = SLOT_PARAMS;
    if (!tolerance) throw new Error('no slot tolerance');
    const scales = Array.from({ length: Math.round((tolerance.max - tolerance.min) / tolerance.step) + 1 }, (_, k) => Math.round((tolerance.min + k * tolerance.step) * 1e6) / 1e6);
    expect(scales).toHaveLength(18);
    expect([scales[0], scales[17]]).toEqual([0.99, 1.075]);
    for (const s of scales) {
      const found = await find(await loaded(await withMulticonnectSlots([[0, 20]], { s, plate: CLOSED_PLATE })));
      expect(found, `s ${s}`).toMatchObject({ kind: 'slot', tier: 'sure', pitch: null, others: 0 });
      expect(found?.slots, `s ${s}`).toHaveLength(1);
      const slot = found?.slots[0];
      if (!slot) continue;
      expect(Math.abs(slot.scale - s), `s ${s}`).toBeLessThanOrEqual(0.001);
      expect(apart(slot.at, [0, -4, 20]), `s ${s}`).toBeLessThanOrEqual(0.05);
      expect([slot.up, slot.open], `s ${s}`).toEqual([true, false]);
    }
  });
  it.each(MADE)('3. another maker’s slot [third-party]: %s', async (name, make, want) => {
    await expectOne(await loaded(await make()), 4, want, name);
  });

  it('a round end of few segments [third-party]: found where the end rays meet it within tolerance, its seat read from the tip', async () => {
    // The end's centre is one half-width in from the floor's tip, and the end rays look along the axis and 45° either
    // side of it. Where a corner of the end lies on each ray the end is exact, down to 8 segments a turn; where a flat
    // lies across the axis (a half turn of an odd number of flats) the tip is the flat's middle and the seat is read
    // low by the flat's sagitta; where a flat's middle lies on a 45° ray and its sagitta is over the tolerance, the
    // end is not a round end of the profile and the slot is silent (12 segments: 10.15 · (1 − cos 15°) = 0.35).
    const seatOf = async (segments: number): Promise<number | null> => {
      const found = await find(await loaded(await withProfileSlot(PUBLISHED, { segments })));
      expect(found?.slots.length ?? 1, `${segments} segments`).toBe(1);
      return found?.slots[0] ? Math.round(1e3 * (found.slots[0].at[2] ?? 0)) / 1e3 : null;
    };
    expect(await seatOf(8)).toBe(20);
    expect(await seatOf(12)).toBeNull();
    expect(await seatOf(16)).toBe(20);
    expect(await seatOf(18)).toBe(19.846);
    expect(20 - 10.15 * (1 - Math.cos(Math.PI / 18))).toBeCloseTo(19.846, 3);
    expect(await seatOf(20)).toBe(20);
    expect(await seatOf(30)).toBe(19.944);
    expect(await seatOf(64)).toBe(20);
  });

  it('a pitch is said only on a measurement [own]: two slots on one line have none, whatever the template’s pitches', async () => {
    // Seats at (0, 40) and (0, −10) on a plate 60 × 20 × 120, both closed: nothing is measured across the axis.
    const model = await loaded(await withMulticonnectSlots([[0, 40], [0, -10]], { below: 20, plate: [60, 20, 120] }));
    for (const pitches of [[25], [28], MULTICONNECT_PITCHES]) {
      const found = await detectRecesses(model.mesh, included(model), { ...TEMPLATE, pitches }, NO_PACE);
      expect(found?.slots, `${pitches}`).toHaveLength(2);
      expect(found?.pitch, `${pitches}`).toBeNull();
    }
    // Beside it, two slots 25 apart across the axis: said by a template that has that pitch alone.
    const apart25 = await loaded(await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 }));
    expect((await detectRecesses(apart25.mesh, included(apart25), { ...TEMPLATE, pitches: [25] }, NO_PACE))?.pitch).toBe(25);
    expect((await detectRecesses(apart25.mesh, included(apart25), { ...TEMPLATE, pitches: [28] }, NO_PACE))?.pitch).toBeNull();
  });

  it('4. every pose gives the same answer', async () => {
    const parts: [string, () => Promise<Source>][] = [
      ...FOUND.filter(([, , , , , , by]) => by.every((deg) => deg === 0)).map(([name, , , , , make]): [string, () => Promise<Source>] => [`${name} [own]`, make]),
      ...MADE.map(([name, make]): [string, () => Promise<Source>] => [`${name} [third-party]`, make]),
    ];
    let cases = 0;
    for (const [name, make] of parts) {
      const source = await make();
      const natural = await find(await loaded(source));
      expect(natural, name).not.toBeNull();
      if (!natural) continue;
      for (const { name: pose, R, t } of POSES) {
        const label = `${name}, ${pose}`;
        const turn = (v: Vec3): Vec3 => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];
        const found = await find(await loaded(moved(source, R, t)));
        expect(found, label).toMatchObject({ kind: 'slot', tier: 'sure', confidence: 0.9, pitch: natural.pitch, others: 0 });
        if (!found) continue;
        // The same wall, moved with the part.
        const n = turn(natural.surface.plane.n);
        expect(angle(found.surface.plane.n, n), label).toBeLessThan(0.01);
        expect(Math.abs(found.surface.plane.d - (natural.surface.plane.d + dot(n, t))), label).toBeLessThan(0.01);
        // And the same slots on it.
        expect(found.slots, label).toHaveLength(natural.slots.length);
        for (const slot of natural.slots) {
          const [at, axis] = [turn(slot.at), turn(slot.axis)];
          const twin = found.slots.find((other) => apart(other.at, [at[0] + t[0], at[1] + t[1], at[2] + t[2]]) <= 0.05);
          expect(twin, label).toBeDefined();
          if (!twin) continue;
          // A slot with no way up has its axis either way round: it is the frame's to say.
          const flip = !slot.up && dot(twin.axis, axis) < 0 ? -1 : 1;
          expect(angle(twin.axis, [flip * axis[0], flip * axis[1], flip * axis[2]]), label).toBeLessThan(0.05);
          expect([twin.up, twin.open], label).toEqual([slot.up, slot.open]);
          expect(Math.abs(twin.scale - slot.scale), label).toBeLessThanOrEqual(0.001);
          expect(Math.abs(twin.length - slot.length), label).toBeLessThanOrEqual(0.01);
        }
        cases++;
      }
    }
    expect(cases).toBe(6 * (6 + 8));
  });

  it('6. nothing on a part without a slot: every part, every pose', async () => {
    const parts = await plainParts();
    let cases = 0;
    // The parts with anything at a slot's depth behind a wall that faces as the wall does, and those with a floor group
    // that is counted: none of either.
    const floored: string[] = [];
    const others: string[] = [];
    for (const [name, mesh] of parts) {
      for (const pose of POSES) {
        expect(await find(await loaded(posed(mesh, pose.R, pose.t))), `${name}, ${pose.name}`).toBeNull();
        cases++;
      }
      // And by a margin, as made: on every candidate wall, no slot and no floor group counted.
      const model = await loaded(mesh);
      const { N, walls } = await recessWalls(model.mesh, included(model), TEMPLATE, NO_PACE);
      for (const { wall, floors, band } of walls) {
        const on = await slotsOn(model.mesh, N, wall, floors, band, TEMPLATE, NO_PACE);
        expect(on.slots, name).toEqual([]);
        if (floors.length > 0 && !floored.includes(name)) floored.push(name);
        if (on.others !== 0 && !others.includes(name)) others.push(name);
      }
    }
    expect(cases).toBe(6 * 53);
    expect(others).toEqual([]);
    expect(floored).toEqual([]);
  });

  it('7. look-alikes stay silent', async () => {
    for (const [name, why, reason, make] of [...ALIKE, ...ALIKE_BEFORE]) {
      const model = await loaded(await make());
      expect(await find(model), `${name}: ${reason}`).toBeNull();
      expect(await whyNot(model), `${name}: ${reason}`).toBe(why);
    }
    // Each band edge beside its accepted neighbour: one step of the tolerance inside the band, 6.5 mm of straight
    // profile against 3 (the stations 0.5 to 5.5 under the seat pass: a run of 5.0 against the 4.5 asked), and an
    // on-ramp 15 under the seat against 14.
    for (const [name, make, scale, length] of BESIDE) {
      await expectOne(await loaded(await make()), 4, { at: [0, -4, 20], up: true, open: false, scale, length }, name);
    }
    // The plate over the mouth stands beside test 3's slot open to the edge, which is the same part without it.
  });

  it('8. a slot is found whatever else the part has', async () => {
    for (const [name, make, d, want] of AMONG) await expectOne(await loaded(await make()), d, want, name);

    // The slot wall third by area is not among its direction's two heaviest levels: it is looked at as the outermost.
    const third = await loaded(await slotWallThird());
    const tris = included(third);
    const { levels, outer, levelOfTri } = await wallLevels(third.mesh, tris, await triData(third.mesh, NO_PACE), NO_PACE);
    const levelAt = (d: number): number => levelOfTri[tris.indexOf(triOn(third.mesh, BACK, d))] ?? -1;
    const backs = levels.filter((level) => angle([level.normal[0] / Math.hypot(...level.normal), level.normal[1] / Math.hypot(...level.normal), level.normal[2] / Math.hypot(...level.normal)], BACK) < 0.1);
    expect(backs.map((level) => level.id)).toEqual([levelAt(-2), levelAt(1)]);
    expect(backs.map((level) => Math.round(level.area))).toEqual([4200, 3600]);
    expect(outer.find((level) => level.id === levelAt(4))?.area).toBeLessThan(1800);

    // The floor heavier than the face: the face is the lighter of its direction's two levels.
    const heavy = await loaded(await slotFloorHeavier());
    const all = included(heavy);
    const heavyLevels = await wallLevels(heavy.mesh, all, await triData(heavy.mesh, NO_PACE), NO_PACE);
    const face = heavyLevels.levelOfTri[all.indexOf(triOn(heavy.mesh, BACK, 4))] ?? -1;
    const floor = heavyLevels.levelOfTri[all.indexOf(triOn(heavy.mesh, BACK, 4 - 4.15))] ?? -1;
    const [faceAt, floorAt] = [heavyLevels.levels.findIndex((level) => level.id === face), heavyLevels.levels.findIndex((level) => level.id === floor)];
    expect(floorAt).toBeGreaterThanOrEqual(0);
    expect(faceAt).toBe(floorAt + 1);

    // A wall flat only to tolerance: its vertices lie up to 0.03 either side of y = −4, and the slot is found on the
    // plane through the highest of them, its floor 4.18 behind that.
    const rough = await loaded(await withProfileSlotRough());
    const found = await find(rough);
    expect(found).toMatchObject({ kind: 'slot', tier: 'sure', pitch: null, others: 0 });
    expect(angle(found?.surface.plane.n ?? UP, BACK)).toBeLessThan(0.1);
    expect(found?.surface.plane.d).toBeGreaterThan(4.029);
    expect(found?.surface.plane.d).toBeLessThan(4.04);
    expect(found?.slots).toHaveLength(1);
    const slot = found?.slots[0];
    expect(apart(slot?.at ?? [0, 0, 0], [0, -4, 20])).toBeLessThanOrEqual(0.05);
    expect([slot?.up, slot?.open]).toEqual([true, false]);
    expect(Math.abs((slot?.scale ?? 0) - 1)).toBeLessThanOrEqual(0.001);
  });

  it('9. the scan for what stands out is unmoved', async () => {
    // Every fixture made for this find has nothing standing on a wall that the scan takes for a connector.
    const fresh: [string, () => Promise<Source>][] = [
      ...FOUND.map(([name, , , , , make]): [string, () => Promise<Source>] => [name, make]),
      ...(['multiboard', 'opengrid'] as const).flatMap((system) => (['slab', 'binOnPlate'] as const).map((on): [string, () => Promise<Source>] => [`${system} backer on ${on}`, () => withMulticonnectBacker(system, on)])),
      ...MADE.map(([name, make]): [string, () => Promise<Source>] => [name, make]),
      ...ALIKE.map(([name, , , make]): [string, () => Promise<Source>] => [name, make]),
      ...BESIDE.map(([name, make]): [string, () => Promise<Source>] => [name, make]),
      ...AMONG.map(([name, make]): [string, () => Promise<Source>] => [name, make]),
      ['a wall flat only to tolerance', () => withProfileSlotRough()],
    ];
    expect(fresh).toHaveLength(11 + 4 + 8 + 23 + 4 + 5 + 1);
    for (const [name, make] of fresh) {
      const model = await loaded(await make());
      expect(await detectMounts(model.mesh, included(model), LATTICE, NO_PACE), name).toBeNull();
    }
  });

  it('10. only included triangles, the same answer twice, paced, no manifold', async () => {
    // The slots are the Plate's: with it left out there is only the cube.
    const plate = await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 });
    const cube = translated(gridCube(1, 10), [90, 0, 0]);
    const n = plate.indices.length / 3;
    const session = createSession();
    const both = await session.load({ file: objFile(join(plate, cube), [{ name: 'Plate', triStart: 0 }, { name: 'Box', triStart: n }]).slice().buffer, name: 'part.obj' }, ctx);
    const once = await find(both);
    expect(once?.slots).toHaveLength(2);
    expect(await find(both)).toEqual(once);
    await session.setBodies({ included: [false, true] }, ctx);
    const boxOnly = session.current() as ModelData;
    expect(included(boxOnly)).toHaveLength(12);
    expect(await find(boxOnly)).toBeNull();
    await session.setBodies({ included: [true, false] }, ctx);
    const plateOnly = session.current() as ModelData;
    expect(included(plateOnly)).toHaveLength(n);
    expect((await find(plateOnly))?.slots).toEqual(once?.slots);

    // Each pass paces at least once per PACE_EVERY triangles, and between two paces the find visits at most PACE_EVERY
    // of the included triangles and reads the corners of at most PACE_EVERY triangles, once for each wall that faces
    // as they do. Counted on a detented slot of 36 segments a turn with every triangle cut in sixteen (5 248
    // triangles, some 4 500 of them round the floor), and beside it a cube whose −Y face, 5 000 triangles, lies at the
    // floor's depth: a floor group of its own and of the band. So the passes, the grouping of the floors, the band's
    // measuring and every ray run past PACE_EVERY. Two walls face −Y, the plate's and the cube's: in the floor pass a
    // triangle of the cube's face has its three corners read for the first and one, which fails, for the second.
    const fine = await loaded(join(quartered(await withProfileSlot(PUBLISHED, { detents: 2, segments: 36 }), 2), translated(gridCube(50), [100, 46 + 4.15, 0])));
    const reads = { tris: 0, corners: 0 };
    const most = { tris: 0, corners: 0 };
    const total = { tris: 0, corners: 0, paces: 0 };
    const stretch = async (): Promise<void> => {
      for (const key of ['tris', 'corners'] as const) {
        most[key] = Math.max(most[key], reads[key]);
        total[key] += reads[key];
        reads[key] = 0;
      }
      total.paces++;
    };
    const mesh = { positions: fine.mesh.positions, indices: counted(fine.mesh.indices, () => void reads.corners++) };
    const { N, walls } = await recessWalls(mesh, counted(included(fine), () => void reads.tris++), TEMPLATE, stretch);
    const pacesOfWalls = total.paces;
    const back = walls.filter(({ floors }) => floors.length > 0);
    expect(back.map(({ floors, band }) => [floors.length, band.length])).toEqual([[1520 + 5000, 4784 + 5000 + 8 * 50]]);
    const on = back[0] && (await slotsOn(mesh, N, back[0].wall, back[0].floors, back[0].band, TEMPLATE, stretch));
    await stretch();
    expect(on?.slots).toHaveLength(1);
    expect(on?.slots).toEqual((await find(fine))?.slots);
    expect(on?.others).toBe(1);
    expect(included(fine)).toHaveLength(5248 + 30_000);
    expect(most.tris).toBeLessThanOrEqual(PACE_EVERY);
    expect(most.corners).toBeLessThanOrEqual(4 * PACE_EVERY);
    // The reads bound the loops that read the mesh. The loops over what the find gathered itself (the floors' groups,
    // their members and edges, and the choice of a floor's triangles from the band's) read neither array, so the paces
    // are counted, in `recessWalls` and after it: one pace fewer anywhere and a count falls.
    expect([pacesOfWalls, total.paces - pacesOfWalls]).toEqual([77, 224]);
    // The find itself paces once more for each wall with floors, between those of its parts: the walls', the slots' on
    // the one wall with floors (the 224 less the one that closes the count above) and the fit's of the wall answered.
    const counting = (count: { paces: number }) => async (): Promise<void> => void count.paces++;
    const [whole, fit] = [{ paces: 0 }, { paces: 0 }];
    const answer = await detectRecesses(fine.mesh, included(fine), TEMPLATE, counting(whole));
    await surfaceAt(fine.mesh, included(fine), triOn(fine.mesh, BACK, 4), counting(fit));
    expect(answer?.surface.plane).toEqual({ n: BACK, d: 4 });
    expect(whole.paces).toBe(77 + 223 + back.length + fit.paces);
    // Not for want of reading: the passes over the included triangles (two to level them, the floors, the band, and
    // the walls' own for their offsets), and each ray tried against the triangles round the floor.
    expect(total.tris).toBeGreaterThan(3 * 35_248 + PACE_EVERY);
    expect(total.corners).toBeGreaterThan(50 * PACE_EVERY);
    // A ray paces twice: its triangles are more than PACE_EVERY.
    expect(total.paces).toBeGreaterThan(140);

    // A pace that throws ends the call, wherever it falls: in the passes, in the grouping, among the rays, in the fit
    // of the wall found.
    for (const [name, make] of [['two at 25', async () => plate], ['the on-ramp', () => withProfileSlot(PUBLISHED, { ramp: true })], ['a look-alike', () => withProfileSlot(T_SLOT_HALF)]] as const) {
      const part = await loaded(await make());
      let count = 0;
      await detectRecesses(part.mesh, included(part), TEMPLATE, async () => void count++);
      expect(count, name).toBeGreaterThan(30);
      for (let k = 1; k <= count; k++) {
        let calls = 0;
        const pace = async (): Promise<void> => {
          if (++calls === k) throw new Error('cancelled');
        };
        await expect(detectRecesses(part.mesh, included(part), TEMPLATE, pace), `${name}, pace ${k}`).rejects.toThrow('cancelled');
      }
    }

    // It can run unasked only because it holds no manifold call (§4.4): nothing of manifold-3d, src/build or src/systems
    // is imported, and src/rpc gives it types only. The scan's own list is as it was.
    const importsOf = (file: string): { type: boolean; from: string }[] => {
      const source = readFileSync(new URL(`../../src/analysis/${file}`, import.meta.url), 'utf8');
      expect(source).not.toMatch(/\bimport\(/);
      return [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gm)].map((m) => ({ type: m[1] !== undefined, from: m[2] ?? '' }));
    };
    const imports = importsOf('recess.ts');
    expect(imports.map((i) => i.from)).toEqual(['../geom/bvh', '../geom/hull', '../geom/pace', '../geom/tolerances', '../geom/triData', '../geom/types', '../rpc/protocol', './detectMount', './standsOn', './surface']);
    expect(imports.filter((i) => /manifold|\/build\/|\/systems\//.test(i.from))).toEqual([]);
    expect(imports.filter((i) => i.from.includes('/rpc/')).every((i) => i.type)).toBe(true);
    expect(importsOf('detectMount.ts').map((i) => i.from)).toEqual(['../geom/pace', '../geom/tolerances', '../geom/triData', '../geom/types', '../rpc/protocol', '../systems/lattice', './surface']);
  });

  it('11. limits', async () => {
    // Parts with many faces and nothing like a slot: silent, and the work is five passes over the triangles at most (their
    // normals, two to level them, the walls' offsets and the floors) and no more: no band, no group, no ray.
    for (const [name, mesh] of [['facetedWithBall', facetedWithBall()], ['sphere', await sphere()], ['bigMesh(2000)', await bigMesh(2000)]] as const) {
      const model = await loaded(mesh);
      const tris = included(model);
      let paces = 0;
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, async () => void paces++), name).toBeNull();
      const { walls } = await recessWalls(model.mesh, tris, TEMPLATE, NO_PACE);
      expect(walls.length, name).toBeLessThanOrEqual(36);
      expect(walls.reduce((sum, { band }) => sum + band.length, 0), name).toBe(0);
      expect(paces, name).toBeLessThanOrEqual(5 * Math.ceil(tris.length / PACE_EVERY) + 4);
    }

    // RECESS_MAX_TRIS: a wall with more triangles at a slot's depth behind it, or more between it and its floors, is
    // left, its slot with it. Beside the slot stands a fine face at the floor's depth: its triangles are floor
    // triangles of the slot's wall and, as the floors are, of the band, with the first row of the cube's four sides.
    expect(RECESS_MAX_TRIS).toBe(50_000);
    const counts = async (model: ModelData): Promise<[floors: number, band: number][]> =>
      (await recessWalls(model.mesh, included(model), TEMPLATE, NO_PACE)).walls.filter(({ floors }) => floors.length > 0).map(({ floors, band }) => [floors.length, band.length]);
    const SLOT = { slots: [{ up: true, open: false }] };
    const under = await loaded(await besideGrid(155, 4.15));
    expect(await counts(under)).toEqual([[17 + 2 * 155 * 155, 139 + 2 * 155 * 155 + 8 * 155]]);
    expect(139 + 2 * 155 * 155 + 8 * 155).toBe(49_429);
    // The fine face is a floor group of its own, and no slot.
    expect(await find(under)).toMatchObject({ ...SLOT, others: 1 });
    // One square more a side: the floors are under the cap, the band is 59 over it.
    const bandOver = await loaded(await besideGrid(156, 4.15));
    expect([17 + 2 * 156 * 156, 139 + 2 * 156 * 156 + 8 * 156]).toEqual([48_689, 50_059]);
    expect(await counts(bandOver)).toEqual([]);
    expect(await find(bandOver)).toBeNull();
    // And with the floors themselves over the cap.
    const floorsOver = await loaded(await besideGrid(159, 4.15));
    expect(17 + 2 * 159 * 159).toBe(50_579);
    expect(await counts(floorsOver)).toEqual([]);
    expect(await find(floorsOver)).toBeNull();
    // The fine face 2 behind the wall is of the band only, with the four rows of the cube's sides that reach the band.
    const shallow = await loaded(await besideGrid(150, 2));
    expect(await counts(shallow)).toEqual([[17, 139 + 2 * 150 * 150 + 4 * 8 * 150]]);
    expect(139 + 2 * 150 * 150 + 4 * 8 * 150).toBe(49_939);
    expect(await find(shallow)).toMatchObject({ ...SLOT, others: 0 });
    expect(139 + 2 * 151 * 151 + 4 * 8 * 151).toBe(50_573);
    expect(await find(await loaded(await besideGrid(151, 2)))).toBeNull();

    // RECESS_MAX_LOCAL: a floor with more triangles round it than the rays may be tried against is no slot. The slot of
    // test 3 with every triangle cut in sixteen has 2 192 of them and is found; cut in sixty-four it has more than the cap.
    expect(RECESS_MAX_LOCAL).toBe(5000);
    const plain = await withProfileSlot(PUBLISHED);
    const sixteen = await loaded(quartered(plain, 2));
    expect(await counts(sixteen)).toEqual([[17 * 16, 2192]]);
    expect(await find(sixteen)).toMatchObject({ ...SLOT, others: 0 });
    const sixtyFour = await loaded(quartered(plain, 3));
    expect(await counts(sixtyFour)).toEqual([[17 * 64, 8704]]);
    expect(await find(sixtyFour)).toBeNull();
    expect(await whyNot(sixtyFour)).toBe('no profile');

    // RECESS_MAX_FLOORS: the floor groups of a wall after the 64th are not looked at, nor counted. `slab` with pockets
    // 2 × 2 at a slot's depth, 8 apart.
    expect(RECESS_MAX_FLOORS).toBe(64);
    const sites = Array.from({ length: 66 }, (_, k): [number, number] => [-40 + 8 * (k % 11), -20 + 8 * Math.floor(k / 11)]);
    for (const [pockets, counted] of [[63, 63], [64, 64], [66, 64]] as const) {
      const model = await loaded(await withPocketsAt(sites.slice(0, pockets), { w: 2, h: 2, depth: 4.15 }));
      const { N, walls } = await recessWalls(model.mesh, included(model), TEMPLATE, NO_PACE);
      const floored = walls.filter(({ floors }) => floors.length > 0);
      expect(floored.map(({ floors }) => floors.length), `${pockets} pockets`).toEqual([2 * pockets]);
      const at = floored[0];
      if (at) expect(await slotsOn(model.mesh, N, at.wall, at.floors, at.band, TEMPLATE, NO_PACE), `${pockets} pockets`).toEqual({ slots: [], others: counted });
      expect(await find(model), `${pockets} pockets`).toBeNull();
    }
  });
  it('12. the rays are bounded', async () => {
    // A T-slot with a round top fails at every station, so its floor is tried along its whole length: 25, 400 and
    // 2 000 under the seat. No more than RECESS_MAX_STATIONS are tried, so the longest takes what the 400 takes (7 074
    // each as built, 6 026 at 25); without the bound they take 84 626 and 419 986.
    const taken: number[] = [];
    for (const [length, plate, at] of [[25, [60, 8, 80], [0, 20]], [400, [60, 8, 480], [0, 220]], [2000, [60, 8, 2100], [0, 1030]]] as const) {
      const model = await loaded(await withProfileSlot(T_SLOT_HALF, { length, plate: [...plate], at }));
      const { N, at: floored } = await flooredOf(model);
      expect(floored, `${length}`).toHaveLength(1);
      const budget = { left: RECESS_MAX_WORK };
      for (const wall of floored) expect(await onWall(model, N, wall, budget), `${length}`).toEqual({ slots: [], others: 1 });
      expect(budget.left, `${length}`).toBeGreaterThanOrEqual(0);
      taken.push(RECESS_MAX_WORK - budget.left);
      expect(await find(model), `${length}`).toBeNull();
    }
    expect(taken[0]).toBeGreaterThan(0);
    expect(taken[2]).toBe(taken[1]);
    expect(taken[1]).toBeLessThan(2 * (taken[0] ?? 0));

    // Every part of tests 1, 3 and 8 answers under a budget what it answers without one, and takes under a tenth of it.
    const parts: [string, () => Promise<Source>][] = [
      ...FOUND.map(([name, , , , , make]): [string, () => Promise<Source>] => [name, make]),
      ...MADE.map(([name, make]): [string, () => Promise<Source>] => [name, make]),
      ...AMONG.map(([name, make]): [string, () => Promise<Source>] => [name, make]),
      ['a wall flat only to tolerance', () => withProfileSlotRough()],
    ];
    expect(parts).toHaveLength(11 + 8 + 5 + 1);
    let most = 0;
    for (const [name, make] of parts) {
      const model = await loaded(await make());
      const { N, at } = await flooredOf(model);
      expect(at.length, name).toBeGreaterThan(0);
      const budget = { left: RECESS_MAX_WORK };
      for (const wall of at) expect(await onWall(model, N, wall, budget), name).toEqual(await onWall(model, N, wall));
      expect(RECESS_MAX_WORK - budget.left, name).toBeLessThan(RECESS_MAX_WORK / 10);
      most = Math.max(most, RECESS_MAX_WORK - budget.left);
    }
    // The dearest of them as built, three exit slots tilted, takes 126 725.
    expect(most).toBeLessThan(RECESS_MAX_WORK / 100);
  });

  it('13. a spent budget is no slot, wherever it runs out', async () => {
    const model = await loaded(await twoAt25());
    const { N, at: floored } = await flooredOf(model);
    expect(floored).toHaveLength(1);
    const at = floored[0] as RecessWall;
    // The cost: what the rays of the wall's two slots take.
    const b = { left: RECESS_MAX_WORK };
    const both = await onWall(model, N, at, b);
    expect(both.slots).toHaveLength(2);
    expect(both.slots.every((slot) => slot.open)).toBe(true);
    const S = RECESS_MAX_WORK - b.left;
    expect(S).toBeGreaterThan(20_000);
    // Exactly enough: the same answer, and nothing left.
    const exact = { left: S };
    expect(await onWall(model, N, at, exact)).toEqual(both);
    expect(exact.left).toBe(0);
    // One short. The last ray charged is the wall's last: the second slot's ray out of its straight end (`open`),
    // after the first slot was found whole and every station of the second had passed. A ray read as clear there would
    // answer two open slots, and a wall that kept what it had would answer one.
    const short = { left: S - 1 };
    expect(await onWall(model, N, at, short)).toEqual(NOTHING);
    expect(short.left).toBeLessThan(0);
    // Anywhere between: among the first slot's ends and stations, at its own `open` ray, among the second slot's.
    for (let k = 0; k < 16; k++) {
      const mid = { left: Math.round(1000 + (k * (S - 1 - 1000)) / 15) };
      const label = `a budget of ${mid.left}`;
      expect(await onWall(model, N, at, mid), label).toEqual(NOTHING);
      expect(mid.left, label).toBeLessThan(0);
    }
    const least = { left: 1000 };
    expect(await onWall(model, N, at, least)).toEqual(NOTHING);
    expect(least.left).toBeLessThan(0);

    // Only its own: a pace that throws inside `slotsOn` with a budget ends the call as it does without one.
    let count = 0;
    await slotsOn(model.mesh, N, at.wall, at.floors, at.band, TEMPLATE, async () => void count++, { budget: { left: S } });
    expect(count).toBeGreaterThan(30);
    for (let k = 1; k <= count; k++) {
      let calls = 0;
      const pace = async (): Promise<void> => {
        if (++calls === k) throw new Error('cancelled');
      };
      await expect(slotsOn(model.mesh, N, at.wall, at.floors, at.band, TEMPLATE, pace, { budget: { left: S } }), `pace ${k}`).rejects.toThrow('cancelled');
    }
  });

  it('14. a find that runs out answers null, never the walls before it', async () => {
    const budgeted = (model: ModelData, left: number): Promise<FoundRecess | null> => detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE, { budget: { left } });
    const two = await loaded(await twoAt25());
    const [S, ...rest] = await costsOf(two);
    expect(rest).toEqual([]);
    if (S === undefined) throw new Error('no wall with floors');
    const found = await find(two);
    expect(found?.slots).toHaveLength(2);
    expect(await budgeted(two, 1000)).toBeNull();
    expect(await budgeted(two, S)).toEqual(found);
    expect(await budgeted(two, S - 1)).toBeNull();
    // The caller's own budget is the one spent.
    const own = { left: S + 7 };
    expect(await detectRecesses(two.mesh, included(two), TEMPLATE, NO_PACE, { budget: own })).toEqual(found);
    expect(own.left).toBe(7);

    // Two walls that each answer the slot: the pads 0.1 proud of the face and the face itself (test 8's part), the
    // pads' level first.
    const pads = await loaded(await withProfileSlot(PUBLISHED, { add: PADS }));
    const { N, at } = await flooredOf(pads);
    expect(at.map(({ wall }) => Math.round(wall.area))).toEqual([3040, 1286]);
    for (const wall of at) expect((await onWall(pads, N, wall)).slots).toHaveLength(1);
    const [c1, c2] = await costsOf(pads);
    if (c1 === undefined || c2 === undefined) throw new Error('not two walls with floors');
    const C = c1 + c2;
    const face = await find(pads);
    expect(face?.surface.plane).toEqual({ n: BACK, d: 4 });
    expect(await budgeted(pads, C)).toEqual(face);
    // The last wall runs out: the first wall's slot is not answered.
    expect(await budgeted(pads, C - 1)).toBeNull();
    // The first wall found its slot whole and the second wall's first ray spends the budget.
    expect(await budgeted(pads, c1)).toBeNull();
    expect(await budgeted(pads, c1 - 1)).toBeNull();

    // No budget given is RECESS_MAX_WORK: with no bag and with an empty one.
    for (const [name, , , , , make] of FOUND) {
      const model = await loaded(await make());
      const answer = await detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE);
      expect(answer?.slots.length ?? 0, name).toBeGreaterThan(0);
      expect(await detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE, {}), name).toEqual(answer);
      expect(await budgeted(model, RECESS_MAX_WORK), name).toEqual(answer);
    }
  });

  it('15. candidate axes within DETECT_PARALLEL_DEG are tried once', async () => {
    // The failing T-slot, upright and in a pose where the least rectangle's side and the boundary's heaviest run are
    // the same direction to rounding only: tried once, the rays take 6 026 and 6 302 as built. Tried twice, as an axis
    // skipped only when exactly parallel to an earlier one is, the tilted pose takes 12 604.
    const [upright, ...none] = await costsOf(await loaded(await withProfileSlot(T_SLOT_HALF)));
    const [leaning, ...more] = await costsOf(await loaded(tilted(await withProfileSlot(T_SLOT_HALF), TILT)));
    expect([none, more]).toEqual([[], []]);
    expect(upright).toBeGreaterThan(0);
    expect(leaning).toBeLessThanOrEqual(1.25 * (upright ?? 0));
  });

  it('16. walls tied on slots: the same answer whatever order they are given', () => {
    const slot: RecessSlot = { at: [0, 0, 0], axis: [0, 0, 1], up: true, scale: 1, length: 35.15, open: false };
    const answer = (n: Vec3, d: number, area: number, tri: number, misfit: number, slots = 1): WallAnswer => ({ wall: { n, d, tri, area }, slots: Array.from({ length: slots }, () => slot), others: 0, misfit });
    // A and B are one face (0.1 apart), B the one the floors lie at the template's depth behind; C is another face. One
    // slot each, A > C > B by area. Pairwise, A is before C (the larger), C before B (the larger) and B before A (the
    // lower misfit): the face of A and B answers B, and between B and C the larger is said.
    const A = answer(BACK, 4.1, 3000, 10, 0.1);
    const B = answer(BACK, 4, 1000, 20, 0);
    const C = answer([1, 0, 0], 30, 2000, 30, 0);
    for (const order of [[A, B, C], [A, C, B], [B, A, C], [B, C, A], [C, A, B], [C, B, A]]) expect(chosen(order)).toBe(C);
    expect(chosen([A, B])).toBe(B);
    expect(chosen([B, A])).toBe(B);
    // More slots come first, between faces and within one.
    const twoSlots = answer([0, 0, 1], 5, 500, 40, 0.5, 2);
    for (const order of [[A, B, C, twoSlots], [twoSlots, C, B, A]]) expect(chosen(order)).toBe(twoSlots);
    const more = answer(BACK, 4.1, 3000, 10, 0.2, 2);
    expect(chosen([more, B])).toBe(more);
    expect(chosen([B, more])).toBe(more);
    // A face is every wall joined to another of it: three levels 0.25 apart are one, though the outer two are 0.5 apart.
    const [low, middle, high] = [answer(BACK, 4, 1000, 1, 0), answer(BACK, 4.25, 4000, 2, 0.25), answer(BACK, 4.5, 3000, 3, 0.5)];
    for (const order of [[low, middle, high], [high, middle, low], [middle, high, low], [high, low, middle]]) expect(chosen(order)).toBe(low);
    expect(chosen([high, low])).toBe(high);
    // Misfits within MISFIT_EPS of each other: the larger wall, then the lower triangle.
    const [large, small] = [answer(BACK, 4, 2000, 7, 0.0004), answer(BACK, 4.05, 1500, 3, 0)];
    expect(chosen([large, small])).toBe(large);
    expect(chosen([small, large])).toBe(large);
    const [first, second] = [answer(BACK, 4, 2000, 3, 0), answer(BACK, 4.05, 2000, 7, 0)];
    expect(chosen([second, first])).toBe(first);
    expect(chosen([first, second])).toBe(first);
    // An answer with no slot is never chosen, and joins nothing.
    const empty = answer(BACK, 4.05, 9000, 0, 0, 0);
    expect(chosen([empty])).toBeNull();
    expect(chosen([empty, B])).toBe(B);
    expect(chosen([A, empty, C, B])).toBe(C);
    expect(chosen([])).toBeNull();
  });

  it('17. given the basis, the find answers the same and says how far its passes are', async () => {
    const fine = join(quartered(await withProfileSlot(PUBLISHED, { detents: 2, segments: 36 }), 2), translated(gridCube(50), [100, 46 + 4.15, 0]));
    const parts: [name: string, mesh: TriMesh, slots: number][] = [
      ['two at 25', await twoAt25(), 2],
      ['the Multiboard backer on slab', await withMulticonnectBacker('multiboard', 'slab'), 2],
      ['slab', await slab(), 0],
      ['test 10’s fine part', fine, 1],
    ];
    for (const [name, mesh, slots] of parts) {
      const model = await loaded(mesh);
      const tris = included(model);
      const N = await triData(model.mesh, NO_PACE);
      const basis = { N, levels: await wallLevels(model.mesh, tris, N, NO_PACE) };
      const found = await find(model);
      expect(found?.slots.length ?? 0, name).toBe(slots);
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, { basis }), name).toEqual(found);

      // The basis is read, not built: its passes' paces are not made, and it is not written to.
      const paces = { alone: 0, given: 0, told: 0 };
      const counting = (key: keyof typeof paces) => async (): Promise<void> => void paces[key]++;
      const alone = await recessWalls(model.mesh, tris, TEMPLATE, counting('alone'));
      const kept = structuredClone(basis.levels);
      const given = await recessWalls(model.mesh, tris, TEMPLATE, counting('given'), { basis });
      expect(given.walls, name).toEqual(alone.walls);
      expect(given.N, name).toBe(basis.N);
      expect(basis.levels, name).toEqual(kept);
      expect(paces.alone - paces.given, name).toBe(Math.ceil(model.mesh.indices.length / 3 / PACE_EVERY) + 2 * Math.ceil(tris.length / PACE_EVERY));

      // How far: told at the pace points the passes have, a third each.
      const told: number[] = [];
      const said = await recessWalls(model.mesh, tris, TEMPLATE, counting('told'), { basis, progress: (frac) => void told.push(frac) });
      expect(said.walls, name).toEqual(alone.walls);
      expect(paces.told, name).toBe(paces.given);
      expect(told[0], name).toBe(0);
      expect(told.every((frac, k) => frac >= 0 && frac < 1 && frac >= (told[k - 1] ?? 0)), name).toBe(true);
      const per = Math.ceil(tris.length / PACE_EVERY);
      // Each pass run says its start: the offsets and the floors on every part, the band where a floor is a slot's width.
      expect([0, 1 / 3, 2 / 3].filter((start) => told.includes(start)), name).toEqual(slots > 0 ? [0, 1 / 3, 2 / 3] : [0, 1 / 3]);
      expect(told, name).toHaveLength((slots > 0 ? 3 : 2) * per);
      if (per > 1) expect(new Set(told).size, name).toBe(3 * per);
      const whole: number[] = [];
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, { basis, progress: (frac) => void whole.push(frac) }), name).toEqual(found);
      expect(whole, name).toEqual(told);
      const unshared: number[] = [];
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, { progress: (frac) => void unshared.push(frac) }), name).toEqual(found);
      expect(unshared, name).toEqual(told);
    }
  });
});
