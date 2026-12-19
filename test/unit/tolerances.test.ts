import { describe, expect, it } from 'vitest';
import { NO_PACE, pacer } from '../../src/geom/pace';
import { BACK_PREFERENCE, BACK_WEIGHTS, degArea, degHeight, degVolume, extentOf, fitCell, holePlane, maxExtent, preferred, seamQ, weldQ } from '../../src/geom/tolerances';

describe('geom/tolerances (DESIGN §6)', () => {
  it('weldQ has a relative term, an absolute floor and a magnitude term', () => {
    expect(weldQ(1, 0)).toBe(1e-5);
    expect(weldQ(1000, 0)).toBeCloseTo(2e-3, 15);
    expect(weldQ(100, 10_000)).toBeCloseTo(10_000 * 2 ** -21, 15);
    expect(weldQ(100, 10_000)).toBeCloseTo(4.7684e-3, 7);
  });

  it('seamQ is 8 float32 ulps at maxAbs, or weldQ when that is wider', () => {
    expect(seamQ(100, 10_000)).toBeCloseTo(10_000 * 2 ** -20, 15);
    expect(seamQ(100, 10)).toBe(weldQ(100, 10));
  });

  it('degArea and degVolume scale with the diagonal', () => {
    expect(degArea(100)).toBeCloseTo(1e-8, 20);
    expect(degVolume(10)).toBeCloseTo(1e-9, 20);
  });

  it('degHeight is 2⁻²¹·maxAbs, with neither a diagonal term nor weldQ’s absolute floor', () => {
    expect(degHeight(50)).toBeCloseTo(2.3842e-5, 9);
    expect(degHeight(10_000)).toBeCloseTo(4.7684e-3, 7);
    expect(degHeight(1)).toBeCloseTo(4.7684e-7, 11);
  });

  it('holePlane is 0.1, or 1e-3·diag on a model under 100 across', () => {
    expect(holePlane(1000)).toBe(0.1);
    expect(holePlane(10)).toBe(0.01);
  });

  // A zero min would hide which axis a side is read from.
  it.each([[[8, 1, 8]], [[4, 5, 8]], [[4, 3, 10]]] as const)('maxExtent is the largest side, 7, with max %j over min (1, −2, 3)', (max) => {
    expect(maxExtent({ min: [1, -2, 3], max: [...max] })).toBe(7);
  });

  it('extentOf reads only the vertices the triangles use', async () => {
    const positions = Float32Array.of(0, 0, 0, 3, 0, 0, 0, 4, 0, -1000, 0, 0);
    const extent = await extentOf({ positions, indices: Uint32Array.of(0, 1, 2) }, NO_PACE);
    expect(extent).toEqual({ min: [0, 0, 0], max: [3, 4, 0], diag: 5, maxAbs: 4 });
  });

  it('pacer ticks once its budget has passed since the last tick', async () => {
    let clock = 0;
    let ticks = 0;
    const pace = pacer(async () => void ticks++, 25, () => clock);
    await pace();
    clock = 10;
    await pace();
    expect(ticks).toBe(0);
    clock = 30;
    await pace();
    expect(ticks).toBe(1);
  });

  it('orders normals by the preference order: the first axis whose dots differ by more than 1e-4 decides', () => {
    expect(preferred([0, -1, 0], [0, 1, 0], BACK_PREFERENCE)).toBe(-1);
    expect(preferred([1, 0, 0], [0, 1, 0], BACK_PREFERENCE)).toBe(-1); // −Y first: 0 beats −1
    expect(preferred([-0.0654, -0.9979, 0], [0.0654, -0.9979, 0], BACK_PREFERENCE)).toBe(-1); // −Y and +Y tie, −X decides
    expect(preferred([0, -1, 0], [5e-4, -1, 0], BACK_PREFERENCE)).toBe(-1); // −X: 0 beats −5e-4
    // Rounding: binOnPlate's 4 mm wide ±X faces, moved rigidly, have −Y dots 1.3e-6 apart.
    expect(preferred([-1, -5.3e-7, 0], [1, 7.7e-7, 0], BACK_PREFERENCE)).toBe(-1);
    expect(preferred([0, -1, 0], [5e-5, -1, 0], BACK_PREFERENCE)).toBe(0); // within 1e-4 on every axis
    expect(preferred([0, -1, 0], [0, -1 + 5e-5, 0], [[0, -1, 0]])).toBe(0);
  });

  it("weighs S_back's terms as §6.6, summing to 1, and probes fit with 1 mm cells up to 2048 per side", () => {
    expect(BACK_WEIGHTS).toEqual({ a: 0.35, h: 0.15, dth: 0.15, c: 0.05, f: 0.2, bed: 0.1 });
    expect(Object.values(BACK_WEIGHTS).reduce((x, y) => x + y)).toBeCloseTo(1, 12);
    expect([fitCell(120), fitCell(2048), fitCell(4096)]).toEqual([1, 1, 2]);
  });
});
