// Fixtures built by the registry's own connectors (DESIGN §11.1). Not in test/fixtures/gen.ts: that file imports
// nothing of src/systems, so that Playwright loads it and so that the old-connector fixtures there are not our hook.
import type { Manifold } from 'manifold-3d';
import { applyBuild } from '../../src/build/apply';
import { Arena, manifold, meshOfManifold, toManifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Body, Plane, TriMesh, Vec2, Vec3 } from '../../src/geom/types';
import { suggest } from '../../src/placement/search';
import type { OpContext } from '../../src/rpc/server';
import { slotCut } from '../../src/systems/multiconnect';
import type { Params, PlacedItem, Placement } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { binaryStl, binOnPlate, box, hookAlone, join, lippedHook, meshOf, slab, translated, withOldHooks } from '../fixtures/gen';
import { posed } from '../fixtures/zoo';

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };

/** search.test's golden on slab: hooks at W (±40, 20), tabs at (±40, −20), t = (20, 0). */
const SKADIS_HOOKS: Placement = {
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

/**
 * `slab` with two hooks at W (±40, +20) and two tabs at (±40, −20) on its −Y face, built by `skadis.ts` itself through
 * build.apply: one solid of 120 969.419 mm³, 969.419 of it past the wall (n = −Y, d = 10) in four pieces. `fitXy` is
 * Adjust's value (0.1 the loosest, −0.15 the tightest) and `margin` what comes off the width for a print on supports
 * (SUPPORT_MARGIN): the hooks are 4.6 wide as given, and 4.2, 4.4, 4.0, 4.9 and 4.5 at the other five settings.
 */
export async function withSkadisHooks(fitXy = 0, margin = 0): Promise<TriMesh> {
  return skadisBuilt(await slab(), SLAB_BACK, SKADIS_HOOKS.items, SKADIS_HOOKS.t, fitXy === 0 ? {} : { fitXy }, margin);
}

/**
 * [own] `base` with the Skadis placement of `items` at `t` on `plane` (up +Z), built by `skadis.ts` itself through
 * build.apply. `params` is the placement's own: `{}` for the defaults, as `withSkadisHooks` passes at fit 0.
 */
export async function skadisBuilt(base: TriMesh, plane: Plane, items: PlacedItem[], t: Vec2, params: Params = {}, margin = 0): Promise<TriMesh> {
  const session = createSession();
  await session.load({ file: binaryStl(base).slice().buffer, name: 'base.stl' }, ctx);
  await session.setFrame({ plane, upM: [0, 0, 1], pad: null }, ctx);
  const s = session.state();
  if (!s?.mount) throw new Error('no mount');
  const placement: Placement = { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params, standoff: 0, t, items };
  const { parts } = await applyBuild(await manifold(), s.model, s.bodyProps, s.mount, { placement, removal: null, pad: null, margin }, NO_PACE);
  const mesh = parts[0]?.mesh;
  if (!mesh) throw new Error('no part');
  return mesh;
}

const HOOK_AT: PlacedItem = { site: [-1, 1], role: 'primary' };
/** [own] `box(30, 20, 60)` with the "One hook" card's placement on its −Y face (d = 10): one hook, site (−1, 1), t (20, 7.5). 416 triangles, 36 369.249 mm³. */
export const withSkadisHook = async (fitXy = 0, margin = 0): Promise<TriMesh> => skadisBuilt(await box(30, 20, 60), SLAB_BACK, [HOOK_AT], [20, 7.5], fitXy === 0 ? {} : { fitXy }, margin);
/** [own] The same box with the `single` card's hook and tab: (−1, 1) primary, (0, −1) secondary. 440 triangles, 36 484.709 mm³. */
export const withSkadisHookAndTab = async (fitXy = 0, margin = 0): Promise<TriMesh> =>
  skadisBuilt(await box(30, 20, 60), SLAB_BACK, [HOOK_AT, { site: [0, -1], role: 'secondary' }], [20, 7.5], fitXy === 0 ? {} : { fitXy }, margin);
/** [own] `slab` with a top row of two hooks, 80 apart before Spacing spreads them by `pct` per cent. */
export const withSkadisSpread = async (pct: number): Promise<TriMesh> =>
  skadisBuilt(await slab(), SLAB_BACK, [{ site: [-2, 1], role: 'primary' }, { site: [0, 1], role: 'primary' }], [20, 0], { spacing: pct });
/** [own + by hand] `hookAlone()` (one by-hand hook on −Y) with skadify's own two-slot plate on +Y. */
export const loneHookAcrossPlate = async (systemId: 'multiboard' | 'opengrid' = 'multiboard'): Promise<TriMesh> =>
  plated(hookAlone(), { systemId, plane: { n: [0, 1, 0], d: 10 }, upM: [0, 0, 1], slots: 2 });
/** [own + by hand] `withSkadisHook()` with one by-hand hook on the opposite face (+Y), half a turn about Z from −Y's. 436 triangles. */
export const hooksOnTwoWalls = async (): Promise<TriMesh> =>
  join(await withSkadisHook(), posed(lippedHook({ x0: -2.3, x1: 2.3, z0: 0, stem: 6.3 }), [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], [0, 0, 0]));

/**
 * [own] A plate (`slab`'s 100 × 20 × 60 unless given, centred) with a Multiconnect slot cut into its −Y face at each
 * seat (x, z) by `multiconnect.ts`'s own `slotCut` at scale `s`, the channel running `below` (25) down −Z from the
 * seat: closed while that ends inside the plate, an exit slot when it passes the lower edge. The wall is n = −Y,
 * d = plate[1] / 2. A plate 60 × 8 × 80 with one closed slot at (0, 20): 420 triangles, 35 955.77 mm³. `slab` with two
 * exit slots at (±12.5, 10), `below` 41: 828 triangles, 112 837.38 mm³.
 */
export async function withMulticonnectSlots(
  seats: readonly (readonly [x: number, z: number])[],
  { s = 1, below = 25, plate = [100, 20, 60] }: { s?: number; below?: number; plate?: Vec3 } = {},
): Promise<TriMesh> {
  const m = await manifold();
  const made: Manifold[] = [];
  const keep = (solid: Manifold): Manifold => (made.push(solid), solid);
  try {
    // slotCut's part side is y < 0; turned half a turn about Z it is y > 0, the plate behind its −Y face.
    const cuts = seats.map(([x, z]) => keep(keep(keep(slotCut(m, s, below)).rotate([0, 0, 180])).translate([x, -plate[1] / 2, z])));
    return meshOfManifold(cuts.reduce((part, cut) => keep(part.subtract(cut)), keep(m.Manifold.cube(plate, true))));
  } finally {
    for (const solid of made) solid.delete();
  }
}

/**
 * [own] `base` with skadify's own Multiconnect backer plate on the back `plane`, `upM` up: the first suggestion with
 * `slots` slots for the system, built through build.apply as the app builds it. The board's face, where the slots
 * open, is BACKER_T (6.5) past the back.
 */
export async function plated(base: TriMesh, { systemId, plane, upM, slots }: { systemId: 'multiboard' | 'opengrid'; plane: Plane; upM: Vec3; slots: number }): Promise<TriMesh> {
  const session = createSession();
  await session.load({ file: binaryStl(base).slice().buffer, name: 'base.stl' }, ctx);
  await session.setFrame({ plane, upM, pad: null }, ctx);
  const state = session.state();
  if (!state?.mount) throw new Error('no mount');
  const input = { mount: state.mount, sat: await summedArea(state.mount.contact, NO_PACE), dt: await distanceToEdge(state.mount.contact, NO_PACE) };
  const { suggestions } = await suggest({ systemId, connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE);
  const pick = suggestions.find(({ placement }) => placement.items.length === slots);
  if (!pick) throw new Error(`no suggestion with ${slots} slot(s)`);
  const { parts } = await applyBuild(await manifold(), state.model, state.bodyProps, state.mount, { placement: pick.placement, removal: null, pad: null, margin: 0 }, NO_PACE);
  const mesh = parts[0]?.mesh;
  if (!mesh) throw new Error('no part');
  return mesh;
}

/**
 * [own] `slab` (back n = −Y, d = 10) or `binOnPlate` (d = 4) with skadify's own Multiconnect backer plate on its back
 * (`plated`, two slots). On `slab` with Multiboard: 844 triangles, 128 768.64 mm³.
 */
export async function withMulticonnectBacker(systemId: 'multiboard' | 'opengrid', on: 'slab' | 'binOnPlate'): Promise<TriMesh> {
  return plated(on === 'slab' ? await slab() : await binOnPlate(), { systemId, plane: { n: [0, -1, 0], d: on === 'slab' ? 10 : 4 }, upM: [0, 0, 1], slots: 2 });
}

/** The back of `slab` and of the parts made of it. */
const SLAB_BACK: Plane = { n: [0, -1, 0], d: 10 };

/** [own] `slab` laid on its back (its −Y face turned to −Z, the bed) with the plate under it: slots, and no level
 *  behind them, since the plate covers the whole face. 828 triangles. */
export async function plateOnBedFace(): Promise<TriMesh> {
  return plated(posed(await slab(), [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [0, 0, 0]), { systemId: 'multiboard', plane: { n: [0, 0, -1], d: 10 }, upM: [0, 1, 0], slots: 2 });
}

/** [own] `binOnPlate` laid on its plate (its back the bed face, n = −Z, d = 4) with the plate under it: the nearest
 *  level behind the slots is the bin's rim, 67.5 behind, with over nine tenths of the part in front of it. */
export async function plateOnBinLaid(): Promise<TriMesh> {
  return plated(await binOnPlate([90, 0, 0]), { systemId: 'multiboard', plane: { n: [0, 0, -1], d: 4 }, upM: [0, 1, 0], slots: 2 });
}

/** [own] An open-top bin 80 × 60 × 60 with walls and floor of 1.2, centred, and the two-slot Multiboard plate on its
 *  −Y wall (d = 30): the plate is about a quarter of the part's volume. */
export async function plateOnThinBin(): Promise<TriMesh> {
  const bin = await meshOf(({ Manifold }, keep) => keep(keep(keep(Manifold.cube([80, 60, 60])).translate([-40, -30, -30])).subtract(keep(keep(Manifold.cube([77.6, 57.6, 60])).translate([-38.8, -28.8, -28.8])))));
  return plated(bin, { systemId: 'multiboard', plane: { n: [0, -1, 0], d: 30 }, upM: [0, 0, 1], slots: 2 });
}

/** [own] `slab` scaled to 30 × 20 × 42 with a one-slot Multiboard plate: the plate's footprint (674.6 mm²) is larger
 *  than what is left of the back beside it (585.4). */
export async function plateOnSmallSlab(): Promise<TriMesh> {
  return plated(posed(await slab(), [[0.3, 0, 0], [0, 1, 0], [0, 0, 0.7]], [0, 0, 0]), { systemId: 'multiboard', plane: SLAB_BACK, upM: [0, 0, 1], slots: 1 });
}

/** [own] `slab` scaled to 50 × 20 × 60 with the two-slot Multiboard plate: 1 282.5 mm² of plate on a back with
 *  1 717.5 left beside it, in strips too narrow for `surfaces()` to list. */
export async function plateOnNarrowSlab(): Promise<TriMesh> {
  return plated(posed(await slab(), [[0.5, 0, 0], [0, 1, 0], [0, 0, 1]], [0, 0, 0]), { systemId: 'multiboard', plane: SLAB_BACK, upM: [0, 0, 1], slots: 2 });
}

/** A plate 60 × (6.5 + `sunk`) × 50 with one slot, its slotted face 6.5 past `slab`'s back and its other `sunk` inside. */
const loosePlate = async (sunk = 0): Promise<TriMesh> => translated(await withMulticonnectSlots([[0, 10]], { plate: [60, 6.5 + sunk, 50] }), [0, -13.25 + sunk / 2, 0]);

/** [own] `slab`'s 12 triangles, then a one-slot plate 60 × 6.5 × 50 on its back as a second closed shell: face to
 *  face, or `sunk` into the slab. One body of an STL. */
export async function plateAsShell(sunk = 0): Promise<TriMesh> {
  return join(await slab(), await loosePlate(sunk));
}

/** [own] `plateAsShell()`'s two shells as the bodies `Part` and `Plate` (`bodies`, for objFile). */
export async function plateAsBody(): Promise<{ mesh: TriMesh; bodies: Pick<Body, 'name' | 'triStart' | 'triCount'>[] }> {
  const [part, plate] = [await slab(), await loosePlate()];
  const n = part.indices.length / 3;
  return { mesh: join(part, plate), bodies: [{ name: 'Part', triStart: 0, triCount: n }, { name: 'Plate', triStart: n, triCount: plate.indices.length / 3 }] };
}

/** [own] `plateAsShell()` and a third shell, a post 20 × 16 × 20 through the plate under its slot (y from −20 to −4):
 *  it stands 10 out of the slab's back, and its 400 mm² at the back's plane lie inside the plate's 3 000. */
export async function plateUnderPost(): Promise<TriMesh> {
  return join(await plateAsShell(), translated(await box(20, 16, 20), [0, -12, -10]));
}

/** [own] A boss 60 × `deep` × 50 with two slots 25 apart in its −Y face, and behind it a plate 120 × 10 × 90 that it
 *  reaches 1 into: one solid, the plate's face `deep` − 1 behind the slotted one. Slots in a thick section of the part
 *  itself, in front of a larger parallel face. */
export async function steppedSlots(deep: 12 | 30): Promise<TriMesh> {
  const m = await manifold();
  const arena = new Arena();
  try {
    const boss = await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { plate: [60, deep, 50] });
    const behind = translated(await box(120, 10, 90), [0, deep / 2 + 4, 0]);
    return meshOfManifold(arena.add(m.Manifold.union([toManifold(arena, m, boss), toManifold(arena, m, behind)])));
  } finally {
    arena.dispose();
  }
}

/** [own] An open-top bin 80 × 50 × 60 (walls and floor 2) behind a wall 80 × 8 × 60 with one slot in its −Y face
 *  (y = −4), and at that wall's top edge a notch 15 × 2.5 whose floor faces −Y 6.5 behind the slotted face
 *  (37.5 mm²): slots in a part's own wall with a ledge behind them. 452 triangles, 64 128.02 mm³. */
export async function slottedBinWall(): Promise<TriMesh> {
  const m = await manifold();
  const arena = new Arena();
  try {
    const wall = toManifold(arena, m, await withMulticonnectSlots([[0, 10]], { plate: [80, 8, 60] }));
    const outer = arena.add(arena.add(m.Manifold.cube([80, 50, 60])).translate([-40, 4, -30]));
    const inner = arena.add(arena.add(m.Manifold.cube([76, 48, 60])).translate([-38, 4, -28]));
    const notch = arena.add(arena.add(m.Manifold.cube([15, 6.5, 2.5])).translate([20, -4, 27.5]));
    return meshOfManifold(arena.add(arena.add(arena.add(wall.add(outer)).subtract(inner)).subtract(notch)));
  } finally {
    arena.dispose();
  }
}

/** [own] `withOldHooks` and, 150 along X beside it, `withMulticonnectBacker('multiboard', 'slab')`: one STL, the hooks'
 *  wall and the plate's back in one plane (n = −Y, d = 10). */
export async function hooksBesidePlate(): Promise<TriMesh> {
  return join(await withOldHooks(), translated(await withMulticonnectBacker('multiboard', 'slab'), [150, 0, 0]));
}

/** [own] `hooksBesidePlate` with the plated slab turned half a turn about Z first: the hooks on −Y, the plate on +Y. */
export async function hooksAcrossPlate(): Promise<TriMesh> {
  return join(await withOldHooks(), posed(await withMulticonnectBacker('multiboard', 'slab'), [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], [150, 0, 0]));
}
