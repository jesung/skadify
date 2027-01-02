import { describe, expect, it } from 'vitest';
import { preferUp, upCandidates, UP_AXES, type UpAxes } from '../../src/analysis/up';
import { NO_PACE } from '../../src/geom/pace';
import type { Plane, TriMesh, Vec3 } from '../../src/geom/types';
import type { UpResult } from '../../src/rpc/protocol';
import { cross, dot, rolled } from '../../src/geom/vec';
import { binOnPlate, meshOf, mulberry32, slab } from '../fixtures/gen';
import { moved, rigid, rot } from './rigid';

const all = (m: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: m.indices.length / 3 }, (_, i) => i);
const run = (m: Pick<TriMesh, 'positions' | 'indices'>, plane: Plane, comM: Vec3 = [0, 0, 0], axes?: UpAxes) => upCandidates(m, all(m), plane, comM, NO_PACE, axes);
/** binOnPlate's volume centroid (§11.1). */
const BIN_COM: Vec3 = [0, 15.3561, -11.3263];
const tidy = (v: Vec3 | undefined): number[] => (v ?? [NaN, NaN, NaN]).map((x) => x + 0);
const close = (actual: Vec3 | undefined, expected: Vec3, eps: number): void =>
  expected.forEach((x, k) => expect(Math.abs((actual?.[k] ?? NaN) - x), `component ${k}`).toBeLessThanOrEqual(eps));

