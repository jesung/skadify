// The refusals of a PLY or GLB that say their cause (io/refusals.ts). The rule of that landing was
// words only: the table below holds, for every file, the code and detail it was refused with
// before the words were written, and what the page showed.
import { readFileSync } from 'node:fs';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { describeError, toErrorJSON } from '../../src/app/errors';
import { NO_PACE } from '../../src/geom/pace';
import { parseGlb } from '../../src/io/glb';
import { LIMITS, type Limits } from '../../src/io/limits';
import { loadModel } from '../../src/io/load';
import { noSurface, overJson, overTriangles } from '../../src/io/refusals';
import { AppError, type AppErrorJSON } from '../../src/rpc/protocol';
import { binaryStl, garbage, glbFile, glbOf, objFile, plyElements, plyFile, slab, type PlyElement } from '../fixtures/gen';

const tick = async (): Promise<void> => {};
const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

// What the page showed for each code before, and still shows where no cause is known.
const PF = ['This file could not be read. It may be damaged or incomplete.', 'Export it again from the program that made it.'] as const;
const EM = [
  'This file has no usable triangles: it has none, or each one has no area, is too thin or repeats another.',
  'Export the model again and check that it contains geometry.',
] as const;
const TL = ['This model is too large: skadify reads files up to 400 MB and 5 million triangles.', 'Export it with less detail.'] as const;
const UF = ['skadify can’t read this file.', 'It reads STL, 3MF, OBJ, PLY and GLB.'] as const;
const RF = ['This file type is not supported.', 'Drop an STL, 3MF, OBJ, PLY or GLB file.'] as const;

// The words of this landing, message and second line.
const E1 = [
  'This file is a point cloud: it has points but no surface.',
  'skadify needs a surface. Turn the points into a mesh in the program that made the file (often called “point cloud to mesh” or surface reconstruction), then export it again.',
] as const;
const E2 = (what: string) => [`This file has only ${what}, which have no surface.`, 'Export the model as a mesh or a solid, not as a wireframe or a sketch.'] as const;
const E3 = ['Every face or strip in this file has fewer than 3 corners, so the file has no surface.', 'Export the model again and check that it contains geometry.'] as const;
const E4 = ['Every triangle in this file has a corner with no valid position, so none could be read.', 'Export it again from the program that made it.'] as const;
const E5 = (names: string) =>
  [`skadify found no surface in this file. The file uses glTF features skadify does not read: ${names}.`, 'Export it again without those features, or as STL or 3MF.'] as const;
const T1 = (limit: string) => [`This model has more than ${limit} triangles, the most skadify reads.`, 'Export it with less detail.'] as const;
const T2 = ['This file has more than 65535 separate parts, the most skadify reads.', 'Join parts in the program that made it, or export fewer of them.'] as const;
const T3 = (mb: string) =>
  [
    `This GLB file’s scene description (its JSON chunk) is ${mb} MB, and skadify reads up to 64 MB of it.`,
    'Export it again with fewer objects, or with its data stored as binary rather than as text.',
  ] as const;
const X1 = [
  'This GLB file keeps its geometry in a separate file, which skadify cannot see: it reads only the file you drop and fetches nothing.',
  'Export it again as a single .glb file with everything inside.',
] as const;
const X2 = [
  'This GLB file keeps its geometry as text inside the file (a data: URI), which skadify does not read.',
  'Export it again as binary glTF (.glb) with its data stored as binary.',
] as const;
const X3 = [
  'This is a glTF file in its text form (.gltf). skadify reads only the binary form (.glb), which holds everything in one file.',
  'Export it as binary glTF (.glb) and drop that.',
] as const;
const C1 = (which: string) => [`This GLB file is compressed with ${which}, which skadify cannot read.`, 'Export it again with compression switched off.'] as const;
const Q1 = (names: string) =>
  [`This GLB file could not be read. It says it needs glTF features skadify does not read: ${names}.`, 'Export it again without those features, or as STL or 3MF.'] as const;

const DRACO = 'KHR_draco_mesh_compression';
const MESHOPT = 'EXT_meshopt_compression';
const FANCY = 'VENDOR_fancy_geometry';
const [FLOAT, UINT] = [5126, 5125];

const mesh = await slab();
const [vertex, face] = plyElements(mesh) as [PlyElement, PlyElement];
const edge: PlyElement = { name: 'edge', properties: [{ name: 'vertex1', type: 'int' }, { name: 'vertex2', type: 'int' }], rows: [[0, 1]] };
const ply = plyFile('ascii', [vertex, face]);
const PLY_HEAD = 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\n';
const POSITIONS = { bufferView: 0, componentType: FLOAT, count: 8, type: 'VEC3' };
const corners = (count: number): object => ({ bufferView: 1, componentType: UINT, count, type: 'SCALAR' });
/** A document with a buffer and no BIN chunk. */
const noBin = (buffer: object): object => ({
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: FLOAT, count: 3, type: 'VEC3' }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  buffers: [buffer],
});
/** The slab with its positions on a second buffer. */
const onSecond = (buffer: object): Uint8Array =>
  glbOf(mesh, { bufferViews: [{ buffer: 1, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 144 }], buffers: [{ byteLength: 240 }, buffer] });
/** A container whose JSON chunk is `jsonBytes` of zeros. */
function jsonChunkOf(jsonBytes: number): Uint8Array {
  const bytes = new Uint8Array(20 + jsonBytes);
  const view = new DataView(bytes.buffer);
  [0x46546c67, 2, bytes.length, jsonBytes, 0x4e4f534a].forEach((word, i) => view.setUint32(4 * i, word, true));
  return bytes;
}
const manyNodes = Array.from({ length: 65_536 }, () => ({ mesh: 0 }));
const v1 = glbOf(mesh);
new DataView(v1.buffer, v1.byteOffset).setUint32(4, 1, true);
/** The slab, which cannot be parsed: its one node is reached twice. */
const twice = (json: object): Uint8Array => glbOf(mesh, { scenes: [{ nodes: [0, 0] }], ...json });

async function refusal(bytes: Uint8Array, name: string, limits: Limits = LIMITS): Promise<AppErrorJSON> {
  const error: unknown = await loadModel(bytes, name, tick, limits).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, name).toBeInstanceOf(AppError);
  return toErrorJSON(error);
}
const shown = (error: AppErrorJSON): readonly [string, string] => {
  const { message, action } = describeError(error);
  return [message, action];
};

interface Row {
  label: string;
  bytes: Uint8Array;
  name: string;
  limits?: Limits;
  /** The refusal before: its code, its detail (none and {} are one), and the error's own message. */
  code: string;
  detail?: Record<string, number | string>;
  was: string;
  /** What the page showed before. */
  saw: readonly [string, string];
  /** The words now; without them the row is unchanged. */
  now?: readonly [string, string];
}

