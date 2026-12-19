import { describe, expect, it } from 'vitest';
import { isSolid } from '../../src/geom/manifoldBridge';
import { bodyProps, combine, type BodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { extentOf } from '../../src/geom/tolerances';
import type { Body, TriMesh, Vec3 } from '../../src/geom/types';
import { binOnPlate, gridCube, join, open, slab, translated, TWO_BODIES, twoBodies } from '../fixtures/gen';

const body = (mesh: TriMesh, solid: boolean, name = 'Body 1', triStart = 0, triCount = mesh.indices.length / 3): Body =>
  ({ name, triStart, triCount, solid, included: true });
const propsOf = (mesh: TriMesh, bodies: Body[]): Promise<BodyProps[]> => Promise.all(bodies.map((b) => bodyProps(mesh, b, NO_PACE)));
const diagOf = async (mesh: TriMesh): Promise<number> => (await extentOf(mesh, NO_PACE)).diag;

function expectClose(actual: Vec3 | null, expected: Vec3, digits: number): void {
  expect(actual).not.toBeNull();
  actual?.forEach((x, k) => expect(x, `component ${k}`).toBeCloseTo(expected[k] ?? Number.NaN, digits));
}

/** A flat 10 × 10 shell at x = 200: its two sides triangulated along different diagonals. */
const pillow = (): TriMesh => ({
  positions: Float32Array.of(200, 0, 0, 210, 0, 0, 210, 10, 0, 200, 10, 0),
  indices: Uint32Array.of(0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2),
});

describe('geom/massprops (DESIGN §6.2 step 7)', () => {
  it('gives the slab its volume, centre and area', async () => {
    const mesh = await slab();
    const props = await bodyProps(mesh, body(mesh, true), NO_PACE);
    expect(props.volume).toBeCloseTo(120_000, 6);
    expectClose(props.com, [0, 0, 0], 9);
    expect(props.area).toBeCloseTo(18_400, 6);
  });

  it('gives binOnPlate its volume, COM, area and surface centroid', async () => {
    const mesh = await binOnPlate();
    const props = await bodyProps(mesh, body(mesh, true), NO_PACE);
    expect(props.volume).toBeCloseTo(125_868, 6);
    expectClose(props.com, [0, 15.3561, -11.3263], 4);
    expect(props.area).toBeCloseTo(65_872, 6);
    expectClose(props.surfaceCentroid, [0, 20.1773, -11.6785], 4);
  });

  it('keeps its precision far from the origin', async () => {
    const mesh = translated(await slab(), [1000, 2000, 3000]);
    const props = await bodyProps(mesh, body(mesh, true), NO_PACE);
    expect(Math.abs((props.volume ?? 0) / 120_000 - 1)).toBeLessThan(1e-9);
    expectClose(props.com, [1000, 2000, 3000], 6);
  });

  it('gives a non-solid body its area and surface centroid only', async () => {
    const sentinel = { positions: Float32Array.of(0, 0, 0, 123.456, 0, 0, 0, 10, 0), indices: Uint32Array.of(0, 1, 2) };
    const props = await bodyProps(sentinel, body(sentinel, false), NO_PACE);
    expect(props).toMatchObject({ volume: null, com: null });
    expect(props.area).toBeCloseTo(617.28, 3);
    expectClose(props.surfaceCentroid, [41.152, 3.3333, 0], 3);
  });

  it('takes no volume centroid of a closed zero-thickness shell', async () => {
    const mesh = pillow();
    expect(await isSolid(mesh, body(mesh, true))).toBe(true);
    const props = await bodyProps(mesh, body(mesh, true), NO_PACE);
    expect(props).toMatchObject({ volume: 0, com: null, area: 200 });
    expectClose(props.surfaceCentroid, [205, 5, 0], 9);

    const both = join(await slab(), mesh);
    const bodies = [body(both, true, 'Slab', 0, 12), body(both, true, 'Pillow', 12, 4)];
    const model = combine(bodies, await propsOf(both, bodies), await diagOf(both));
    expect(model.volume).toBeCloseTo(120_000, 6);
    expectClose(model.comM, [0, 0, 0], 9);
  });
});

describe('geom/massprops combine', () => {
  it('weights the included solid bodies by volume', async () => {
    const mesh = await twoBodies();
    const bodies = TWO_BODIES.map((p) => body(mesh, true, p.name, p.triStart, p.triCount));
    const props = await propsOf(mesh, bodies);
    const all = combine(bodies, props, await diagOf(mesh));
    expect(all.volume).toBeCloseTo(128_000, 6);
    expectClose(all.comM, [5.625, 0, 0], 9);

    const slabOnly = combine([bodies[0] as Body, { ...(bodies[1] as Body), included: false }], props, await diagOf(mesh));
    expect(slabOnly.volume).toBeCloseTo(120_000, 6);
    expectClose(slabOnly.comM, [0, 0, 0], 9);
  });

  it('falls back to the surface centroid when an included body is not solid', async () => {
    const mesh = join(await open(), translated(gridCube(1, 20), [90, 0, 0]));
    const bodies = [body(mesh, false, 'Open', 0, 10), body(mesh, true, 'Box', 10, 12)];
    const props = await propsOf(mesh, bodies);
    const model = combine(bodies, props, await diagOf(mesh));
    expect(model.volume).toBeCloseTo(8000, 6);
    const area = props.reduce((sum, p) => sum + p.area, 0);
    const weighted = [0, 1, 2].map((k) => props.reduce((sum, p) => sum + p.area * (p.surfaceCentroid[k] ?? 0), 0) / area);
    expectClose(model.comM, weighted as Vec3, 9);
    expect(model.comM[0]).toBeGreaterThan(0);
  });
});
