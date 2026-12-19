import { describe, expect, it } from 'vitest';
import { NO_PACE } from '../../src/geom/pace';
import { triData } from '../../src/geom/triData';
import { cross, dot, planeBasis, unit } from '../../src/geom/vec';
import type { Vec3 } from '../../src/geom/types';
import { mulberry32 } from '../fixtures/gen';

describe('geom/vec and geom/triData (TODO L3 sub-note 7)', () => {
  it('unit gives the zero vector for a zero vector', () => {
    expect(unit([0, 0, 0])).toEqual([0, 0, 0]);
    expect(unit([0, 3, 4])).toEqual([0, 0.6, 0.8]);
  });

  it('planeBasis gives a right-handed orthonormal frame, the same for the same normal', () => {
    const r = mulberry32(1);
    for (let k = 0; k < 50; k++) {
      const n = unit([r() - 0.5, r() - 0.5, r() - 0.5]);
      const { u, v } = planeBasis(n);
      for (const [a, b] of [[u, v], [u, n], [v, n]] as [Vec3, Vec3][]) expect(Math.abs(dot(a, b))).toBeLessThan(1e-12);
      expect(dot(cross(u, v), n)).toBeCloseTo(1, 12);
      expect(planeBasis(n)).toEqual({ u, v });
    }
  });

  it('a zero-area needle has normal (0, 0, 0) and area 0', async () => {
    const mesh = { positions: Float32Array.of(0, 0, 0, 2, 0, 0, 0, 2, 0, 1, 0, 0), indices: Uint32Array.of(0, 1, 2, 0, 3, 1) };
    expect([...(await triData(mesh, NO_PACE))]).toEqual([0, 0, 1, 2, 0, 0, 0, 0]);
  });
});
