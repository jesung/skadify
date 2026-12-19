// The 12 placement fixtures of the widest-stance brief (docs/research/placement-widest-stance.md §4), as search inputs.
import { mountContext } from '../../src/analysis/mountFrame';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import type { SearchInput } from '../../src/placement/search';
import { binOnPlate, box, invertedT, meshOf, notchSlab, peakedTop, slab, slopedTop, tower, wideTopT } from '../fixtures/gen';

export const BACK10: Plane = { n: [0, -1, 0], d: 10 };

export async function inputOf(mesh: TriMesh, plane: Plane = BACK10, up: Vec3 = [0, 0, 1]): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, up, props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}

/** A 100 × 20 × 60 box with its top corners rounded to r 15 (search.test's rounded-corner back). */
export const rounded = (): Promise<TriMesh> =>
  meshOf(({ Manifold }, keep) => {
    const R = 15;
    const body = keep(keep(Manifold.cube([100, 20, 60 - R], true)).translate([0, 0, -R / 2]));
    const cap = keep(keep(Manifold.cube([100 - 2 * R, 20, R], true)).translate([0, 0, 30 - R / 2]));
    const corner = (x: number) => keep(keep(keep(Manifold.cylinder(20, R, R, 128, true)).rotate([90, 0, 0])).translate([x, 0, 30 - R]));
    return keep(keep(keep(body.add(cap)).add(corner(-50 + R))).add(corner(50 - R)));
  });

/** The brief's 12 fixtures, in its order; every back is the −Y face. */
export const FIXTURES: readonly [string, () => Promise<SearchInput>][] = [
  ['binOnPlate', async () => inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 })],
  ['slab', async () => inputOf(await slab())],
  ['box100x200', async () => inputOf(await box(100, 20, 200))],
  ['invertedT', async () => inputOf(await invertedT())],
  ['wideTopT', async () => inputOf(await wideTopT())],
  ['tower', async () => inputOf(await tower())],
  ['slopedTop', async () => inputOf(await slopedTop())],
  ['peakedTop', async () => inputOf(await peakedTop())],
  ['rounded', async () => inputOf(await rounded())],
  ['notchSlab', async () => inputOf(await notchSlab())],
  ['box300x60', async () => inputOf(await box(300, 20, 60))],
  ['back360x560', async () => inputOf(await box(360, 20, 560))],
];
