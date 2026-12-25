// Fixtures built by the registry's own connectors (DESIGN §11.1). Not in test/fixtures/gen.ts: that file imports
// nothing of src/systems, so that Playwright loads it and so that the old-connector fixtures there are not our hook.
import type { Manifold } from 'manifold-3d';
import { applyBuild } from '../../src/build/apply';
import { manifold, meshOfManifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import { suggest } from '../../src/placement/search';
import type { OpContext } from '../../src/rpc/server';
import { slotCut } from '../../src/systems/multiconnect';
import type { Placement } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { binaryStl, binOnPlate, slab } from '../fixtures/gen';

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
  const session = createSession();
  await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx);
  await session.setFrame({ plane: { n: [0, -1, 0] as Vec3, d: 10 }, upM: [0, 0, 1], pad: null }, ctx);
  const s = session.state();
  if (!s?.mount) throw new Error('no mount');
  const placement: Placement = fitXy === 0 ? SKADIS_HOOKS : { ...SKADIS_HOOKS, params: { fitXy } };
  const { parts } = await applyBuild(await manifold(), s.model, s.bodyProps, s.mount, { placement, removal: null, pad: null, margin }, NO_PACE);
  const mesh = parts[0]?.mesh;
  if (!mesh) throw new Error('no part');
  return mesh;
}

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
 * [own] `slab` (back n = −Y, d = 10) or `binOnPlate` (d = 4) with skadify's own Multiconnect backer plate on its back:
 * the first suggestion with two slots for the system, built through build.apply as the app builds it. The board's
 * face, where the slots open, is BACKER_T (6.5) past the back. On `slab` with Multiboard: 844 triangles,
 * 128 768.64 mm³.
 */
export async function withMulticonnectBacker(systemId: 'multiboard' | 'opengrid', on: 'slab' | 'binOnPlate'): Promise<TriMesh> {
  const session = createSession();
  await session.load({ file: binaryStl(on === 'slab' ? await slab() : await binOnPlate()).slice().buffer, name: `${on}.stl` }, ctx);
  await session.setFrame({ plane: { n: [0, -1, 0] as Vec3, d: on === 'slab' ? 10 : 4 }, upM: [0, 0, 1], pad: null }, ctx);
  const state = session.state();
  if (!state?.mount) throw new Error('no mount');
  const input = { mount: state.mount, sat: await summedArea(state.mount.contact, NO_PACE), dt: await distanceToEdge(state.mount.contact, NO_PACE) };
  const { suggestions } = await suggest({ systemId, connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE);
  const two = suggestions.find(({ placement }) => placement.items.length === 2);
  if (!two) throw new Error('no suggestion with two slots');
  const { parts } = await applyBuild(await manifold(), state.model, state.bodyProps, state.mount, { placement: two.placement, removal: null, pad: null, margin: 0 }, NO_PACE);
  const mesh = parts[0]?.mesh;
  if (!mesh) throw new Error('no part');
  return mesh;
}
