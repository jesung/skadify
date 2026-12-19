// Export orientation (DESIGN §5): every T_EM a rotation, original the identity, as-hung the mount frame on the bed,
// on-side on the side with more bed contact.
import { describe, expect, it } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { bedContact, exportTransform, RY_MINUS, RY_PLUS } from '../../src/export/orient';
import { det3, identity, multiply, transformPoint } from '../../src/geom/mat4';
import { NO_PACE } from '../../src/geom/pace';
import type { Mat4, TriMesh, Vec3 } from '../../src/geom/types';
import { binaryStl, box, boundsOf, slab } from '../fixtures/gen';
import { createSession } from '../../src/workers/session';

const ctx = { progress: () => {}, yield: async () => {}, check: () => {} };
const plane = { n: [0, -1, 0] as Vec3, d: 10 };
const upM: Vec3 = [0, 0, 1];

function moved({ positions, indices }: TriMesh, T: Mat4): TriMesh {
  const out = new Float32Array(positions.length);
  for (let v = 0; v < positions.length; v += 3) out.set(transformPoint(T, [positions[v] ?? 0, positions[v + 1] ?? 0, positions[v + 2] ?? 0]), v);
  return { positions: out, indices };
}

/** The golden slab build's part, from a session. */
async function goldenPart(): Promise<TriMesh> {
  const session = createSession();
  await session.load({ file: binaryStl(await slab()).slice().buffer, name: 'slab.stl' }, ctx);
  await session.setFrame({ plane, upM, pad: null }, ctx);
  const placement = {
    kind: 'points' as const, systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused' as const, params: {}, standoff: 0, t: [20, 0] as [number, number],
    items: [
      { site: [-2, 1] as [number, number], role: 'primary' as const },
      { site: [0, 1] as [number, number], role: 'primary' as const },
      { site: [-1, -1] as [number, number], role: 'secondary' as const },
      { site: [1, -1] as [number, number], role: 'secondary' as const },
    ],
  };
  const file = await session.encode({ frame: { plane, upM }, build: { placement, removal: null, pad: null, margin: 0 }, format: 'stl', orientation: 'original', baseName: 'slab.stl' }, ctx);
  // The STL holds the part as built (identity): read its vertices back.
  const view = new DataView(file.bytes.buffer, file.bytes.byteOffset);
  const n = view.getUint32(80, true);
  const positions = new Float32Array(9 * n);
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) positions[9 * t + k] = view.getFloat32(84 + 50 * t + 12 + 4 * k, true);
  return { positions, indices: Uint32Array.from({ length: 3 * n }, (_, i) => i) };
}

describe('export/orient (§5)', () => {
  it('original is the identity; every option is a rotation', async () => {
    const part = await slab();
    const frame = frameOf(plane, upM, [0, -10, 0]);
    expect(Array.from(await exportTransform('original', frame, [part], NO_PACE))).toEqual(Array.from(identity()));
    for (const o of ['original', 'as-hung', 'on-side'] as const) expect(det3(await exportTransform(o, frame, [part], NO_PACE))).toBeCloseTo(1, 12);
  });

  it('as-hung puts the mount frame on the bed: slab z ∈ [0, 60], x_E = x_W', async () => {
    const part = await slab();
    const frame = frameOf(plane, upM, [0, -10, 0]);
    const T = await exportTransform('as-hung', frame, [part], NO_PACE);
    const { min, max } = boundsOf(moved(part, T));
    expect(min[2]).toBeCloseTo(0, 5);
    expect(max[2]).toBeCloseTo(60, 5);
    // x_W = n × u = −x_M.
    expect(transformPoint(T, [10, 0, 0])[0] - transformPoint(T, [0, 0, 0])[0]).toBeCloseTo(-10, 9);
  });

  it('on-side picks the side with more bed contact and puts it on the bed', async () => {
    const part = await goldenPart();
    const frame = frameOf(plane, upM, [0, -10, 0]);
    const plus = await bedContact(multiply(RY_PLUS, frame.T_WM), [part], NO_PACE);
    const minus = await bedContact(multiply(RY_MINUS, frame.T_WM), [part], NO_PACE);
    // The slab's side ends are equal; the hooks sit at x_W = ±40 symmetric, so the two contacts are equal: +90° wins.
    expect(Math.abs(plus - minus)).toBeLessThan(1e-6 * Math.max(plus, minus));
    const T = await exportTransform('on-side', frame, [part], NO_PACE);
    const { min, max } = boundsOf(moved(part, T));
    expect(min[2]).toBeCloseTo(0, 5);
    // X_W is vertical: the slab's 100 mm width stands up (the hooks, at ±40, are inside it); Z_W lies along x_E.
    expect(max[2] - min[2]).toBeCloseTo(100, 5);
    expect(transformPoint(T, [0, 0, 1])[0] - transformPoint(T, [0, 0, 0])[0]).toBeCloseTo(1, 9);
  });

  it('on-side takes the other sign when that side touches more', async () => {
    // A 20 mm cube with a 10 mm one on its +x_W side (−x_M): Ry(+90°) puts −x_W down (the plain face).
    const big = await box(20, 20, 20);
    const small = await box(10, 10, 10);
    const offset = new Float32Array(small.positions);
    for (let i = 0; i < offset.length; i += 3) offset[i] = (offset[i] ?? 0) - 15;
    const parts = [big, { positions: offset, indices: small.indices }];
    const frame = frameOf(plane, upM, [0, -10, 0]);
    const plus = await bedContact(multiply(RY_PLUS, frame.T_WM), parts, NO_PACE);
    const minus = await bedContact(multiply(RY_MINUS, frame.T_WM), parts, NO_PACE);
    expect(plus).not.toBeCloseTo(minus, 3);
    const T = await exportTransform('on-side', frame, parts, NO_PACE);
    const chosen = plus >= minus ? RY_PLUS : RY_MINUS;
    expect(transformPoint(T, [1, 2, 3]).map((v, k) => v - (transformPoint(T, [0, 0, 0])[k] ?? 0))).toEqual(
      transformPoint(multiply(chosen, frame.T_WM), [1, 2, 3]).map((v, k) => v - (transformPoint(multiply(chosen, frame.T_WM), [0, 0, 0])[k] ?? 0)),
    );
  });
});
