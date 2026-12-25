// The recess find is bounded when no budget is given (DESIGN §8.1, §11.2; R1c2a): `detectRecesses` called without one
// spends RECESS_MAX_WORK. The constant is stood in for by a number the test sets, so that a part of the tests can
// take more than it: `detectRecess.test` 14 reads the same outcomes off a budget it passes. The part is loaded through
// a session, so the mesh is the welded one the worker holds.
import { describe, expect, it, vi } from 'vitest';
import { detectRecesses, recessWalls, slotsOn, type SlotTemplate } from '../../src/analysis/recess';
import { NO_PACE } from '../../src/geom/pace';
import type { ModelData } from '../../src/geom/types';
import type { OpContext } from '../../src/rpc/server';
import { MULTICONNECT_PITCHES, SLOT_HALF, SLOT_PARAMS } from '../../src/systems/multiconnect';
import { createSession } from '../../src/workers/session';
import { binaryStl } from '../fixtures/gen';
import { withMulticonnectSlots } from './mountFixtures';

// What the find may take when it is given no budget; every other tolerance is the real one.
const work = vi.hoisted(() => ({ max: 20_000_000 }));
vi.mock('../../src/geom/tolerances', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/geom/tolerances')>();
  return {
    ...real,
    get RECESS_MAX_WORK() {
      return work.max;
    },
  };
});

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
/** The slot the session looks for: skadify's own, over the tolerances the UI offers. */
const TEMPLATE: SlotTemplate = { half: SLOT_HALF, scale: [SLOT_PARAMS[0]?.min ?? 0, SLOT_PARAMS[0]?.max ?? 0], pitches: MULTICONNECT_PITCHES };
/** The triangles of the included bodies, as the session's ops read them. */
const included = ({ bodies }: ModelData): Uint32Array => Uint32Array.from(bodies.flatMap((b) => (b.included ? Array.from({ length: b.triCount }, (_, k) => b.triStart + k) : [])));

describe('analysis/recess: no budget given is RECESS_MAX_WORK (§8.1)', () => {
  it('a find given no budget answers null when its rays take more than RECESS_MAX_WORK', async () => {
    // `slab` with two exit slots 25 apart, cut by slotCut: one wall with floors, whose rays take S.
    const mesh = await withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 });
    const model = await createSession().load({ file: binaryStl(mesh).slice().buffer, name: 'part.stl' }, ctx);
    const tris = included(model);
    const { N, walls } = await recessWalls(model.mesh, tris, TEMPLATE, NO_PACE);
    const at = walls.filter(({ floors }) => floors.length > 0);
    expect(at).toHaveLength(1);
    const [wall] = at;
    if (!wall) throw new Error('no wall with floors');
    const budget = { left: 20_000_000 };
    expect((await slotsOn(model.mesh, N, wall.wall, wall.floors, wall.band, TEMPLATE, NO_PACE, { budget })).slots).toHaveLength(2);
    const S = 20_000_000 - budget.left;
    expect(S).toBeGreaterThan(1000);

    const given = await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, { budget: { left: S } });
    expect(given?.slots).toHaveLength(2);
    for (const bag of [undefined, {}]) {
      // Exactly what the rays take: the whole answer.
      work.max = S;
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, bag)).toEqual(given);
      // One less, and less still: nothing.
      work.max = S - 1;
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, bag)).toBeNull();
      work.max = 1000;
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, bag)).toBeNull();
      // A budget of the caller's own is the one spent, whatever the constant.
      expect(await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, { ...bag, budget: { left: S } })).toEqual(given);
    }
  });
});
