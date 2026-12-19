import { describe, expect, it } from 'vitest';
import { frameOf, mountContext } from '../../src/analysis/mountFrame';
import { multiply, transformPoint } from '../../src/geom/mat4';
import { NO_PACE } from '../../src/geom/pace';
import type { Mask2D, TriMesh, Vec3 } from '../../src/geom/types';
import { meshOf, slab } from '../fixtures/gen';

const all = (m: Pick<TriMesh, 'indices'>): Uint32Array => Uint32Array.from({ length: m.indices.length / 3 }, (_, i) => i);
const set = ({ data }: Mask2D): number => data.reduce((n, x) => n + x, 0);
const tidy = (v: ArrayLike<number>): number[] => Array.from(v, (x) => x + 0);

describe('analysis/mountFrame (§5, §6.7)', () => {
  it('slab, back −Y, up +Z: the MountContext goldens', async () => {
    const s = await slab();
    const m = await mountContext(s, all(s), { n: [0, -1, 0], d: 10 }, [0, 0, 1], [0, 0, 0], 120_000, NO_PACE);
    const { frame } = m;
    expect(tidy(frame.originM)).toEqual([0, -10, 0]);
    expect(tidy(multiply(frame.T_WM, frame.T_MW))).toEqual(tidy(Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)));
    // x_W = n × u = −X_M; +Y_W is the back normal, into the board.
    expect(tidy(transformPoint(frame.T_MW, [1, 0, 0]))).toEqual([-1, -10, 0]);
    expect(tidy(transformPoint(frame.T_WM, [0, -10, 30]))).toEqual([0, 0, 30]);
    expect(tidy(transformPoint(frame.T_WM, [50, 10, 0]))).toEqual([-50, -20, 0]);
    expect(m.contactRect).toEqual({ x0: -50, z0: -30, x1: 50, z1: 30 });
    expect(m.size).toEqual({ w: 100, h: 60, depth: 20 });
    expect(tidy(m.comW)).toEqual([0, -10, 0]);
    expect(m.volume).toBe(120_000);
    expect(m.backIsBedFace).toBe(false);
    // The print bed as the file stands (P1): the slab's lowest point, z_M −30.
    expect(m.bed).toEqual({ down: [0, 0, -1], level: 30 });
    expect(m.padApplied).toBe(false);
    // One grid, 0.25 mm cells over 100 × 60 with a cell of margin each side; the whole face is in contact, and the
    // silhouette is the same rectangle.
    expect(m.contact).toMatchObject({ x0: -50.25, z0: -30.25, cell: 0.25, w: 402, h: 242 });
    expect(m.silhouette).toMatchObject({ x0: -50.25, z0: -30.25, cell: 0.25, w: 402, h: 242 });
    expect(set(m.contact)).toBe(96_000);
    expect(set(m.silhouette)).toBe(96_000);
    expect(m.contactOutline.map((l) => tidy(l))).toEqual([[-50, -30, 50, -30, 50, 30, -50, 30]]);
  });

  it('turned: the frame turns with the up, and the contact rectangle with it', async () => {
    const s = await slab();
    const m = await mountContext(s, all(s), { n: [0, -1, 0], d: 10 }, [-1, 0, 0], [0, 0, 0], null, NO_PACE);
    expect(m.contactRect).toEqual({ x0: -30, z0: -50, x1: 30, z1: 50 });
    expect(m.size).toEqual({ w: 60, h: 100, depth: 20 });
    expect(tidy(transformPoint(m.frame.T_WM, [-50, -10, 0]))).toEqual([0, 0, 50]);
    expect(set(m.contact)).toBe(96_000);
  });

  it('a back off-centre, and the bed face', async () => {
    // A 100 × 60 × 20 box on the bed, moved: the origin is the contact's centre on the plane.
    const box = await meshOf(({ Manifold }, keep) => keep(keep(Manifold.cube([100, 60, 20], true)).translate([7, -3, 10])));
    const m = await mountContext(box, all(box), { n: [0, 0, -1], d: 0 }, [0, 1, 0], [7, -3, 10], 120_000, NO_PACE);
    expect(tidy(m.frame.originM)).toEqual([7, -3, 0]);
    expect(m.backIsBedFace).toBe(true);
    expect(m.bed).toBeNull();
    expect(m.contactRect).toEqual({ x0: -50, z0: -30, x1: 50, z1: 30 });
    expect(tidy(m.comW)).toEqual([0, -10, 0]);
  });

  it('frameOf is §5: rows n × u, n, u', () => {
    const f = frameOf({ n: [0, 0, -1], d: 0 }, [0, 1, 0], [1, 2, 3]);
    const x: Vec3 = [1, 0, 0]; // (0, 0, −1) × (0, 1, 0)
    expect(tidy(transformPoint(f.T_MW, [1, 0, 0]))).toEqual(tidy([1 + x[0], 2, 3]));
    expect(tidy(transformPoint(f.T_WM, [1, 2, 3]))).toEqual([0, 0, 0]);
  });
});
