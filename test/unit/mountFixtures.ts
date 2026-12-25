// Fixtures built by the registry's own connectors (DESIGN §11.1). Not in test/fixtures/gen.ts: that file imports
// nothing of src/systems, so that Playwright loads it and so that the old-connector fixtures there are not our hook.
import { applyBuild } from '../../src/build/apply';
import { manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import type { OpContext } from '../../src/rpc/server';
import type { Placement } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { binaryStl, slab } from '../fixtures/gen';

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
