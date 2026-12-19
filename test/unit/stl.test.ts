import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { TriMesh } from '../../src/geom/types';
import { parseStl } from '../../src/io/stl';
import { LIMITS } from '../../src/io/limits';
import { asciiStl, binaryStl, binOnPlate, boundsOf, bufferProblems, slab } from '../fixtures/gen';

const tick = async (): Promise<void> => {};
const read = (bytes: Uint8Array, maxTriangles = LIMITS.maxTriangles) => parseStl(bytes, maxTriangles, tick);
const facet = (...vertices: string[]): string =>
  `facet normal 0 0 0\nouter loop\n${vertices.map((v) => `vertex ${v}\n`).join('')}endloop\nendfacet\n`;
const solid = (...facets: string[]): Uint8Array => strToU8(`solid t\n${facets.join('')}endsolid t\n`);
/** n copies of one triangle. */
const copies = (n: number): TriMesh => ({ positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.from({ length: 3 * n }, (_, i) => i % 3) });

const meshes = { slab: await slab(), binOnPlate: await binOnPlate() };
// Two triangles; the second one's first vertex is the one set to NaN below.
const pair: TriMesh = {
  positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5, 6, 5, 5, 5, 6, 5),
  indices: Uint32Array.of(0, 1, 2, 3, 4, 5),
};

function expectBounds(actual: TriMesh, expected: TriMesh): void {
  const corners = (mesh: TriMesh): number[] => Object.values(boundsOf(mesh)).flat();
  const golden = corners(expected);
  corners(actual).forEach((value, i) => expect(value).toBeCloseTo(golden[i] ?? Number.NaN, 4));
}

describe('io/stl', () => {
  it.each(Object.entries(meshes))('reads %s, binary and ASCII alike', async (_, mesh) => {
    const binary = await read(binaryStl(mesh));
    const ascii = await read(asciiStl(mesh));
    for (const result of [binary, ascii]) {
      expect(result.mesh.indices.length / 3).toBe(mesh.indices.length / 3);
      expectBounds(result.mesh, mesh);
      expect(result.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: mesh.indices.length / 3, solid: false, included: true }]);
      expect(result).toMatchObject({ declaredUnit: null, scaleToMm: 1, nanDropped: 0 });
      expect(bufferProblems(result.mesh)).toEqual([]);
    }
    expect(ascii.mesh.positions).toEqual(binary.mesh.positions);
    expect(ascii.mesh.indices).toEqual(binary.mesh.indices);
  });

  it('reads a binary STL whose header starts with "solid" as binary', async () => {
    const trap = await read(binaryStl(meshes.slab, 'solid, but binary'));
    expect(trap.mesh.positions).toEqual((await read(binaryStl(meshes.slab))).mesh.positions);
  });

  it('reads several solid … endsolid blocks into one body', async () => {
    const two = new Uint8Array([...asciiStl(meshes.slab), ...asciiStl(meshes.binOnPlate)]);
    const { mesh, bodies } = await read(two);
    expect(mesh.indices.length / 3).toBe(12 + 44);
    expect(bodies).toHaveLength(1);
  });

  it.each([
    ['CR LF', [0x0d, 0x0a]],
    ['CR', [0x0d]],
  ])('reads an ASCII STL with %s line ends as with LF', async (_, ending) => {
    const lf = asciiStl(meshes.slab);
    const other = Uint8Array.from([...lf].flatMap((byte) => (byte === 0x0a ? ending : [byte])));
    const [a, b] = [await read(lf), await read(other)];
    expect(b.mesh.positions).toEqual(a.mesh.positions);
    expect(b.mesh.indices).toEqual(a.mesh.indices);
    expect(b.mesh.indices.length / 3).toBe(12);
  });

  it('accepts EOF after a whole facet', async () => {
    const { mesh } = await read(strToU8(`solid t\n${facet('0 0 0', '1 0 0', '0 1 0')}`));
    expect(mesh.indices.length).toBe(3);
  });

  it('fails at the end of an ASCII file cut inside a facet', async () => {
    const whole = asciiStl(meshes.slab);
    const cut = whole.subarray(0, Buffer.from(whole).indexOf('endloop', 200));
    await expect(read(cut)).rejects.toMatchObject({ code: 'parse-failed', detail: { offset: cut.byteLength } });
  });

  it.each([
    ['a fourth vertex', solid(facet('0 0 0', '1 0 0', '0 1 0', '1 1 0'))],
    ['a malformed number', solid(facet('1.2.3 0 0', '1 0 0', '0 1 0'))],
    ['a hexadecimal number', solid(facet('0x10 0 0', '1 0 0', '0 1 0'))],
    ['text after endsolid', strToU8('solid t\nendsolid t\nhello\n')],
  ])('fails on %s', async (_, bytes) => {
    await expect(read(bytes)).rejects.toMatchObject({ code: 'parse-failed' });
  });

  it('drops and counts a binary triangle with a NaN coordinate', async () => {
    const bytes = binaryStl(pair);
    new DataView(bytes.buffer).setFloat32(84 + 50 + 12, Number.NaN, true);
    const { mesh, nanDropped } = await read(bytes);
    expect(mesh.indices.length).toBe(3);
    expect(nanDropped).toBe(1);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it('drops and counts an ASCII triangle with a nan coordinate', async () => {
    const { mesh, nanDropped } = await read(solid(facet('0 0 0', '1 0 0', '0 1 0'), facet('nan 0 0', '1 0 0', '0 1 0')));
    expect(mesh.positions).toEqual(Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0));
    expect(nanDropped).toBe(1);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it('fails on a binary STL cut short', async () => {
    const bytes = binaryStl(meshes.slab);
    const cut = bytes.subarray(0, bytes.length - 10);
    await expect(read(cut)).rejects.toMatchObject({ code: 'parse-failed', detail: { offset: cut.byteLength } });
  });

  it.each([
    ['binary', binaryStl],
    ['ASCII', asciiStl],
  ])('refuses more than maxTriangles, %s', async (_, write) => {
    await expect(read(write(meshes.slab), 11)).rejects.toMatchObject({ code: 'too-large' });
  });

  it.each([
    // Triangles 0, 4096 and 8192.
    ['the triangle loop', binaryStl(copies(8193))],
    // solid, 2,049 facets and endsolid: iterations 0, 1024 and 2048.
    ['the facet loop', asciiStl(copies(2049))],
  ])('awaits pace in %s', async (_, bytes) => {
    let paces = 0;
    await parseStl(bytes, LIMITS.maxTriangles, async () => {
      paces++;
    });
    expect(paces).toBe(3);
  });
});
