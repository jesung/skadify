// Both finds from one pass over a part (DESIGN §8.1, §11.2): the wall a part's own Skadis-style connectors stand on and
// the wall its own Multiconnect slots are cut into, each as its own find answers it. The numbers in the names are the
// R1c2a plan's acceptance items. Every part is loaded through a session, so the mesh is the welded one the worker holds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectMounts } from '../../src/analysis/detectMount';
import { detectExisting, EXISTING_SHARE } from '../../src/analysis/existing';
import { detectRecesses, type CutBasis, type SlotTemplate } from '../../src/analysis/recess';
import { cutAt } from '../../src/build/removeMount';
import { manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE, PACE_EVERY } from '../../src/geom/pace';
import type { ModelData, TriMesh } from '../../src/geom/types';
import type { FoundExisting } from '../../src/rpc/protocol';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { MULTICONNECT_PITCHES, SLOT_HALF, SLOT_PARAMS } from '../../src/systems/multiconnect';
import { SKADIS } from '../../src/systems/skadis';
import { createSession } from '../../src/workers/session';
import { bigWithPegs, binaryStl, join, slab, translated, withOldHooks } from '../fixtures/gen';
import { hooksBesidePlate, withMulticonnectBacker, withMulticonnectSlots } from './mountFixtures';

const ctx: OpContext = { progress: () => {}, yield: async () => {}, check: () => {} };
const LATTICE = SKADIS.lattice as Points;
/** The slot the session looks for: skadify's own, over the tolerances the UI offers. */
const TEMPLATE: SlotTemplate = { half: SLOT_HALF, scale: [SLOT_PARAMS[0]?.min ?? 0, SLOT_PARAMS[0]?.max ?? 0], pitches: MULTICONNECT_PITCHES };

/** The part as a session holds it: a mesh as a binary STL, STL bytes as they are. */
const loaded = async (source: TriMesh | Uint8Array): Promise<ModelData> => createSession().load({ file: (source instanceof Uint8Array ? source : binaryStl(source)).slice().buffer, name: 'part.stl' }, ctx);
/** The triangles of the included bodies, as the session's ops read them. */
const included = ({ bodies }: ModelData): Uint32Array => Uint32Array.from(bodies.flatMap((b) => (b.included ? Array.from({ length: b.triCount }, (_, k) => b.triStart + k) : [])));
/** Each find alone. */
const apart = async (model: ModelData): Promise<FoundExisting> => ({
  mount: await detectMounts(model.mesh, included(model), LATTICE, NO_PACE),
  recess: await detectRecesses(model.mesh, included(model), TEMPLATE, NO_PACE),
});
/** `slab` with two exit slots 25 apart, cut by slotCut. */
const twoAt25 = (): Promise<TriMesh> => withMulticonnectSlots([[-12.5, 10], [12.5, 10]], { below: 41 });
/** The hooked slab and, 150 along X beside it, the slotted one: one STL, the hooks and the slots on walls in one plane. */
const both = async (): Promise<TriMesh> => join(await withOldHooks(), translated(await twoAt25(), [150, 0, 0]));

