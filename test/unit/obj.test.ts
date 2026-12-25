import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/io/limits';
import { parseObj } from '../../src/io/obj';
import { binOnPlate, bufferProblems, cutProblems, fanOf, lPrism, objFile, repeatCutProblems, slab, solidOf } from '../fixtures/gen';

const tick = async (): Promise<void> => {};
const read = (text: string, maxTriangles = LIMITS.maxTriangles) => parseObj(strToU8(text), maxTriangles, tick);
const square = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\n';
const withBom = (text: string): Uint8Array => new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8(text)]);
/** The text with each LF replaced by `ending`. */
const lineEnds = (text: string, ending: string): string => text.replaceAll('\n', ending);
// A non-finite coordinate in y or in z: the C literals, and a decimal beyond the float32 range.
const nonFinite = (['y', 'z'] as const).flatMap((axis) => ['nan', 'inf', '1e39'].map((value) => [axis, value] as const));

describe('io/obj', () => {
  it.each([
    ['slab', slab],
    ['binOnPlate', binOnPlate],
  ])('reads %s exactly as generated', async (_, make) => {
    const mesh = await make();
    const result = await parseObj(objFile(mesh), LIMITS.maxTriangles, tick);
    expect(result.mesh.positions).toEqual(mesh.positions);
    expect(result.mesh.indices).toEqual(mesh.indices);
    expect(result.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: mesh.indices.length / 3, solid: false, included: true }]);
    expect(result).toMatchObject({ declaredUnit: null, scaleToMm: 1, nanDropped: 0 });
    expect(bufferProblems(result.mesh)).toEqual([]);
  });

  it.each([
    ['negative indices', `${square}f -3 -2 -1\n`, [1, 2, 3]],
    ['texture and normal references', `${square}f 1/1/1 2/2/2 3//3\n`, [0, 1, 2]],
    ['a quad, fanned', `${square}f 1 2 3 4\n`, [0, 1, 2, 0, 2, 3]],
    ['a pentagon, fanned', `${square}v 0 2 0\nf 1 2 3 4 5\n`, [0, 1, 2, 0, 2, 3, 0, 3, 4]],
    ['a face before its vertices', `f 1 2 3\n${square}`, [0, 1, 2]],
    ['CR LF and comments', `# a comment\r\n${square.replaceAll('\n', '\r\n')}f 1 2 3 # first\r\n#f 2 3 4\r\n`, [0, 1, 2]],
  ])('reads %s', async (_, text, expected) => {
    expect([...(await read(text)).mesh.indices]).toEqual(expected);
  });

  describe('faces of four or more corners (io/polygon.ts)', () => {
    // Area 3; from (2, 0) the fan lays a triangle across the notch.
    const L = 'v 2 0 0\nv 2 1 0\nv 1 1 0\nv 1 2 0\nv 0 2 0\nv 0 0 0\n';
    const RING = [0, 1, 2, 3, 4, 5];

    it.each([
      ['positive indices', `${L}f 1 2 3 4 5 6\n`],
      ['negative indices', `${L}f -6 -5 -4 -3 -2 -1\n`],
      ['indices of vertices not yet read', `f 1 2 3 4 5 6\n${L}`],
      ['texture and normal references', `${L}f 1/1 2/2/2 3//3 4 5/5 6\n`],
    ])('cuts the L written from (2, 0) inside the face: %s', async (_, text) => {
      const { mesh, bodies, nanDropped } = await read(text);
      expect(cutProblems(mesh.positions, RING, fanOf(RING))).not.toEqual([]);
      expect(cutProblems(mesh.positions, RING, mesh.indices)).toEqual([]);
      expect(bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: 4, solid: false, included: true }]);
      expect(nanDropped).toBe(0);
      expect(bufferProblems(mesh)).toEqual([]);
    });

    it('keeps the L written from (0, 0), whose fan is right', async () => {
      expect([...(await read(`${L}f 6 1 2 3 4 5\n`)).mesh.indices]).toEqual(fanOf([5, 0, 1, 2, 3, 4]));
    });

    // Corners in a row at one position are read as one corner; each set aside keeps a triangle with no area, in the
    // face's last slots: the corner before it, itself, the next kept corner.
    it.each([
      ['the same vertex named twice in a row', `${L}f 1 2 3 4 4 5 6\n`, [0, 1, 2, 3, 3, 4, 5], [3, 3, 4]],
      ['two vertices at one position, one after the other', `${L.replace('v 1 2 0\n', 'v 1 2 0\nv 1 2 0\n')}f 1 2 3 4 5 6 7\n`, [0, 1, 2, 3, 4, 5, 6], [3, 4, 5]],
      ['its first corner named again to close it', `${L}f 1 2 3 4 5 6 1\n`, [0, 1, 2, 3, 4, 5, 0], [5, 0, 0]],
    ])('cuts the L written from (2, 0) inside the face, with two corners in a row at one position: %s', async (_, text, ring, filler) => {
      const { mesh, bodies, nanDropped } = await read(text);
      // The fan's second triangle, (2, 0) (1, 1) (1, 2), lies across the notch.
      expect([...mesh.indices]).not.toEqual(fanOf(ring));
      const { kept, aside, problems } = repeatCutProblems(mesh.positions, ring, mesh.indices);
      expect(problems).toEqual([]);
      expect(kept).toHaveLength(6);
      expect(aside).toHaveLength(1);
      expect(cutProblems(mesh.positions, kept, mesh.indices.subarray(0, 12))).toEqual([]);
      expect([...mesh.indices.subarray(12)]).toEqual(filler);
      expect(bodies).toMatchObject([{ triStart: 0, triCount: 5 }]);
      expect(nanDropped).toBe(0);
    });

    it.each([
      ['f 1 2 3 3', [0, 1, 2, 2]],
      ['f 1 1 2 3', [0, 0, 1, 2]],
      ['f 1 2 2 3', [0, 1, 1, 2]],
      ['f 6 1 2 3 4 5 6', [5, 0, 1, 2, 3, 4, 5]],
    ])('keeps the fan of a face whose fan is right but for corners in a row at one position: %s', async (face, ring) => {
      expect([...(await read(`${L}${face}\n`)).mesh.indices]).toEqual(fanOf(ring));
    });

    it('cuts the L in the second of two bodies: both bodies\' triangles where they were', async () => {
      const { mesh, bodies } = await read(`${L}f 6 1 2\nf 1 2 3 6\no B\nf 6 5 4\nf 1 2 3 4 5 6\nf 1 2 3\n`);
      expect(bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([
        { name: 'Body 1', triStart: 0, triCount: 3 },
        { name: 'B', triStart: 3, triCount: 6 },
      ]);
      expect([...(mesh.bodyOfTri ?? [])]).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1]);
      // The triangles and the quad (its fan is right) as written; the L in its four slots.
      expect([...mesh.indices.subarray(0, 12)]).toEqual([5, 0, 1, 0, 1, 2, 0, 2, 5, 5, 4, 3]);
      expect(cutProblems(mesh.positions, RING, mesh.indices.subarray(12, 24))).toEqual([]);
      expect([...mesh.indices.subarray(24)]).toEqual([0, 1, 2]);
    });

    it('keeps the fan of a face with a bad corner, and drops its triangles at that corner', async () => {
      const { mesh, nanDropped, bodies } = await read(`${L.replace('v 1 2 0', 'v 1 nan 0')}f 1 2 3 4 5 6\n`);
      expect([...mesh.indices]).toEqual([0, 1, 2, 0, 4, 5]);
      expect(nanDropped).toBe(2);
      expect(bodies).toMatchObject([{ triStart: 0, triCount: 2 }]);
    });

    it('reads an L-shaped prism of polygons as one closed solid, every cap triangle facing as its cap', async () => {
      const { vertices, faces } = lPrism(5);
      const text = [...vertices.map((v) => `v ${v.join(' ')}`), ...faces.map((f) => `f ${f.map((v) => v + 1).join(' ')}`), ''].join('\n');
      const { mesh } = await read(text);
      expect(mesh.indices.length).toBe(3 * 20);
      const solid = await solidOf(mesh);
      expect(solid).toMatchObject({ status: 'NoError', components: 1 });
      expect(solid.volume).toBeCloseTo(15, 6);
      // The volume alone is the same with the wrong fan. Twice each cap triangle's area along z: the top cap's four, then the bottom's.
      const twice = Array.from({ length: 8 }, (_, t) => {
        const [a, b, c] = [0, 1, 2].map((k) => 3 * (mesh.indices[3 * t + k] ?? 0)) as [number, number, number];
        const at = (i: number): number => mesh.positions[i] ?? 0;
        return (at(b) - at(a)) * (at(c + 1) - at(a + 1)) - (at(b + 1) - at(a + 1)) * (at(c) - at(a));
      });
      expect(twice.slice(0, 4).every((area) => area > 0)).toBe(true);
      expect(twice.slice(4).every((area) => area < 0)).toBe(true);
      expect(twice.reduce((sum, area) => sum + Math.abs(area), 0)).toBe(12);
    });
  });

  describe('notes (io/notes.ts)', () => {
    const L = 'v 2 0 0\nv 2 1 0\nv 1 1 0\nv 1 2 0\nv 0 2 0\nv 0 0 0\n';
    // Five points round a circle; named every second one they are a face that crosses itself five times.
    const STAR = 'v 0 4 0\nv 4 1 0\nv 2 -4 0\nv -2 -4 0\nv -4 1 0\n';

    it('counts a pentagram and a quad written in Z-order, their fans kept', async () => {
      const star = await read(`${STAR}f 1 3 5 2 4\n`);
      expect([...star.mesh.indices]).toEqual(fanOf([0, 2, 4, 1, 3]));
      expect(star.notes).toEqual([{ kind: 'fans', count: 1 }]);
      const z = await read(`${square}f 1 2 4 3\n`);
      expect([...z.mesh.indices]).toEqual(fanOf([0, 1, 3, 2]));
      expect(z.notes).toEqual([{ kind: 'fans', count: 1 }]);
      // Both in one file, in two bodies, with a face that is cut between them.
      const both = await read(`${STAR}${square}${L}f 1 3 5 2 4\nf 10 11 12 13 14 15\no B\nf 6 7 9 8\n`);
      expect(both.notes).toEqual([{ kind: 'fans', count: 2 }]);
    });

    it('counts a face with a bad corner, whose triangles at that corner are dropped', async () => {
      const result = await read(`${L.replace('v 1 2 0', 'v 1 nan 0')}f 1 2 3 4 5 6\n`);
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 0, 4, 5]);
      expect(result.nanDropped).toBe(2);
      expect(result.notes).toEqual([{ kind: 'fans', count: 1 }]);
    });

    it.each([
      ['the L written from (2, 0), which is cut', `${L}f 1 2 3 4 5 6\n`],
      ['a convex quad', `${square}f 1 2 3 4\n`],
      ['the L with the same vertex named twice in a row', `${L}f 1 2 3 4 4 5 6\n`],
      ['the L with two vertices at one position, one after the other', `${L.replace('v 1 2 0\n', 'v 1 2 0\nv 1 2 0\n')}f 1 2 3 4 5 6 7\n`],
      ['the L with its first corner named again to close it', `${L}f 1 2 3 4 5 6 1\n`],
      ['f 1 2 3 3', `${L}f 1 2 3 3\n`],
      ['f 1 1 2 3', `${L}f 1 1 2 3\n`],
      ['f 1 2 2 3', `${L}f 1 2 2 3\n`],
      ['the L from (0, 0) closed on its first corner', `${L}f 6 1 2 3 4 5 6\n`],
      ['five corners on one line', 'v 0 0 0\nv 1 0 0\nv 2 0 0\nv 3 0 0\nv 4 0 0\nf 1 2 3 4 5\n'],
      ['triangles only', `${square}f 1 2 3\nf 1 3 4\n`],
    ])('makes no note for %s', async (_, text) => {
      expect((await read(text)).notes).toEqual([]);
    });
  });

  it('starts a body at each o that follows a triangle, else renames the current one; g neither starts nor names a body', async () => {
    const { mesh, bodies } = await read(`${square}f 1 2 3\no A\nf 1 3 4\ng\nf 2 3 4\no C\n`);
    expect(bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([
      { name: 'Body 1', triStart: 0, triCount: 1 },
      { name: 'A', triStart: 1, triCount: 2 },
    ]);
    expect([...(mesh.bodyOfTri ?? [])]).toEqual([0, 1, 1]);

    const renamed = await read(`o X\ng Y\n${square}f 1 2 3\nf 1 3 4\n`);
    expect(renamed.bodies.map((b) => b.name)).toEqual(['X']);
    expect(renamed.mesh.bodyOfTri).toBeUndefined();
  });

  it.each([
    ['index 0', `${square}f 0 1 2\n`, 5],
    ['an index past the last vertex', `${square}f 1 2 5\n`, 5],
    ['a negative index before the first vertex', `${square}f -5 1 2\n`, 5],
    ['two vertices only', `${square}f 1 2\n`, 5],
    ['a non-integer index', `${square}f 1 2 x\n`, 5],
    ['two coordinates', 'v 1 2\n', 1],
    ['a malformed coordinate', 'v 1 2 0x3\n', 1],
  ])('fails on %s with its line', async (_, text, line) => {
    await expect(read(text)).rejects.toMatchObject({ code: 'parse-failed', detail: { line } });
  });

  it('drops and counts a face that uses a nan vertex', async () => {
    const { mesh, nanDropped } = await read(`${square}v nan 0 0\nf 1 2 3\nf 1 2 5\n`);
    expect([...mesh.indices]).toEqual([0, 1, 2]);
    expect(nanDropped).toBe(1);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it.each(nonFinite)('drops and counts a face that uses a vertex whose %s is %s', async (axis, value) => {
    const corner = axis === 'y' ? `7 ${value} 7` : `7 7 ${value}`;
    const { mesh, nanDropped } = await read(`${square}v ${corner}\nf 1 2 3\nf 1 2 5\n`);
    expect([...mesh.indices]).toEqual([0, 1, 2]);
    expect(nanDropped).toBe(1);
    // Every v is kept, the non-finite coordinate stored as 0.
    expect([...mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, ...(axis === 'y' ? [7, 0, 7] : [7, 7, 0])]);
    expect(bufferProblems(mesh)).toEqual([]);
  });

  it('reads an OBJ after a UTF-8 BOM as without it', async () => {
    const text = `${square}f 1 2 3\nf 1 3 4\n`;
    const plain = await read(text);
    const bom = await parseObj(withBom(text), LIMITS.maxTriangles, tick);
    expect(bom.mesh.positions).toEqual(plain.mesh.positions);
    expect(bom.mesh.indices).toEqual(plain.mesh.indices);
    expect(bom.mesh.positions.length).toBe(12);
  });

  it.each([
    ['line 1', `v 1 2\n${square}`, 1],
    ['line 3', 'v 0 0 0\nv 1 0 0\nv 1 2\n', 3],
  ])('fails on %s with the same line after a BOM', async (_, text, line) => {
    await expect(read(text)).rejects.toMatchObject({ code: 'parse-failed', detail: { line } });
    await expect(parseObj(withBom(text), LIMITS.maxTriangles, tick)).rejects.toMatchObject({ code: 'parse-failed', detail: { line } });
  });

  it.each([
    ['CR LF', '\r\n'],
    ['CR', '\r'],
  ])('reads %s line ends as LF', async (_, ending) => {
    const text = `# bodies\n${square}f 1 2 3 # first\no A\nf 1 3 4\ng B \nf 2 3 4\n`;
    const lf = await read(text);
    const other = await read(lineEnds(text, ending));
    expect(other.mesh).toEqual(lf.mesh);
    expect(other.bodies).toEqual(lf.bodies);
    expect(lf.bodies.map((b) => b.name)).toEqual(['Body 1', 'A']);
  });

  it.each([
    ['CR LF', 'v 0 0 0\r\nv 1 0 0\r\nv 1 2\r\nv 0 1 0\r\n', 3],
    ['CR', 'v 0 0 0\rv 1 0 0\rv 1 2\rv 0 1 0\r', 3],
    ['mixed LF, CR and CR LF', 'v 0 0 0\nv 1 0 0\rv 0 1 0\r\nv 1 2\n', 4],
    ['LF then CR', 'v 0 0 0\n\rv 1 2\n', 3],
  ])('counts %s line ends in a failure\'s line', async (_, text, line) => {
    await expect(read(text)).rejects.toMatchObject({ code: 'parse-failed', detail: { line } });
  });

  it('refuses more than maxTriangles', async () => {
    await expect(read(`${square}f 1 2 3 4\n`, 1)).rejects.toMatchObject({ code: 'too-large' });
  });

  it('reads 65 535 bodies and refuses 65 536', async () => {
    const many = (n: number): string => `v 0 0 0\nv 1 0 0\nv 0 1 0\n${'o\nf 1 2 3\n'.repeat(n)}`;
    const { mesh, bodies } = await read(many(65_535));
    expect(bodies).toHaveLength(65_535);
    expect(mesh.bodyOfTri?.[65_534]).toBe(65_534);
    expect(bufferProblems(mesh)).toEqual([]);
    await expect(read(many(65_536))).rejects.toMatchObject({ code: 'too-large', detail: { bodies: 65_536, limit: 65_535 } });
  });

  it('awaits pace in the line loop', async () => {
    // 2,049 lines: lines 1, 1025 and 2049 start with a pace.
    const text = 'v 0 0 0\n'.repeat(2046) + 'f 1 2 3\n'.repeat(3);
    let paces = 0;
    await parseObj(strToU8(text), LIMITS.maxTriangles, async () => {
      paces++;
    });
    expect(paces).toBe(3);
  });

  it('awaits pace in a face line by the indices it reads', async () => {
    // 5,001 lines and 5,000 indices: a pace at each 1,024th of the 10,001. Then the face's own pass (io/polygon.ts):
    // its 5,000 corners, all at one point, are read and its fan kept: units 0 and 4,096.
    const text = 'v 0 0 0\n'.repeat(5000) + `f ${Array.from({ length: 5000 }, (_, i) => i + 1).join(' ')}\n`;
    let paces = 0;
    const { mesh } = await parseObj(strToU8(text), LIMITS.maxTriangles, async () => {
      paces++;
    });
    expect(mesh.indices.length).toBe(3 * 4998);
    expect(paces).toBe(12);
  });
});