const NO_TRIANGLES = 'The file contains no triangles.';
const NOT_PARSED = 'The file could not be parsed.';
const OVER_LIMITS = 'The model is over the import limits.';
const COMPRESSED = 'The GLB is Draco or meshopt compressed.';
const NOT_RECOGNISED = 'The file type is not recognised.';
const empty = { code: 'empty-model', was: NO_TRIANGLES, saw: EM } as const;
const damaged = { code: 'parse-failed', was: NOT_PARSED, saw: PF } as const;
const large = { code: 'too-large', was: OVER_LIMITS, saw: TL } as const;
const packed = { code: 'compressed-glb', was: COMPRESSED, saw: [
  'This GLB file is compressed (Draco or meshopt), which skadify cannot read.',
  'Export it again without Draco or meshopt compression.',
] } as const;
const unknown = { code: 'unsupported-format', was: NOT_RECOGNISED, saw: UF } as const;
const MEMORY_REFUSAL = 'This model needs about 0.3 GB of memory to open, and skadify can only count on about 0.0 GB here.';
const MEMORY_QUESTION = 'This model may need about 0.3 GB of memory to open, and skadify cannot tell whether this device has that much to spare.';
const MEMORY_ASK = 'If it has not, the browser may close this tab without a message, and skadify will not be able to tell you why. Open it anyway?';