describe('analysis/existing: both finds from one pass (§8.1)', () => {
  it('1. both finds from one pass: the answers are each find’s own', async () => {
    const parts: [name: string, mesh: TriMesh, mount: boolean, recess: boolean][] = [
      ['withOldHooks', await withOldHooks(), true, false],
      ['two at 25', await twoAt25(), false, true],
      ['the Multiboard backer on slab', await withMulticonnectBacker('multiboard', 'slab'), false, true],
      ['slab', await slab(), false, false],
      ['hooks and slots', await both(), true, true],
    ];
    for (const [name, mesh, mount, recess] of parts) {
      const model = await loaded(mesh);
      const found = await detectExisting(model.mesh, included(model), LATTICE, TEMPLATE, NO_PACE);
      expect(found, name).toEqual(await apart(model));
      expect([found.mount !== null, found.recess !== null], name).toEqual([mount, recess]);
    }
  });

  it('2. it says how far it is, and triData and wallLevels run once', async () => {
    const parts: [name: string, source: TriMesh | Uint8Array, cancel: boolean][] = [
      ['bigWithPegs(20_000)', await bigWithPegs(20_000), false],
      ['the Multiboard backer on slab', await withMulticonnectBacker('multiboard', 'slab'), true],
      ['slab', await slab(), true],
      ['hooks and slots', await both(), true],
    ];
    for (const [name, source, cancel] of parts) {
      const model = await loaded(source);
      const tris = included(model);
      // From 0, never back, under 1; the same answer with and without.
      const told: number[] = [];
      const paces = { one: 0, mounts: 0, recesses: 0 };
      const counting = (key: keyof typeof paces) => async (): Promise<void> => void paces[key]++;
      const found = await detectExisting(model.mesh, tris, LATTICE, TEMPLATE, counting('one'), (frac) => void told.push(frac));
      expect(found, name).toEqual(await detectExisting(model.mesh, tris, LATTICE, TEMPLATE, NO_PACE));
      expect(told[0], name).toBe(0);
      expect(told.every((frac, k) => frac >= 0 && frac < 1 && frac >= (told[k - 1] ?? 0)), name).toBe(true);
      // Each share is reached: what both finds read, the recess find's passes, the scan.
      const [recessFrom, mountsFrom] = [EXISTING_SHARE.basis, EXISTING_SHARE.basis + EXISTING_SHARE.recess];
      expect(told.some((frac) => frac > 0 && frac < recessFrom) || tris.length <= PACE_EVERY, name).toBe(true);
      expect(told.filter((frac) => frac >= recessFrom && frac < mountsFrom).length, name).toBeGreaterThanOrEqual(2);
      expect(told.includes(mountsFrom), name).toBe(true);
      // A part with nothing standing on its walls ends in the scan's passes.
      if (name === 'slab') expect(told.at(-1), name).toBeLessThan(mountsFrom + EXISTING_SHARE.mounts * 0.5);
      else if (found.mount) expect(told.at(-1), name).toBeGreaterThan(mountsFrom + EXISTING_SHARE.mounts * 0.5);

      // Each find alone builds a `triData` and a `wallLevels`; together they build one of each.
      expect({ mount: await detectMounts(model.mesh, tris, LATTICE, counting('mounts')), recess: await detectRecesses(model.mesh, tris, TEMPLATE, counting('recesses')) }, name).toEqual(found);
      expect(paces.mounts + paces.recesses - paces.one, name).toBe(Math.ceil(model.mesh.indices.length / 3 / PACE_EVERY) + 2 * Math.ceil(tris.length / PACE_EVERY));

      // A pace that throws ends the call, wherever it falls.
      for (let k = 1; cancel && k <= paces.one; k++) {
        let calls = 0;
        const pace = async (): Promise<void> => {
          if (++calls === k) throw new Error('cancelled');
        };
        await expect(detectExisting(model.mesh, tris, LATTICE, TEMPLATE, pace), `${name}, pace ${k}`).rejects.toThrow('cancelled');
      }
    }

    // It can run unasked only because it holds no manifold call (§4.4): nothing of manifold-3d or src/build is imported,
    // and src/rpc and src/systems give it types only.
    const source = readFileSync(new URL('../../src/analysis/existing.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gm)].map((m) => ({ type: m[1] !== undefined, from: m[2] ?? '' }));
    expect(imports.map((i) => i.from)).toEqual(['../geom/pace', '../geom/triData', '../geom/types', '../rpc/protocol', '../systems/lattice', './detectMount', './recess', './surface']);
    expect(imports.filter((i) => /manifold|\/build\//.test(i.from))).toEqual([]);
    expect(imports.filter((i) => i.from.includes('/systems/') || i.from.includes('/rpc/')).every((i) => i.type)).toBe(true);
    expect(source).not.toMatch(/\bimport\(/);
  });

  it('3. given the model’s volume and bodies, the recess is detectRecesses’ own with them', async () => {
    for (const [name, mesh] of [['the Multiboard backer on slab', await withMulticonnectBacker('multiboard', 'slab')], ['hooks beside a plate', await hooksBesidePlate()]] as const) {
      const model = await loaded(mesh);
      const tris = included(model);
      const cut: CutBasis = { volume: model.volume, bodies: model.bodies };
      const found = await detectExisting(model.mesh, tris, LATTICE, TEMPLATE, NO_PACE, undefined, cut);
      expect(found, name).toEqual({ mount: await detectMounts(model.mesh, tris, LATTICE, NO_PACE), recess: await detectRecesses(model.mesh, tris, TEMPLATE, NO_PACE, { cut }) });
      expect(found.recess?.standsOn?.plane, name).toEqual({ n: [0, -1, 0], d: 10 });
      // Without them nothing else of the answer differs.
      expect({ mount: found.mount, recess: { ...found.recess, standsOn: null } }, name).toEqual(await detectExisting(model.mesh, tris, LATTICE, TEMPLATE, NO_PACE));
      if (name !== 'hooks beside a plate') continue;
      // The hooks' wall and the plate's back are one plane, and one cut there takes both: four connectors and the plate.
      expect(found.mount).toMatchObject({ tier: 'sure', surface: { plane: { n: [0, -1, 0], d: 10 } } });
      const off = await cutAt(await manifold(), model, { n: [0, -1, 0], d: 10 }, NO_PACE);
      expect(off).toMatchObject({ blocked: null, pieces: 5 });
      expect(off.depth).toBeCloseTo(10.6, 5);
    }
  });
});
