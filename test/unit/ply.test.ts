import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { PACE_EVERY, TEXT_PACE_EVERY } from '../../src/geom/pace';
import { LIMITS, type MemoryRule } from '../../src/io/limits';
import { estimateBytes } from '../../src/io/memory';
import { parsePly } from '../../src/io/ply';
import { AppError } from '../../src/rpc/protocol';
import { bufferProblems, concatBytes as concat, cutProblems, fanOf, gridCube, gridCubeQuads, lPrism, PLY_SIZES as SIZES, plyFile, plyHeader, putPlyScalar as putScalar, repeatCutProblems, solidOf, type PlyElement, type PlyFormat, type PlyProperty, type PlyRow } from '../fixtures/gen';

// --- Fixtures. ---

const FORMATS: PlyFormat[] = ['ascii', 'binary_little_endian', 'binary_big_endian'];
const BINARY: PlyFormat[] = ['binary_little_endian', 'binary_big_endian'];
const tick = async (): Promise<void> => {};
const read = (bytes: Uint8Array, maxTriangles = LIMITS.maxTriangles, memory?: MemoryRule) => parsePly(bytes, maxTriangles, tick, memory);
const readText = (text: string, maxTriangles?: number, memory?: MemoryRule) => read(strToU8(text), maxTriangles, memory);

// A 10 × 20 × 30 box at (1, 2, 3), as six outward quads.
const CUBE_VERTICES: number[][] = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [1 + 10 * (i & 1), 2 + 20 * ((i >> 1) & 1), 3 + 30 * (i >> 2)]);
const CUBE_QUADS: number[][] = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 6, 7, 3],
  [0, 4, 6, 2],
  [1, 3, 7, 5],
];
const CUBE_POSITIONS = new Float32Array(CUBE_VERTICES.flat());
const CUBE_INDICES = new Uint32Array(CUBE_QUADS.flatMap(([a = 0, b = 0, c = 0, d = 0]) => [a, b, c, a, c, d]));

interface CubeOptions {
  coordinate?: string;
  count?: string;
  index?: string;
  /** Vertex properties besides x, y, z: scalars around them and a list. */
  extras?: boolean;
  /** An element before `vertex`, with a scalar and a list property. */
  leading?: boolean;
  faceFirst?: boolean;
  listName?: string;
}

function cubeElements(options: CubeOptions = {}): PlyElement[] {
  const { coordinate = 'float', count = 'uchar', index = 'int', extras = false, leading = false, faceFirst = false } = options;
  const xyz: PlyProperty[] = ['x', 'y', 'z'].map((name) => ({ name, type: coordinate }));
  const vertex: PlyElement = extras
    ? {
        name: 'vertex',
        properties: [
          { name: 'confidence', type: 'double' },
          xyz[0] as PlyProperty,
          { name: 'red', type: 'uchar' },
          xyz[1] as PlyProperty,
          { name: 'weights', count: 'ushort', item: 'float' },
          xyz[2] as PlyProperty,
          { name: 'flags', type: 'short' },
        ],
        rows: CUBE_VERTICES.map(([x = 0, y = 0, z = 0], i) => [0.5, x, 200 + i, y, i % 2 ? [0.25, 0.75] : [], z, -i]),
      }
    : { name: 'vertex', properties: xyz, rows: CUBE_VERTICES };
  const face: PlyElement = {
    name: 'face',
    properties: [
      { name: 'quality', type: 'float' },
      { name: options.listName ?? 'vertex_indices', count, item: index },
      { name: 'texcoord', count: 'uchar', item: 'float' },
    ],
    rows: CUBE_QUADS.map((quad, i) => [i, quad, [0.5, 0.5]]),
  };
  const camera: PlyElement = {
    name: 'camera',
    properties: [
      { name: 'focal', type: 'double' },
      { name: 'samples', count: 'int', item: 'short' },
      { name: 'id', type: 'uint' },
    ],
    rows: [
      [35, [1, 2, 3], 7],
      [50, [], 8],
    ],
  };
  const body = faceFirst ? [face, vertex] : [vertex, face];
  return leading ? [camera, ...body] : body;
}

async function expectCube(bytes: Uint8Array): Promise<void> {
  const result = await read(bytes);
  expect(result.mesh.positions).toEqual(CUBE_POSITIONS);
  expect(result.mesh.indices).toEqual(CUBE_INDICES);
  expect(result.mesh.bodyOfTri).toBeUndefined();
  expect(result.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: 12, solid: false, included: true }]);
  expect(result).toMatchObject({ declaredUnit: null, scaleToMm: 1, nanDropped: 0 });
  expect(bufferProblems(result.mesh)).toEqual([]);
  const axis = (k: number): number[] => CUBE_VERTICES.map((v) => v[k] ?? 0);
  expect([0, 1, 2].map((k) => [Math.min(...axis(k)), Math.max(...axis(k))])).toEqual([
    [1, 11],
    [2, 22],
    [3, 33],
  ]);
}

const vertexHeader = (format: string, declared: number | string, type = 'float'): string =>
  `ply\nformat ${format} 1.0\nelement vertex ${declared}\nproperty ${type} x\nproperty ${type} y\nproperty ${type} z\n`;
const faceHeader = (declared: number | string, count = 'uchar', item = 'int'): string => `element face ${declared}\nproperty list ${count} ${item} vertex_indices\n`;
const SQUARE = '0 0 0\n1 0 0\n1 1 0\n0 1 0\n';
/** The header's text, `end_header` and its newline included. */
const textOfHeader = (bytes: Uint8Array): string => {
  const text = new TextDecoder('latin1').decode(bytes);
  return text.slice(0, text.indexOf('end_header\n') + 'end_header\n'.length);
};
/** An ASCII file of the unit square's four vertices and the given face lines. */
const squareText = (faces: string[]): string => `${vertexHeader('ascii', 4)}${faceHeader(faces.length)}end_header\n${SQUARE}${faces.map((f) => `${f}\n`).join('')}`;
/** A file of the unit square's vertices and one face element. */
const squareFile = (format: PlyFormat, faces: number[][], count = 'uchar', item = 'int'): Uint8Array =>
  plyFile(format, [
    { name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] },
    { name: 'face', properties: [{ name: 'vertex_indices', count, item }], rows: faces.map((face) => [face]) },
  ]);

const SQUARE_VERTICES: PlyElement = { name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] };
const stripElement = (strips: number[][], item = 'int', count = 'int'): PlyElement => ({ name: 'tristrips', properties: [{ name: 'vertex_indices', count, item }], rows: strips.map((strip) => [strip]) });
/** A file of the unit square's vertices and one `tristrips` element, one strip a row. */
const stripFile = (format: PlyFormat, strips: number[][], item?: string): Uint8Array => plyFile(format, [SQUARE_VERTICES, stripElement(strips, item)]);

const parseFailure = { name: 'AppError', code: 'parse-failed' };