const rows: Row[] = [
  // PLY
  { label: 'P1 a PLY of vertices only', bytes: plyFile('ascii', [vertex]), name: 'c.ply', ...empty, now: E1 },
  { label: 'P1b the same, binary', bytes: plyFile('binary_little_endian', [vertex]), name: 'c.ply', ...empty, now: E1 },
  { label: 'P2 a PLY whose face element has no rows', bytes: plyFile('ascii', [vertex, { ...face, rows: [] }]), name: 'c.ply', ...empty, now: E1 },
  { label: 'P3 a PLY whose every face is short', bytes: plyFile('ascii', [vertex, { ...face, rows: [[[0, 1]], [[2]]] }]), name: 'c.ply', ...empty, now: E3 },
  { label: 'P4 a PLY of vertices and an edge', bytes: plyFile('ascii', [vertex, edge]), name: 'c.ply', ...empty, now: E2('lines') },
  {
    label: 'P5 a PLY whose every vertex is NaN',
    bytes: enc(`${PLY_HEAD}element face 1\nproperty list uchar int vertex_indices\nend_header\nnan 0 0\nnan 1 0\nnan 0 1\n3 0 1 2\n`),
    name: 'n.ply',
    ...empty,
    now: E4,
  },
  { label: 'P6 a PLY with no element', bytes: enc('ply\nformat ascii 1.0\nend_header\n'), name: 'e.ply', ...empty },
  { label: 'P7 a PLY cut short', bytes: ply.subarray(0, ply.length - 20), name: 't.ply', ...damaged, detail: { line: 28 } },
  { label: 'P8 a PLY over the triangle limit', bytes: ply, name: 's.ply', limits: { ...LIMITS, maxTriangles: 11 }, ...large, detail: { limit: 11 }, now: T1('11') },
  {
    label: 'P9 a PLY over the memory rule',
    bytes: ply,
    name: 's.ply',
    limits: { ...LIMITS, memory: { bytes: 1 } },
    code: 'too-large',
    detail: { memory: 200_000_486, limit: 0, triangles: 0, vertices: 8, say: 'Export it with less detail.' },
    was: MEMORY_REFUSAL,
    saw: [MEMORY_REFUSAL, 'Export it with less detail.'],
  },
  {
    label: 'P10 a PLY the memory rule asks about',
    bytes: ply,
    name: 's.ply',
    limits: { ...LIMITS, memory: { bytes: 1, ask: true } },
    code: 'too-large',
    detail: { memory: 200_000_486, limit: 0, triangles: 0, vertices: 8, say: MEMORY_ASK, yes: 'Open anyway', no: 'Don’t open' },
    was: MEMORY_QUESTION,
    saw: [MEMORY_QUESTION, MEMORY_ASK],
  },
  { label: 'P11 a PLY index out of range', bytes: plyFile('ascii', [vertex, { ...face, rows: [[[0, 1, 99]]] }]), name: 'i.ply', ...damaged, detail: { line: 19 } },
  { label: 'P12 a PLY vertex without z', bytes: enc('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nend_header\n0 0\n'), name: 'z.ply', ...damaged, detail: { line: 3 } },
  { label: 'P13 a PLY header of another format', bytes: enc('ply\nformat ascii 2.0\nend_header\n'), name: 'f.ply', ...damaged, detail: { line: 2 } },
  { label: 'P14 a negative PLY index', bytes: plyFile('ascii', [vertex, { ...face, rows: [[[0, 1, -2]]] }]), name: 'i.ply', ...damaged, detail: { line: 19 } },
  {
    label: 'P15 a PLY face list of floats',
    bytes: enc(`${PLY_HEAD}element face 1\nproperty list uchar float vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n`),
    name: 'f.ply',
    ...damaged,
    detail: { line: 7 },
  },
  {
    label: 'P16 a PLY face with no index list',
    bytes: enc(`${PLY_HEAD}element face 1\nproperty uchar red\nend_header\n0 0 0\n1 0 0\n0 1 0\n3\n`),
    name: 'f.ply',
    ...damaged,
    detail: { line: 7 },
  },
  { label: 'P17 a PLY vertex count over 32 bits', bytes: enc('ply\nformat ascii 1.0\nelement vertex 99999999999\nproperty float x\nend_header\n'), name: 'f.ply', ...damaged, detail: { line: 3 } },

  // GLB
  { label: 'G1 a GLB that requires Draco', bytes: glbOf(mesh, { extensionsRequired: [DRACO] }), name: 'd.glb', ...packed, now: C1('Draco') },
  { label: 'G2 a GLB that requires meshopt', bytes: glbOf(mesh, { extensionsRequired: [MESHOPT] }), name: 'd.glb', ...packed, now: C1('meshopt') },
  {
    label: 'G3 a Draco primitive, not required',
    bytes: glbOf(mesh, {
      extensionsUsed: [DRACO],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, extensions: { [DRACO]: { bufferView: 0, attributes: { POSITION: 0 } } } }] }],
      accessors: [{ componentType: FLOAT, count: 8, type: 'VEC3' }, { componentType: UINT, count: 36, type: 'SCALAR' }],
    }),
    name: 'd.glb',
    ...packed,
    now: C1('Draco'),
  },
  {
    label: 'G4 a meshopt bufferView',
    bytes: glbOf(mesh, {
      bufferViews: [{ buffer: 1, byteLength: 96, extensions: { [MESHOPT]: { buffer: 0 } } }, { buffer: 0, byteOffset: 96, byteLength: 144 }],
      buffers: [{ byteLength: 240 }, { byteLength: 96 }],
    }),
    name: 'd.glb',
    ...packed,
    now: C1('meshopt'),
  },
  { label: 'G5 a buffer with an https uri', bytes: glbOf(mesh, { buffers: [{ uri: 'https://example.invalid/box.bin', byteLength: 240 }] }), name: 'u.glb', ...damaged, now: X1 },
  { label: 'G6 a buffer with a relative uri', bytes: glbOf(mesh, { buffers: [{ uri: 'box.bin', byteLength: 240 }] }), name: 'u.glb', ...damaged, now: X1 },
  { label: 'G7 a buffer with a data: uri', bytes: glbOf(mesh, { buffers: [{ uri: 'data:application/octet-stream;base64,AAAA', byteLength: 3 }] }), name: 'u.glb', ...damaged, now: X2 },
  { label: 'G8 no BIN chunk, a buffer with a uri', bytes: glbFile(noBin({ uri: 'box.bin', byteLength: 36 })), name: 'u.glb', ...damaged, now: X1 },
  { label: 'G8b no BIN chunk, a buffer without a uri', bytes: glbFile(noBin({ byteLength: 36 })), name: 'u.glb', ...damaged },
  { label: 'G8c a .gltf document', bytes: enc(JSON.stringify(noBin({ uri: 'box.bin', byteLength: 36 }))), name: 'scene.gltf', ...unknown, now: X3 },
  { label: 'G8d a .gltf document named .glb', bytes: enc(JSON.stringify(noBin({ uri: 'box.bin', byteLength: 36 }))), name: 'scene.glb', ...damaged, detail: { offset: 0 } },
  { label: 'G9 a view on a second buffer with a uri', bytes: onSecond({ uri: 'b.bin', byteLength: 96 }), name: 'u.glb', ...damaged, now: X1 },
  { label: 'G9b a view on a second buffer without a uri', bytes: onSecond({ byteLength: 96 }), name: 'u.glb', ...damaged },
  {
    label: 'G11 an unread required extension and an accessor with no bufferView',
    bytes: glbOf(mesh, { extensionsRequired: [FANCY], accessors: [{ componentType: FLOAT, count: 8, type: 'VEC3' }, corners(36)] }),
    name: 'x.glb',
    ...damaged,
    now: Q1(`“${FANCY}”`),
  },
  { label: 'G13 a JSON chunk over 64 MB', bytes: jsonChunkOf(64_000_004), name: 'j.glb', ...large, detail: { jsonBytes: 64_000_004, limit: 64_000_000 }, now: T3('64.1') },
  { label: 'G14 a GLB over the triangle limit', bytes: glbOf(mesh), name: 's.glb', limits: { ...LIMITS, maxTriangles: 11 }, ...large, detail: { limit: 11 }, now: T1('11') },
  {
    label: 'G15 a GLB of 65,536 bodies',
    bytes: glbOf(mesh, { nodes: manyNodes, scenes: [{ nodes: manyNodes.map((_, i) => i) }] }),
    name: 'b.glb',
    ...large,
    detail: { bodies: 65_536, limit: 65_535 },
    now: T2,
  },
  {
    label: 'G16 a GLB over the memory rule',
    bytes: glbOf(mesh),
    name: 's.glb',
    limits: { ...LIMITS, memory: { bytes: 1 } },
    code: 'too-large',
    detail: { memory: 200_007_068, limit: 0, triangles: 12, vertices: 8, say: 'Export it with less detail.' },
    was: MEMORY_REFUSAL,
    saw: [MEMORY_REFUSAL, 'Export it with less detail.'],
  },
  { label: 'G17 a GLB of points only', bytes: glbOf(mesh, { meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] }] }), name: 'p.glb', ...empty, now: E1 },
  { label: 'G17b a GLB of lines only', bytes: glbOf(mesh, { meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 1 }] }] }), name: 'p.glb', ...empty, now: E2('lines') },
  { label: 'G18 a GLB with no mesh', bytes: glbOf(mesh, { nodes: [{}] }), name: 'n.glb', ...empty },
  { label: 'G18b a GLB whose mesh is in a scene not read', bytes: glbOf(mesh, { scenes: [{ nodes: [] }, { nodes: [0] }] }), name: 'n.glb', ...empty },
  {
    label: 'G18c a GLB of one strip of 2 corners',
    bytes: glbOf(mesh, { meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 5 }] }], accessors: [POSITIONS, corners(2)] }),
    name: 'n.glb',
    ...empty,
    now: E3,
  },
  { label: 'G19 a container of version 1', bytes: v1, name: 'v.glb', ...damaged, detail: { offset: 4 } },
  { label: 'G20 a GLB cut short', bytes: glbOf(mesh).subarray(0, glbOf(mesh).length - 40), name: 'c.glb', ...damaged, detail: { offset: 8 } },
  { label: 'G21 a list of 4 corners', bytes: glbOf(mesh, { accessors: [POSITIONS, corners(4)] }), name: 'm.glb', ...damaged },
  { label: 'G22 a node reached twice', bytes: twice({}), name: 'm.glb', ...damaged, detail: { node: 0 } },
  {
    label: 'G23 a node reached twice and a required extension named with markup',
    bytes: twice({ extensionsRequired: ['<img src=x onerror=1>'] }),
    name: 'm.glb',
    ...damaged,
    detail: { node: 0 },
    now: Q1('“?img?src?x?onerror?1?”'),
  },
  {
    label: 'G24 a GLB with no mesh that requires an unread extension',
    bytes: glbOf(mesh, { nodes: [{}], extensionsUsed: [FANCY], extensionsRequired: [FANCY] }),
    name: 'x.glb',
    ...empty,
    now: E5(`“${FANCY}”`),
  },

  // load.ts
  {
    label: 'L1 a file over the byte limit',
    bytes: binaryStl(mesh),
    name: 's.stl',
    limits: { ...LIMITS, maxFileBytes: 100 },
    code: 'too-large',
    detail: { bytes: 684, limit: 100 },
    was: 'The file is over the size limit.',
    saw: TL,
  },
  { label: 'L2 unknown content', bytes: garbage(), name: 'garbage.bin', ...unknown },
  { label: 'L3 a STEP file', bytes: enc('ISO-10303-21;\nHEADER;'), name: 'a.step', code: 'unsupported-format', detail: { format: 'step' }, was: 'There is no reader for this file type yet.', saw: RF },
  { label: 'L4 an STL of no triangles', bytes: binaryStl({ positions: new Float32Array(), indices: new Uint32Array() }), name: 'x.stl', ...empty },
  { label: 'L5 an OBJ of vertices only', bytes: enc('v 0 0 0\nv 1 0 0\nv 0 1 0\n'), name: 'c.obj', ...empty },
  { label: 'L5b an OBJ of lines only', bytes: enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nl 1 2 3\n'), name: 'c.obj', ...empty },
  { label: 'L6 an STL over the triangle limit', bytes: binaryStl(mesh), name: 's.stl', limits: { ...LIMITS, maxTriangles: 11 }, ...large, detail: { triangles: 12, limit: 11 } },
  { label: 'L7 an OBJ over the triangle limit', bytes: objFile(mesh), name: 's.obj', limits: { ...LIMITS, maxTriangles: 11 }, ...large, detail: { limit: 11 } },
  { label: 'L8 a point cloud as text', bytes: enc('0 0 0\n1 0 0\n'), name: 'cloud.xyz', ...unknown },
  { label: 'L9 a PCD file', bytes: enc('# .PCD v0.7\nVERSION 0.7\n'), name: 'cloud.pcd', ...unknown },
];

