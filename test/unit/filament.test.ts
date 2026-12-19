// Added filament (owner decision 5; revamp review §2 change 3): grams from the connectors' volume at PLA's 1.24 g/cm³,
// checked against hand-figured volumes (DESIGN §7.2.1) and against the volume real builds add.
import { beforeAll, describe, expect, it } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { applyBuild } from '../../src/build/apply';
import { addedVolume, FILAMENT_SMALL, filamentText, gramsOf, PLA_DENSITY } from '../../src/build/filament';
import { connectorVolume } from '../../src/build/preview';
import { bodyProps } from '../../src/geom/massprops';
import { liveHandles, manifold } from '../../src/geom/manifoldBridge';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import { suggest, type SearchInput } from '../../src/placement/search';
import type { ManifoldApi, Placement, Suggestion } from '../../src/systems/types';
import { box, peakedTop, slab } from '../fixtures/gen';

let m: ManifoldApi;
beforeAll(async () => {
  m = await manifold();
});

const BACK10: Plane = { n: [0, -1, 0], d: 10 };

async function inputOf(mesh: TriMesh, plane: Plane, up: Vec3 = [0, 0, 1]): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, up, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}

/** The volume applyBuild adds for `placement` on the one-body `mesh`. */
async function built(mesh: TriMesh, input: SearchInput, placement: Placement): Promise<number> {
  const body = { name: 'b', triStart: 0, triCount: mesh.indices.length / 3, solid: true, included: true };
  const props = await bodyProps(mesh, body, NO_PACE);
  const { summary } = await applyBuild(m, { mesh, bodies: [body] } as never, [props], input.mount, { placement, removal: null, pad: null, margin: 0 }, NO_PACE);
  return addedVolume(summary) as number;
}

/** search.test's golden on slab: hooks at W (±40, 20), tabs at (±40, −20). */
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

// By hand (DESIGN §7.2.1, defaults, the 4.6 width of owner decision 30): a hook is 386.488 mm³ (395.065 at 4.7; 398.777 at
// 4.7 before its hollow core, owner decision 24; 340.631 at 4.7 and lipT 3.4), of which EMBED, in front of the back plane,
// holds 4.6 · 0.6 · 6.3 − 2 · 0.6 · 0.5²/2 = 17.238; a tab is 4.6 · 28.58 = 131.468, of which EMBED holds 4.6 · 0.6 · 5.8
// (zT 0.320 − z0 −5.480) = 16.008.
const HOOK_BEHIND = 386.488 - 17.238;
const TAB_BEHIND = 131.468 - 4.6 * 0.6 * 5.8;

describe('build/filament', () => {
  it('weighs at PLA 1.24 g/cm³ and words it sensibly', () => {
    expect(PLA_DENSITY).toBe(1.24);
    expect(FILAMENT_SMALL).toBe('PLA, connectors only');
    expect(gramsOf(1000)).toBeCloseTo(1.24, 9);
    expect(filamentText(HOOK_BEHIND)).toBe('under 1 g');
    expect(filamentText(2 * HOOK_BEHIND)).toBe('under 1 g');
    expect(filamentText(806.4)).toBe('under 1 g');
    expect(filamentText(807)).toBe('about 1 g');
    expect(filamentText(2419)).toBe('about 3 g');
    expect(filamentText(40_000)).toBe('about 50 g');
    expect(filamentText(39_000)).toBe('about 48 g');
    expect(filamentText(100_000)).toBe('about 125 g');
    expect(filamentText(0)).toBe('under 1 g');
    expect(addedVolume({ volumeBefore: 100, volumeAfter: 350 })).toBe(250);
    expect(addedVolume({ volumeBefore: null, volumeAfter: 350 })).toBeNull();
  });

  it('a hook and a tab behind the back match the hand figures; the slab golden is 2 + 2 of them, as the build adds', async () => {
    const mesh = await slab();
    const input = await inputOf(mesh, BACK10);
    const one = (role: 'primary' | 'secondary') => connectorVolume(m, { ...GOLDEN, items: [{ site: [0, 1], role }] }, input.mount);
    expect(one('primary')).toBeCloseTo(HOOK_BEHIND, 2);
    expect(one('secondary')).toBeCloseTo(TAB_BEHIND, 2);
    const golden = connectorVolume(m, GOLDEN, input.mount);
    expect(golden).toBeCloseTo(2 * HOOK_BEHIND + 2 * TAB_BEHIND, 1);
    expect(Math.abs((await built(mesh, input, GOLDEN)) / golden - 1)).toBeLessThan(0.005);
    expect(filamentText(golden)).toBe('about 1 g');
    expect(liveHandles()).toBe(0);
  });

  it('the peaked top’s triangle: three hooks, as the build adds', async () => {
    // The inverted T's Balanced is the trapezoid since the widest-stance method (owner decision 13).
    const mesh = await peakedTop();
    const input = await inputOf(mesh, BACK10);
    const cards = (await suggest({ systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} }, input, NO_PACE)).suggestions;
    const tri = cards.find((s) => s.patternId === 'balanced-tri') as Suggestion;
    expect(tri.placement.items).toHaveLength(3);
    const v = connectorVolume(m, tri.placement, input.mount);
    expect(v).toBeCloseTo(3 * HOOK_BEHIND, 1);
    expect(Math.abs((await built(mesh, input, tri.placement)) / v - 1)).toBeLessThan(0.005);
  }, 30_000);

  it.each([
    ['multiboard', 1],
    ['opengrid', 1],
    ['multiboard', -1],
    ['opengrid', -1],
  ] as const)('%s, back n z %d: the backing plate counts, as the build adds (flat back)', async (systemId, nz) => {
    const mesh = await box(100, 60, 20);
    const input = await inputOf(mesh, { n: [0, 0, nz], d: 10 }, [0, 1, 0]);
    const top = (await suggest({ systemId, connectorId: 'auto', attach: 'auto', params: {} }, input, NO_PACE)).suggestions[0] as Suggestion;
    const v = connectorVolume(m, top.placement, input.mount);
    expect(Math.abs((await built(mesh, input, top.placement)) / v - 1)).toBeLessThan(0.005);
    if (input.mount.backIsBedFace) {
      // multiconnect.test's bound: the whole 100 × 60 back's 6.5 plate, less under 4,000 mm³ per slot.
      expect(v).toBeLessThan(100 * 60 * 6.5);
      expect(v).toBeGreaterThan(100 * 60 * 6.5 - top.placement.items.length * 4000);
    } else {
      // An upright back's plate spans the slots only: far less than the whole back.
      expect(v).toBeGreaterThan(1000);
      expect(v).toBeLessThan(100 * 60 * 6.5 / 2);
    }
    expect(liveHandles()).toBe(0);
  });
});