describe('io/ply', () => {
  const variants = FORMATS.flatMap((format) =>
    (['float', 'double'] as const).flatMap((coordinate) =>
      (['uchar', 'int'] as const).flatMap((count) => [false, true].map((rich) => ({ format, coordinate, count, rich }))),
    ),
  );
  it.each(variants)('reads a cube: $format, $coordinate coordinates, $count counts, extra properties and a leading element: $rich', async (v) => {
    await expectCube(plyFile(v.format, cubeElements({ coordinate: v.coordinate, count: v.count, extras: v.rich, leading: v.rich })));
  });

  it.each(FORMATS)('reads %s with the alternative type names, uint indices and vertex_index', async (format) => {
    await expectCube(plyFile(format, cubeElements({ coordinate: 'float32', count: 'uint8', index: 'uint32', listName: 'vertex_index' })));
    await expectCube(plyFile(format, cubeElements({ coordinate: 'float64', count: 'int16', index: 'uint16', extras: true })));
    await expectCube(plyFile(format, cubeElements({ coordinate: 'short', count: 'ushort', index: 'uchar' })));
  });

  it.each(FORMATS)('reads %s with face before vertex', async (format) => {
    await expectCube(plyFile(format, cubeElements({ faceFirst: true })));
    await expectCube(plyFile(format, cubeElements({ faceFirst: true, extras: true, leading: true })));
  });

  it.each(FORMATS.flatMap((format) => ['\n', '\r\n', '\r'].map((eol) => [format, JSON.stringify(eol), eol] as const)))(
    'reads %s with %s line ends',
    async (format, _, eol) => {
      await expectCube(plyFile(format, cubeElements({ extras: true, leading: true }), eol));
    },
  );

  it.each(BINARY)('reads a CR-only %s file whose first data byte is 0x0A unshifted', async (format) => {
    const properties = ['x', 'y', 'z'].map((name) => ({ name, type: 'uchar' }));
    const rows = [[10, 13, 10], [13, 10, 0], [0, 0, 10]];
    const elements: PlyElement[] = [
      { name: 'vertex', properties, rows },
      { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'uchar' }], rows: [[[0, 1, 2]]] },
    ];
    const bytes = plyFile(format, elements, '\r');
    expect(bytes[strToU8(plyHeader(format, elements, '\r')).length]).toBe(0x0a);
    const { mesh } = await read(bytes);
    expect([...mesh.positions]).toEqual(rows.flat());
    expect([...mesh.indices]).toEqual([0, 1, 2]);
    // The same data after a CR LF header and after an LF header.
    for (const eol of ['\r\n', '\n']) expect([...(await read(plyFile(format, elements, eol))).mesh.positions]).toEqual(rows.flat());
  });

  it('reads a header with a BOM, obj_info, blank lines and trailing spaces', async () => {
    const text = `ply \nformat ascii 1.0\t\nobj_info element vertex 99\n\ncomment property float w\nelement vertex 4 \nproperty float x\nproperty  float\ty\nproperty float z\n${faceHeader(1)}end_header\n${SQUARE}3 0 1 2\n`;
    expect([...(await readText(text)).mesh.indices]).toEqual([0, 1, 2]);
    expect([...(await read(new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8(text)]))).mesh.indices]).toEqual([0, 1, 2]);
  });

  it.each(FORMATS)('fans n-gons and skips faces of fewer than three vertices: %s', async (format) => {
    const result = await read(squareFile(format, [[], [0], [0, 1], [0, 1, 2], [0, 1, 2, 3], [3, 2, 1, 0, 2]]));
    expect([...result.mesh.indices]).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3, 3, 2, 1, 3, 1, 0, 3, 0, 2]);
    expect(result.bodies[0]?.triCount).toBe(6);
  });

  describe('faces of four or more corners (io/polygon.ts)', () => {
    const xyz: PlyProperty[] = ['x', 'y', 'z'].map((name) => ({ name, type: 'float' }));
    // Area 3; from (2, 0) the fan lays a triangle across the notch.
    const L = [[2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]];
    const L_RING = [0, 1, 2, 3, 4, 5];
    const lVertices: PlyElement = { name: 'vertex', properties: xyz, rows: L.map(([x = 0, y = 0]) => [x, y, 0]) };
    const faces = (rows: number[][]): PlyElement => ({ name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: rows.map((row) => [row]) });

    it.each(FORMATS)('cuts the L written from (2, 0) inside the face, vertex before face and face before vertex: %s', async (format) => {
      for (const elements of [[lVertices, faces([L_RING])], [faces([L_RING]), lVertices]]) {
        const result = await read(plyFile(format, elements));
        expect(cutProblems(result.mesh.positions, L_RING, fanOf(L_RING))).not.toEqual([]);
        expect(cutProblems(result.mesh.positions, L_RING, result.mesh.indices)).toEqual([]);
        expect(result.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: 4, solid: false, included: true }]);
        expect(result.nanDropped).toBe(0);
        expect(bufferProblems(result.mesh)).toEqual([]);
      }
    });

    // The file of perf-budget.json's `ply-2.5Mq` row, at n = 645: every quad is convex and keeps its fan.
    it.each(FORMATS)('reads gridCube(3) written as 54 quads to gridCube(3)\'s own triangles: %s', async (format) => {
      const elements = gridCubeQuads(3);
      expect(elements.map((element) => element.rows.length)).toEqual([56, 54]);
      const bytes = plyFile(format, elements);
      if (format !== 'ascii') expect(bytes.length - strToU8(plyHeader(format, elements)).length).toBe(12 * 56 + 17 * 54);
      const { mesh } = await read(bytes);
      expect(mesh.positions).toEqual(gridCube(3).positions);
      expect(mesh.indices).toEqual(gridCube(3).indices);
    });

    it.each(FORMATS)('keeps the L written from (0, 0), whose fan is right: %s', async (format) => {
      const ring = [5, 0, 1, 2, 3, 4];
      expect([...(await read(plyFile(format, [lVertices, faces([ring])]))).mesh.indices]).toEqual(fanOf(ring));
    });

    // Corners in a row at one position are read as one corner; each set aside keeps a triangle with no area, in the
    // face's last slots: the corner before it, itself, the next kept corner.
    it.each(FORMATS)('cuts the L written from (2, 0) with corners in a row at one position: %s', async (format) => {
      // Vertex 6 is at vertex 3's position.
      const vertices: PlyElement = { ...lVertices, rows: [...lVertices.rows, [1, 2, 0]] };
      const cases: [number[], number[]][] = [
        [[0, 1, 2, 3, 6, 4, 5], [3, 6, 4]],
        [[0, 1, 2, 3, 3, 4, 5], [3, 3, 4]],
        [[0, 1, 2, 3, 4, 5, 0], [5, 0, 0]],
      ];
      for (const [ring, filler] of cases) {
        const result = await read(plyFile(format, [vertices, faces([ring])]));
        expect([...result.mesh.indices]).not.toEqual(fanOf(ring));
        const { kept, aside, problems } = repeatCutProblems(result.mesh.positions, ring, result.mesh.indices);
        expect(problems).toEqual([]);
        expect(kept).toEqual(L_RING);
        expect(aside).toHaveLength(1);
        expect(cutProblems(result.mesh.positions, kept, result.mesh.indices.subarray(0, 12))).toEqual([]);
        expect([...result.mesh.indices.subarray(12)]).toEqual(filler);
        expect(result.bodies).toMatchObject([{ triStart: 0, triCount: 5 }]);
        expect(result.nanDropped).toBe(0);
      }
      // A triangle written as a quad, and the L from (0, 0) closed on its first corner: their fans are right.
      for (const ring of [[0, 1, 2, 2], [5, 0, 1, 2, 3, 4, 5]]) {
        expect([...(await read(plyFile(format, [vertices, faces([ring])]))).mesh.indices]).toEqual(fanOf(ring));
      }
    });

    it.each(FORMATS)('cuts a face in its own slots, the triangles, strips and faces around it as read: %s', async (format) => {
      const arrow: PlyElement = { name: 'vertex', properties: xyz, rows: [[0, 0, 0], [2, 1, 0], [4, 0, 0], [2, 4, 0]] };
      // A triangle, a quad whose fan is right, the arrowhead (its corner 1 is inward), a triangle.
      const rows = [[3, 2, 1], [1, 2, 3, 0], [0, 1, 2, 3], [0, 2, 3]];
      const strips = stripElement([[0, 1, 2, 3]]);
      // Which right cut is made is not promised: the arrowhead has one, written here as the pass gives it.
      const cut = [3, 0, 1, 3, 1, 2];
      expect(cutProblems(arrow.rows.flat() as number[], [0, 1, 2, 3], cut)).toEqual([]);
      expect([...(await read(plyFile(format, [arrow, faces(rows)]))).mesh.indices]).toEqual([3, 2, 1, 1, 2, 3, 1, 3, 0, ...cut, 0, 2, 3]);
      expect([...(await read(plyFile(format, [strips, faces(rows), arrow]))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 3, 2, 1, 1, 2, 3, 1, 3, 0, ...cut, 0, 2, 3]);
      expect([...(await read(plyFile(format, [faces(rows), arrow, strips]))).mesh.indices]).toEqual([3, 2, 1, 1, 2, 3, 1, 3, 0, ...cut, 0, 2, 3, 0, 1, 2, 1, 3, 2]);
    });

    it.each(FORMATS)('leaves a tristrips row over the arrowhead\'s vertices as read: %s', async (format) => {
      const arrow: PlyElement = { name: 'vertex', properties: xyz, rows: [[0, 0, 0], [2, 1, 0], [4, 0, 0], [2, 4, 0]] };
      expect([...(await read(plyFile(format, [arrow, stripElement([[0, 1, 2, 3]])]))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2]);
      expect([...(await read(plyFile(format, [arrow, stripElement([[0, 1, 2, 3, 0, 1]], 'uint')]))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 2, 3, 0, 3, 1, 0]);
    });

    it.each(FORMATS)('keeps the fan of a face with a bad corner, and drops its triangles at that corner: %s', async (format) => {
      const rows = L.map(([x = 0, y = 0], i) => [x, i === 3 ? Number.NaN : y, 0]);
      const result = await read(plyFile(format, [{ ...lVertices, rows }, faces([L_RING])]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 0, 4, 5]);
      expect(result.nanDropped).toBe(2);
      expect(result.bodies).toMatchObject([{ triStart: 0, triCount: 2 }]);
    });

    it.each(FORMATS)('reads an L-shaped prism of polygons as one closed solid, every cap triangle facing as its cap: %s', async (format) => {
      const { vertices, faces: prism } = lPrism(5);
      const { mesh } = await read(plyFile(format, [{ name: 'vertex', properties: xyz, rows: vertices }, faces(prism)]));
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

  it('reads ASCII tokens whatever the lines they are on, and ignores what follows the last element', async () => {
    const text = `${vertexHeader('ascii', 4)}${faceHeader(2)}end_header\n0 0 0 1 0 0\n1 1 0\n\n0 1\n0 3 0 1 2 4\n0\n1 2 3\ntrailing junk 1e999 \x00\xff`;
    expect([...(await readText(text)).mesh.indices]).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3]);
    const binary = squareFile('binary_little_endian', [[0, 1, 2]]);
    expect([...(await read(concat(binary, new Uint8Array(17).fill(0xff)))).mesh.indices]).toEqual([0, 1, 2]);
  });

  it('skips unread ASCII tokens without reading them, and reads integer-typed coordinates as decimals', async () => {
    const text = `ply\nformat ascii 1.0\nelement vertex 3\nproperty float nx\nproperty int x\nproperty int y\nproperty int z\nproperty list uchar float uv\n${faceHeader(1)}end_header\n? 0 0 0 2 a b\nxyz 1.5 0 0 0\n- 0 2e0 0 1 0x10\n3 0 1 2\n`;
    const { mesh } = await readText(text);
    expect([...mesh.positions]).toEqual([0, 0, 0, 1.5, 0, 0, 0, 2, 0]);
    expect([...mesh.indices]).toEqual([0, 1, 2]);
  });

  // Tokens.coordinate reads a decimal from its bytes (exactly up to 15 digits and a power of ten within 22; to the
  // float32 it rounds to up to 40 digits and a power within 66) and any other token through a string; every token
  // must give the float32 Number() gives.
  it('reads every ASCII decimal as Number() does, whichever way the token is read', async () => {
    const tokens = [
      ...['0', '-0', '+0', '-0.0', '.5', '-.5', '+.5', '5.', '-5.', '007', '0.1', '-0.1', '1.5', '90', '0.000000000000001', '999999999999999', '-999999999999999', '99999.9999999999', '.000000000000123', '123456789012345.', '000000000000000'],
      // Halfway between two float32, and a hair to either side.
      ...['16777217', '16777217.000001', '16777216.999999', '0.100000001490116', '1.00000005960464', '1.00000005960465'],
      // Exponents, to the edge of what is read from the bytes and past it.
      ...['1e3', '-2.5E-3', '1.e2', '.5e1', '1.234560e+01', '-9.999999e-05', '1e22', '1e23', '1e-22', '1e-23', '999999999999999e22', '0.000000000000001e37', '123456789012345e-20', '1.5e-45', '7e-46', '1e-400', '1e0022', '1e+000', '0e99'],
      // 16 digits and more, and powers past 22: read to the float32 they round to.
      ...['1234567890123456', '0.30000000000000004', '0000000000000001.5', '1.0000000596046448', '3.4028234663852886e38', '1234567890123456e-10', '45.12345678901234567', '1e30', '1e38', '3.5e38', '1e39', '-1e39', '1e-44', '1e-46', '-1e-46', '1e66', '1e-66', '1e67', '1e-67', '0.0000000000000000000000000000000000000001', '0.00000000000000000000000000000000000000001', '0000000000000000000000000000000000000000', '00000000000000000000000000000000000000000'],
      // The largest float32, and around the half step over it.
      ...['340282346638528859811704183484516925440', '340282356779733661637539395458142568447', '340282356779733661637539395458142568448', '3.40282356e38', '3.40282357e38'],
      // On and a hair off the middle of two float32, where a read within SLACK cannot tell: through a string.
      ...[16777217, 33554434, 33554438, 1073741888, 1073742016].flatMap((middle) => [`${middle}`, `${middle}.00000000000000000001`, `${middle - 1}.99999999999999999999`, `${middle}0000000000000000e-16`, `-${middle}.00000000000000000001`]),
    ];
    // Seeded: one to 44 digits, a point anywhere or nowhere, either sign or none, and for one in three an exponent.
    let seed = 0x9e3779b9;
    const random = (n: number): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
    while (tokens.length < 12000) {
      const digits = Array.from({ length: 1 + random(random(2) === 0 ? 16 : 44) }, () => String(random(10))).join('');
      const point = random(digits.length + 2);
      const exponent = random(3) === 0 ? `${['e', 'E'][random(2)]}${['', '-', '+'][random(3)]}${random(80)}` : '';
      tokens.push(['', '-', '+'][random(3)] + (point > digits.length ? digits : `${digits.slice(0, point)}.${digits.slice(point)}`) + exponent);
    }
    // One token a vertex: a vertex with a coordinate beyond float32 is zeroed whole.
    const { mesh } = await readText(`${vertexHeader('ascii', tokens.length, 'double')}end_header\n${tokens.map((token) => `${token} 1 2\n`).join('')}`);
    expect(mesh.positions.length).toBe(3 * tokens.length);
    let beyond = 0;
    tokens.forEach((token, i) => {
      const value = Math.fround(Number(token));
      if (!Number.isFinite(value)) beyond++;
      const expected = Number.isFinite(value) ? [value, 1, 2] : [0, 0, 0];
      if (!expected.every((e, k) => Object.is(mesh.positions[3 * i + k], e))) throw new Error(`${token}: ${mesh.positions[3 * i]}`);
    });
    expect(beyond).toBeGreaterThan(10);
  });

  it('a point cloud gives zero triangles', async () => {
    for (const format of FORMATS) {
      const result = await read(plyFile(format, [cubeElements()[0] as PlyElement]));
      expect(result.mesh.positions).toEqual(CUBE_POSITIONS);
      expect(result.mesh.indices).toEqual(new Uint32Array(0));
      expect(result.nanDropped).toBe(0);
      expect(result.bodies.map((b) => b.triCount)).toEqual([0]);
    }
    // No element at all, and faces declared as none.
    expect((await readText('ply\nformat ascii 1.0\nend_header\n')).mesh.indices.length).toBe(0);
    expect((await readText(`${vertexHeader('ascii', 0)}${faceHeader(0)}end_header\n`)).mesh.positions.length).toBe(0);
  });

  describe('notes (io/notes.ts)', () => {
    const xyz: PlyProperty[] = ['x', 'y', 'z'].map((name) => ({ name, type: 'float' }));
    const points = (rows: number[][]): PlyElement => ({ name: 'vertex', properties: xyz, rows: rows.map(([x = 0, y = 0]) => [x, y, 0]) });
    const faces = (rows: number[][]): PlyElement => ({ name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: rows.map((row) => [row]) });
    // Five points round a circle, named every second one: a face that crosses itself five times.
    const STAR = points([[0, 4], [4, 1], [2, -4], [-2, -4], [-4, 1]]);
    const STAR_RING = [0, 2, 4, 1, 3];
    // The unit square, then five points on one line.
    const MIXED = points([[0, 0], [1, 0], [1, 1], [0, 1], [5, 0], [6, 0], [7, 0], [8, 0], [9, 0]]);
    const Z_RING = [0, 1, 3, 2];
    const LINE_RING = [4, 5, 6, 7, 8];
    const L = points([[2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0], [1, 2]]);

    it.each(FORMATS)('counts the faces of fewer than three indices, and the face left as a fan that no cut was found for: %s', async (format) => {
      const result = await read(squareFile(format, [[], [0], [0, 1], [0, 1, 2], [0, 1, 2, 3], [3, 2, 1, 0, 2]]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3, 3, 2, 1, 3, 1, 0, 3, 0, 2]);
      expect(result.notes).toEqual([{ kind: 'short-faces', count: 3 }, { kind: 'fans', count: 1 }]);
    });

    it.each(FORMATS)('counts the strip runs of one or two indices, not an empty run or an empty row: %s', async (format) => {
      // The runs `0`; `0 1`; `0 1` and `2 3`; `0 1`; `2 3`. The empty row and the lone −1 are not counted.
      const result = await read(stripFile(format, [[], [0], [0, 1], [0, 1, -1, 2, 3], [-1], [0, 1], [2, 3]]));
      expect(result.mesh.indices).toEqual(new Uint32Array(0));
      expect(result.notes).toEqual([{ kind: 'short-faces', count: 6 }]);
      // A run of three or more is a strip, however it ends; a short run before a restart at the row's end is one.
      expect((await read(stripFile(format, [[0, 1, 2, -1], [0, 1, 2, 3, -1, -1]]))).notes).toEqual([]);
      expect((await read(stripFile(format, [[0, 1, 2, -1, 3, -1]]))).notes).toEqual([{ kind: 'short-faces', count: 1 }]);
    });

    it.each(FORMATS)('makes one note of a short face and a short strip run: %s', async (format) => {
      const result = await read(plyFile(format, [SQUARE_VERTICES, faces([[0, 1, 2], [2, 3]]), stripElement([[0, 1, 2, 3, -1, 1]])]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 0, 1, 2, 1, 3, 2]);
      expect(result.notes).toEqual([{ kind: 'short-faces', count: 2 }]);
    });

    it.each(FORMATS)('counts a pentagram and a quad written in Z-order, their fans kept: %s', async (format) => {
      const star = await read(plyFile(format, [STAR, faces([STAR_RING])]));
      expect([...star.mesh.indices]).toEqual(fanOf(STAR_RING));
      expect(star.notes).toEqual([{ kind: 'fans', count: 1 }]);
      const z = await read(plyFile(format, [MIXED, faces([Z_RING])]));
      expect([...z.mesh.indices]).toEqual(fanOf(Z_RING));
      expect(z.notes).toEqual([{ kind: 'fans', count: 1 }]);
      // Both in one file, as two faces of it: the star's vertices after the nine of MIXED.
      const both: PlyElement = { ...MIXED, rows: [...MIXED.rows, ...STAR.rows] };
      const starRing = STAR_RING.map((v) => v + 9);
      const two = await read(plyFile(format, [both, faces([starRing, Z_RING])]));
      expect([...two.mesh.indices]).toEqual([...fanOf(starRing), ...fanOf(Z_RING)]);
      expect(two.notes).toEqual([{ kind: 'fans', count: 2 }]);
      // Five corners on one line have exactly no area: not counted.
      const three = await read(plyFile(format, [both, faces([starRing, LINE_RING, Z_RING])]));
      expect([...three.mesh.indices]).toEqual([...fanOf(starRing), ...fanOf(LINE_RING), ...fanOf(Z_RING)]);
      expect(three.notes).toEqual([{ kind: 'fans', count: 2 }]);
    });

    it.each(FORMATS)('makes no note for a face that is cut, keeps its right fan or has no area: %s', async (format) => {
      const quiet: [PlyElement, number[]][] = [
        [L, [0, 1, 2, 3, 4, 5]], // the L from (2, 0): cut
        [MIXED, [0, 1, 2, 3]], // a convex quad
        [MIXED, LINE_RING], // five corners on one line
        [L, [0, 1, 2, 3, 6, 4, 5]], // the L with two corners in a row at one position: cut
        [L, [0, 1, 2, 3, 3, 4, 5]],
        [L, [0, 1, 2, 3, 4, 5, 0]],
        [L, [0, 1, 2, 2]], // a triangle written as a quad
        [L, [5, 0, 1, 2, 3, 4, 5]], // the L from (0, 0), closed on its first corner
      ];
      for (const [vertices, ring] of quiet) expect((await read(plyFile(format, [vertices, faces([ring])]))).notes).toEqual([]);
    });

    it.each(FORMATS)('counts a face with a bad corner, whose triangles at that corner are dropped: %s', async (format) => {
      const rows = L.rows.slice(0, 6).map(([x = 0, y = 0], i) => [x, i === 3 ? Number.NaN : y, 0]);
      const result = await read(plyFile(format, [{ ...L, rows }, faces([[0, 1, 2, 3, 4, 5]])]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 0, 4, 5]);
      expect(result.nanDropped).toBe(2);
      expect(result.notes).toEqual([{ kind: 'fans', count: 1 }]);
    });

    it.each(FORMATS)('says an edge element with rows, and no other element: %s', async (format) => {
      const pair: PlyProperty[] = [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }];
      const triangle = faces([[0, 1, 2]]);
      const edges: PlyElement = { name: 'edge', properties: pair, rows: [[0, 1], [1, 2]] };
      for (const elements of [[SQUARE_VERTICES, triangle, edges], [edges, SQUARE_VERTICES, triangle]]) {
        const result = await read(plyFile(format, elements));
        expect([...result.mesh.indices]).toEqual([0, 1, 2]);
        expect(result.notes).toEqual([{ kind: 'lines', lines: true, points: false }]);
      }
      expect((await read(plyFile(format, [SQUARE_VERTICES, triangle, { ...edges, rows: [] }]))).notes).toEqual([]);
      expect((await read(plyFile(format, [SQUARE_VERTICES, triangle, { ...edges, name: 'material' }]))).notes).toEqual([]);
      // Rows declared with no property hold no data, so there is no line in the file to speak of.
      const bare = await read(plyFile(format, [SQUARE_VERTICES, triangle, { ...edges, properties: [], rows: [[], [], [], [], []] }]));
      expect([...bare.mesh.indices]).toEqual([0, 1, 2]);
      expect(bare.notes).toEqual([]);
    });

    it.each(FORMATS)('returns an empty list for a file with nothing short and no face left as a fan: %s', async (format) => {
      expect((await read(plyFile(format, cubeElements()))).notes).toEqual([]);
      expect((await read(plyFile(format, cubeElements({ leading: true, extras: true, faceFirst: true })))).notes).toEqual([]);
      expect((await read(stripFile(format, [[0, 1, 2, 3]]))).notes).toEqual([]);
    });

    it.each(BINARY)('gives a file the memory rule refuses its refusal and no note: %s', async (format) => {
      const bytes = plyFile(format, [STAR, faces([STAR_RING, [0, 1]])]);
      // A figure the five vertices pass and the file's three triangles do not: the check with the final counts.
      const figure = Math.ceil(estimateBytes(bytes.length, 0, 5) * 1.1) + 1000;
      await expect(parsePly(bytes, LIMITS.maxTriangles, tick, { bytes: figure })).rejects.toMatchObject({ code: 'too-large', detail: { triangles: 3 } });
      expect((await parsePly(bytes, LIMITS.maxTriangles, tick, { bytes: figure, ask: true, anyway: true })).notes).toEqual([{ kind: 'short-faces', count: 1 }, { kind: 'fans', count: 1 }]);
    });
  });

  describe('non-finite coordinates', () => {
    const cases = (['float', 'double'] as const).flatMap((type) =>
      [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, ...(type === 'double' ? [1e39, -3.5e38] : [])].flatMap((value) =>
        [0, 1, 2].map((axis) => ({ type, value, axis })),
      ),
    );
    it.each(BINARY.flatMap((format) => cases.map((c) => ({ format, ...c }))))('drops the triangles of a $type $value on axis $axis: $format', async (c) => {
      const bad = [5, 6, 7];
      bad[c.axis] = c.value;
      for (const withList of [false, true]) {
        const properties: PlyProperty[] = ['x', 'y', 'z'].map((name) => ({ name, type: c.type }));
        if (withList) properties.push({ name: 'weights', count: 'uchar', item: 'float' });
        const rows: PlyRow[] = [[0, 0, 0], [1, 0, 0], bad, [1, 1, 0], [0, 1, 0]].map((row) => (withList ? [...row, [1]] : row));
        const elements: PlyElement[] = [
          { name: 'vertex', properties, rows },
          { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: [[[0, 1, 3]], [[0, 1, 2]], [[2, 3, 4]], [[0, 3, 4, 2]], [[0, 3, 4]]] },
        ];
        const result = await read(plyFile(c.format, elements));
        expect([...result.mesh.indices]).toEqual([0, 1, 3, 0, 3, 4, 0, 3, 4]);
        expect(result.nanDropped).toBe(3);
        expect(result.bodies).toMatchObject([{ triStart: 0, triCount: 3 }]);
        expect([...result.mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]);
        expect(bufferProblems(result.mesh)).toEqual([]);
      }
    });

    it.each(['nan', 'NaN', 'inf', '-inf', '+Infinity', '1e39', '-1e400'].flatMap((token) => [0, 1, 2].map((axis) => [token, axis] as const)))(
      'drops the triangles of an ASCII %s on axis %i',
      async (token, axis) => {
        const bad = ['5', '6', '7'];
        bad[axis] = token;
        const text = `${vertexHeader('ascii', 5, 'double')}${faceHeader(3)}end_header\n0 0 0\n1 0 0\n${bad.join(' ')}\n1 1 0\n0 1 0\n3 0 1 2\n4 0 1 3 4\n3 2 3 4\n`;
        const result = await readText(text);
        expect([...result.mesh.indices]).toEqual([0, 1, 3, 0, 3, 4]);
        expect(result.nanDropped).toBe(2);
        expect([...result.mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]);
      },
    );

    it('keeps the largest float32 written as a double', async () => {
      const max = 3.4028234663852886e38;
      const elements: PlyElement[] = [{ name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'double' })), rows: [[max, -max, 0]] }];
      for (const format of FORMATS) expect([...(await read(plyFile(format, elements))).mesh.positions]).toEqual([max, -max, 0]);
    });

    it('rejects an ASCII coordinate that is not a decimal', async () => {
      for (const token of ['0x10', 'abc', '1,5', '--1']) {
        await expect(readText(`${vertexHeader('ascii', 1)}end_header\n0 ${token} 0\n`)).rejects.toMatchObject({ ...parseFailure, detail: { line: 8 } });
      }
    });
  });

  describe('lists and indices', () => {
    it.each(BINARY)('rejects a negative list count: %s', async (format) => {
      for (const count of ['char', 'short', 'int']) {
        const bytes = squareFile(format, [[0, 1, 2]], count);
        const at = bytes.length - 12 - (SIZES[count] ?? 0);
        putScalar(new DataView(bytes.buffer), at, count, -1, format === 'binary_little_endian');
        await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: { offset: at } });
      }
      // On a list that is skipped.
      const elements: PlyElement[] = [{ name: 'other', properties: [{ name: 'values', count: 'char', item: 'int' }], rows: [[[]]] }];
      const bytes = plyFile(format, elements);
      bytes[bytes.length - 1] = 0xff;
      await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: { offset: bytes.length - 1 } });
    });

    it('rejects a negative ASCII list count, and reads -0 as none', async () => {
      await expect(readText(squareText(['3 0 1 2', '-1']))).rejects.toMatchObject({ ...parseFailure, detail: { line: 15 } });
      await expect(readText(`ply\nformat ascii 1.0\nelement other 1\nproperty list char int values\nend_header\n-2\n`)).rejects.toMatchObject({ ...parseFailure, detail: { line: 6 } });
      expect([...(await readText(squareText(['-0', '+3 +0 1 2']))).mesh.indices]).toEqual([0, 1, 2]);
    });

    it.each(['3.0 0 1 2', '3 0 1.0 2', '3 0 1e0 2', '3 0 x 2', '3 0 1 0x2', '3 0 + 2', '3 0 4294967296 2', '4294967296'])('rejects the ASCII face "%s"', async (face) => {
      await expect(readText(squareText(['3 0 1 2', face]))).rejects.toMatchObject({ ...parseFailure, detail: { line: 15 } });
    });

    it.each(FORMATS)('rejects an index outside the vertices: %s', async (format) => {
      const at = format === 'ascii' ? { line: 16 } : { offset: squareFile(format, [[0, 1, 2]]).length + 1 + 8 };
      await expect(read(squareFile(format, [[0, 1, 2], [0, 1, 4], [0, 1, 2]]))).rejects.toMatchObject({ ...parseFailure, detail: at });
      await expect(read(squareFile(format, [[0, 1, 2], [0, 1, -1], [0, 1, 2]]))).rejects.toMatchObject({ ...parseFailure, detail: at });
      await expect(read(squareFile(format, [[0, 1, 4294967295]], 'uchar', 'uint'))).rejects.toMatchObject(parseFailure);
      // In a face that makes no triangle.
      await expect(read(squareFile(format, [[9]]))).rejects.toMatchObject(parseFailure);
      expect((await read(squareFile(format, [[0, 1, 3]]))).mesh.indices.length).toBe(3);
    });

    // A binary row of three uchar is 3 bytes in the file and 12 as positions: the file's size is no bound, and the
    // triangle limit is none either. The memory estimate is.
    it.each(FORMATS)('refuses or asks by the memory estimate, not by a vertex count: %s', async (format) => {
      const vertices = (count: number, type: string): PlyElement => ({ name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type })), rows: Array.from({ length: count }, () => [0, 0, 0]) });
      const face: PlyElement = { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: [[[0, 1, 2]]] };
      for (const type of ['uchar', 'float']) {
        for (const order of [(v: PlyElement) => [v, face], (v: PlyElement) => [face, v]]) {
          const six = plyFile(format, order(vertices(6, type)));
          const seven = plyFile(format, order(vertices(7, type)));
          // Where HEAD answered too-large { vertices: 7, limit: 6 }.
          expect((await read(seven, 2)).mesh.positions.length).toBe(21);
          const memory = { bytes: Math.ceil((estimateBytes(six.length, 1, 6) * 110) / 100) };
          expect((await read(six, 2, memory)).mesh.positions.length).toBe(18);
          const over = { memory: estimateBytes(seven.length, 1, 7), limit: Math.floor((memory.bytes * 100) / 110), triangles: 1, vertices: 7 };
          const refused: unknown = await read(seven, 2, memory).catch((e: unknown) => e);
          expect(refused).toMatchObject({ name: 'AppError', code: 'too-large', detail: { ...over, say: 'Export it with less detail.' } });
          expect((refused as AppError).detail).not.toHaveProperty('yes');
          await expect(read(seven, 2, { ...memory, anyway: true })).rejects.toMatchObject({ code: 'too-large', detail: over });
          await expect(read(seven, 2, { ...memory, ask: true })).rejects.toMatchObject({ name: 'AppError', code: 'too-large', detail: { ...over, yes: 'Open anyway', no: 'Don’t open' } });
          expect((await read(seven, 2, { ...memory, ask: true, anyway: true })).mesh.positions.length).toBe(21);
        }
      }
      // A declared count alone is not refused as too large: the rows must be there.
      await expect(readText(`${vertexHeader(format, 7, 'uchar')}end_header\n`, 2)).rejects.toMatchObject(parseFailure);
      await expect(readText(`${vertexHeader(format, 4_000_000_000, 'uchar')}end_header\n`, 2, { bytes: 1 })).rejects.toMatchObject(parseFailure);
    });

    // The first check stands before the positions are made (fixed binary rows; rows with a list; ASCII): its refusal
    // has the triangles read so far. The check after the last element would say 1 where the vertices come first.
    it.each(FORMATS)('refuses over the memory estimate at the vertex element, before its positions are made: %s', async (format) => {
      const face: PlyElement = { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: [[[0, 1, 2]]] };
      for (const withList of [false, true]) {
        const properties: PlyProperty[] = ['x', 'y', 'z'].map((name) => ({ name, type: 'float' }));
        if (withList) properties.push({ name: 'weights', count: 'uchar', item: 'float' });
        const vertex: PlyElement = { name: 'vertex', properties, rows: Array.from({ length: 7 }, (_, i): PlyRow => (withList ? [i, 0, 0, [1]] : [i, 0, 0])) };
        for (const [elements, triangles] of [[[vertex, face], 0], [[face, vertex], 1]] as const) {
          const bytes = plyFile(format, [...elements]);
          const detail = { memory: estimateBytes(bytes.length, triangles, 7), limit: 0, triangles, vertices: 7 };
          await expect(read(bytes, 2, { bytes: 1 })).rejects.toMatchObject({ name: 'AppError', code: 'too-large', detail });
          await expect(read(bytes, 2, { bytes: 1, ask: true })).rejects.toMatchObject({ code: 'too-large', detail: { ...detail, yes: 'Open anyway' } });
          expect((await read(bytes, 2, { bytes: 1, ask: true, anyway: true })).mesh.positions.length).toBe(21);
        }
      }
    });

    // The vertices' array is not made for rows the bytes cannot hold; the rows are read all the same, and the failure is
    // the one HEAD (dae6c41) gave, pinned there before the reader changed.
    it.each([
      ['runs out after the face line', 1000, '3 0 1 2\n', 15],
      ['runs out one row over', 5, '3 0 1 2\n', 15],
      ['meets a bad token first', 1000, '3 0 x 2\n', 14],
      ['runs out on the last line', 4_000_000_000, '3 0 1 2', 14],
    ])('an ASCII file declaring more vertices than its bytes hold %s', async (_, declared, last, line) => {
      await expect(readText(`${vertexHeader('ascii', declared)}${faceHeader(1)}end_header\n${SQUARE}${last}`)).rejects.toMatchObject({ ...parseFailure, detail: { line } });
    });

    it.each(BINARY)('a binary file with a list in its vertex rows, declaring more than its bytes hold, fails at its end: %s', async (format) => {
      const vertex = (count: number): PlyElement => ({ name: 'vertex', properties: [{ name: 'x', type: 'float' }, { name: 'y', type: 'float' }, { name: 'z', type: 'float' }, { name: 'w', count: 'uchar', item: 'float' }], rows: Array.from({ length: count }, () => [1, 2, 3, []]) });
      const bytes = plyFile(format, [vertex(4)]);
      expect((await read(bytes)).mesh.positions).toEqual(new Float32Array([1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3]));
      const text = textOfHeader(bytes).replace('element vertex 4', 'element vertex 4000000000');
      const declared = concat(strToU8(text), bytes.subarray(textOfHeader(bytes).length));
      await expect(read(declared)).rejects.toMatchObject({ ...parseFailure, detail: { offset: declared.length } });
    });

    it.each(FORMATS)('returns positions that own their buffer exactly, whatever the rows: %s', async (format) => {
      for (const options of [{}, { extras: true }, { faceFirst: true }, { leading: true, extras: true }]) {
        const { positions } = (await read(plyFile(format, cubeElements(options)))).mesh;
        expect(positions).toEqual(CUBE_POSITIONS);
        expect([positions.byteOffset, positions.buffer.byteLength]).toEqual([0, 4 * 24]);
      }
      // 1,000 vertices: where a doubling builder would have held 4,096 floats before its copy.
      const rows = Array.from({ length: 1000 }, (_, i) => [i, 0, 0]);
      const many = await read(plyFile(format, [{ name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows }]));
      expect([many.mesh.positions.byteOffset, many.mesh.positions.buffer.byteLength]).toEqual([0, 12_000]);
    });

    it.each(FORMATS)('rejects a face when there is no vertex: %s', async (format) => {
      const face: PlyElement = { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: [[[0, 0, 0]]] };
      await expect(read(plyFile(format, [face]))).rejects.toMatchObject(parseFailure);
      await expect(read(plyFile(format, [face, { name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows: [] }]))).rejects.toMatchObject(parseFailure);
    });

    it.each(FORMATS)('counts triangles as read against the limit: %s', async (format) => {
      const faces = [[0, 1, 2, 3], [0, 1, 2]];
      expect((await read(squareFile(format, faces), 3)).mesh.indices.length).toBe(9);
      await expect(read(squareFile(format, faces), 2)).rejects.toMatchObject({ name: 'AppError', code: 'too-large', detail: { limit: 2 } });
      // In its own words (io/refusals.ts): the limit, and nothing of the count, which stops at the first triangle over.
      const refused = await read(squareFile(format, faces), 2).then(() => null, (e: unknown) => e as AppError);
      expect(refused?.message).toBe('This model has more than 2 triangles, the most skadify reads.');
      expect(refused?.detail).toEqual({ limit: 2, say: 'Export it with less detail.' });
      // ASCII meets the limit before the rest of the face is asked for; a binary list is checked whole first.
      const cut = squareFile(format, [[0, 1, 2, 3, 0, 1, 2, 3]]);
      const code = format === 'ascii' ? 'too-large' : 'parse-failed';
      await expect(read(cut.subarray(0, cut.length - (format === 'ascii' ? 6 : 12)), 2)).rejects.toMatchObject({ code });
    });
  });

  describe('tristrips', () => {
    it.each(FORMATS)('reads a strip, its odd triangles wound the other way: %s', async (format) => {
      for (const item of ['int', 'short', 'char', 'uint', 'uchar']) {
        const result = await read(stripFile(format, [[0, 1, 2, 3]], item));
        expect([...result.mesh.indices]).toEqual([0, 1, 2, 1, 3, 2]);
        expect(result.mesh.positions).toEqual(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]));
        expect(result.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: 2, solid: false, included: true }]);
        expect(result.nanDropped).toBe(0);
        expect(bufferProblems(result.mesh)).toEqual([]);
      }
    });

    it.each(FORMATS)('ends a run at −1, and at the end of a row: %s', async (format) => {
      for (const item of ['int', 'short', 'char']) {
        expect([...(await read(stripFile(format, [[0, 1, 2, -1, 1, 3, 2]], item))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2]);
        // The parity starts again with each run.
        expect([...(await read(stripFile(format, [[0, 1, 2, 3, -1, 0, 1, 2, 3], [-1, -1, 3, 2, 1, -1]], item))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 0, 1, 2, 1, 3, 2, 3, 2, 1]);
      }
      expect([...(await read(stripFile(format, [[0, 1, 2], [1, 3, 2]]))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2]);
    });

    it.each(FORMATS)('gives nothing for a run of fewer than three: %s', async (format) => {
      const result = await read(stripFile(format, [[], [0], [0, 1], [0, 1, -1, 2, 3], [-1], [0, 1], [2, 3]]));
      expect(result.mesh.indices).toEqual(new Uint32Array(0));
      expect(result.bodies.map((b) => b.triCount)).toEqual([0]);
      expect(result.mesh.positions.length).toBe(12);
    });

    it.each(FORMATS)('reads faces and strips in file order: %s', async (format) => {
      const faces: PlyElement = { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: [[[3, 2, 1, 0]]] };
      const strips = stripElement([[0, 1, 2, 3]]);
      expect([...(await read(plyFile(format, [SQUARE_VERTICES, faces, strips]))).mesh.indices]).toEqual([3, 2, 1, 3, 1, 0, 0, 1, 2, 1, 3, 2]);
      expect([...(await read(plyFile(format, [SQUARE_VERTICES, strips, faces]))).mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 3, 2, 1, 3, 1, 0]);
      // Strips before the vertices they name, and with properties and an element to skip around them.
      const rich: PlyElement = { name: 'tristrips', properties: [{ name: 'material', type: 'short' }, { name: 'vertex_index', count: 'uchar', item: 'short' }, { name: 'uv', count: 'uchar', item: 'float' }], rows: [[7, [0, 1, 2, 3], [0.5]]] };
      const result = await read(plyFile(format, [rich, cubeElements({ leading: true })[0] as PlyElement, SQUARE_VERTICES, faces]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 3, 2, 1, 3, 1, 0]);
      expect(result.bodies[0]?.triCount).toBe(4);
    });

    it.each(FORMATS)('reads a tetrahedron written as one strip as a closed solid: %s', async (format) => {
      const vertices: PlyElement = { ...SQUARE_VERTICES, rows: [[0, 0, 0], [0, 10, 0], [10, 0, 0], [0, 0, 10]] };
      const result = await read(plyFile(format, [vertices, stripElement([[0, 1, 2, 3, 0, 1]])]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 2, 3, 0, 3, 1, 0]);
      const solid = await solidOf(result.mesh);
      expect(solid).toMatchObject({ status: 'NoError', components: 1 });
      expect(solid.volume).toBeCloseTo(1000 / 6, 3);
    });

    // A stitch: a triangle that names a vertex twice is the file's, and repair's to leave out.
    it.each(FORMATS)('emits the triangles that name a vertex twice: %s', async (format) => {
      const result = await read(stripFile(format, [[0, 1, 2, 2, 1, 3]]));
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 1, 2, 2, 2, 2, 1, 2, 3, 1]);
      expect(result.bodies[0]?.triCount).toBe(4);
      expect(result.nanDropped).toBe(0);
    });

    it.each(FORMATS)('rejects a negative index other than −1, where it stands: %s', async (format) => {
      // A header of 10 lines and 4 vertex rows; the second strip's third index is 8 bytes before the end.
      const bytes = stripFile(format, [[0, 1, 2], [0, 1, -2, 3]]);
      await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: format === 'ascii' ? { line: 16 } : { offset: bytes.length - 8 } });
      const first = stripFile(format, [[-3]], 'short');
      await expect(read(first)).rejects.toMatchObject({ ...parseFailure, detail: format === 'ascii' ? { line: 15 } : { offset: first.length - 2 } });
    });

    it('has no restart in an unsigned list', async () => {
      for (const item of ['uint', 'ushort', 'uchar']) {
        await expect(read(stripFile('ascii', [[0, 1, 2, -1, 1, 3, 2]], item))).rejects.toMatchObject({ ...parseFailure, detail: { line: 15 } });
      }
      // In binary the same bits are an index, and no vertex has it.
      for (const format of BINARY) {
        const bytes = stripFile(format, [[0, 1, 2, 4294967295, 1, 3, 2]], 'uint');
        await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: { offset: bytes.length - 16 } });
        await expect(read(stripFile(format, [[0, 1, 2, 255, 1, 3, 2]], 'uchar'))).rejects.toMatchObject(parseFailure);
      }
    });

    it.each(FORMATS)('rejects a strip index outside the vertices, in a run of any length: %s', async (format) => {
      const bytes = stripFile(format, [[0, 1, 2], [1, 3, 4]]);
      await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: format === 'ascii' ? { line: 16 } : { offset: bytes.length - 4 } });
      await expect(read(stripFile(format, [[0, 9]]))).rejects.toMatchObject(parseFailure);
      await expect(read(plyFile(format, [stripElement([[0, 1, 2]])]))).rejects.toMatchObject(parseFailure);
      expect((await read(stripFile(format, [[0, 3]]))).mesh.indices.length).toBe(0);
    });

    it.each(FORMATS)('counts strip triangles against the limit as they are emitted: %s', async (format) => {
      expect((await read(stripFile(format, [[0, 1, 2, 3, 0]]), 3)).mesh.indices.length).toBe(9);
      const tooMany = { name: 'AppError', code: 'too-large', detail: { limit: 2 } };
      await expect(read(stripFile(format, [[0, 1, 2, 3, 0]]), 2)).rejects.toMatchObject(tooMany);
      // With the faces': two of a quad and one of a strip.
      const faces: PlyElement = { name: 'face', properties: [{ name: 'vertex_indices', count: 'uchar', item: 'int' }], rows: [[[0, 1, 2, 3]]] };
      await expect(read(plyFile(format, [SQUARE_VERTICES, faces, stripElement([[0, 1, 2]])]), 2)).rejects.toMatchObject(tooMany);
      expect((await read(plyFile(format, [SQUARE_VERTICES, faces, stripElement([[0, 1, -1, 2]])]), 2)).mesh.indices.length).toBe(6);
    });

    it('rejects a tristrips element without an index list at its header line', async () => {
      for (const format of FORMATS) {
        for (const property of ['property list int int indices', 'property int vertex_indices', 'property list int float vertex_indices', 'property float quality']) {
          const text = `${vertexHeader(format, 0)}element tristrips 0
${property}
end_header
`;
          await expect(readText(text)).rejects.toMatchObject({ ...parseFailure, detail: { line: 7 } });
        }
        await expect(readText(`${vertexHeader(format, 0)}element tristrips 0
end_header
`)).rejects.toMatchObject({ ...parseFailure, detail: { line: 7 } });
      }
    });

    it.each(FORMATS)('rejects a negative count on a strip list: %s', async (format) => {
      if (format === 'ascii') {
        const text = `${vertexHeader('ascii', 0)}element tristrips 1
property list int int vertex_indices
end_header
-1
`;
        await expect(readText(text)).rejects.toMatchObject({ ...parseFailure, detail: { line: 10 } });
        return;
      }
      const bytes = stripFile(format, [[]]);
      putScalar(new DataView(bytes.buffer), bytes.length - 4, 'int', -1, format === 'binary_little_endian');
      await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: { offset: bytes.length - 4 } });
    });
  });

  describe('faces under another name: triangle, faces, polygon', () => {
    const NAMES = ['triangle', 'faces', 'polygon'];
    const EACH = NAMES.flatMap((name) => FORMATS.map((format) => [name, format] as const));
    const list = (name: string, rows: number[][], listName = 'vertex_indices'): PlyElement => ({ name, properties: [{ name: listName, count: 'uchar', item: 'int' }], rows: rows.map((row) => [row]) });
    /** The result but for `unread`, which is of use only in a file that gave no triangle (io/refusals.ts). */
    const readOf = async (bytes: Uint8Array): Promise<object> => {
      const { unread: _, ...rest } = await read(bytes);
      return rest;
    };
    const named = (elements: PlyElement[], name: string): PlyElement[] => elements.map((element) => (element.name === 'face' ? { ...element, name } : element));

    it.each(EACH)('reads the cube of quads as the face cube does, before or after vertex, whatever the list is called: %s, %s', async (name, format) => {
      const asFace = await readOf(plyFile(format, cubeElements()));
      for (const options of [{}, { faceFirst: true }, { extras: true, leading: true }, { listName: 'vertex_index', index: 'uint' }]) {
        const bytes = plyFile(format, named(cubeElements(options), name));
        await expectCube(bytes);
        expect(await readOf(bytes)).toEqual(asFace);
      }
      expect((await read(plyFile(format, named(cubeElements(), name)))).unread).toBe(false);
    });

    it.each(EACH)('counts a short row and a doubtful fan in the notes, as of face: %s, %s', async (name, format) => {
      const rows = [[], [0], [0, 1], [0, 1, 2], [0, 1, 2, 3], [3, 2, 1, 0, 2]];
      const result = await read(plyFile(format, [SQUARE_VERTICES, list(name, rows)]));
      expect(result).toEqual(await read(squareFile(format, rows)));
      expect(result.notes).toEqual([{ kind: 'short-faces', count: 3 }, { kind: 'fans', count: 1 }]);
    });

    it.each(EACH)('rejects an index outside the vertices, and holds the triangle limit: %s, %s', async (name, format) => {
      await expect(read(plyFile(format, [SQUARE_VERTICES, list(name, [[0, 1, 2], [0, 1, 4]])]))).rejects.toMatchObject(parseFailure);
      await expect(read(plyFile(format, [list(name, [[0, 1, 4]]), SQUARE_VERTICES]))).rejects.toMatchObject(parseFailure);
      const file = plyFile(format, [SQUARE_VERTICES, list(name, [[0, 1, 2, 3], [0, 1, 2]])]);
      expect((await read(file, 3)).mesh.indices.length).toBe(9);
      const refused = await read(file, 2).then(() => null, (e: unknown) => e as AppError);
      expect(refused?.code).toBe('too-large');
      expect(refused?.detail).toEqual({ limit: 2, say: 'Export it with less detail.' });
    });

    it.each(FORMATS)('refuses over the memory estimate as for face: %s', async (format) => {
      const file = plyFile(format, [SQUARE_VERTICES, list('polygon', [[0, 1, 2, 3]])]);
      const rule = (vertices: number): MemoryRule => ({ bytes: Math.ceil((estimateBytes(file.length, 2, vertices) * 110) / 100) });
      expect((await read(file, undefined, rule(4))).mesh.indices.length).toBe(6);
      await expect(read(file, undefined, rule(3))).rejects.toMatchObject({ code: 'too-large' });
    });

    it.each(FORMATS)('reads two of the names in one file, both, in file order: %s', async (format) => {
      const both = await read(plyFile(format, [SQUARE_VERTICES, list('triangle', [[0, 1, 2]]), list('polygon', [[0, 1, 2, 3]])]));
      expect([...both.mesh.indices]).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3]);
      // Pinned (R1: TODO.md, "Fix the readers"): a surface kept twice is read twice. Nothing is guessed about which is the surface.
      const doubled = await read(plyFile(format, [SQUARE_VERTICES, list('polygon', [[0, 1, 2, 3]]), list('triangle', [[0, 1, 2], [0, 2, 3]])]));
      expect([...doubled.mesh.indices]).toEqual([0, 1, 2, 0, 2, 3, 0, 1, 2, 0, 2, 3]);
      expect(doubled.notes).toEqual([]);
      expect(doubled.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: 4, solid: false, included: true }]);
    });

    // No file that opened before is read differently: with `face` or `tristrips` in the file the names are passed over.
    it.each(EACH)('passes the name over in a file with a face element, whatever its rows: %s, %s', async (name, format) => {
      const alone = await readOf(squareFile(format, [[0, 1, 2]]));
      for (const row of [[0, 2, 3], [0, 1, 9], [0, 1], [0, 1, 2, 3]]) {
        for (const elements of [[SQUARE_VERTICES, list('face', [[0, 1, 2]]), list(name, [row])], [list(name, [row]), SQUARE_VERTICES, list('face', [[0, 1, 2]])]]) {
          expect(await readOf(plyFile(format, elements))).toEqual(alone);
        }
      }
      // Scalars only, or a list by another name or of floats: passed over beside a face too, and no failure.
      const scalars: PlyElement = { name, properties: ['v1', 'v2', 'v3'].map((v) => ({ name: v, type: 'int' })), rows: [[0, 1, 9]] };
      const floats: PlyElement = { name, properties: [{ name: 'vertex_indices', count: 'uchar', item: 'float' }], rows: [[[0, 1, 9]]] };
      for (const extra of [scalars, floats, list(name, [[0, 1, 9]], 'vertices')]) {
        expect(await readOf(plyFile(format, [SQUARE_VERTICES, list('face', [[0, 1, 2]]), extra]))).toEqual(alone);
      }
    });

    it.each(EACH)('passes the name over in a file with a tristrips element: %s, %s', async (name, format) => {
      const alone = await readOf(stripFile(format, [[0, 1, 2]]));
      for (const row of [[0, 2, 3], [0, 1, 9], [0, 1]]) expect(await readOf(plyFile(format, [SQUARE_VERTICES, stripElement([[0, 1, 2]]), list(name, [row])]))).toEqual(alone);
      // An element of no rows is an element: the name is passed over, and the file gives no triangle.
      for (const empty of [list('face', []), stripElement([])]) {
        const result = await read(plyFile(format, [SQUARE_VERTICES, empty, list(name, [[0, 1, 2]])]));
        expect([result.mesh.indices.length, result.notes, result.unread]).toEqual([0, [], true]);
      }
    });

    it.each(EACH)('passes the name over without an integer list named for the vertices, and says rows were not read: %s, %s', async (name, format) => {
      const scalars: PlyElement = { name, properties: ['v1', 'v2', 'v3'].map((v) => ({ name: v, type: 'int' })), rows: [[0, 1, 2]] };
      const floats: PlyElement = { name, properties: [{ name: 'vertex_indices', count: 'uchar', item: 'float' }], rows: [[[0, 1, 2]]] };
      for (const element of [scalars, floats, list(name, [[0, 1, 2]], 'vertices')]) {
        const result = await read(plyFile(format, [SQUARE_VERTICES, element]));
        expect([result.mesh.indices.length, result.notes, result.unread]).toEqual([0, [], true]);
      }
    });

    it.each(FORMATS)('says rows were not read of any other element with a list and rows, and of none without: %s', async (format) => {
      const unread = async (...elements: PlyElement[]): Promise<boolean | undefined> => (await read(plyFile(format, [SQUARE_VERTICES, ...elements]))).unread;
      const edge: PlyElement = { name: 'edge', properties: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1]] };
      const camera: PlyElement = { name: 'camera', properties: [{ name: 'focal', type: 'float' }], rows: [[35]] };
      expect(await unread(list('tet', [[0, 1, 2, 3]]))).toBe(true);
      expect(await unread(list('material', [[65, 66]], 'name'))).toBe(true);
      expect(await unread(edge, list('tet', [[0, 1, 2, 3]]))).toBe(true);
      expect(await unread()).toBe(false);
      expect(await unread(camera)).toBe(false);
      expect(await unread(edge)).toBe(false);
      expect(await unread(list('tet', []))).toBe(false);
      expect(await unread(list('edge', [[0, 1]]))).toBe(false);
      // A list among the vertex's own properties is not an element that was not read.
      expect((await read(plyFile(format, cubeElements({ extras: true }).slice(0, 1)))).unread).toBe(false);
    });
  });

  describe('header bounds', () => {
    const ok = `${vertexHeader('ascii', 0)}end_header\n`;
    it('reads the smallest header', async () => {
      expect((await readText(ok)).mesh.positions.length).toBe(0);
    });

    it.each([
      ['no ply line', 'format ascii 1.0\nend_header\n', 1],
      ['PLY in capitals', 'PLY\nformat ascii 1.0\nend_header\n', 1],
      ['ply with more on its line', 'ply x\nformat ascii 1.0\nend_header\n', 1],
      ['ply alone', 'ply', 1],
      ['white space before ply', ' ply\nformat ascii 1.0\nend_header\n', 1],
      ['no format', 'ply\nelement vertex 0\nproperty float x\nproperty float y\nproperty float z\nend_header\n', 6],
      ['a second format', 'ply\nformat ascii 1.0\nformat ascii 1.0\nend_header\n', 3],
      ['an unknown format', 'ply\nformat binary 1.0\nend_header\n', 2],
      ['version 2.0', 'ply\nformat ascii 2.0\nend_header\n', 2],
      ['a format without a version', 'ply\nformat ascii\nend_header\n', 2],
      ['an unknown keyword', 'ply\nformat ascii 1.0\nelements vertex 0\nend_header\n', 3],
      ['a second ply line', 'ply\nply\nformat ascii 1.0\nend_header\n', 2],
      ['a keyword in capitals', 'ply\nformat ascii 1.0\nElement vertex 0\nend_header\n', 3],
      ['a property before any element', 'ply\nformat ascii 1.0\nproperty float x\nend_header\n', 3],
      ['an unknown type', 'ply\nformat ascii 1.0\nelement vertex 0\nproperty float x\nproperty real y\nproperty float z\nend_header\n', 5],
      ['an unknown list item type', 'ply\nformat ascii 1.0\nelement other 0\nproperty list uchar long values\nend_header\n', 4],
      ['an unknown list count type', 'ply\nformat ascii 1.0\nelement other 0\nproperty list byte int values\nend_header\n', 4],
      ['a float list count type', 'ply\nformat ascii 1.0\nelement other 0\nproperty list float int values\nend_header\n', 4],
      ['a double list count type', 'ply\nformat ascii 1.0\nelement other 0\nproperty list float64 int values\nend_header\n', 4],
      ['a float index type', `${vertexHeader('ascii', 0)}element face 0\nproperty list uchar float vertex_indices\nend_header\n`, 7],
      ['a double index type', `${vertexHeader('ascii', 0)}element face 0\nproperty list uchar double vertex_index\nend_header\n`, 7],
      ['a property without a name', 'ply\nformat ascii 1.0\nelement other 0\nproperty float\nend_header\n', 4],
      ['a property with a word too many', 'ply\nformat ascii 1.0\nelement other 0\nproperty float a b\nend_header\n', 4],
      ['a list without a name', 'ply\nformat ascii 1.0\nelement other 0\nproperty list uchar int\nend_header\n', 4],
      ['a list with a word too many', 'ply\nformat ascii 1.0\nelement other 0\nproperty list uchar int a b\nend_header\n', 4],
      ['a property named twice', 'ply\nformat ascii 1.0\nelement other 0\nproperty float a\nproperty int a\nend_header\n', 5],
      ['an element named twice', 'ply\nformat ascii 1.0\nelement other 0\nelement other 0\nend_header\n', 4],
      ['an element without a count', 'ply\nformat ascii 1.0\nelement other\nend_header\n', 3],
      ['an element with a word too many', 'ply\nformat ascii 1.0\nelement other 0 0\nend_header\n', 3],
      ['a negative count', 'ply\nformat ascii 1.0\nelement other -1\nend_header\n', 3],
      ['a signed count', 'ply\nformat ascii 1.0\nelement other +1\nend_header\n', 3],
      ['a fractional count', 'ply\nformat ascii 1.0\nelement other 1.5\nend_header\n', 3],
      ['an exponent count', 'ply\nformat ascii 1.0\nelement other 1e3\nend_header\n', 3],
      ['a hex count', 'ply\nformat ascii 1.0\nelement other 0x10\nend_header\n', 3],
      ['a count that is not a number', 'ply\nformat ascii 1.0\nelement other many\nend_header\n', 3],
      ['a count of 2^32', 'ply\nformat ascii 1.0\nelement other 4294967296\nend_header\n', 3],
      ['a count of eleven digits', 'ply\nformat ascii 1.0\nelement other 00000000001\nend_header\n', 3],
      ['a vertex without z', 'ply\nformat ascii 1.0\nelement vertex 0\nproperty float x\nproperty float y\nend_header\n', 3],
      ['a vertex whose x is a list', 'ply\nformat ascii 1.0\nelement vertex 0\nproperty list uchar float x\nproperty float y\nproperty float z\nend_header\n', 3],
      ['a face without an index list', `${vertexHeader('ascii', 0)}element face 0\nproperty list uchar int indices\nend_header\n`, 7],
      ['a face whose vertex_indices is a scalar', `${vertexHeader('ascii', 0)}element face 0\nproperty int vertex_indices\nend_header\n`, 7],
      ['end_header with a word after it', 'ply\nformat ascii 1.0\nend_header x\n', 3],
      ['no end_header', 'ply\nformat ascii 1.0\nelement other 0\n', 4],
      ['end_header without its line end', 'ply\nformat ascii 1.0\nend_header', 3],
    ])('rejects %s', async (_, text, line) => {
      await expect(readText(text)).rejects.toMatchObject({ ...parseFailure, detail: { line } });
      // The same header with CR LF and with CR line ends.
      await expect(readText(text.replaceAll('\n', '\r\n'))).rejects.toMatchObject({ ...parseFailure, detail: { line } });
      await expect(readText(text.replaceAll('\n', '\r'))).rejects.toMatchObject({ ...parseFailure, detail: { line } });
    });

    it('accepts a count of 2^32 - 1 on an element with no property, and 0 with leading zeros', async () => {
      for (const format of ['ascii', 'binary_little_endian']) {
        const text = `ply\nformat ${format} 1.0\nelement other 4294967295\nelement more 0000000000\nproperty int a\n${vertexHeader('', 1).split('\n').slice(2).join('\n')}end_header\n`;
        const data = format === 'ascii' ? strToU8('1 2 3\n') : new Uint8Array(new Float32Array([1, 2, 3]).buffer);
        expect([...(await read(concat(strToU8(text), data))).mesh.positions]).toEqual([1, 2, 3]);
      }
    });

    it('accepts 64 elements and rejects 65', async () => {
      const header = (n: number): string => `ply\nformat ascii 1.0\n${Array.from({ length: n }, (_, i) => `element e${i} 0\n`).join('')}end_header\n`;
      expect((await readText(header(64))).mesh.indices.length).toBe(0);
      await expect(readText(header(65))).rejects.toMatchObject({ ...parseFailure, detail: { line: 67 } });
    });

    it('accepts 1,024 properties in an element and rejects 1,025', async () => {
      const header = (n: number): string =>
        `ply\nformat ascii 1.0\nelement other 1\n${Array.from({ length: n }, (_, i) => `property uchar p${i}\n`).join('')}element next 0\nproperty int a\nend_header\n${'7 '.repeat(n)}\n`;
      expect((await readText(header(1024))).mesh.indices.length).toBe(0);
      await expect(readText(header(1025))).rejects.toMatchObject({ ...parseFailure, detail: { line: 1028 } });
    });

    it.each(['\n', '\r\n', '\r'])('accepts a header of exactly 1 MiB and rejects one a byte longer: line ends %j', async (eol) => {
      const lines = (pad: number): string => ['ply', 'format ascii 1.0', `comment ${'c'.repeat(pad)}`, 'end_header'].map((line) => line + eol).join('');
      const room = 1_048_576 - lines(0).length;
      expect((await readText(lines(room))).mesh.indices.length).toBe(0);
      await expect(readText(lines(room + 1))).rejects.toMatchObject({ ...parseFailure, detail: { offset: 1_048_576 } });
      await expect(readText(`${lines(room + 1)}${'x'.repeat(1000)}`)).rejects.toMatchObject({ ...parseFailure, detail: { offset: 1_048_576 } });
    });

    it('rejects a header that never ends, whatever fills it', async () => {
      for (const fill of ['\n', '\r', '\r\n', ' ', 'comment\n', 'a b c d e f g h ']) {
        for (const eol of ['\n', '\r', '\r\n']) {
          const text = `ply${eol}format ascii 1.0${eol}${fill.repeat(Math.ceil(1_200_000 / fill.length))}`;
          await expect(readText(text)).rejects.toMatchObject(parseFailure);
        }
      }
    });
  });

  describe('hostile counts', () => {
    const HUGE = 4_294_967_295;
    // Each is rejected at once: nothing is allocated from, or looped over, a declared count.
    it.each(BINARY)('rejects %s counts the file does not hold', async (format) => {
      const end = (header: string, data: number[] = []): Uint8Array => concat(strToU8(header.replace('FORMAT', format)), new Uint8Array(data));
      const cases: [Uint8Array, number][] = [
        // Fixed vertex rows, uchar and double.
        [end(`${vertexHeader('FORMAT', HUGE, 'uchar')}end_header\n`, [1, 2, 3, 4, 5]), 0],
        [end(`${vertexHeader('FORMAT', HUGE, 'double')}end_header\n`, new Array<number>(48).fill(0)), 0],
        [end(`${vertexHeader('FORMAT', 3)}end_header\n`, new Array<number>(35).fill(0)), 0],
        // A fixed row that is skipped.
        [end('ply\nformat FORMAT 1.0\nelement other 4294967295\nproperty uchar a\nend_header\n', [1, 2, 3]), 0],
        // Vertex rows with a list, and faces: read until the file ends.
        [end(`${vertexHeader('FORMAT', HUGE, 'uchar')}property list uchar uchar w\nend_header\n`, [1, 2, 3, 0, 1, 2, 3, 0]), 0],
        [end(`${vertexHeader('FORMAT', 0)}${faceHeader(HUGE, 'uchar', 'uchar')}end_header\n`, [0, 0, 0, 0]), 0],
        // A list count the file does not hold: an index list, and one that is skipped.
        [end(`${vertexHeader('FORMAT', 0)}${faceHeader(1, 'uint', 'uchar')}end_header\n`, [0xff, 0xff, 0xff, 0xff, 0, 0, 0]), 0],
        [end(`${vertexHeader('FORMAT', 0)}${faceHeader(1, 'uint', 'int')}end_header\n`, [0x7f, 0xff, 0xff, 0x7f, 0, 0, 0]), 0],
        [end('ply\nformat FORMAT 1.0\nelement other 1\nproperty list uint double values\nend_header\n', [0xff, 0xff, 0xff, 0xff, 0, 0, 0]), 0],
      ];
      const started = performance.now();
      for (const [bytes] of cases) {
        await expect(read(bytes)).rejects.toMatchObject({ ...parseFailure, detail: { offset: bytes.length } });
      }
      expect(performance.now() - started).toBeLessThan(2000);
    });

    it('rejects ASCII counts the file does not hold', async () => {
      const cases = [
        `${vertexHeader('ascii', HUGE)}end_header\n0 0 0\n1 1 1\n`,
        `${vertexHeader('ascii', 4)}${faceHeader(HUGE)}end_header\n${SQUARE}3 0 1 2\n`,
        `${vertexHeader('ascii', 4)}${faceHeader(1, 'uint')}end_header\n${SQUARE}4294967295 0 1 2\n`,
        'ply\nformat ascii 1.0\nelement other 4294967295\nproperty int a\nend_header\n1 2 3\n',
        'ply\nformat ascii 1.0\nelement other 1\nproperty list uint int values\nend_header\n4294967295 1 2 3\n',
      ];
      const started = performance.now();
      for (const text of cases) await expect(readText(text)).rejects.toMatchObject({ ...parseFailure, detail: { line: expect.any(Number) } });
      expect(performance.now() - started).toBeLessThan(2000);
    });

    it('does not allocate the vertices of a count the file does not hold', async () => {
      const original = globalThis.Float32Array;
      let largest = 0;
      globalThis.Float32Array = new Proxy(original, {
        construct(target, args: unknown[]) {
          if (typeof args[0] === 'number') largest = Math.max(largest, args[0]);
          return Reflect.construct(target, args) as object;
        },
      });
      try {
        // 100,000,000 vertices declared, 40 held.
        for (const format of BINARY) {
          const bytes = concat(strToU8(`${vertexHeader(format, 100_000_000)}end_header\n`), new Uint8Array(480));
          await expect(read(bytes)).rejects.toMatchObject(parseFailure);
        }
        await expect(readText(`${vertexHeader('ascii', 100_000_000)}end_header\n${'1 2 3\n'.repeat(40)}`)).rejects.toMatchObject(parseFailure);
      } finally {
        globalThis.Float32Array = original;
      }
      expect(largest).toBeLessThanOrEqual(1024);
    });
  });

  describe('truncation', () => {
    const small = (format: PlyFormat): Uint8Array => plyFile(format, cubeElements({ coordinate: 'double', extras: true, leading: true }));

    it.each(BINARY)('a %s file cut at any byte is parse-failed', async (format) => {
      const bytes = small(format);
      await expectCube(bytes);
      const header = strToU8(plyHeader(format, cubeElements({ coordinate: 'double', extras: true, leading: true }))).length;
      for (let length = 0; length < bytes.length; length++) {
        const error: unknown = await read(bytes.slice(0, length)).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error, `cut at ${length}`).toBeInstanceOf(AppError);
        expect(error, `cut at ${length}`).toMatchObject({ code: 'parse-failed' });
        if (length >= header) expect(error, `cut at ${length}`).toMatchObject({ detail: { offset: length } });
      }
    });

    it.each(BINARY)('a %s file of fixed rows cut at any byte is parse-failed', async (format) => {
      const bytes = plyFile(format, cubeElements().slice(0, 1));
      for (let length = 0; length < bytes.length; length++) {
        await expect(read(bytes.slice(0, length)), `cut at ${length}`).rejects.toMatchObject(parseFailure);
      }
    });

    it.each(['\n', '\r\n', '\r'])('an ASCII file cut at any byte is parse-failed or a valid result: line ends %j', async (eol) => {
      const bytes = small('ascii');
      const text = plyFile('ascii', cubeElements({ coordinate: 'double', extras: true, leading: true }), eol);
      let read12 = 0;
      for (const whole of [bytes, text]) {
        for (let length = 0; length <= whole.length; length++) {
          const outcome: unknown = await read(whole.slice(0, length)).catch((e: unknown) => e);
          if (outcome instanceof Error || !(typeof outcome === 'object' && outcome !== null && 'mesh' in outcome)) {
            expect(outcome, `cut at ${length}`).toBeInstanceOf(AppError);
            expect(outcome, `cut at ${length}`).toMatchObject({ code: 'parse-failed', detail: { line: expect.any(Number) } });
            continue;
          }
          const { mesh } = outcome as Awaited<ReturnType<typeof read>>;
          expect(bufferProblems(mesh)).toEqual([]);
          expect(mesh.indices.length).toBe(36);
          read12++;
        }
      }
      // Only the cuts within the last face's skipped tokens and line end still read.
      expect(read12).toBeGreaterThan(0);
      expect(read12).toBeLessThan(20);
    });

    it.each(FORMATS)('a %s file of faces and strips cut at any byte is an AppError or a valid mesh', async (format) => {
      const elements = [...cubeElements({ extras: true, leading: true }), stripElement([[0, 1, 2, 3, -1, 4, 5, 6], [7, 6, 5, 4]], 'short', 'uchar')];
      const bytes = plyFile(format, elements);
      expect((await read(bytes)).mesh.indices.length).toBe(3 * (12 + 2 + 1 + 2));
      let valid = 0;
      for (let length = 0; length < bytes.length; length++) {
        const outcome: unknown = await read(bytes.slice(0, length)).catch((e: unknown) => e);
        if (outcome instanceof Error || !(typeof outcome === 'object' && outcome !== null && 'mesh' in outcome)) {
          expect(outcome, `cut at ${length}`).toBeInstanceOf(AppError);
          expect(outcome, `cut at ${length}`).toMatchObject({ code: 'parse-failed' });
          continue;
        }
        const { mesh } = outcome as Awaited<ReturnType<typeof read>>;
        expect(bufferProblems(mesh), `cut at ${length}`).toEqual([]);
        expect(mesh.indices.every((v) => v < mesh.positions.length / 3)).toBe(true);
        valid++;
      }
      // A binary file is whole or it is not; an ASCII one still reads without its last line end.
      expect(valid).toBeLessThanOrEqual(format === 'ascii' ? 1 : 0);
    });

    it('random bytes after a valid header never throw anything but an AppError', async () => {
      let seed = 12345;
      const random = (): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 24;
      };
      for (const format of FORMATS) {
        const header = strToU8(plyHeader(format, cubeElements({ extras: true, leading: true, count: 'int' })));
        // The same after a header of strips: with no vertex, with eight, and with signed bytes that can restart a run.
        const strips = strToU8(plyHeader(format, [stripElement([], 'char', 'uchar')]).replace('tristrips 0', 'tristrips 40'));
        const afterVertices = concat(strToU8(plyHeader(format, [cubeElements()[0] as PlyElement, stripElement([], 'char', 'uchar')]).replace('tristrips 0', 'tristrips 40')), plyFile(format, [cubeElements()[0] as PlyElement]).slice(strToU8(plyHeader(format, [cubeElements()[0] as PlyElement])).length));
        let [ok, failed] = [0, 0];
        for (let round = 0; round < 200; round++) {
          const data = Uint8Array.from({ length: random() * 2 }, () => (format === 'ascii' ? (strToU8('0123456789 -.e\n')[random() % 15] ?? 0) : random()));
          const outcome: unknown = await read(concat(header, data), 1000).catch((e: unknown) => e);
          if (outcome instanceof Error) expect(outcome).toBeInstanceOf(AppError);
          // Small values, so that some rows are whole strips of the eight vertices.
          const small = Uint8Array.from({ length: 40 + random() * 2 }, () => (format === 'ascii' ? (strToU8('0123456 -1\n')[random() % 11] ?? 0) : [0, 1, 2, 3, 4, 5, 6, 7, 3, 0xff][random() % 10] ?? 0));
          for (const head of [strips, afterVertices]) {
            const result: unknown = await read(concat(head, small), 1000).catch((e: unknown) => e);
            if (result instanceof Error) {
              expect(result).toBeInstanceOf(AppError);
              failed++;
            } else {
              const { mesh } = result as Awaited<ReturnType<typeof read>>;
              expect(bufferProblems(mesh)).toEqual([]);
              expect(mesh.indices.every((v) => v < mesh.positions.length / 3)).toBe(true);
              ok++;
            }
          }
        }
        expect(failed).toBeGreaterThan(0);
        if (format !== 'ascii') expect(ok).toBeGreaterThan(0);
      }
    });
  });

  describe('pacing', () => {
    const paces = async (bytes: Uint8Array): Promise<number> => {
      let n = 0;
      let pending = false;
      await parsePly(bytes, LIMITS.maxTriangles, async () => {
        // A pace that is not awaited would be entered again before it resolves.
        expect(pending).toBe(false);
        pending = true;
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        pending = false;
        n++;
      });
      return n;
    };
    const vertices = (n: number): PlyElement => ({ name: 'vertex', properties: ['x', 'y', 'z'].map((name) => ({ name, type: 'float' })), rows: Array.from({ length: n }, (_, i) => [i, 0, 0]) });
    const faces = (rows: number[][]): PlyElement => ({ name: 'face', properties: [{ name: 'vertex_indices', count: 'int', item: 'int' }], rows: rows.map((row) => [row]) });

    it.each(BINARY)('awaits pace every PACE_EVERY rows and list items: %s', async (format) => {
      // 2 × 4096 + 1 fixed rows: a pace at rows 0, 4096 and 8192.
      expect(await paces(plyFile(format, [vertices(2 * PACE_EVERY + 1)]))).toBe(3);
      // 3 vertex rows, then one face row of 4096 × 3 items: units 0, 4096, 8192 and 12288. Then the face's own pass
      // (io/polygon.ts): its 12,288 corners, all on one line, are read and its fan kept: units 0, 4096 and 8192.
      expect(await paces(plyFile(format, [vertices(3), faces([Array.from({ length: 3 * PACE_EVERY }, (_, i) => i % 3)])]))).toBe(7);
      // Rows with a list are counted with their items: 4096 rows of one item each.
      expect(await paces(plyFile(format, [vertices(1), faces(Array.from({ length: PACE_EVERY }, () => [0]))]))).toBe(3);
      // A strip's items, its restarts included.
      expect(await paces(plyFile(format, [vertices(3), stripElement([Array.from({ length: 3 * PACE_EVERY }, (_, i) => (i % 4) - 1)])]))).toBe(4);
    });

    it('awaits pace every TEXT_PACE_EVERY ASCII rows, list items and skipped tokens', async () => {
      expect(await paces(plyFile('ascii', [vertices(2 * TEXT_PACE_EVERY + 1)]))).toBe(3);
      // The face's own pass counts in PACE_EVERY whatever the format: its 3,072 corners are one more pace, at unit 0.
      expect(await paces(plyFile('ascii', [vertices(3), faces([Array.from({ length: 3 * TEXT_PACE_EVERY }, (_, i) => i % 3)])]))).toBe(5);
      const skipped: PlyElement = { name: 'other', properties: [{ name: 'values', count: 'int', item: 'int' }], rows: [[Array.from({ length: 3 * TEXT_PACE_EVERY }, () => 1)]] };
      expect(await paces(plyFile('ascii', [skipped]))).toBe(4);
      expect(await paces(plyFile('ascii', [vertices(3), stripElement([Array.from({ length: 3 * TEXT_PACE_EVERY }, (_, i) => (i % 4) - 1)])]))).toBe(4);
    });

    it.each(BINARY)('cuts no face of a file that is refused or asked about for its memory: %s', async (format) => {
      // The file of the second case above: the four paces of the read, and none of the pass's three.
      const bytes = plyFile(format, [vertices(3), faces([Array.from({ length: 3 * PACE_EVERY }, (_, i) => i % 3)])]);
      // A figure the three vertices pass and the file's 12,286 triangles do not: the check with the final counts.
      const figure = Math.ceil(estimateBytes(bytes.length, 0, 3) * 1.1) + 1000;
      for (const rule of [{ bytes: figure }, { bytes: figure, ask: true }]) {
        let n = 0;
        await expect(parsePly(bytes, LIMITS.maxTriangles, async () => void n++, rule)).rejects.toMatchObject({ code: 'too-large', detail: { triangles: 3 * PACE_EVERY - 2 } });
        expect(n).toBe(4);
      }
      // Opened anyway, it is read again and cut then.
      let n = 0;
      await parsePly(bytes, LIMITS.maxTriangles, async () => void n++, { bytes: figure, ask: true, anyway: true });
      expect(n).toBe(7);
    });

    it('rejects with what pace rejects with, in the pass over the faces too', async () => {
      const stop = new AppError('cancelled', 'Stopped.');
      for (const format of BINARY) {
        // The fifth pace is the pass's first.
        let left = 4;
        const bytes = plyFile(format, [vertices(3), faces([Array.from({ length: 3 * PACE_EVERY }, (_, i) => i % 3)])]);
        await expect(parsePly(bytes, LIMITS.maxTriangles, () => (left-- > 0 ? Promise.resolve() : Promise.reject(stop)))).rejects.toBe(stop);
      }
    });

    it('rejects with what pace rejects with', async () => {
      const stop = new AppError('cancelled', 'Stopped.');
      for (const format of FORMATS) {
        await expect(parsePly(plyFile(format, cubeElements()), LIMITS.maxTriangles, () => Promise.reject(stop))).rejects.toBe(stop);
      }
    });
  });
});