describe('io/refusals', () => {
  describe('words only: the code and the detail of every refusal are what they were', () => {
    it.each(rows)('$label', async ({ bytes, name, limits, code, detail, was, saw, now }) => {
      const error = await refusal(bytes, name, limits);
      expect(error.code).toBe(code);
      const { say, ...rest } = error.detail ?? {};
      if (now) {
        // The detail it had, and the second line beside it.
        expect(rest).toEqual(detail ?? {});
        expect(error.message).toBe(now[0]);
        expect(say).toBe(now[1]);
        expect(shown(error)).toEqual(now);
      } else {
        expect(error.detail ?? {}).toEqual(detail ?? {});
        expect(error.message).toBe(was);
        expect(shown(error)).toEqual(saw);
      }
      expect(error.recoverable).toBe(true);
    });

    it('holds every code that a load of a PLY or GLB is refused with, and 26 files whose words changed', () => {
      expect([...new Set(rows.map((row) => row.code))].sort()).toEqual(['compressed-glb', 'empty-model', 'parse-failed', 'too-large', 'unsupported-format']);
      expect(rows.filter((row) => row.now)).toHaveLength(26);
    });

    it('still opens a GLB that requires an extension skadify does not read, with its note', async () => {
      const model = await loadModel(glbOf(mesh, { extensionsRequired: [FANCY] }), 'x.glb', tick);
      expect(model.mesh.indices.length / 3).toBe(12);
      expect(model.notes).toEqual([`This file uses glTF features skadify does not read: “${FANCY}”. The part may differ from what other programs show.`]);
    });
  });

  describe('a file with no surface', () => {
    const face1 = 'element face 1\nproperty list uchar int vertex_indices\n';
    const edge1 = 'element edge 1\nproperty int vertex1\nproperty int vertex2\n';
    const nanRows = 'nan 0 0\n1 0 0\n0 1 0\n';
    const said = async (bytes: Uint8Array, name: string): Promise<readonly [string, string]> => shown(await refusal(bytes, name));

    it('says the first cause that holds: no valid position, short faces, lines, points', async () => {
      // A triangle at a NaN vertex, a short face and an edge.
      const all = `${PLY_HEAD}${face1.replace('1', '2')}${edge1}end_header\n${nanRows}3 0 1 2\n2 1 2\n0 1\n`;
      expect(await said(enc(all), 'a.ply')).toEqual(E4);
      const shortAndEdge = `${PLY_HEAD}${face1}${edge1}end_header\n${nanRows}2 1 2\n0 1\n`;
      expect(await said(enc(shortAndEdge), 'a.ply')).toEqual(E3);
      const edgeOnly = `${PLY_HEAD}${edge1}end_header\n${nanRows}0 1\n`;
      expect(await said(enc(edgeOnly), 'a.ply')).toEqual(E2('lines'));
      expect(await said(enc(`${PLY_HEAD}end_header\n${nanRows}`), 'a.ply')).toEqual(E1);
    });

    it('calls a PLY whose strips are all empty runs a point cloud', async () => {
      const strips = `${PLY_HEAD}element tristrips 1\nproperty list int int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n2 -1 -1\n`;
      expect(await said(enc(strips), 's.ply')).toEqual(E1);
    });

    // Where the file was called a point cloud (DESIGN §13, L6b2b): in a file with no `face` and no `tristrips` the three names are read.
    it('opens a PLY whose faces are in an element named triangle, faces or polygon', async () => {
      for (const element of ['triangle', 'faces', 'polygon']) {
        const elsewhere = `${PLY_HEAD}element ${element} 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n`;
        const model = await loadModel(enc(elsewhere), 't.ply', tick);
        expect([...model.mesh.indices]).toEqual([0, 1, 2]);
        expect(model.notes).toEqual([]);
        // Beside an `edge` element the file was told "only lines": it opens, and the lines are said.
        const lines = `${PLY_HEAD}element edge 1\nproperty int vertex1\nproperty int vertex2\nelement ${element} 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n0 1\n3 0 1 2\n`;
        const withLines = await loadModel(enc(lines), 't.ply', tick);
        expect([...withLines.mesh.indices]).toEqual([0, 1, 2]);
        expect(withLines.notes).toEqual(['This file also has lines, which have no surface. They were left out.']);
      }
    });

    describe('a PLY with rows the reader did not read', () => {
      const P4 = '0 0 0\n1 0 0\n1 1 0\n0 1 0\n';
      const LIST = 'property list uchar int vertex_indices\n';
      const el = (name: string, n: number, props = LIST): string => `element ${name} ${n}\n${props}`;
      const file = (head: string, rows: string, points = P4): Uint8Array => enc(`${PLY_HEAD.replace('vertex 3', 'vertex 4')}${head}end_header\n${points}${rows}`);
      const EDGE = 'element edge 1\nproperty int vertex1\nproperty int vertex2\n';

      it.each([
        ['an element named triangles, with a list', el('triangles', 1), '3 0 1 2\n'],
        ['a tet with a list', el('tet', 1), '4 0 1 2 3\n'],
        ['a range_grid with a list', el('range_grid', 1), '1 0\n'],
        ['a material with a list (a true point cloud)', el('material', 1, 'property list uchar uchar name\n'), '2 65 66\n'],
        ['a triangle of scalars', el('triangle', 1, 'property int v1\nproperty int v2\nproperty int v3\n'), '0 1 2\n'],
        ['a triangle with a list of floats', el('triangle', 1, 'property list uchar float vertex_indices\n'), '3 0 1 2\n'],
        ['a polygon with a list named vertices', el('polygon', 1, 'property list uchar int vertices\n'), '3 0 1 2\n'],
        ['a face of 0 rows beside a polygon', el('face', 0) + el('polygon', 1), '3 0 1 2\n'],
        ['tristrips of 0 rows beside a polygon', el('tristrips', 0) + el('polygon', 1), '3 0 2 3\n'],
      ])('is not called a point cloud, and gets the plain words: %s', async (_, head, rows) => {
        const error = await refusal(file(head, rows), 'u.ply');
        expect(error.code).toBe('empty-model');
        expect(error.detail ?? {}).toEqual({});
        expect(error.message).toBe('The file contains no triangles.');
        expect(shown(error)).toEqual(EM);
      });

      it.each([
        ['vertices alone', '', ''],
        ['a camera of scalars', 'element camera 1\nproperty float view_px\n', '1\n'],
        ['a tet of 0 rows', el('tet', 0), ''],
        ['a polygon of 0 rows', el('polygon', 0), ''],
      ])('is still called a point cloud: %s', async (_, head, rows) => {
        expect(await said(file(head, rows), 'u.ply')).toEqual(E1);
      });

      it('counts one of the names whatever it holds, also rows with no property, where another name does not', async () => {
        const error = await refusal(file('element triangle 5\n', ''), 'u.ply');
        expect([error.code, error.detail ?? {}]).toEqual(['empty-model', {}]);
        expect(shown(error)).toEqual(EM);
        expect(await said(file('element blob 5\n', ''), 'u.ply')).toEqual(E1);
      });

      it('keeps every other sentence beside such rows: lines, a bad corner, a short face', async () => {
        expect(await said(file(EDGE + el('tet', 1), '0 1\n4 0 1 2 3\n'), 'u.ply')).toEqual(E2('lines'));
        expect(await said(file(el('face', 1) + el('tet', 1), '3 0 1 2\n4 0 1 2 3\n', `nan 0 0\n${P4.slice(6)}`), 'u.ply')).toEqual(E4);
        expect(await said(file(el('face', 1) + el('tet', 1), '2 0 1\n4 0 1 2 3\n'), 'u.ply')).toEqual(E3);
      });

      it('refuses a file with one of the names read for what that element holds', async () => {
        for (const name of ['triangle', 'faces', 'polygon']) {
          // A row of two corners only; a triangle at a bad corner; an index over the vertex count.
          expect(await said(file(el(name, 1), '2 0 1\n'), 'u.ply')).toEqual(E3);
          expect(await said(file(el(name, 1), '3 0 1 2\n', `nan 0 0\n${P4.slice(6)}`), 'u.ply')).toEqual(E4);
          const error = await refusal(file(el(name, 1), '3 0 1 9\n'), 'u.ply');
          expect([error.code, error.detail]).toEqual(['parse-failed', { line: 14 }]);
          expect(shown(error)).toEqual(PF);
        }
      });
    });

    it('calls a GLB a point cloud when its points are beside triangles that give no body', async () => {
      const both = [{ attributes: { POSITION: 0 }, indices: 1 }, { attributes: { POSITION: 0 }, mode: 0 }];
      // No copy of the node: its triangles and its points are drawn nowhere.
      const noCopy = glbOf(mesh, {
        extensionsUsed: ['EXT_mesh_gpu_instancing'],
        nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } }],
        meshes: [{ primitives: both }],
        accessors: [POSITIONS, corners(36), { bufferView: 0, componentType: FLOAT, count: 0, type: 'VEC3' }],
      });
      expect(await said(noCopy, 'e.glb')).toEqual(E1);
      // The mesh of triangles is on no node; the scene is points.
      const onNoNode = glbOf(mesh, { scene: undefined, scenes: undefined, nodes: [{ mesh: 1 }], meshes: [{ primitives: [both[0]] }, { primitives: [both[1]] }] });
      expect(await said(onNoNode, 'f.glb')).toEqual(E1);
    });

    it('says lines, or faces too short, of a GLB whose triangles give no body', async () => {
      const triangles = { attributes: { POSITION: 0 }, indices: 1 };
      const line = { attributes: { POSITION: 0 }, mode: 1 };
      const shortStrip = { attributes: { POSITION: 0 }, indices: 2, mode: 5 };
      const accessors = [POSITIONS, corners(36), corners(2)];
      // The file's one scene does not reach the node of the triangles: no other scene, so no note of one.
      const unreached = (primitive: object, nodes: number[]): Uint8Array =>
        glbOf(mesh, { scenes: [{ nodes }], nodes: [{ mesh: 0 }, { mesh: 1 }], meshes: [{ primitives: [triangles] }, { primitives: [primitive] }], accessors });
      expect(await said(unreached(line, [1]), 'g.glb')).toEqual(E2('lines'));
      expect(await said(unreached(shortStrip, [1]), 'g.glb')).toEqual(E3);
      // The same file with the node in the scene opens.
      expect((await loadModel(unreached(line, [1, 0]), 'g.glb', tick)).mesh.indices.length / 3).toBe(12);
      // No copy of the node: its triangles and its lines are drawn nowhere.
      const noCopy = glbOf(mesh, {
        extensionsUsed: ['EXT_mesh_gpu_instancing'],
        nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } }],
        meshes: [{ primitives: [triangles, line] }],
        accessors: [POSITIONS, corners(36), { bufferView: 0, componentType: FLOAT, count: 0, type: 'VEC3' }],
      });
      expect(await said(noCopy, 'h.glb')).toEqual(E2('lines'));
    });

    it('says a corner with no valid position of a GLB whose sound triangle is on a node the scene does not reach', async () => {
      // The first triangle's first corner has no valid position; `clear` is a triangle that does not use it.
      const first = mesh.indices[0] ?? 0;
      const positions = mesh.positions.slice();
      positions[3 * first] = Number.NaN;
      const clear = Array.from({ length: mesh.indices.length / 3 }, (_, t) => t).find((t) => !mesh.indices.subarray(3 * t, 3 * t + 3).includes(first)) ?? 0;
      const file = (nodes: number[]): Uint8Array =>
        glbOf(
          { positions, indices: mesh.indices },
          {
            scenes: [{ nodes }],
            nodes: [{ mesh: 0 }, { mesh: 1 }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }, { primitives: [{ attributes: { POSITION: 0 }, indices: 2 }] }],
            accessors: [POSITIONS, corners(3), { ...corners(3), byteOffset: 12 * clear }],
          },
        );
      expect(await said(file([0]), 'n.glb')).toEqual(E4);
      expect((await loadModel(file([1]), 'n.glb', tick)).mesh.indices.length / 3).toBe(1);
    });

    describe('a 3MF whose placed triangles all have a bad corner', () => {
      const object = (id: number, vertices: string[], triangles: string[]): string =>
        `<object id="${id}" type="model"><mesh><vertices>${vertices.map((v) => `<vertex ${v}/>`).join('')}</vertices>` +
        `<triangles>${triangles.map((t) => `<triangle ${t}/>`).join('')}</triangles></mesh></object>`;
      const bad = (id: number): string => object(id, ['x="nan" y="0" z="0"', 'x="10" y="0" z="0"', 'x="0" y="10" z="0"'], ['v1="0" v2="1" v3="2"']);
      const sound = (id: number): string =>
        object(
          id,
          ['x="0" y="0" z="0"', 'x="10" y="0" z="0"', 'x="0" y="10" z="0"', 'x="0" y="0" z="10"'],
          ['v1="0" v2="2" v3="1"', 'v1="0" v2="1" v3="3"', 'v1="1" v2="2" v3="3"', 'v1="0" v2="3" v3="2"'],
        );
      const group = (id: number, of: string[]): string => `<object id="${id}" type="model"><components>${of.map((o) => `<component ${o}/>`).join('')}</components></object>`;
      const none = (id: number): string => `<object id="${id}" type="model"><mesh><vertices></vertices><triangles></triangles></mesh></object>`;
      const CORE = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"';
      const model = (resources: string, items: string): string =>
        `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" ${CORE} xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">` +
        `<resources>${resources}</resources><build>${items}</build></model>`;
      const tiny = unzipSync(new Uint8Array(readFileSync(new URL('../fixtures/static/tiny.3mf', import.meta.url))));
      const file = (resources: string, item: number): Uint8Array => zipSync({ ...tiny, '3D/3dmodel.model': strToU8(model(resources, `<item objectid="${item}"/>`)) });
      /** The refusal with the words the file had before any cause was said: no `say`, the two plain lines. */
      const plain = async (bytes: Uint8Array): Promise<void> => {
        const error = await refusal(bytes, 'a.3mf');
        expect(error.code).toBe('empty-model');
        expect(error.detail ?? {}).toEqual({});
        expect(error.message).toBe('The file contains no triangles.');
        expect(shown(error)).toEqual(EM);
      };
      const badCorner = async (bytes: Uint8Array): Promise<void> => {
        const error = await refusal(bytes, 'a.3mf');
        expect(error.code).toBe('empty-model');
        expect(error.detail).toEqual({ say: E4[1] });
        expect(shown(error)).toEqual(E4);
      };

      it('gets the plain words when a sound object is placed by no build item, and opens with that object placed', async () => {
        await plain(file(bad(1) + sound(2), 1));
        // The same resources with the other object placed open, with the mesh they had.
        const opened = await loadModel(file(bad(1) + sound(2), 2), 'a.3mf', tick);
        expect([...opened.mesh.indices]).toEqual([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]);
        expect([...opened.mesh.positions]).toEqual([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]);
        expect(opened.bodies).toMatchObject([{ triStart: 0, triCount: 4 }]);
        expect(opened.notes).toEqual([]);
      });

      it('gets the plain words whatever the unplaced object holds: bad corners of its own, or under a group that is not placed', async () => {
        await plain(file(bad(1) + bad(2), 1));
        await plain(file(bad(1) + sound(2) + group(3, ['objectid="2"']), 1));
      });

      it('gets the plain words for an unplaced object in a second part that a placed item names', async () => {
        // The item places the bad object of the second part; the sound object beside it there is placed by nothing.
        const bytes = zipSync({
          ...tiny,
          '3D/3dmodel.model': strToU8(model('', '<item objectid="1" p:path="/3D/other.model"/>')),
          '3D/other.model': strToU8(model(bad(1) + sound(2), '')),
        });
        await plain(bytes);
      });

      it('still says a corner with no valid position when no other object holds a triangle', async () => {
        await badCorner(file(bad(1), 1));
        await badCorner(file(bad(1) + none(2), 1));
        // Reached through a group that is placed: the object is placed.
        await badCorner(file(bad(1) + group(3, ['objectid="1"']), 3));
      });

      it('opens a group of the bad and the sound object as it did, the bad triangle left out and said', async () => {
        const opened = await loadModel(file(bad(1) + sound(2) + group(3, ['objectid="1"', 'objectid="2"']), 3), 'a.3mf', tick);
        expect([...opened.mesh.indices]).toEqual([3, 5, 4, 3, 4, 6, 4, 5, 6, 3, 6, 5]);
        expect(opened.notes).toEqual(['A triangle with a corner that has no valid position was left out.']);
      });
    });

    it('says lines and points of a GLB with both, and a point cloud of points alone', async () => {
      const both = glbOf(mesh, { meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }, { attributes: { POSITION: 0 }, indices: 1, mode: 1 }] }] });
      expect(await said(both, 'p.glb')).toEqual(E2('lines and points'));
      expect(await said(glbOf(mesh, { meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] }] }), 'p.glb')).toEqual(E1);
    });

    it('says a corner with no valid position of an STL, as of any format', async () => {
      const bytes = binaryStl({ positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 1, 2) });
      new DataView(bytes.buffer).setFloat32(84 + 12, Number.NaN, true);
      const error = await refusal(bytes, 'x.stl');
      expect(error.code).toBe('empty-model');
      expect(shown(error)).toEqual(E4);
    });

    it('names up to three extensions of a GLB with no surface, and says nothing of them beside another scene with objects', async () => {
      const names = ['VENDOR_a', 'VENDOR_b', 'VENDOR_c', 'VENDOR_d'];
      expect(await said(glbOf(mesh, { nodes: [{}], extensionsUsed: names }), 'x.glb')).toEqual(E5('“VENDOR_a”, “VENDOR_b”, “VENDOR_c” and others'));
      // The mesh is in a scene that was not read: the features are not the known cause.
      const other = await refusal(glbOf(mesh, { scenes: [{ nodes: [] }, { nodes: [0] }], extensionsUsed: names }), 'x.glb');
      expect(other.detail).toBeUndefined();
      expect(shown(other)).toEqual(EM);
    });

    it('says none of them of a GLB with objects in a scene that was not read', async () => {
      // The scene read holds what has no surface; the other holds the slab. No sentence that starts "This file is" or "Every" is true of it.
      const beside = (primitive: object): Uint8Array =>
        glbOf(mesh, {
          scenes: [{ nodes: [1] }, { nodes: [0] }],
          nodes: [{ mesh: 0 }, { mesh: 1 }],
          meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }, { primitives: [primitive] }],
          accessors: [POSITIONS, corners(36), corners(2)],
        });
      for (const primitive of [{ attributes: { POSITION: 0 }, mode: 0 }, { attributes: { POSITION: 0 }, mode: 1 }, { attributes: { POSITION: 0 }, indices: 2, mode: 5 }]) {
        const error = await refusal(beside(primitive), 'a.glb');
        expect(error).toMatchObject({ code: 'empty-model', message: NO_TRIANGLES });
        expect(error.detail).toBeUndefined();
        expect(shown(error)).toEqual(EM);
        // The same file with the other scene chosen opens.
        const other = glbOf(mesh, { scene: 1, scenes: [{ nodes: [1] }, { nodes: [0] }], nodes: [{ mesh: 0 }, { mesh: 1 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }, { primitives: [primitive] }], accessors: [POSITIONS, corners(36), corners(2)] });
        expect((await loadModel(other, 'a.glb', tick)).mesh.indices.length / 3).toBe(12);
      }
      const none = { mesh: { positions: new Float32Array(), indices: new Uint32Array() }, bodies: [], declaredUnit: null, scaleToMm: 1 };
      const scenes = { kind: 'scenes' } as const;
      expect(noSurface('glb', { ...none, nanDropped: 1, notes: [scenes] })).toBeNull();
      expect(noSurface('glb', { ...none, nanDropped: 0, notes: [{ kind: 'short-faces', count: 1 }, scenes] })).toBeNull();
      expect(noSurface('glb', { ...none, nanDropped: 0, notes: [{ kind: 'lines', lines: true, points: true }, scenes] })).toBeNull();
      expect(noSurface('glb', { ...none, nanDropped: 0, notes: [{ kind: 'lines', lines: false, points: true }, scenes] })).toBeNull();
      // Without the other scene each is said.
      expect(noSurface('glb', { ...none, nanDropped: 1 })?.message).toBe(E4[0]);
      expect(noSurface('glb', { ...none, nanDropped: 0, notes: [{ kind: 'lines', lines: false, points: true }] })?.message).toBe(E1[0]);
    });

    it('returns nothing where no cause is known', () => {
      const none = { mesh: { positions: new Float32Array(), indices: new Uint32Array() }, bodies: [], declaredUnit: null, scaleToMm: 1, nanDropped: 0 };
      const points = { ...none, mesh: { positions: new Float32Array(9), indices: new Uint32Array() } };
      expect(noSurface('stl', none)).toBeNull();
      expect(noSurface('ply', none)).toBeNull();
      // Vertices alone say nothing of an OBJ or a GLB: neither reader flags them.
      expect(noSurface('obj', points)).toBeNull();
      expect(noSurface('glb', points)).toBeNull();
      expect(noSurface('glb', { ...none, notes: [{ kind: 'extensions', names: [], more: false }] })).toBeNull();
      expect(noSurface('glb', { ...none, notes: [{ kind: 'short-faces', count: 0 }, { kind: 'lines', lines: false, points: false }] })).toBeNull();
      // An extensions note is a GLB's.
      expect(noSurface('obj', { ...none, notes: [{ kind: 'extensions', names: ['VENDOR_a'], more: false }] })).toBeNull();
    });
  });

  describe('limits', () => {
    it('writes a limit of whole millions in words, any other as a number', () => {
      expect(overTriangles(11).message).toBe(T1('11')[0]);
      expect(overTriangles(5_000_000).message).toBe(T1('5 million')[0]);
      expect(overTriangles(2_000_000).message).toBe(T1('2 million')[0]);
      expect(overTriangles(2_500_000).message).toBe(T1('2500000')[0]);
      expect(overTriangles(0).message).toBe(T1('0')[0]);
      expect(overTriangles(LIMITS.maxTriangles).detail).toEqual({ limit: 5_000_000, say: 'Export it with less detail.' });
    });

    it('says 5 million of a PLY and of a GLB at the built limit', async () => {
      const big = Array.from({ length: 5_000_001 }, () => [[0, 1, 2]]);
      const error = await refusal(plyFile('binary_little_endian', [vertex, { ...face, rows: big }]), 'big.ply');
      expect(error.detail).toEqual({ limit: 5_000_000, say: T1('5 million')[1] });
      expect(shown(error)).toEqual(T1('5 million'));
      // The slab's 12 triangles in 416,667 copies, one over: a count with only a sparse entry behind it.
      const copies = { componentType: FLOAT, count: 416_667, type: 'VEC3', sparse: { count: 1, indices: { bufferView: 1, componentType: UINT }, values: { bufferView: 0 } } };
      const glb = (count: number): Uint8Array =>
        glbOf(mesh, {
          extensionsUsed: ['EXT_mesh_gpu_instancing'],
          nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } }],
          accessors: [POSITIONS, corners(36), { ...copies, count }],
        });
      const over = await refusal(glb(416_667), 'big.glb');
      expect(over.detail).toEqual({ limit: 5_000_000, say: T1('5 million')[1] });
      expect(shown(over)).toEqual(T1('5 million'));
      // One copy fewer is under the limit: with a small limit of its own it is the same refusal by its number.
      expect(shown(await refusal(glb(3), 'big.glb', { ...LIMITS, maxTriangles: 35 }))).toEqual(T1('35'));
    });

    it('rounds the JSON chunk’s size up, so that a chunk just over the limit is not shown as the limit', () => {
      expect(overJson(64_000_004, 64_000_000).message).toBe(T3('64.1')[0]);
      expect(overJson(64_000_001, 64_000_000).message).toBe(T3('64.1')[0]);
      expect(overJson(64_100_000, 64_000_000).message).toBe(T3('64.1')[0]);
      expect(overJson(64_100_001, 64_000_000).message).toBe(T3('64.2')[0]);
      expect(overJson(4_000_000_000, 64_000_000).message).toBe(T3('4000.0')[0]);
    });

    it('reads a JSON chunk at the limit as before: it is refused for what it holds', async () => {
      const error = await refusal(jsonChunkOf(64_000_000), 'j.glb');
      expect(error).toMatchObject({ code: 'parse-failed', message: NOT_PARSED, detail: { offset: 20 } });
    });
  });

  describe('a buffer outside the file', () => {
    const withUri = (uri: unknown): Uint8Array => glbOf(mesh, { buffers: [{ uri, byteLength: 240 }] });

    it.each(['https://example.invalid/box.bin', 'box.bin', 'DATA.bin', '', 'data'])('says a separate file for the uri %j', async (uri) => {
      const error = await refusal(withUri(uri), 'u.glb');
      expect(error.detail).toEqual({ say: X1[1] });
      expect(shown(error)).toEqual(X1);
    });

    it.each(['data:application/octet-stream;base64,AAAA', 'DATA:application/octet-stream;base64,AAAA', 'Data:,'])('says text inside the file for the uri %j', async (uri) => {
      expect(shown(await refusal(withUri(uri), 'u.glb'))).toEqual(X2);
      expect(shown(await refusal(onSecond({ uri, byteLength: 96 }), 'u.glb'))).toEqual(X2);
      expect(shown(await refusal(glbFile(noBin({ uri, byteLength: 36 })), 'u.glb'))).toEqual(X2);
    });

    it.each([5, null, true, ['box.bin'], { href: 'box.bin' }])('says only that the file could not be read for a uri of %j', async (uri) => {
      for (const bytes of [withUri(uri), onSecond({ uri, byteLength: 96 }), glbFile(noBin({ uri, byteLength: 36 }))]) {
        const error = await refusal(bytes, 'u.glb');
        expect(error).toMatchObject({ code: 'parse-failed', message: NOT_PARSED, detail: {} });
        expect(shown(error)).toEqual(PF);
      }
    });

    it('never shows the uri, and asks for nothing', async () => {
      const fetched = vi.spyOn(globalThis, 'fetch');
      try {
        const error = await refusal(withUri('https://example.invalid/secret-name.bin'), 'u.glb');
        expect(JSON.stringify(error)).not.toContain('secret-name');
        expect(JSON.stringify(error)).not.toContain('example.invalid');
        expect(fetched).not.toHaveBeenCalled();
      } finally {
        fetched.mockRestore();
      }
    });

    it('says meshopt first of a view that has both', async () => {
      const bytes = glbOf(mesh, {
        bufferViews: [{ buffer: 1, byteLength: 96, extensions: { [MESHOPT]: { buffer: 0 } } }, { buffer: 0, byteOffset: 96, byteLength: 144 }],
        buffers: [{ byteLength: 240 }, { uri: 'b.bin', byteLength: 96 }],
      });
      expect(shown(await refusal(bytes, 'u.glb'))).toEqual(C1('meshopt'));
    });
  });

  describe('a .gltf file', () => {
    const document = JSON.stringify(noBin({ uri: 'box.bin', byteLength: 36 }));

    it.each(['x.gltf', 'X.GLTF', 'a.b.GlTf'])('says the text form of %s', async (name) => {
      const error = await refusal(enc(document), name);
      expect(error).toMatchObject({ code: 'unsupported-format', detail: { say: X3[1] } });
      expect(shown(error)).toEqual(X3);
    });

    // Stated of the words: the name and the first character are all that is looked at.
    it.each(['{"hello": 1}', '{{{{ not json'])('says the text form of a file named .gltf that starts %j', async (text) => {
      expect(shown(await refusal(enc(text), 'notes.gltf'))).toEqual(X3);
    });

    it('looks at the first character after a byte order mark and white space', async () => {
      expect(shown(await refusal(enc(`\uFEFF \r\n\t${document}`), 'x.gltf'))).toEqual(X3);
    });

    it.each([
      ['what does not start as JSON does', garbage(), 'x.gltf'],
      ['an empty file', new Uint8Array(), 'x.gltf'],
      ['a JSON list', enc('[1, 2]'), 'x.gltf'],
      ['a name that only holds the letters', enc(document), 'x.gltf.txt'],
      ['a name with no dot', enc(document), 'gltf'],
      ['another name', garbage(), 'garbage.bin'],
    ])('says only that it cannot read %s', async (_, bytes, name) => {
      const error = await refusal(bytes, name);
      expect(error).toMatchObject({ code: 'unsupported-format', message: NOT_RECOGNISED });
      expect(error.detail).toBeUndefined();
      expect(shown(error)).toEqual(UF);
    });

    it('opens a GLB named .gltf as before', async () => {
      const model = await loadModel(glbOf(mesh), 'x.gltf', tick);
      expect(model.format).toBe('glb');
      expect(model.mesh.indices.length / 3).toBe(12);
    });
  });

  describe('compression', () => {
    it('names Draco when a file requires both', async () => {
      expect(shown(await refusal(glbOf(mesh, { extensionsRequired: [MESHOPT, DRACO] }), 'd.glb'))).toEqual(C1('Draco'));
      expect(shown(await refusal(glbOf(mesh, { extensionsRequired: [DRACO, MESHOPT] }), 'd.glb'))).toEqual(C1('Draco'));
    });

    it('names the compression of a broken file that requires one, before anything else is looked at', async () => {
      expect(shown(await refusal(glbFile({ extensionsRequired: [MESHOPT, 'VENDOR_a'], nodes: 5, scene: 'x' }), 'd.glb'))).toEqual(C1('meshopt'));
    });
  });

  describe('a GLB that cannot be read and requires an extension not read', () => {
    const forty = (letter: string): string => `VENDOR_${letter.repeat(33)}`;

    it('names three and says there are others', async () => {
      const error = await refusal(twice({ extensionsRequired: ['VENDOR_a', 'VENDOR_b', 'VENDOR_a', 'VENDOR_c', 'VENDOR_d', 'VENDOR_e'] }), 'm.glb');
      expect(error.detail).toEqual({ node: 0, say: Q1('')[1] });
      expect(shown(error)).toEqual(Q1('“VENDOR_a”, “VENDOR_b”, “VENDOR_c” and others'));
      expect(shown(await refusal(twice({ extensionsRequired: ['VENDOR_a', 'VENDOR_b', 'VENDOR_c'] }), 'm.glb'))).toEqual(Q1('“VENDOR_a”, “VENDOR_b”, “VENDOR_c”'));
    });

    it('cuts a long name as the Model step’s note does', async () => {
      const error = await refusal(twice({ extensionsRequired: [`${forty('a')}_and_more`] }), 'm.glb');
      // 40 units, a zero-width space after every 12th, and "…" for the rest.
      expect(error.message).toBe(Q1(`“VENDOR_aaaaa\u200baaaaaaaaaaaa\u200baaaaaaaaaaaa\u200baaaa…”`)[0]);
    });

    it.each([
      ['the name only in extensionsUsed', { extensionsUsed: [FANCY] }, { node: 0 }],
      ['only an extension that is passed over required', { extensionsRequired: ['KHR_materials_unlit'] }, { node: 0 }],
      ['only an extension that is read required', { extensionsRequired: ['KHR_mesh_quantization', 'EXT_mesh_gpu_instancing'] }, { node: 0 }],
      ['no name in the list', { extensionsRequired: [5, null, '', {}] }, { node: 0 }],
      ['extensionsRequired that is no list', { extensionsRequired: 5 }, {}],
    ])('says only that the file could not be read with %s', async (_, json, detail) => {
      const error = await refusal(twice(json), 'm.glb');
      expect(error).toMatchObject({ code: 'parse-failed', message: NOT_PARSED });
      expect(error.detail).toEqual(detail);
      expect(shown(error)).toEqual(PF);
    });

    it('leaves a refusal that has its own words as it is', async () => {
      const error = await refusal(glbOf(mesh, { extensionsRequired: [FANCY], buffers: [{ uri: 'box.bin', byteLength: 240 }] }), 'u.glb');
      expect(error.detail).toEqual({ say: X1[1] });
      expect(shown(error)).toEqual(X1);
    });

    it('does not reword a refusal of another code', async () => {
      const over = await refusal(glbOf(mesh, { extensionsRequired: [FANCY] }), 'x.glb', { ...LIMITS, maxTriangles: 11 });
      expect(shown(over)).toEqual(T1('11'));
      const memory = await refusal(glbOf(mesh, { extensionsRequired: [FANCY] }), 'x.glb', { ...LIMITS, memory: { bytes: 1 } });
      expect(shown(memory)).toEqual([MEMORY_REFUSAL, 'Export it with less detail.']);
    });

    it('rejects with a cancel that lands anywhere in the read of a file that opens, and never rewords it', async () => {
      // A file that loads: it requires an extension that is not read, and a cancel is no refusal to name it in.
      const bytes = glbOf(mesh, { extensionsRequired: [FANCY] });
      let paces = 0;
      await parseGlb(bytes, LIMITS.maxTriangles, async () => void paces++);
      expect(paces).toBeGreaterThan(1);
      for (let at = 0; at < paces; at++) {
        const cancelled = new AppError('cancelled', 'Cancelled.');
        let left = at;
        const pace = async (): Promise<void> => {
          if (left-- === 0) throw cancelled;
        };
        await expect(parseGlb(bytes, LIMITS.maxTriangles, pace), `pace ${at}`).rejects.toBe(cancelled);
      }
      // The same of a file that cannot be parsed, cancelled before the walk fails.
      const cancelled = new AppError('cancelled', 'Cancelled.');
      let first = true;
      const pace = async (): Promise<void> => {
        if (first) throw cancelled;
        first = false;
      };
      await expect(parseGlb(twice({ extensionsRequired: [FANCY] }), LIMITS.maxTriangles, pace)).rejects.toBe(cancelled);
    });

    it('rejects with what a pace throws inside the scan', async () => {
      const bytes = twice({ extensionsRequired: [FANCY] });
      const cancelled = new AppError('cancelled', 'Cancelled.');
      // The first scan (for the notes) is one pace; the walk paces before it fails; the scan after the refusal is the last.
      const pacesOf = async (file: Uint8Array): Promise<number> => {
        let count = 0;
        await parseGlb(file, LIMITS.maxTriangles, async () => void count++).catch(() => undefined);
        return count;
      };
      const paces = await pacesOf(bytes);
      expect(paces).toBeGreaterThan(1);
      // The same file with the name only used paces the same but for the scan after the refusal, which has no list to
      // read: the one pace more is that scan's, taken with the reader's own pace.
      expect(paces).toBe((await pacesOf(twice({ extensionsUsed: [FANCY] }))) + 1);
      let left = paces - 1;
      const pace = async (): Promise<void> => {
        if (left-- === 0) throw cancelled;
      };
      await expect(parseGlb(bytes, LIMITS.maxTriangles, pace)).rejects.toBe(cancelled);
      // And without a pace that throws, the same file is the refusal by name.
      await expect(parseGlb(bytes, LIMITS.maxTriangles, NO_PACE)).rejects.toMatchObject({ code: 'parse-failed', detail: { node: 0, say: Q1('')[1] } });
    });

    it('throws again what is no refusal of the reader', async () => {
      const bytes = twice({ extensionsRequired: [FANCY] });
      const boom = new RangeError('boom');
      let paces = 0;
      const pace = async (): Promise<void> => {
        if (paces++ === 1) throw boom;
      };
      await expect(parseGlb(bytes, LIMITS.maxTriangles, pace)).rejects.toBe(boom);
    });
  });
});