describe('analysis/up (§6.7)', () => {
  it('slab, back −Y: up +Z from the file, confidence 1, four candidates 90° apart', async () => {
    const { candidates, confidence } = await run(await slab(), { n: [0, -1, 0], d: 10 });
    expect(candidates.map((c) => tidy(c.u))).toEqual([[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]);
    expect(candidates[0]?.terms).toEqual({ gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 });
    expect(candidates[0]?.score).toBeCloseTo(0.4, 12);
    // ±X: no prior, the part 100 wide along them and 60 across: not wide.
    expect(candidates[1]?.terms).toEqual({ gOpen: 0, gPrior: 0, gLow: 0, gWide: 0 });
    expect(candidates[3]?.score).toBeCloseTo(-0.2, 12);
    expect(confidence).toBe(1); // 0.4 / 0.25
  });

  it('binOnPlate, back −Y: up +Z, bottom-heavy, by 0.328', async () => {
    const { candidates, confidence } = await run(await binOnPlate(), { n: [0, -1, 0], d: 4 }, BIN_COM);
    expect(tidy(candidates[0]?.u)).toEqual([0, 0, 1]);
    // The COM 11.33 below the middle of a 120 mm height.
    expect(candidates[0]?.terms.gLow).toBeCloseTo(11.3263 / 60, 6);
    expect(candidates[0]?.score).toBeCloseTo(0.3 + (0.15 * 11.3263) / 60 + 0.1, 6);
    expect(candidates[1]?.score).toBeCloseTo(0.1, 6); // +X: square, so wide, nothing else
    expect(confidence).toBe(1);
  });

  it('a back that is the bed face takes its up from +Y_M, on the minimum-area rectangle’s axes', async () => {
    const box = await meshOf(({ Manifold }, keep) => keep(Manifold.cube([100, 60, 20], true)));
    const { candidates, confidence } = await run(box, { n: [0, 0, -1], d: 10 });
    expect(tidy(candidates[0]?.u)).toEqual([0, 1, 0]);
    expect(candidates[0]?.terms).toEqual({ gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 });
    expect(confidence).toBe(1);
    // Turned 30° about Z: the rectangle's axes turn with it, and the one nearest +Y wins.
    const turned = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 60, 20], true)).rotate([0, 0, 30])));
    const result = await run(turned, { n: [0, 0, -1], d: 10 });
    for (const { u } of result.candidates) {
      expect(Math.hypot(...u)).toBeCloseTo(1, 12);
      expect(dot(u, [0, 0, 1])).toBeCloseTo(0, 12);
    }
    close(result.candidates[0]?.u, [-0.5, Math.sqrt(3) / 2, 0], 1e-6);
    expect(result.candidates[0]?.terms.gPrior).toBeCloseTo(Math.sqrt(3) / 2, 6);
    const [a, b] = result.candidates;
    expect(dot(a?.u ?? [0, 0, 0], b?.u ?? [0, 0, 0])).toBeCloseTo(0, 12);
  });

  it('an empty selection has no candidate', async () => {
    const s = await slab();
    expect(await upCandidates(s, new Uint32Array(0), { n: [0, -1, 0], d: 10 }, [0, 0, 0], NO_PACE)).toEqual({ candidates: [], confidence: 0 });
  });

  it('binOnPlate keeps the same up under 20 seeded rigid motions, its axes moved along', async () => {
    const bin = await binOnPlate();
    const r = mulberry32(1);
    for (let i = 0; i < 20; i++) {
      const { R, t } = rigid(r);
      const positions = new Float32Array(bin.positions.length);
      for (let k = 0; k < positions.length; k += 3) positions.set(moved(R, t, [bin.positions[k] ?? 0, bin.positions[k + 1] ?? 0, bin.positions[k + 2] ?? 0]), k);
      const n = rot(R, [0, -1, 0]);
      const axes: UpAxes = { z: rot(R, UP_AXES.z), y: rot(R, UP_AXES.y), preference: UP_AXES.preference.map((a) => rot(R, a)) };
      const { candidates, confidence } = await run({ positions, indices: bin.indices }, { n, d: 4 + dot(n, t) }, moved(R, t, BIN_COM), axes);
      close(candidates[0]?.u, rot(R, [0, 0, 1]), 1e-6);
      expect(confidence, `motion ${i}`).toBe(1);
    }
  });

  it('preferUp: the lips’ top first, among the four', async () => {
    const n: Vec3 = [0, -1, 0];
    const result = await run(await slab(), { n, d: 10 });
    const [z, x, negX, negZ] = result.candidates;
    expect(result.candidates.map((c) => tidy(c.u))).toEqual([[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]);
    // Nothing to say, the first anyway, or along the normal: the result itself.
    expect(preferUp(result, n, undefined)).toBe(result);
    expect(preferUp(result, n, [0, 0, -1])).toBe(result);
    expect(preferUp(result, n, [0, -1, 0])).toBe(result);
    expect(preferUp(result, n, [0, 1, 0])).toBe(result);
    // Lips that hang to +Z: −Z first, the others in their order, each the object it was.
    const turned = preferUp(result, n, [0, 0, 1]);
    expect(turned).toEqual({ candidates: [negZ, z, x, negX], confidence: result.confidence });
    expect(turned.candidates.map((c) => result.candidates.indexOf(c))).toEqual([3, 0, 1, 2]);
    expect(result.candidates).toEqual([z, x, negX, negZ]);
    // A top 29° from −X about n names −X; at 31° no candidate is within UP_LIPS_DEG, and the order stands.
    const downAt = (deg: number): Vec3 => rolled([1, 0, 0], n, deg).map((c) => c + 0) as Vec3;
    for (const deg of [29, -29]) expect(preferUp(result, n, downAt(deg)).candidates, `${deg}°`).toEqual([negX, z, x, negZ]);
    for (const deg of [31, -31, 45]) expect(preferUp(result, n, downAt(deg)), `${deg}°`).toBe(result);
    // Leaning out of the plane, it is read by its part in the plane.
    expect(preferUp(result, n, [0, 0.8, 0.6]).candidates).toEqual([negZ, z, x, negX]);

    // An opening's result whose first changes is no longer the opening's; one whose first stands is the object.
    const open: UpResult = { candidates: result.candidates, confidence: 1, opening: true };
    const moved = preferUp(open, n, [1, 0, 0]);
    expect(moved.candidates).toEqual([negX, z, x, negZ]);
    expect(moved.confidence).toBe(1);
    expect('opening' in moved).toBe(false);
    expect(preferUp(open, n, [0, 0, -1])).toBe(open);
    expect(open.opening).toBe(true);

    const empty: UpResult = { candidates: [], confidence: 0 };
    expect(preferUp(empty, n, [0, 0, 1])).toBe(empty);
  });

  it('rolled turns about n, exactly at 90° steps: left makes x_W = n × u up', () => {
    const n: Vec3 = [0, -1, 0];
    const u: Vec3 = [0, 0, 1];
    expect(tidy(rolled(u, n, 90))).toEqual(tidy(cross(n, u)));
    expect(tidy(rolled(u, n, 90))).toEqual([-1, 0, 0]);
    expect(tidy(rolled(u, n, -90))).toEqual([1, 0, 0]);
    expect(tidy(rolled(u, n, 180))).toEqual([0, 0, -1]);
    expect(tidy(rolled(u, n, 450))).toEqual([-1, 0, 0]);
    close(rolled(u, n, 45), [-Math.SQRT1_2, 0, Math.SQRT1_2], 1e-15);
  });
});
