import { describe, expect, it } from 'vitest';
import { contactTriangles, supportPlane, triNormal } from '../../src/geom/contact';
import type { Body, TriMesh, Vec3 } from '../../src/geom/types';
import { slab } from '../fixtures/gen';

const one = (mesh: TriMesh, included = true): Body[] => [{ name: 'slab', triStart: 0, triCount: mesh.indices.length / 3, solid: true, included }];

describe('geom/contact (MVP2)', () => {
  it('supportPlane: d is the largest n·p over the included vertices', async () => {
    const mesh = await slab();
    expect(supportPlane(mesh, one(mesh), [0, -1, 0])).toEqual({ n: [0, -1, 0], d: 10 });
    expect(supportPlane(mesh, one(mesh), [1, 0, 0]).d).toBe(50);
    expect(supportPlane(mesh, one(mesh, false), [1, 0, 0]).d).toBe(0);
  });

  it("contactTriangles: the −Y face's two triangles and only them, as measure's rule has it", async () => {
    const mesh = await slab();
    const tris = contactTriangles(mesh, one(mesh), { n: [0, -1, 0], d: 10 });
    expect(tris).toHaveLength(2);
    for (const t of tris) expect(triNormal(mesh, t)?.map((x) => x + 0)).toEqual([0, -1, 0]);
    expect(contactTriangles(mesh, one(mesh), { n: [0, 1, 0], d: 10 })).toHaveLength(2);
    // 1 mm off the face is beyond HULL_CONTACT_DIST; an excluded body contributes nothing.
    expect(contactTriangles(mesh, one(mesh), { n: [0, -1, 0], d: 11 })).toHaveLength(0);
    expect(contactTriangles(mesh, one(mesh, false), { n: [0, -1, 0], d: 10 })).toHaveLength(0);
    // A normal 30° off is beyond HULL_CONTACT_DEG, though every vertex of the face lies near its plane's line.
    const n: Vec3 = [0, -Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    expect(contactTriangles(mesh, one(mesh), supportPlane(mesh, one(mesh), n))).toHaveLength(0);
  });

  it('triNormal: null for a zero-area triangle', () => {
    const needle = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0), indices: Uint32Array.of(0, 1, 2) };
    expect(triNormal(needle, 0)).toBeNull();
  });
});
