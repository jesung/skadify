import { describe, expect, it, vi } from 'vitest';
import { describeError, toErrorJSON } from '../../src/app/errors';
import { fromBasis, multiply, scale, translate } from '../../src/geom/mat4';
import type { TriMesh, Vec3 } from '../../src/geom/types';
import { MAX_BODIES, type ParseResult } from '../../src/io/common';
import { parseGlb } from '../../src/io/glb';
import { LIMITS, type MemoryRule } from '../../src/io/limits';
import { estimateBytes } from '../../src/io/memory';
import { loadModel } from '../../src/io/load';
import { AppError } from '../../src/rpc/protocol';
import { asSoup, boundsOf, bufferProblems, glbChunk as padded, glbFile, gridCube, mulberry32, solidOf } from '../fixtures/gen';

const tick = async (): Promise<void> => {};
const read = (bytes: Uint8Array, maxTriangles = LIMITS.maxTriangles, memory?: MemoryRule): Promise<ParseResult> => parseGlb(bytes, maxTriangles, tick, memory);
/** The rule that holds exactly this estimate, and no vertex more. */
const ruleFor = (fileBytes: number, triangles: number, vertices: number): MemoryRule => ({ bytes: Math.ceil((estimateBytes(fileBytes, triangles, vertices) * 110) / 100) });
const limitOf = (rule: MemoryRule): number => Math.floor((rule.bytes * 100) / 110);

const [BYTE, UBYTE, SHORT, USHORT, UINT, FLOAT] = [5120, 5121, 5122, 5123, 5125, 5126];
const DRACO = 'KHR_draco_mesh_compression';
const MESHOPT = 'EXT_meshopt_compression';
const INSTANCING = 'EXT_mesh_gpu_instancing';
/** The second line of a refusal for too many triangles (io/refusals.ts). */
const LESS_DETAIL = 'Export it with less detail.';
const compressedWith = (which: string): string => `This GLB file is compressed with ${which}, which skadify cannot read.`;

type Json = Record<string, unknown>;

interface Gltf extends Json {
  scenes: { nodes: number[] }[];
  nodes: Json[];
  meshes: { name?: string; primitives: Json[] }[];
  accessors: Json[];
  bufferViews: Json[];
  buffers: Json[];
}

/** A glTF document under construction with the bytes of its one buffer. */
class Doc {
  readonly json: Gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
  private data = new Uint8Array(0);

  /** Appends `bytes`, 4-aligned, as a bufferView. */
  view(bytes: ArrayBufferView, extra: Json = {}): number {
    const start = 4 * Math.ceil(this.data.length / 4);
    const grown = new Uint8Array(start + bytes.byteLength);
    grown.set(this.data);
    grown.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), start);
    this.data = grown;
    this.json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: bytes.byteLength, ...extra });
    return this.json.bufferViews.length - 1;
  }

  accessor(accessor: Json): number {
    this.json.accessors.push(accessor);
    return this.json.accessors.length - 1;
  }

  positions(xyz: ArrayLike<number>, componentType = FLOAT, extra: Json = {}): number {
    return this.accessor({ bufferView: this.view(typed(xyz, componentType)), componentType, count: xyz.length / 3, type: 'VEC3', ...extra });
  }

  indices(list: ArrayLike<number>, componentType = USHORT): number {
    return this.accessor({ bufferView: this.view(typed(list, componentType)), componentType, count: list.length, type: 'SCALAR' });
  }

  /** An accessor of `type` over a bufferView of its own. */
  attribute(values: ArrayLike<number>, type: 'SCALAR' | 'VEC3' | 'VEC4', componentType = FLOAT, extra: Json = {}): number {
    const width = type === 'VEC4' ? 4 : type === 'VEC3' ? 3 : 1;
    return this.accessor({ bufferView: this.view(typed(values, componentType)), componentType, count: values.length / width, type, ...extra });
  }

  /** An accessor's `sparse`: each entry is an element and its values, in two bufferViews (the indices' first). */
  sparse(entries: [index: number, values: number[]][], indexType = USHORT, componentType = FLOAT): Json {
    const indices = { bufferView: this.view(typed(entries.map(([index]) => index), indexType)), componentType: indexType };
    return { count: entries.length, indices, values: { bufferView: this.view(typed(entries.flatMap(([, values]) => values), componentType)) } };
  }

  mesh(primitives: Json[], name?: string): number {
    this.json.meshes.push(name === undefined ? { primitives } : { name, primitives });
    return this.json.meshes.length - 1;
  }

  /** Adds a node: a scene root, or a child of `parent`. */
  node(node: Json, parent?: number): number {
    const index = this.json.nodes.push(node) - 1;
    const owner = parent === undefined ? undefined : this.json.nodes[parent];
    if (owner) owner['children'] = [...((owner['children'] as number[] | undefined) ?? []), index];
    else this.json.scenes[0]?.nodes.push(index);
    return index;
  }

  /** One mesh of one indexed primitive. */
  meshOf({ positions, indices }: TriMesh, indexType: number | null = USHORT, name?: string): number {
    const attributes = { POSITION: this.positions(positions) };
    return this.mesh([indexType === null ? { attributes } : { attributes, indices: this.indices(indices, indexType) }], name);
  }

  bin(): Uint8Array {
    return this.data;
  }

  file(json: unknown = this.json): Uint8Array {
    const [buffer] = this.json.buffers;
    if (buffer && buffer['uri'] === undefined) buffer['byteLength'] = this.data.length;
    return glbFile(json, this.data);
  }
}

function typed(values: ArrayLike<number>, componentType: number): ArrayBufferView {
  if (componentType === BYTE) return Int8Array.from(values);
  if (componentType === UBYTE) return Uint8Array.from(values);
  if (componentType === SHORT) return Int16Array.from(values);
  if (componentType === USHORT) return Uint16Array.from(values);
  if (componentType === UINT) return Uint32Array.from(values);
  return Float32Array.from(values);
}

/** A 2 × 4 × 6 box centred at 0, in glTF's frame (metres, Y up): 8 vertices, 12 outward triangles. */
function box(): TriMesh {
  const { positions, indices } = gridCube(1, 2);
  return { positions: positions.map((value, i) => value * (1 + (i % 3))), indices };
}

/** The mesh in the model frame: x' = x, y' = −z, z' = y, in mm. */
function toModel({ positions, indices }: TriMesh): TriMesh {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) out.set([1000 * (positions[i] ?? 0), -1000 * (positions[i + 2] ?? 0), 1000 * (positions[i + 1] ?? 0)], i);
  return { positions: out, indices };
}

/** The xyz of each triangle corner, in order. */
function corners({ positions, indices }: TriMesh): number[] {
  return [...indices].flatMap((v) => [...positions.subarray(3 * v, 3 * v + 3)]);
}

/** Each triangle's normal (not normalised). */
function normals(mesh: TriMesh): Vec3[] {
  const c = corners(mesh);
  const out: Vec3[] = [];
  for (let i = 0; i < c.length; i += 9) {
    const [ux, uy, uz] = [(c[i + 3] ?? 0) - (c[i] ?? 0), (c[i + 4] ?? 0) - (c[i + 1] ?? 0), (c[i + 5] ?? 0) - (c[i + 2] ?? 0)];
    const [vx, vy, vz] = [(c[i + 6] ?? 0) - (c[i] ?? 0), (c[i + 7] ?? 0) - (c[i + 1] ?? 0), (c[i + 8] ?? 0) - (c[i + 2] ?? 0)];
    out.push([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
  }
  return out;
}

/** The box as one mesh on one root node. */
function boxDoc(node: Json = {}, indexType: number | null = USHORT): Doc {
  const doc = new Doc();
  doc.node({ mesh: doc.meshOf(box(), indexType), ...node });
  return doc;
}

async function fails(bytes: Uint8Array, code: string, maxTriangles?: number, memory?: MemoryRule): Promise<AppError> {
  const error: unknown = await read(bytes, maxTriangles, memory).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  return error as AppError;
}

/** What every result must hold: exact buffers, finite positions, indices in range, bodies that tile the triangles. */
function expectValid({ mesh, bodies }: ParseResult): void {
  expect(bufferProblems(mesh)).toEqual([]);
  expect(mesh.positions.length % 3).toBe(0);
  expect(mesh.indices.length % 3).toBe(0);
  expect(mesh.positions.every(Number.isFinite)).toBe(true);
  expect(mesh.indices.every((v) => v < mesh.positions.length / 3)).toBe(true);
  let next = 0;
  for (const body of bodies) {
    expect(body.triStart).toBe(next);
    expect(body.triCount).toBeGreaterThan(0);
    next += body.triCount;
  }
  expect(next).toBe(mesh.indices.length / 3);
  expect(mesh.bodyOfTri?.length).toBe(bodies.length > 1 ? next : undefined);
}

const QUARTER_TURN_Y = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; // (x, y, z) → (z, y, −x)
const QUAD = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]; // in the plane z = 0, facing +z
const QUAD_INDICES = [0, 1, 2, 2, 1, 3];

/** A node's `extensions` with the instancing attributes given. */
const instanced = (attributes: unknown): Json => ({ extensions: { [INSTANCING]: { attributes } } });

function expectClose(actual: ArrayLike<number>, expected: ArrayLike<number>, tolerance = 0.5): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) expect(Math.abs((actual[i] ?? 0) - (expected[i] ?? 0)), `at ${i}`).toBeLessThanOrEqual(tolerance);
}

describe('io/glb', () => {
  it('reads a cube into the model frame: Z up, mm, declared metres', async () => {
    const result = await read(boxDoc().file());
    expect(corners(result.mesh)).toEqual(corners(toModel(box())));
    expect(boundsOf(result.mesh)).toEqual({ min: [-1000, -3000, -2000], max: [1000, 3000, 2000] });
    expect(result.bodies).toEqual([{ name: 'Body 1', triStart: 0, triCount: 12, solid: false, included: true }]);
    expect(result).toMatchObject({ declaredUnit: 'm', scaleToMm: 1000, nanDropped: 0 });
    expect(result.mesh.bodyOfTri).toBeUndefined();
    expectValid(result);
    expect((await solidOf(result.mesh)).volume).toBeCloseTo(2000 * 4000 * 6000, -4);
  });

  it('reads a file that is a view into a larger buffer, at an odd offset', async () => {
    const file = boxDoc().file();
    const outer = new Uint8Array(file.length + 9).fill(0xff);
    outer.set(file, 5);
    const result = await read(outer.subarray(5, 5 + file.length));
    expect(corners(result.mesh)).toEqual(corners(toModel(box())));
    expectValid(result);
  });

  it('bakes a translated, rotated and scaled node chain', async () => {
    const doc = new Doc();
    const root = doc.node({ translation: [1, 2, 3] });
    const turned = doc.node({ rotation: QUARTER_TURN_Y }, root);
    doc.node({ scale: [2, 2, 2], mesh: doc.meshOf(box()) }, turned);
    const result = await read(doc.file());
    // Scaled to ±2, ±4, ±6; turned to ±6, ±4, ±2; moved to x 7 ± 6... in metres, Y up.
    const { min, max } = boundsOf(result.mesh);
    [-5000, -5000, -2000].forEach((value, k) => expect(min[k]).toBeCloseTo(value, 2));
    [7000, -1000, 6000].forEach((value, k) => expect(max[k]).toBeCloseTo(value, 2));
    expect(result.mesh.indices).toEqual(box().indices);
    expect((await solidOf(result.mesh)).volume).toBeGreaterThan(0);
  });

  it('reads the matrix and the TRS form of one transform alike', async () => {
    const turn = fromBasis([0, 0, -1], [0, 1, 0], [1, 0, 0], [0, 0, 0]);
    const stretch = fromBasis([2, 0, 0], [0, 3, 0], [0, 0, 0.5], [0, 0, 0]);
    const matrix = [...multiply(translate(1, 2, 3), multiply(turn, stretch))];
    const byMatrix = await read(boxDoc({ matrix }).file());
    const byTrs = await read(boxDoc({ translation: [1, 2, 3], rotation: QUARTER_TURN_Y, scale: [2, 3, 0.5] }).file());
    expect(byTrs.mesh.indices).toEqual(byMatrix.mesh.indices);
    byMatrix.mesh.positions.forEach((value, i) => expect(byTrs.mesh.positions[i]).toBeCloseTo(value, 2));
    const { min, max } = boundsOf(byMatrix.mesh);
    // Stretched to ±2, ±6, ±1.5; turned to ±1.5, ±6, ±2; moved by (1, 2, 3).
    [-500, -5000, -4000].forEach((value, k) => expect(min[k]).toBeCloseTo(value, 2));
    [2500, -1000, 8000].forEach((value, k) => expect(max[k]).toBeCloseTo(value, 2));

    // A chain of matrices composes parent · child.
    const chained = new Doc();
    const parent = chained.node({ matrix: [...multiply(translate(1, 2, 3), turn)] });
    chained.node({ matrix: [...stretch], mesh: chained.meshOf(box()) }, parent);
    expect((await read(chained.file())).mesh.positions).toEqual(byMatrix.mesh.positions);
  });

  it('normalises a rotation quaternion', async () => {
    const unit = await read(boxDoc({ rotation: QUARTER_TURN_Y }).file());
    const long = await read(boxDoc({ rotation: QUARTER_TURN_Y.map((q) => 3 * q) }).file());
    long.mesh.positions.forEach((value, i) => expect(value).toBeCloseTo(unit.mesh.positions[i] ?? Number.NaN, 2));
  });

  it.each([
    ['a negative scale', { scale: [-1, 1, 1] }],
    ['three negative scales', { scale: [-1, -2, -1] }],
    ['a mirroring matrix', { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 5, 1] }],
    ['a mirroring parent', { scale: [1, -1, 1], children: [] }],
  ])('keeps the triangles outward under %s', async (_, node) => {
    const doc = new Doc();
    if ('children' in node) doc.node({ mesh: doc.meshOf(box()), rotation: QUARTER_TURN_Y }, doc.node({ scale: node.scale }));
    else doc.node({ mesh: doc.meshOf(box()), ...node });
    const result = await read(doc.file());
    const solid = await solidOf(result.mesh);
    expect(solid.status).toBe('NoError');
    expect(solid.volume).toBeGreaterThan(1e9);
    // The corners are swapped, not left as the file has them.
    expect(result.mesh.indices).not.toEqual(box().indices);
  });

  it('leaves the winding alone under a transform that does not mirror', async () => {
    const result = await read(boxDoc({ scale: [-1, -1, 1] }).file());
    expect(result.mesh.indices).toEqual(box().indices);
    expect((await solidOf(result.mesh)).volume).toBeGreaterThan(1e9);
  });

  it('makes a body of each node that instances a mesh', async () => {
    const doc = new Doc();
    const mesh = doc.meshOf(box(), USHORT, 'Crate');
    doc.node({ mesh, name: 'Left', translation: [-10, 0, 0] });
    doc.node({ mesh, translation: [10, 0, 0] });
    doc.node({ mesh: doc.meshOf(box()), translation: [0, 0, 30] });
    doc.node({ mesh, name: '' });
    doc.node({ mesh, name: 7 });
    const result = await read(doc.file());
    expect(result.bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([
      { name: 'Left', triStart: 0, triCount: 12 },
      { name: 'Crate', triStart: 12, triCount: 12 },
      { name: 'Body 3', triStart: 24, triCount: 12 },
      { name: 'Crate', triStart: 36, triCount: 12 },
      { name: 'Crate', triStart: 48, triCount: 12 },
    ]);
    expect(result.mesh.positions.length).toBe(3 * 8 * 5);
    expect([...(result.mesh.bodyOfTri ?? [])]).toEqual([0, 1, 2, 3, 4].flatMap((b) => Array.from({ length: 12 }, () => b)));
    const { min, max } = boundsOf(result.mesh);
    expect([min[0], max[0], min[1]]).toEqual([-11000, 11000, -33000]);
    expectValid(result);
    expect(await solidOf(result.mesh)).toMatchObject({ status: 'NoError', components: 5 });
  });

  it.each([
    ['uint8', UBYTE],
    ['uint16', USHORT],
    ['uint32', UINT],
  ])('reads %s indices', async (_, indexType) => {
    const result = await read(boxDoc({}, indexType).file());
    expect(result.mesh.indices).toEqual(box().indices);
    expect(result.mesh.positions).toEqual(toModel(box()).positions);
  });

  it('reads a primitive without indices as 0..count−1', async () => {
    const doc = new Doc();
    doc.node({ mesh: doc.meshOf(asSoup(box()), null) });
    const result = await read(doc.file());
    expect(result.mesh.positions.length).toBe(3 * 36);
    expect([...result.mesh.indices]).toEqual(Array.from({ length: 36 }, (_, i) => i));
    expect(corners(result.mesh)).toEqual(corners(toModel(box())));
  });

  it.each([
    ['a strip', 5, [0, 1, 2, 3], [0, 1, 2, 1, 3, 2]],
    ['a fan', 6, [0, 1, 3, 2], [1, 3, 0, 3, 2, 0]],
    ['a list, by default', undefined, [0, 1, 2, 1, 3, 2], [0, 1, 2, 1, 3, 2]],
    ['a list', 4, [0, 1, 2, 1, 3, 2], [0, 1, 2, 1, 3, 2]],
  ])('unrolls %s', async (_, mode, list, expected) => {
    for (const mirrored of [false, true]) {
      const doc = new Doc();
      const primitive = { attributes: { POSITION: doc.positions(QUAD) }, indices: doc.indices(list, UBYTE), ...(mode === undefined ? {} : { mode }) };
      doc.node({ mesh: doc.mesh([primitive]), ...(mirrored ? { scale: [-1, 1, 1] } : {}) });
      const { mesh } = await read(doc.file());
      const swapped = expected.flatMap((_v, i) => (i % 3 === 0 ? [expected[i], expected[i + 2], expected[i + 1]] : []));
      expect([...mesh.indices]).toEqual(mirrored ? swapped : expected);
      // Facing +z in the file is facing −y in the model frame, mirrored in x or not.
      const real = normals(mesh).filter(([x, y, z]) => x !== 0 || y !== 0 || z !== 0);
      expect(real.length).toBeGreaterThanOrEqual(2);
      for (const [x, y, z] of real) expect([Math.abs(x), Math.sign(y), Math.abs(z)]).toEqual([0, -1, 0]);
    }
  });

  it('unrolls a strip and a fan without indices, and gives nothing for fewer than three corners', async () => {
    const doc = new Doc();
    const quad = { POSITION: doc.positions(QUAD) };
    const fan = { POSITION: doc.positions([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]) };
    const two = { POSITION: doc.positions([0, 0, 0, 1, 0, 0]) };
    doc.node({ mesh: doc.mesh([{ attributes: quad, mode: 5 }]) });
    doc.node({ mesh: doc.mesh([{ attributes: fan, mode: 6 }]) });
    doc.node({ mesh: doc.mesh([{ attributes: two, mode: 5 }, { attributes: two, mode: 6 }, { attributes: quad, mode: 6, indices: doc.indices([0, 1]) }]) });
    const result = await read(doc.file());
    expect([...result.mesh.indices]).toEqual([0, 1, 2, 1, 3, 2, 4 + 1, 4 + 2, 4, 4 + 2, 4 + 3, 4]);
    expect(result.bodies.map((b) => b.name)).toEqual(['Body 1', 'Body 2']);
    expect(result.mesh.positions.length).toBe(3 * 8);
    expectValid(result);
    // The third mesh's three primitives, which give no body.
    expect(result.notes).toEqual([{ kind: 'short-faces', count: 3 }]);
  });

  it('skips points and lines, and a primitive without POSITION', async () => {
    const doc = new Doc();
    const attributes = { POSITION: doc.positions(QUAD) };
    // The skipped primitives are not looked at further: accessor 99 does not exist.
    const skipped = [0, 1, 2, 3].map((mode) => ({ attributes: { POSITION: 99 }, indices: 99, mode }));
    doc.node({ mesh: doc.mesh([...skipped, { attributes: { NORMAL: 99 } }, { attributes, indices: doc.indices([0, 1, 2]) }]) });
    doc.node({ mesh: doc.mesh(skipped), name: 'Lines only' });
    const result = await read(doc.file());
    expect([...result.mesh.indices]).toEqual([0, 1, 2]);
    expect(result.bodies.map((b) => b.name)).toEqual(['Body 1']);
    expect(result.notes).toEqual([{ kind: 'lines', lines: true, points: true }]);

    const none = new Doc();
    none.node({ mesh: none.mesh(skipped) });
    const empty = await read(none.file());
    expect(empty.bodies).toEqual([]);
    expect(empty.mesh.indices.length).toBe(0);
    expectValid(empty);
  });

  it.each([
    ['int16 normalized', SHORT, true, [-32767, 32767], 1 / 32767],
    ['int16 normalized, clamped at −32768', SHORT, true, [-32768, 32767], 1 / 32767],
    ['uint16 normalized', USHORT, true, [0, 65535], 1 / 65535],
    ['int8 normalized', BYTE, true, [-128, 127], 1 / 127],
    ['uint8 normalized', UBYTE, true, [0, 255], 1 / 255],
    ['int16', SHORT, false, [-300, 200], 1],
    ['uint16', USHORT, false, [0, 60000], 1],
    ['int8', BYTE, false, [-128, 127], 1],
    ['uint8', UBYTE, false, [0, 255], 1],
  ])('reads quantized positions: %s', async (_, componentType, normalized, [low, high], unit) => {
    const { positions, indices } = gridCube(1, 2);
    const doc = new Doc();
    const stored = positions.map((value) => (value < 0 ? low : high) ?? 0);
    const POSITION = doc.positions(stored, componentType, normalized ? { normalized } : {});
    // KHR_mesh_quantization pairs the integers with a node scale.
    doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices: doc.indices(indices) }]), scale: [0.5, 0.5, 0.5] });
    doc.json['extensionsUsed'] = ['KHR_mesh_quantization'];
    doc.json['extensionsRequired'] = ['KHR_mesh_quantization'];
    const result = await read(doc.file());
    const [min, max] = [Math.max((low ?? 0) * unit, normalized ? -1 : -Infinity) * 500, (high ?? 0) * unit * 500];
    const bounds = boundsOf(result.mesh);
    // y' = −z swaps the ends of that axis.
    [min, -max, min].forEach((value, k) => expect(bounds.min[k]).toBeCloseTo(value, 2));
    [max, -min, max].forEach((value, k) => expect(bounds.max[k]).toBeCloseTo(value, 2));
    expect((await solidOf(result.mesh)).volume).toBeGreaterThan(0);
  });

  it('reads through byteStride and the two byteOffsets', async () => {
    const { positions, indices } = box();
    const count = positions.length / 3;
    // 8 bytes of lead, then per vertex: xyz, and a 12-byte normal of NaN that must not be read.
    const interleaved = new Float32Array(2 + 6 * count).fill(Number.NaN);
    for (let v = 0; v < count; v++) interleaved.set(positions.subarray(3 * v, 3 * v + 3), 2 + 6 * v);
    const doc = new Doc();
    doc.view(new Uint8Array(7)); // moves the next view off 0
    const bufferView = doc.view(interleaved, { byteStride: 24 });
    const POSITION = doc.accessor({ bufferView, byteOffset: 8, componentType: FLOAT, count, type: 'VEC3' });
    const lead = doc.accessor({ bufferView: doc.view(Uint16Array.from([9, 9, 9, ...indices])), byteOffset: 6, componentType: USHORT, count: indices.length, type: 'SCALAR' });
    doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices: lead }]) });
    const result = await read(doc.file());
    expect(corners(result.mesh)).toEqual(corners(toModel(box())));
    expect(result.nanDropped).toBe(0);

    // The last element may end with the view: a stride does not have to be whole there.
    const tight = new Doc();
    const view = tight.view(interleaved.subarray(2, 2 + 6 * count - 3), { byteStride: 24 });
    tight.node({ mesh: tight.mesh([{ attributes: { POSITION: tight.accessor({ bufferView: view, componentType: FLOAT, count, type: 'VEC3' }) }, indices: tight.indices(indices) }]) });
    expect(corners((await read(tight.file())).mesh)).toEqual(corners(toModel(box())));
    tight.json.accessors[0] = { ...tight.json.accessors[0], count: count + 1 };
    await fails(tight.file(), 'parse-failed');
  });

  it.each([
    ['below the element size', 8],
    ['zero', 0],
    ['over 252', 256],
    ['a fraction', 12.5],
  ])('refuses a byteStride %s', async (_, byteStride) => {
    const doc = boxDoc();
    doc.json.bufferViews[0] = { ...doc.json.bufferViews[0], byteStride };
    await fails(doc.file(), 'parse-failed');
  });

  it('copies a POSITION accessor once for the primitives of a mesh that share it, and once per node', async () => {
    const { positions, indices } = box();
    const doc = new Doc();
    const POSITION = doc.positions(positions);
    // A primitive per material: two triangles each.
    const primitives = [0, 6, 12, 18, 24, 30].map((start) => ({ attributes: { POSITION }, indices: doc.indices(indices.subarray(start, start + 6)), material: start / 6 }));
    const mesh = doc.mesh(primitives);
    doc.node({ mesh });
    const once = await read(doc.file());
    expect(once.mesh.positions).toEqual(toModel(box()).positions);
    expect(once.mesh.indices).toEqual(indices);
    expect(once.bodies.map((b) => b.triCount)).toEqual([12]);
    expect((await solidOf(once.mesh)).status).toBe('NoError');

    doc.node({ mesh, translation: [5, 0, 0] });
    const twice = await read(doc.file());
    expect(twice.mesh.positions.length).toBe(3 * 16);
    expect([...twice.mesh.indices.subarray(36)]).toEqual([...indices].map((v) => v + 8));

    // Two accessors in one mesh are each copied, in the order first used.
    const two = new Doc();
    const [a, b] = [two.positions(positions), two.positions(positions.map((value) => value + 10))];
    const all = two.indices(indices);
    two.node({ mesh: two.mesh([{ attributes: { POSITION: b }, indices: all }, { attributes: { POSITION: a }, indices: all }, { attributes: { POSITION: b }, indices: all }]) });
    const both = await read(two.file());
    expect(both.mesh.positions.length).toBe(3 * 16);
    expect(boundsOf(both.mesh).max[0]).toBe(11000);
    expect([...both.mesh.indices]).toEqual([...[...indices], ...[...indices].map((v) => v + 8), ...[...indices]]);
    expect(both.bodies.length).toBe(1);
  });

  describe('EXT_mesh_gpu_instancing', () => {
    const SHIFTS = [10, 0, 0, 20, 0, 0, 30, 0, 0];
    /** The same copies as plain nodes, each with its own transform. */
    const plain = async (transforms: Json[], parent?: Json): Promise<ParseResult> => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      const root = parent ? doc.node(parent) : undefined;
      for (const transform of transforms) doc.node({ mesh, ...transform }, root);
      return read(doc.file());
    };

    it('writes every copy into one body, and nothing at the bare node', async () => {
      const doc = new Doc();
      doc.node({ mesh: doc.meshOf(box(), USHORT, 'Crate'), name: 'Row', ...instanced({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3') }) });
      const result = await read(doc.file());
      expect(result.bodies).toEqual([{ name: 'Row', triStart: 0, triCount: 36, solid: false, included: true }]);
      expect(result.mesh.bodyOfTri).toBeUndefined();
      expect(result.mesh.positions.length).toBe(3 * 8 * 3);
      expect(boundsOf(result.mesh)).toEqual({ min: [9000, -3000, -2000], max: [31000, 3000, 2000] });
      const reference = await plain([{ translation: [10, 0, 0] }, { translation: [20, 0, 0] }, { translation: [30, 0, 0] }]);
      expect(result.mesh.positions).toEqual(reference.mesh.positions);
      expect(result.mesh.indices).toEqual(reference.mesh.indices);
      expectValid(result);
      expect(await solidOf(result.mesh)).toMatchObject({ status: 'NoError', components: 3 });
    });

    it.each([
      ['float', FLOAT, 1, {}],
      ['normalized short', SHORT, 32767, { normalized: true }],
      ['normalized byte', BYTE, 127, { normalized: true }],
    ] as const)('places copy i at T · R · S under the node, ROTATION as %s', async (_, componentType, unit, extra) => {
      const turns = [[0, 0, 0, 1], QUARTER_TURN_Y, [Math.SQRT1_2, 0, 0, Math.SQRT1_2]];
      const scales = [[1, 1, 1], [2, 0.5, 1], [0.5, 0.5, 3]];
      const doc = new Doc();
      const attributes = {
        TRANSLATION: doc.attribute(SHIFTS, 'VEC3'),
        ROTATION: doc.attribute(turns.flat().map((q) => (unit === 1 ? q : Math.round(q * unit))), 'VEC4', componentType, extra),
        SCALE: doc.attribute(scales.flat(), 'VEC3'),
      };
      const root = doc.node({ translation: [0, 5, 0], rotation: QUARTER_TURN_Y });
      doc.node({ mesh: doc.meshOf(box()), scale: [1, 2, 1], ...instanced(attributes) }, root);
      const result = await read(doc.file());
      const reference = await plain(
        [0, 1, 2].map((i) => ({ translation: SHIFTS.slice(3 * i, 3 * i + 3), rotation: turns[i], scale: scales[i] })),
        { translation: [0, 5, 0], rotation: QUARTER_TURN_Y, children: [], scale: [1, 2, 1] },
      );
      // A byte's quarter turn is 127 · √½ rounded, normalised again: within a part in 10⁴ of 36 m.
      expectClose(result.mesh.positions, reference.mesh.positions, componentType === BYTE ? 40 : 0.5);
      expect(result.mesh.indices).toEqual(reference.mesh.indices);
      expect(result.bodies.map((b) => b.triCount)).toEqual([36]);
      expectValid(result);
    });

    it('normalises a copy\'s rotation as a node\'s', async () => {
      const doc = new Doc();
      doc.node({ mesh: doc.meshOf(box()), ...instanced({ ROTATION: doc.attribute(QUARTER_TURN_Y.map((q) => 3 * q), 'VEC4') }) });
      expectClose((await read(doc.file())).mesh.positions, (await plain([{ rotation: QUARTER_TURN_Y }])).mesh.positions, 0.01);
    });

    it('swaps the windings of a mirroring copy only', async () => {
      const doc = new Doc();
      const attributes = { TRANSLATION: doc.attribute(SHIFTS, 'VEC3'), SCALE: doc.attribute([1, 1, 1, -1, 1, 1, 1, 1, 1], 'VEC3') };
      doc.node({ mesh: doc.meshOf(box()), ...instanced(attributes) });
      const result = await read(doc.file());
      const { indices } = box();
      const expected = [0, 1, 2].flatMap((copy) => [...indices].map((_, i) => 8 * copy + (indices[copy === 1 && i % 3 !== 0 ? i + (i % 3 === 1 ? 1 : -1) : i] ?? 0)));
      expect([...result.mesh.indices]).toEqual(expected);
      const solid = await solidOf(result.mesh);
      expect(solid).toMatchObject({ status: 'NoError', components: 3 });
      expect(solid.volume).toBeCloseTo(3 * 2000 * 4000 * 6000, -5);
    });

    it('reads any other attribute for its count only', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      // Two copies, both where the node is: nothing says otherwise.
      doc.node({ mesh, ...instanced({ _ID: doc.attribute([7, 8], 'SCALAR', UBYTE) }) });
      const result = await read(doc.file());
      expect(result.bodies.map((b) => b.triCount)).toEqual([24]);
      expect(corners(result.mesh)).toEqual([...corners(toModel(box())), ...corners(toModel(box()))]);
      // Its count must still agree, and its accessor be one.
      doc.node({ mesh, ...instanced({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3'), _ID: doc.attribute([7, 8], 'SCALAR', UBYTE) }) });
      await fails(doc.file(), 'parse-failed');
      doc.json.nodes[1] = { mesh, ...instanced({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3'), _ID: doc.attribute([7, 8, 9], 'SCALAR', UBYTE) }) };
      expect((await read(doc.file())).bodies.map((b) => b.triCount)).toEqual([24, 36]);
      doc.json.nodes[1] = { mesh, ...instanced({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3'), _ID: 99 }) };
      await fails(doc.file(), 'parse-failed');
    });

    it.each([
      ['unequal counts', (doc: Doc) => ({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3'), SCALE: doc.attribute([1, 1, 1, 1, 1, 1], 'VEC3') })],
      ['no attribute at all', () => ({})],
      ['no attributes', () => undefined],
      ['attributes that are an array', (doc: Doc) => [doc.attribute(SHIFTS, 'VEC3')]],
      ['a ROTATION of plain short', (doc: Doc) => ({ ROTATION: doc.attribute([0, 0, 0, 32767], 'VEC4', SHORT) })],
      ['a ROTATION of normalized unsigned short', (doc: Doc) => ({ ROTATION: doc.attribute([0, 0, 0, 65535], 'VEC4', USHORT, { normalized: true }) })],
      ['a ROTATION of three components', (doc: Doc) => ({ ROTATION: doc.attribute([0, 0, 1], 'VEC3') })],
      ['a TRANSLATION of short', (doc: Doc) => ({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3', SHORT) })],
      ['a TRANSLATION of four components', (doc: Doc) => ({ TRANSLATION: doc.attribute([1, 2, 3, 4], 'VEC4') })],
      ['a SCALE of normalized byte', (doc: Doc) => ({ SCALE: doc.attribute([1, 1, 1], 'VEC3', BYTE, { normalized: true }) })],
      ['an accessor that is not there', () => ({ TRANSLATION: 99 })],
      ['an accessor given as a string', () => ({ TRANSLATION: '0' })],
      ['an attribute cut short', (doc: Doc) => ({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3', FLOAT, { count: 4 }) })],
      ['an attribute without a bufferView', () => ({ TRANSLATION: 0, SCALE: -1 })],
    ])('refuses %s', async (_, attributes) => {
      const doc = boxDoc();
      Object.assign(doc.json.nodes[0] ?? {}, instanced(attributes(doc)));
      await fails(doc.file(), 'parse-failed');
    });

    it('refuses an extension that is not an object, and an attribute with no data behind it', async () => {
      for (const extension of [null, 3, 'x', []]) {
        const doc = boxDoc({ extensions: { [INSTANCING]: extension } });
        await fails(doc.file(), 'parse-failed');
      }
      const doc = boxDoc();
      Object.assign(doc.json.nodes[0] ?? {}, instanced({ TRANSLATION: doc.accessor({ componentType: FLOAT, count: 3, type: 'VEC3' }) }));
      await fails(doc.file(), 'parse-failed');
      // As a node's own `extensions` that is not an object already is.
      await fails(boxDoc({ extensions: 3 }).file(), 'parse-failed');
    });

    it('does not read the extension of a node whose mesh gives no triangle', async () => {
      const doc = new Doc();
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, mode: 0 }]), extensions: { [INSTANCING]: 3 } });
      doc.node({ extensions: { [INSTANCING]: 3 } });
      doc.node({ mesh: doc.meshOf(box()) });
      expect((await read(doc.file())).bodies.map((b) => b.triCount)).toEqual([12]);
    });

    it('gives no body for a node that says it has no copies', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      doc.node({ mesh, name: 'None', ...instanced({ TRANSLATION: doc.attribute([], 'VEC3') }) });
      const none = await read(doc.file());
      expect(none.bodies).toEqual([]);
      expect(none.mesh.positions.length).toBe(0);
      expect(none.mesh.indices.length).toBe(0);
      await expect(loadModel(doc.file(), 'none.glb', tick)).rejects.toMatchObject({ name: 'AppError', code: 'empty-model' });
      // Like a mesh that gives no triangle, it takes no body number.
      doc.node({ mesh });
      const result = await read(doc.file());
      expect(result.bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([{ name: 'Body 1', triStart: 0, triCount: 12 }]);
      expect(corners(result.mesh)).toEqual(corners(toModel(box())));
      expect((await loadModel(doc.file(), 'one.glb', tick)).bodies.length).toBe(1);
    });

    it('counts the triangles of every copy against the limit, before allocating', async () => {
      const doc = new Doc();
      doc.node({ mesh: doc.meshOf(box()), ...instanced({ TRANSLATION: doc.attribute(SHIFTS, 'VEC3') }) });
      expect((await read(doc.file(), 36)).mesh.indices.length).toBe(3 * 36);
      expect((await fails(doc.file(), 'too-large', 35)).detail).toEqual({ limit: 35, say: LESS_DETAIL });
      // A count with nothing behind it but its sparse entries: refused by arithmetic.
      doc.json.accessors.push({ componentType: FLOAT, count: 2 ** 40, type: 'VEC3', sparse: doc.sparse([[5, [1, 2, 3]]], UINT) });
      doc.json.nodes[0] = { mesh: 0, ...instanced({ TRANSLATION: doc.json.accessors.length - 1 }) };
      expect((await fails(doc.file(), 'too-large')).detail).toEqual({ limit: LIMITS.maxTriangles, say: LESS_DETAIL });
    });

    it('makes one body of more copies than there may be bodies', async () => {
      const doc = new Doc();
      const copies = MAX_BODIES + 5;
      const shifts = new Float32Array(3 * copies);
      for (let i = 0; i < copies; i++) shifts[3 * i] = i;
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions([0, 0, 0, 1, 0, 0, 0, 1, 0]) } }]), ...instanced({ TRANSLATION: doc.attribute(shifts, 'VEC3') }) });
      const result = await read(doc.file());
      expect(result.bodies).toMatchObject([{ name: 'Body 1', triStart: 0, triCount: copies }]);
      expect(boundsOf(result.mesh).max[0]).toBe(1000 * copies);
      expect(result.mesh.indices[3 * copies - 1]).toBe(3 * copies - 1);
    });

    it('drops the copy a transform that is not finite makes, and counts it', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      doc.node({ mesh, name: 'Row', ...instanced({ TRANSLATION: doc.attribute([10, 0, 0, 20, Number.NaN, 0, 30, 0, 0], 'VEC3') }) });
      doc.node({ mesh, name: 'Lost', ...instanced({ SCALE: doc.attribute([Number.POSITIVE_INFINITY, 1, 1], 'VEC3') }) });
      const result = await read(doc.file());
      expect(result.nanDropped).toBe(24);
      expect(result.bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([{ name: 'Row', triStart: 0, triCount: 24 }]);
      // The dropped copy's vertices stay, at 0; no triangle names them.
      const used = corners(result.mesh).filter((_, i) => i % 3 === 0);
      expect([Math.min(...used), Math.max(...used)]).toEqual([9000, 31000]);
      expect(used.filter((x) => x > 11000 && x < 29000)).toEqual([]);
      expectValid(result);
    });

    it('awaits the pace through the copies, and passes on what it throws', async () => {
      const doc = new Doc();
      const shifts = new Float32Array(3 * 3000);
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions([0, 0, 0, 1, 0, 0, 0, 1, 0]) } }]), ...instanced({ TRANSLATION: doc.attribute(shifts, 'VEC3') }) });
      let paced = 0;
      await parseGlb(doc.file(), LIMITS.maxTriangles, async () => {
        paced++;
      });
      expect(paced).toBeGreaterThanOrEqual(3000);
      const cancelled = new AppError('cancelled', 'Cancelled.');
      let left = 1500;
      await expect(
        parseGlb(doc.file(), LIMITS.maxTriangles, async () => {
          if (left-- === 0) throw cancelled;
        }),
      ).rejects.toBe(cancelled);
    });
  });

  describe('sparse accessors', () => {
    const PATCHES: [number, number[]][] = [[0, [0, 0, 0]], [2, [0, 1, 0]]];
    const FILLS: [number, number[]][] = [[1, [1, 0, 0]], [2, [0, 1, 0]], [3, [1, 1, 0]]];
    /**
     * QUAD's two triangles on a sparse POSITION, in two nodes 5 m apart: over a bufferView whose vertices 0 and 2
     * are wrong, or (`base` false) over nothing. bufferView 0 holds the sparse indices, 1 their values.
     */
    const sparseDoc = (entries: [number, number[]][], base = true, indexType = USHORT): Doc => {
      const doc = new Doc();
      const sparse = doc.sparse(entries, indexType);
      const POSITION = base ? doc.positions([9, 9, 9, 1, 0, 0, 9, 9, 9, 1, 1, 0], FLOAT, { sparse }) : doc.accessor({ componentType: FLOAT, count: 4, type: 'VEC3', sparse });
      const mesh = doc.mesh([{ attributes: { POSITION }, indices: doc.indices(QUAD_INDICES, UBYTE) }]);
      doc.node({ mesh });
      doc.node({ mesh, translation: [0, 0, 5] });
      return doc;
    };
    // QUAD in the model frame (its y is −z: 0, not −0, as the reader's sums give).
    const quad = { positions: toModel({ positions: Float32Array.from(QUAD), indices: new Uint32Array(0) }).positions.map((value) => value + 0) };
    const twoQuads = [...quad.positions, ...quad.positions.map((value, i) => (i % 3 === 1 ? value - 5000 : value))];

    it.each([
      ['uint8', UBYTE],
      ['uint16', USHORT],
      ['uint32', UINT],
    ])('patches a POSITION over a bufferView, and over none, the same in each node: %s indices', async (_, indexType) => {
      for (const doc of [sparseDoc(PATCHES, true, indexType), sparseDoc(FILLS, false, indexType)]) {
        const result = await read(doc.file());
        expect([...result.mesh.positions]).toEqual(twoQuads);
        expect([...result.mesh.indices]).toEqual([...QUAD_INDICES, ...QUAD_INDICES.map((v) => v + 4)]);
        expect(result.bodies.map((b) => b.triCount)).toEqual([2, 2]);
        expectValid(result);
      }
    });

    it('reads zeros where neither a bufferView nor an entry says otherwise, and the bufferView with no entry', async () => {
      const zeros = await read(sparseDoc([[3, [1, 1, 0]]], false).file());
      expect([...zeros.mesh.positions.subarray(0, 12)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1000, 0, 1000]);
      const none = await read(sparseDoc([]).file());
      expect([...none.mesh.positions.subarray(0, 12)]).toEqual([9000, -9000, 9000, 1000, 0, 0, 9000, -9000, 9000, 1000, 0, 1000]);
      expect([...(await read(sparseDoc([], false).file())).mesh.positions.subarray(0, 12)]).toEqual(new Array<number>(12).fill(0));
    });

    it('patches a quantized POSITION, a strip without indices, and through byteStride', async () => {
      const doc = new Doc();
      const sparse = doc.sparse([[1, [32767, 0, 0]], [3, [32767, 32767, 0]]], UBYTE, SHORT);
      const padded = new Int16Array(4 * 5);
      padded.set([0, 0, 0], 0);
      padded.set([0, 32767, 0], 10);
      const POSITION = doc.accessor({ bufferView: doc.view(padded, { byteStride: 10 }), componentType: SHORT, normalized: true, count: 4, type: 'VEC3', sparse });
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, mode: 5 }]) });
      const result = await read(doc.file());
      expect([...result.mesh.positions]).toEqual([...quad.positions]);
      expect([...result.mesh.indices]).toEqual([0, 1, 2, 1, 3, 2]);
    });

    it('starts again at the first entry for every copy', async () => {
      const doc = sparseDoc(PATCHES);
      doc.json.nodes[1] = { mesh: 0, ...instanced({ TRANSLATION: doc.attribute([0, 0, 5, 0, 0, 10], 'VEC3') }) };
      const result = await read(doc.file());
      const shifted = (by: number): number[] => [...quad.positions].map((value, i) => (i % 3 === 1 ? value - by : value));
      expect([...result.mesh.positions]).toEqual([...quad.positions, ...shifted(5000), ...shifted(10000)]);
      expect(result.bodies.map((b) => b.triCount)).toEqual([2, 4]);
    });

    it('reads a sparse instancing attribute', async () => {
      const doc = new Doc();
      const TRANSLATION = doc.accessor({ componentType: FLOAT, count: 3, type: 'VEC3', sparse: doc.sparse([[1, [10, 0, 0]], [2, [20, 0, 0]]], UBYTE) });
      const ROTATION = doc.attribute([9, 9, 9, 9, 0, 0, 0, 1, 0, 0, 0, 1], 'VEC4', FLOAT, { sparse: doc.sparse([[0, [0, 0, 0, 1]]]) });
      doc.node({ mesh: doc.meshOf(box()), ...instanced({ TRANSLATION, ROTATION }) });
      const result = await read(doc.file());
      expect(result.bodies.map((b) => b.triCount)).toEqual([36]);
      expect(boundsOf(result.mesh)).toEqual({ min: [-1000, -3000, -2000], max: [21000, 3000, 2000] });
      expect(corners({ positions: result.mesh.positions, indices: result.mesh.indices.subarray(0, 36) })).toEqual(corners(toModel(box())));
    });

    const accessor = (change: Json) => (doc: Doc) => (doc.json.accessors[0] = { ...doc.json.accessors[0], ...change });
    const sparse = (change: Json) => (doc: Doc) => accessor({ sparse: { ...(doc.json.accessors[0]?.['sparse'] as Json), ...change } })(doc);
    const part = (name: 'indices' | 'values', change: Json) => (doc: Doc) => sparse({ [name]: { ...((doc.json.accessors[0]?.['sparse'] as Json)[name] as Json), ...change } })(doc);
    const view = (index: number, change: Json) => (doc: Doc) => (doc.json.bufferViews[index] = { ...doc.json.bufferViews[index], ...change });
    it.each([
      ['indices that repeat', [[2, [0, 1, 0]], [2, [0, 1, 0]]], null],
      ['indices that fall', [[2, [0, 1, 0]], [0, [0, 0, 0]]], null],
      ['an index at the count', [[0, [0, 0, 0]], [4, [0, 1, 0]]], null],
      ['a first index at the count', [[4, [0, 1, 0]]], null],
      ['a sparse count over the count', [[0, [0, 0, 0]], [1, [1, 0, 0]], [2, [0, 1, 0]], [3, [1, 1, 0]], [3, [1, 1, 0]]], null],
      ['a sparse count over the count, its views large enough', PATCHES, (doc: Doc) => { accessor({ count: 1 })(doc); doc.json.accessors[1] = { ...doc.json.accessors[1], count: 0 }; }],
      ['a sparse count over what its indices hold', PATCHES, sparse({ count: 3 })],
      ['a fractional sparse count', PATCHES, sparse({ count: 1.5 })],
      ['a negative sparse count', PATCHES, sparse({ count: -1 })],
      ['no sparse count', PATCHES, sparse({ count: undefined })],
      ['a sparse that is an array', PATCHES, accessor({ sparse: [] })],
      ['a sparse that is null', PATCHES, accessor({ sparse: null })],
      ['no sparse indices', PATCHES, sparse({ indices: undefined })],
      ['no sparse values', PATCHES, sparse({ values: undefined })],
      ['sparse indices of signed short', PATCHES, part('indices', { componentType: SHORT })],
      ['sparse indices of float', PATCHES, part('indices', { componentType: FLOAT })],
      ['sparse indices of no component type', PATCHES, part('indices', { componentType: undefined })],
      ['sparse indices without a bufferView', PATCHES, part('indices', { bufferView: undefined })],
      ['sparse values without a bufferView', PATCHES, part('values', { bufferView: undefined })],
      ['a sparse bufferView that is not there', PATCHES, part('values', { bufferView: 99 })],
      ['sparse indices past their view', PATCHES, part('indices', { byteOffset: 2 })],
      ['sparse values past their view', PATCHES, part('values', { byteOffset: 4 })],
      ['a negative sparse byteOffset', PATCHES, part('values', { byteOffset: -4 })],
      ['a sparse byteOffset that is null', PATCHES, part('indices', { byteOffset: null })],
      ['a sparse indices view past the BIN chunk', PATCHES, view(0, { byteLength: 4000 })],
      ['a sparse values view past the BIN chunk', PATCHES, view(1, { byteOffset: 4000 })],
      ['a sparse values view shorter than its entries', PATCHES, view(1, { byteLength: 23 })],
      ['a byteStride on the sparse indices view', PATCHES, view(0, { byteStride: 4 })],
      ['a byteStride on the sparse values view', PATCHES, view(1, { byteStride: 12 })],
      ['a sparse view on a second buffer', PATCHES, (doc: Doc) => { doc.json.buffers.push({ byteLength: 100 }); view(1, { buffer: 1 })(doc); }],
    ] as [string, [number, number[]][], ((doc: Doc) => unknown) | null][])('refuses %s', async (_, entries, change) => {
      for (const base of [true, false]) {
        const doc = sparseDoc(entries, base);
        change?.(doc);
        await fails(doc.file(), 'parse-failed');
      }
    });

    it('says where a sparse index is wrong', async () => {
      const file = sparseDoc([[1, [1, 0, 0]], [3, [1, 1, 0]], [3, [1, 1, 0]]], false).file();
      const binStart = 20 + new DataView(file.buffer).getUint32(12, true) + 8;
      // The third entry's index, two bytes each, in the first bufferView.
      expect((await fails(file, 'parse-failed')).detail).toEqual({ offset: binStart + 4 });
    });

    it('answers compressed-glb for a sparse view with the meshopt extension, and for a Draco primitive', async () => {
      const doc = sparseDoc(PATCHES);
      doc.json.bufferViews[1] = { ...doc.json.bufferViews[1], extensions: { [MESHOPT]: {} } };
      expect((await fails(doc.file(), 'compressed-glb')).message).toBe(compressedWith('meshopt'));
      const draco = sparseDoc(FILLS, false);
      draco.json.meshes[0]?.primitives.splice(0, 1, { ...draco.json.meshes[0]?.primitives[0], extensions: { [DRACO]: {} } });
      expect((await fails(draco.file(), 'compressed-glb')).message).toBe(compressedWith('Draco'));
    });

    describe('a sparse index accessor', () => {
      /**
       * An index accessor that gives `list`, sparse: over a bufferView of the list with every second value wrong and
       * an entry for each of those, or (`base` false) over none, with an entry for every value that is not 0.
       */
      const sparseIndices = (doc: Doc, list: ArrayLike<number>, componentType = USHORT, base = true, extra: Json = {}): number => {
        const values = Array.from(list);
        const entries = values.flatMap((v, i): [number, number[]][] => ((base ? i % 2 === 1 : v !== 0) ? [[i, [v]]] : []));
        const wrong = values.map((v, i) => (i % 2 === 1 ? (v === 0 ? 1 : 0) : v));
        const sparse = doc.sparse(entries, USHORT, componentType);
        return doc.accessor({ ...(base ? { bufferView: doc.view(typed(wrong, componentType)) } : {}), componentType, count: values.length, type: 'SCALAR', sparse, ...extra });
      };
      /** The box on one node, its index accessor sparse. */
      const sparseBox = (componentType = USHORT, base = true, extra: Json = {}, node: Json = {}): Doc => {
        const doc = new Doc();
        doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(box().positions) }, indices: sparseIndices(doc, box().indices, componentType, base, extra) }]), ...node });
        return doc;
      };
      /** A document of one or more primitives over QUAD, each with `indices` made by `make`: plain, then sparse both ways. */
      const threeWays = (build: (doc: Doc, indices: (list: number[]) => number) => void): Doc[] =>
        [null, true, false].map((base) => {
          const doc = new Doc();
          build(doc, (list) => (base === null ? doc.indices(list) : sparseIndices(doc, list, USHORT, base)));
          return doc;
        });
      const sameAsPlain = async (docs: Doc[]): Promise<ParseResult> => {
        const [plain, ...sparse] = await Promise.all(docs.map((doc) => read(doc.file())));
        expect(sparse).toHaveLength(2);
        for (const result of sparse) expect(result).toEqual(plain);
        expectValid(plain as ParseResult);
        return plain as ParseResult;
      };

      it.each([
        ['uint8', UBYTE],
        ['uint16', USHORT],
        ['uint32', UINT],
      ])('reads the box as the box, over a bufferView and over none: %s', async (_, componentType) => {
        const plain = await read(boxDoc({}, componentType).file());
        expect(corners(plain.mesh)).toEqual(corners(toModel(box())));
        for (const base of [true, false]) {
          const result = await read(sparseBox(componentType, base).file());
          expect(result).toEqual(plain);
          expect(result.notes).toEqual([]);
          expectValid(result);
        }
      });

      it('reads an index as the integer it is, whatever `normalized` says, sparse or not', async () => {
        const plain = await read(boxDoc().file());
        const normalized = boxDoc();
        normalized.json.accessors[1] = { ...normalized.json.accessors[1], normalized: true };
        expect(await read(normalized.file())).toEqual(plain);
        for (const componentType of [UBYTE, USHORT]) {
          for (const base of [true, false]) expect((await read(sparseBox(componentType, base, { normalized: true }).file())).mesh).toEqual(plain.mesh);
        }
      });

      it('reads a strip, a fan and a list under a mirroring node as the plain file', async () => {
        const strip = await sameAsPlain(threeWays((doc, indices) => doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, mode: 5, indices: indices([0, 1, 2, 3]) }]) })));
        expect([...strip.mesh.indices]).toEqual([0, 1, 2, 1, 3, 2]);
        const fan = await sameAsPlain(threeWays((doc, indices) => doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, mode: 6, indices: indices([0, 1, 3, 2]) }]) })));
        expect([...fan.mesh.indices]).toEqual([1, 3, 0, 3, 2, 0]);
        const mirrored = await sameAsPlain(
          threeWays((doc, indices) => doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, indices: indices(QUAD_INDICES) }]), scale: [-1, 1, 1] })),
        );
        expect([...mirrored.mesh.indices]).toEqual([0, 2, 1, 2, 3, 1]);
      });

      it('reads the list the same for two nodes and for instancing copies that share the mesh', async () => {
        const result = await sameAsPlain(
          threeWays((doc, indices) => {
            const mesh = doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, indices: indices(QUAD_INDICES) }]);
            doc.node({ mesh });
            doc.node({ mesh, translation: [0, 0, 5], scale: [-1, 1, 1] });
            doc.node({ mesh, ...instanced({ TRANSLATION: doc.attribute([0, 0, 10, 0, 0, 15, 0, 0, 20], 'VEC3') }) });
          }),
        );
        expect(result.bodies.map((b) => b.triCount)).toEqual([2, 2, 6]);
        const at = (base: number, list: number[]): number[] => list.map((v) => v + base);
        expect([...result.mesh.indices]).toEqual([...QUAD_INDICES, ...at(4, [0, 2, 1, 2, 3, 1]), ...at(8, QUAD_INDICES), ...at(12, QUAD_INDICES), ...at(16, QUAD_INDICES)]);
      });

      it('reads one sparse index accessor shared by two primitives, of one mesh and of two', async () => {
        const docs = threeWays((doc, indices) => {
          const shared = indices(QUAD_INDICES);
          const [near, far] = [doc.positions(QUAD), doc.positions(QUAD.map((value, i) => (i % 3 === 2 ? 3 : value)))];
          doc.node({ mesh: doc.mesh([{ attributes: { POSITION: near }, indices: shared }, { attributes: { POSITION: far }, indices: shared }]) });
          doc.node({ mesh: doc.mesh([{ attributes: { POSITION: far }, indices: shared, mode: 5 }]), translation: [0, 0, 5] });
        });
        const result = await sameAsPlain(docs);
        // Read out by primitive, not by accessor (DESIGN §6.1): one step of the pace for each of the three.
        const paceCalls = async (doc: Doc | undefined): Promise<number> => {
          let paced = 0;
          await parseGlb((doc as Doc).file(), LIMITS.maxTriangles, async () => {
            paced++;
          });
          return paced;
        };
        const plain = await paceCalls(docs[0]);
        for (const sparse of docs.slice(1)) expect((await paceCalls(sparse)) - plain).toBe(3);
        expect(result.bodies.map((b) => b.triCount)).toEqual([4, 4]);
        expect([...result.mesh.indices]).toEqual([...QUAD_INDICES, ...QUAD_INDICES.map((v) => v + 4), 8, 9, 10, 9, 10, 10, 10, 10, 9, 10, 11, 9]);
      });

      it('refuses entry indices that do not rise, one at the count, and a value at the POSITION count', async () => {
        const entries = (change: (doc: Doc) => void): Uint8Array => {
          const doc = sparseBox(USHORT, false);
          change(doc);
          return doc.file();
        };
        const binStart = (file: Uint8Array): number => 20 + new DataView(file.buffer).getUint32(12, true) + 8;
        // bufferView 1 holds the entry indices, two bytes each; 2 their values.
        const setU16 = (doc: Doc, view: number, k: number, value: number): void => {
          const { byteOffset } = doc.json.bufferViews[view] as { byteOffset: number };
          new DataView(doc.bin().buffer).setUint16(byteOffset + 2 * k, value, true);
        };
        const offsetOf = (file: Uint8Array, doc: Doc, k: number): number => binStart(file) + (doc.json.bufferViews[1] as { byteOffset: number }).byteOffset + 2 * k;
        const shape = sparseBox(USHORT, false);
        const count = (shape.json.accessors[1] as { sparse: { count: number } }).sparse.count;
        const repeated = entries((doc) => setU16(doc, 1, 3, new DataView(doc.bin().buffer).getUint16((doc.json.bufferViews[1] as { byteOffset: number }).byteOffset + 4, true)));
        expect((await fails(repeated, 'parse-failed')).detail).toEqual({ offset: offsetOf(repeated, shape, 3) });
        const atCount = entries((doc) => setU16(doc, 1, count - 1, 36));
        expect((await fails(atCount, 'parse-failed')).detail).toEqual({ offset: offsetOf(atCount, shape, count - 1) });
        // A value that is no vertex is refused where it is used, with no place in the file to name.
        const over = entries((doc) => setU16(doc, 2, 5, 8));
        expect((await fails(over, 'parse-failed')).detail).toEqual({});
        expect((await read(entries((doc) => setU16(doc, 2, 5, 7)))).mesh.indices.length).toBe(36);
      });

      it('refuses over the triangle limit and over the memory rule before any list is read out', async () => {
        // Entry indices that do not rise: read out, the file is parse-failed.
        const doc = sparseBox(USHORT, false);
        const { byteOffset } = doc.json.bufferViews[1] as { byteOffset: number };
        new DataView(doc.bin().buffer).setUint16(byteOffset + 2, 0, true);
        const file = doc.file();
        await fails(file, 'parse-failed', 12, ruleFor(file.length, 12, 8));
        expect((await fails(file, 'too-large', 11)).detail).toEqual({ limit: 11, say: LESS_DETAIL });
        const rule = ruleFor(file.length, 12, 7);
        expect((await fails(file, 'too-large', 12, rule)).detail).toMatchObject({ memory: estimateBytes(file.length, 12, 8), limit: limitOf(rule), triangles: 12, vertices: 8 });
      });

      it('awaits the pace through the read-out, and passes on what it throws', async () => {
        // 3 × 4,096 corners, all of one triangle: the read-out takes three more steps than the plain list.
        const list = Array.from({ length: 3 * 4096 }, (_, i) => i % 3);
        const [plain, sparse] = [false, true].map((isSparse) => {
          const doc = new Doc();
          doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, indices: isSparse ? sparseIndices(doc, list, USHORT, false) : doc.indices(list) }]) });
          return doc.file();
        }) as [Uint8Array, Uint8Array];
        const paceCalls = async (bytes: Uint8Array): Promise<number> => {
          let paced = 0;
          await parseGlb(bytes, LIMITS.maxTriangles, async () => {
            paced++;
          });
          return paced;
        };
        const calls = await paceCalls(sparse);
        expect(calls - (await paceCalls(plain))).toBe(3);
        expect((await read(sparse)).mesh).toEqual((await read(plain)).mesh);
        const cancelled = new AppError('cancelled', 'Cancelled.');
        for (let at = 1; at <= calls; at++) {
          let paced = 0;
          await expect(
            parseGlb(sparse, LIMITS.maxTriangles, async () => {
              if (++paced === at) throw cancelled;
            }),
          ).rejects.toBe(cancelled);
        }
      });

      // What moved with the read besides the files that open (DESIGN §13, READERS): each was parse-failed.
      describe('with no triangle to give', () => {
        const EMPTY = ['This file has no usable triangles: it has none, or each one has no area, is too thin or repeats another.', 'Export the model again and check that it contains geometry.'];
        const SHORT_FACES = ['Every face or strip in this file has fewer than 3 corners, so the file has no surface.', 'Export the model again and check that it contains geometry.'];
        const told = async (bytes: Uint8Array): Promise<[code: string, ...shown: string[]]> => {
          const error = await loadModel(bytes, 'x.glb', tick).then(
            () => undefined,
            (e: unknown) => e,
          );
          expect(error).toBeInstanceOf(AppError);
          const { message, action } = describeError(toErrorJSON(error));
          return [(error as AppError).code, message, action];
        };
        const only = (primitive: (doc: Doc) => Json, node: (doc: Doc) => Json = () => ({})): Doc => {
          const doc = new Doc();
          doc.node({ mesh: doc.mesh([primitive(doc)]), ...node(doc) });
          return doc;
        };

        it.each([
          ['a strip of two corners', 5, [0, 1]],
          ['a fan of one corner', 6, [1]],
        ])('counts %s as a short face, and says so of a file with nothing else', async (_, mode, list) => {
          for (const base of [true, false]) {
            const doc = only((d) => ({ attributes: { POSITION: d.positions(QUAD) }, mode, indices: sparseIndices(d, list, USHORT, base) }));
            const result = await read(doc.file());
            expect(result.mesh.indices.length).toBe(0);
            expect(result.notes).toEqual([{ kind: 'short-faces', count: 1 }]);
            expect(await told(doc.file())).toEqual(['empty-model', ...SHORT_FACES]);
          }
        });

        it('gives nothing for a sparse index accessor of count 0, and the plain words', async () => {
          for (const mode of [4, 5, 6]) {
            const doc = only((d) => ({ attributes: { POSITION: d.positions(QUAD) }, mode, indices: d.accessor({ componentType: USHORT, count: 0, type: 'SCALAR', sparse: d.sparse([], USHORT, USHORT) }) }));
            const result = await read(doc.file());
            expect([result.mesh.indices.length, result.notes]).toEqual([0, []]);
            expect(await told(doc.file())).toEqual(['empty-model', ...EMPTY]);
          }
        });

        it('reads a sparse list of zeros as triangles of no area, which repair leaves none of', async () => {
          const doc = only((d) => ({ attributes: { POSITION: d.positions(QUAD) }, indices: d.accessor({ componentType: USHORT, count: 6, type: 'SCALAR', sparse: d.sparse([], USHORT, USHORT) }) }));
          expect([...(await read(doc.file())).mesh.indices]).toEqual([0, 0, 0, 0, 0, 0]);
          // The reader gave triangles, so the load goes on; what refuses it is outside the reader (workers/session.ts).
          expect((await loadModel(doc.file(), 'z.glb', tick)).mesh.indices.length).toBe(6);
        });

        it('passes the primitive on a node with no copy, which gives no body', async () => {
          const doc = only(
            (d) => ({ attributes: { POSITION: d.positions(QUAD) }, indices: sparseIndices(d, QUAD_INDICES) }),
            (d) => instanced({ TRANSLATION: d.accessor({ bufferView: 0, componentType: FLOAT, count: 0, type: 'VEC3' }) }),
          );
          doc.json['extensionsUsed'] = [INSTANCING];
          expect((await read(doc.file())).bodies).toEqual([]);
          expect(await told(doc.file())).toEqual(['empty-model', ...EMPTY]);
          // Beside the box on another node, the file opens as the box.
          doc.node({ mesh: doc.meshOf(box()) });
          expect(corners((await read(doc.file())).mesh)).toEqual(corners(toModel(box())));
        });
      });
    });

    it('reads a sparse accessor of a document made for the purpose, where HEAD refused both', async () => {
      // The two cases the reader refused before it read sparse accessors: one entry over the box, and over nothing.
      const entry = { sparse: { count: 1, indices: { bufferView: 1, componentType: USHORT }, values: { bufferView: 0 } } };
      const over = boxDoc();
      over.json.accessors[0] = { ...over.json.accessors[0], ...entry };
      const result = await read(over.file());
      // Entry 0 names vertex box().indices[0] and gives it the box's own first vertex.
      const patched = box();
      patched.positions.copyWithin(3 * (patched.indices[0] ?? 0), 0, 3);
      expect(corners(result.mesh)).toEqual(corners(toModel(patched)));
      const alone = boxDoc();
      alone.json.accessors[0] = { ...alone.json.accessors[0], bufferView: undefined, ...entry };
      expect((await read(alone.file())).mesh.positions.filter((value) => value !== 0).length).toBeLessThanOrEqual(3);
    });
  });

  describe('scene', () => {
    it('reads the nodes of the default scene, or of scenes[scene], only', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      doc.node({ mesh, name: 'First' });
      doc.json.nodes.push({ mesh, name: 'Second' }, { mesh, name: 'Orphan' });
      doc.json.scenes.push({ nodes: [1] });
      expect((await read(doc.file())).bodies.map((b) => b.name)).toEqual(['First']);
      doc.json['scene'] = 1;
      expect((await read(doc.file())).bodies.map((b) => b.name)).toEqual(['Second']);
      delete doc.json['scene'];
      expect((await read(doc.file())).bodies.map((b) => b.name)).toEqual(['First']);
      doc.json['scene'] = 2;
      await fails(doc.file(), 'parse-failed');
    });

    it.each([
      ['no scenes', (json: Gltf) => delete (json as Json)['scenes']],
      ['an empty scenes', (json: Gltf) => json.scenes.splice(0)],
    ])('with %s and no scene, starts from the nodes that are no node\'s child', async (_, strip) => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      const root = doc.node({ name: 'Root', scale: [2, 2, 2] });
      doc.node({ mesh, name: 'Child' }, root);
      doc.node({ mesh, name: 'Other' });
      delete doc.json['scene'];
      strip(doc.json);
      const result = await read(doc.file());
      expect(result.bodies.map((b) => b.name)).toEqual(['Child', 'Other']);
      expect(boundsOf(result.mesh).max).toEqual([2000, 6000, 4000]);
    });

    it('visits children in order, depth first', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      const a = doc.node({ mesh, name: 'A' });
      const b = doc.node({ mesh, name: 'B' });
      doc.node({ mesh, name: 'A1' }, a);
      doc.node({ mesh, name: 'B1' }, b);
      doc.node({ mesh, name: 'A2' }, a);
      expect((await read(doc.file())).bodies.map((body) => body.name)).toEqual(['A', 'A1', 'A2', 'B', 'B1']);
    });

    it.each([
      ['a node that is its own child', (doc: Doc) => (doc.json.nodes[0] = { ...doc.json.nodes[0], children: [0] })],
      ['a cycle of two', (doc: Doc) => (doc.json.nodes[1] = { ...doc.json.nodes[1], children: [0] })],
      ['a child shared by two nodes', (doc: Doc) => (doc.json.nodes[2] = { children: [1] })],
      ['a root that is also a child', (doc: Doc) => doc.json.scenes[0]?.nodes.push(1)],
      ['a root listed twice', (doc: Doc) => doc.json.scenes[0]?.nodes.push(0)],
      ['a child out of range', (doc: Doc) => (doc.json.nodes[1] = { children: [3] })],
      ['a root out of range', (doc: Doc) => doc.json.scenes[0]?.nodes.push(3)],
      ['a mesh out of range', (doc: Doc) => (doc.json.nodes[1] = { mesh: 1 })],
    ])('refuses %s', async (_, damage) => {
      const doc = new Doc();
      const root = doc.node({ mesh: doc.meshOf(box()) });
      doc.node({}, root);
      doc.node({});
      await read(doc.file());
      damage(doc);
      await fails(doc.file(), 'parse-failed');
    });

    it('walks a chain 200,000 nodes deep without recursion', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      doc.json.nodes = Array.from({ length: 200_000 }, (_, i) => (i === 199_999 ? { mesh } : { children: [i + 1], ...(i % 50_000 === 0 ? { translation: [1, 0, 0] } : {}) }));
      doc.json.scenes = [{ nodes: [0] }];
      const result = await read(doc.file());
      expect(boundsOf(result.mesh).min[0]).toBe(3000);
      delete doc.json['scene'];
      doc.json.scenes = [];
      expect(boundsOf((await read(doc.file())).mesh).min[0]).toBe(3000);
    });

    it('plans a mesh once, however many nodes instance it', async () => {
      const doc = new Doc();
      const lines = Array.from({ length: 30_000 }, () => ({ attributes: {}, mode: 1 }));
      const mesh = doc.mesh(lines);
      for (let i = 0; i < 30_000; i++) doc.node({ mesh });
      const started = performance.now();
      const result = await read(doc.file());
      expect(result.bodies).toEqual([]);
      // A primitive without POSITION has no geometry to speak of.
      expect(result.notes).toEqual([]);
      // 9 × 10⁸ primitive visits otherwise.
      expect(performance.now() - started).toBeLessThan(20_000);
    });
  });

  describe('compression', () => {
    it.each([DRACO, MESHOPT])('answers compressed-glb when %s is required', async (extension) => {
      const doc = boxDoc();
      doc.json['extensionsRequired'] = ['KHR_materials_unlit', extension];
      expect((await fails(doc.file(), 'compressed-glb')).message).toBe(compressedWith(extension === DRACO ? 'Draco' : 'meshopt'));
      // Before anything else of the document is looked at.
      expect((await fails(glbFile({ extensionsRequired: [extension], nodes: 5, scene: 'x' }), 'compressed-glb')).message).toBe(compressedWith(extension === DRACO ? 'Draco' : 'meshopt'));
    });

    it('answers compressed-glb for a Draco primitive whose accessors hold no data', async () => {
      const doc = new Doc();
      const compressedView = doc.view(new Uint8Array(40));
      const POSITION = doc.accessor({ componentType: FLOAT, count: 8, type: 'VEC3' });
      const indices = doc.accessor({ componentType: USHORT, count: 36, type: 'SCALAR' });
      const extensions = { [DRACO]: { bufferView: compressedView, attributes: { POSITION: 0 } } };
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices, extensions }]) });
      doc.json['extensionsUsed'] = [DRACO];
      const error = await fails(doc.file(), 'compressed-glb');
      expect(error.message).toBe(compressedWith('Draco'));
      expect(error.detail).toEqual({ say: 'Export it again with compression switched off.' });

      // The same accessors on a primitive without the extension are plain damage.
      doc.json.meshes[0]?.primitives.splice(0, 1, { attributes: { POSITION }, indices });
      await fails(doc.file(), 'parse-failed');
    });

    it('answers compressed-glb when only the indices of a Draco primitive hold no data', async () => {
      const doc = new Doc();
      const POSITION = doc.positions(box().positions);
      const indices = doc.accessor({ componentType: USHORT, count: 36, type: 'SCALAR' });
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices, extensions: { [DRACO]: { bufferView: 0, attributes: { POSITION: 0 } } } }]) });
      await fails(doc.file(), 'compressed-glb');
    });

    it('reads the plain fallback of a Draco primitive that has one', async () => {
      const doc = boxDoc();
      doc.json.meshes[0]?.primitives.forEach((primitive) => (primitive['extensions'] = { [DRACO]: { bufferView: 0, attributes: { POSITION: 0 } } }));
      expect((await read(doc.file())).mesh.indices).toEqual(box().indices);
    });

    it('answers compressed-glb for a used bufferView with the meshopt extension, before its fallback buffer is refused', async () => {
      const doc = boxDoc();
      const extensions = { [MESHOPT]: { buffer: 0, byteOffset: 0, byteLength: 10, byteStride: 12, count: 8, mode: 'ATTRIBUTES' } };
      doc.json.buffers.push({ byteLength: 96, extensions: { [MESHOPT]: { fallback: true } } });
      doc.json.bufferViews[0] = { buffer: 1, byteLength: 96, byteStride: 12, extensions };
      expect((await fails(doc.file(), 'compressed-glb')).message).toBe(compressedWith('meshopt'));
      // On the index view alone, too.
      const indexed = boxDoc();
      indexed.json.bufferViews[1] = { ...indexed.json.bufferViews[1], extensions };
      expect((await fails(indexed.file(), 'compressed-glb')).message).toBe(compressedWith('meshopt'));
      // An unused meshopt view (a texture's, say) is not the geometry's business.
      const unused = boxDoc();
      unused.json.bufferViews.push({ buffer: 0, byteLength: 4, extensions });
      expect((await read(unused.file())).mesh.indices.length).toBe(36);
    });

    it('ignores other extensions, required or not', async () => {
      const doc = boxDoc();
      doc.json['extensionsRequired'] = ['KHR_texture_transform', 'KHR_mesh_quantization', 'EXT_unknown'];
      doc.json['extensions'] = { KHR_lights_punctual: { lights: [] } };
      doc.json.meshes[0]?.primitives.forEach((primitive) => (primitive['extensions'] = { KHR_materials_variants: {} }));
      expect((await read(doc.file())).mesh.indices.length).toBe(36);
      expect((await read(doc.file())).notes).toEqual([{ kind: 'extensions', names: ['EXT_unknown'], more: false }]);
    });
  });

  describe('buffers', () => {
    it.each([
      ['an external uri', { uri: 'https://example.invalid/box.bin', byteLength: 200 }],
      ['a relative uri', { uri: 'box.bin', byteLength: 200 }],
      ['a data: uri', { uri: `data:application/octet-stream;base64,${'AAAA'.repeat(64)}`, byteLength: 192 }],
    ])('refuses %s and fetches nothing', async (_, buffer) => {
      const fetched = vi.spyOn(globalThis, 'fetch');
      // In the words for where the geometry is (io/refusals.ts), whichever of the three files it is.
      const words = buffer.uri.startsWith('data:')
        ? 'This GLB file keeps its geometry as text inside the file (a data: URI), which skadify does not read.'
        : 'This GLB file keeps its geometry in a separate file, which skadify cannot see: it reads only the file you drop and fetches nothing.';
      try {
        const doc = boxDoc();
        doc.json.buffers[0] = buffer;
        expect((await fails(doc.file(), 'parse-failed')).message).toBe(words);
        expect((await fails(glbFile(doc.json), 'parse-failed')).message).toBe(words);
        // As a second buffer beside the BIN chunk's.
        const second = boxDoc();
        second.json.buffers.push(buffer);
        second.json.bufferViews[0] = { ...second.json.bufferViews[0], buffer: 1 };
        expect((await fails(second.file(), 'parse-failed')).message).toBe(words);
        expect(fetched).not.toHaveBeenCalled();
      } finally {
        fetched.mockRestore();
      }
    });

    it('refuses a view on a second buffer without a uri, and on a buffer that is not there', async () => {
      const doc = boxDoc();
      doc.json.buffers.push({ byteLength: 200 });
      doc.json.bufferViews[1] = { ...doc.json.bufferViews[1], buffer: 1 };
      await fails(doc.file(), 'parse-failed');
      doc.json.bufferViews[1] = { ...doc.json.bufferViews[1], buffer: 2 };
      await fails(doc.file(), 'parse-failed');
      const none = boxDoc();
      none.json.buffers = [];
      await fails(none.file(), 'parse-failed');
    });

    it('refuses a used view when the file has no BIN chunk', async () => {
      const doc = boxDoc();
      await fails(glbFile(doc.json), 'parse-failed');
      // Nothing used: nothing missed.
      expect((await read(glbFile({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ name: 'Empty' }] }))).bodies).toEqual([]);
    });

    it('takes the first BIN chunk as buffer 0 and skips chunks of other types', async () => {
      const doc = boxDoc();
      doc.file();
      const other = [0x12345678, new Uint8Array(12).fill(0xee)] as const;
      const wrongBin = [0x004e4942, new Uint8Array(400).fill(0xff)] as const;
      const result = await read(glbFile(doc.json, undefined, [other, [0x004e4942, padded(doc.bin(), 0)], wrongBin, other]));
      expect(corners(result.mesh)).toEqual(corners(toModel(box())));
    });
  });

  describe('accessors', () => {
    const damaged = (change: (doc: Doc) => void): Uint8Array => {
      const doc = boxDoc();
      change(doc);
      return doc.file();
    };
    const accessor = (index: number, change: Json) => (doc: Doc) => (doc.json.accessors[index] = { ...doc.json.accessors[index], ...change });
    const view = (index: number, change: Json) => (doc: Doc) => (doc.json.bufferViews[index] = { ...doc.json.bufferViews[index], ...change });
    const primitive = (change: Json) => (doc: Doc) => doc.json.meshes[0]?.primitives.splice(0, 1, { ...doc.json.meshes[0]?.primitives[0], ...change });

    it.each([
      ['a POSITION accessor without a bufferView', accessor(0, { bufferView: undefined })],
      ['an index accessor without a bufferView', accessor(1, { bufferView: undefined })],
      ['a POSITION accessor out of range', primitive({ attributes: { POSITION: 2 } })],
      ['an index accessor out of range', primitive({ indices: 2 })],
      ['a negative accessor', primitive({ attributes: { POSITION: -1 } })],
      ['a fractional accessor', primitive({ indices: 0.5 })],
      ['an accessor given as a string', primitive({ attributes: { POSITION: '0' } })],
      ['a bufferView out of range', accessor(0, { bufferView: 2 })],
      ['POSITION of type VEC2', accessor(0, { type: 'VEC2' })],
      ['POSITION of type SCALAR', accessor(0, { type: 'SCALAR' })],
      ['POSITION of unsigned int', accessor(0, { componentType: UINT })],
      ['POSITION of an unknown component type', accessor(0, { componentType: 5130 })],
      ['indices of type VEC3', accessor(1, { type: 'VEC3' })],
      ['indices of float', accessor(1, { componentType: FLOAT })],
      ['indices of signed short', accessor(1, { componentType: SHORT })],
      ['normalized that is not a boolean', accessor(0, { normalized: 1 })],
      ['normalized that is null', accessor(0, { normalized: null })],
      ['an accessor byteOffset that is null', accessor(0, { byteOffset: null })],
      ['a view byteOffset that is null', view(0, { byteOffset: null })],
      ['a count past the view', accessor(0, { count: 9 })],
      ['an index count past the view', accessor(1, { count: 39 })],
      ['a count of 2⁵³', accessor(0, { count: 2 ** 53 })],
      ['a count of 4 × 10⁹', accessor(0, { count: 4e9 })],
      ['a negative count', accessor(0, { count: -3 })],
      ['a fractional count', accessor(1, { count: 4.5 })],
      ['no count', accessor(1, { count: undefined })],
      ['an accessor byteOffset past the view', accessor(0, { byteOffset: 4 })],
      ['a negative accessor byteOffset', accessor(0, { byteOffset: -4 })],
      ['a view past the BIN chunk', view(1, { byteLength: 4000 })],
      ['a view offset past the BIN chunk', view(1, { byteOffset: 4000 })],
      ['a view of 2⁵³ bytes', view(0, { byteLength: 2 ** 53 })],
      ['a view shorter than its accessor', view(0, { byteLength: 95 })],
      ['a view without a byteLength', view(0, { byteLength: undefined })],
      ['a view without a buffer', view(0, { buffer: undefined })],
      ['an index count that is not a multiple of 3', accessor(1, { count: 35 })],
      ['an index past the vertices', accessor(0, { count: 7 })],
      ['a mode over 6', primitive({ mode: 7 })],
      ['a negative mode', primitive({ mode: -1 })],
      ['a mode that is not a number', primitive({ mode: '4' })],
      ['attributes that are not an object', primitive({ attributes: [0] })],
      ['no attributes', primitive({ attributes: undefined })],
      ['primitive extensions that are not an object', primitive({ extensions: 3 })],
      ['a primitive that is not an object', (doc: Doc) => doc.json.meshes[0]?.primitives.splice(0, 1, 5 as unknown as Json)],
      ['primitives that are not an array', (doc: Doc) => (doc.json.meshes[0] = { primitives: {} as unknown as Json[] })],
      ['a mesh without primitives', (doc: Doc) => (doc.json.meshes[0] = {} as unknown as Gltf['meshes'][number])],
      ['a mesh that is null', (doc: Doc) => (doc.json.meshes[0] = null as unknown as Gltf['meshes'][number])],
      ['an accessor that is an array', (doc: Doc) => (doc.json.accessors[0] = [] as unknown as Json)],
    ])('refuses %s', async (_, change) => {
      await fails(damaged(change), 'parse-failed');
    });

    it('refuses a vertex count that is not a multiple of 3 on a list without indices', async () => {
      const doc = new Doc();
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) } }]) });
      await fails(doc.file(), 'parse-failed');
    });

    it('refuses an index equal to the vertex count, of each width', async () => {
      for (const [type, value] of [[UBYTE, 255], [USHORT, 65535], [UINT, 0xffffffff], [UINT, 4]] as const) {
        const doc = new Doc();
        doc.node({ mesh: doc.mesh([{ attributes: { POSITION: doc.positions(QUAD) }, indices: doc.indices([0, 1, value], type) }]) });
        const error = await fails(doc.file(), 'parse-failed');
        expect(error.detail).toHaveProperty('offset');
      }
    });

    it('reads an empty accessor as nothing', async () => {
      const doc = new Doc();
      const POSITION = doc.accessor({ bufferView: doc.view(new Uint8Array(0)), componentType: FLOAT, count: 0, type: 'VEC3' });
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION } }]) });
      expect((await read(doc.file())).bodies).toEqual([]);
    });
  });

  describe('container', () => {
    const patched = (at: number, value: number): Uint8Array => {
      const bytes = boxDoc().file();
      new DataView(bytes.buffer).setUint32(at, value, true);
      return bytes;
    };

    it('refuses a wrong magic, a version other than 2 and a length past the file', async () => {
      await fails(new Uint8Array(0), 'parse-failed');
      await fails(patched(0, 0x46546c66), 'parse-failed');
      await fails(patched(4, 1), 'parse-failed');
      await fails(patched(4, 3), 'parse-failed');
      const whole = boxDoc().file();
      await fails(patched(8, whole.length + 1), 'parse-failed');
      await fails(patched(8, 0xffffffff), 'parse-failed');
    });

    it('ignores bytes after the declared length', async () => {
      const file = boxDoc().file();
      const longer = new Uint8Array(file.length + 13).fill(0xff);
      longer.set(file);
      expect((await read(longer)).mesh.indices.length).toBe(36);
    });

    it('refuses a chunk running past the declared length', async () => {
      const whole = boxDoc().file();
      const jsonLength = new DataView(whole.buffer).getUint32(12, true);
      await fails(patched(12, jsonLength + 4_000), 'parse-failed');
      await fails(patched(12, 0xffffffff), 'parse-failed');
      await fails(patched(20 + jsonLength, 0xfffffff0), 'parse-failed');
      // A declared length that cuts the BIN chunk, and one that leaves half a chunk header.
      await fails(patched(8, whole.length - 4), 'parse-failed');
      await fails(patched(8, 20 + jsonLength + 4), 'parse-failed');
      // Cut exactly after the JSON chunk: a file without BIN.
      await fails(patched(8, 20 + jsonLength), 'parse-failed');
      await fails(patched(8, 12), 'parse-failed');
    });

    it('refuses a first chunk that is not JSON', async () => {
      await fails(patched(16, 0x004e4942), 'parse-failed');
      await fails(patched(16, 0), 'parse-failed');
    });

    it('answers too-large for a JSON chunk over 64 MB', async () => {
      const bytes = new Uint8Array(20 + 64_000_004);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, 0x46546c67, true);
      view.setUint32(4, 2, true);
      view.setUint32(8, bytes.length, true);
      view.setUint32(12, 64_000_004, true);
      view.setUint32(16, 0x4e4f534a, true);
      const error = await fails(bytes, 'too-large');
      expect(error.detail).toEqual({ jsonBytes: 64_000_004, limit: 64_000_000, say: 'Export it again with fewer objects, or with its data stored as binary rather than as text.' });
      // At the limit the chunk is read, and is not JSON.
      view.setUint32(12, 64_000_000, true);
      await fails(bytes, 'parse-failed');
    });

    it.each([
      ['a syntax error', '{"nodes": [}'],
      ['an empty chunk', ''],
      ['a truncated document', '{"scenes":[{"nodes":[0'],
      ['nesting deep enough to overflow the stack', '['.repeat(2_000_000)],
      ['an array root', '[]'],
      ['a null root', 'null'],
      ['a number root', '7'],
      ['a string root', '"glTF"'],
      ['nodes that are not an array', '{"nodes":{"0":{}}}'],
      ['nodes that are a number', '{"nodes":1}'],
      ['meshes that are not an array', '{"meshes":"none"}'],
      ['accessors that are not an array', '{"accessors":{}}'],
      ['bufferViews that are not an array', '{"bufferViews":0}'],
      ['buffers that are not an array', '{"buffers":true}'],
      ['scenes that are not an array', '{"scenes":{}}'],
      ['extensionsRequired that is not an array', '{"extensionsRequired":"KHR_draco_mesh_compression"}'],
      ['a scene that is not an integer', '{"scene":0.5,"scenes":[{}]}'],
      ['a scene that is a string', '{"scene":"0","scenes":[{}]}'],
      ['a scene that is null', '{"scene":null,"scenes":[{}]}'],
      ['a scene that is not an object', '{"scenes":[[]]}'],
      ['scene nodes that are not an array', '{"scenes":[{"nodes":0}]}'],
      ['a root that is not an integer', '{"scenes":[{"nodes":[0.5]}],"nodes":[{}]}'],
      ['a root that is null', '{"scenes":[{"nodes":[null]}],"nodes":[{}]}'],
      ['a node that is not an object', '{"scenes":[{"nodes":[0]}],"nodes":[7]}'],
      ['a node that is not an object, with no scenes', '{"nodes":[{},null]}'],
      ['children that are not an array', '{"scenes":[{"nodes":[0]}],"nodes":[{"children":1}]}'],
      ['children that are not an array, with no scenes', '{"nodes":[{"children":{}}]}'],
      ['a child that is not an integer', '{"scenes":[{"nodes":[0]}],"nodes":[{"children":[1.5]},{}]}'],
      ['a child out of range, with no scenes', '{"nodes":[{"children":[1]}]}'],
      ['a mesh that is not an integer', '{"scenes":[{"nodes":[0]}],"nodes":[{"mesh":"0"}],"meshes":[{"primitives":[]}]}'],
      ['a matrix of 15 numbers', `{"scenes":[{"nodes":[0]}],"nodes":[{"matrix":[${Array.from({ length: 15 }, () => 1).join()}]}]}`],
      ['a matrix holding a string', `{"scenes":[{"nodes":[0]}],"nodes":[{"matrix":[${Array.from({ length: 15 }, () => 1).join()},"1"]}]}`],
      ['a matrix that is not an array', '{"scenes":[{"nodes":[0]}],"nodes":[{"matrix":1}]}'],
      ['a matrix whose last row has w = 2', '{"scenes":[{"nodes":[0]}],"nodes":[{"matrix":[1,0,0,0,0,1,0,0,0,0,1,0,5,6,7,2]}]}'],
      ['a matrix whose last row is a projection', '{"scenes":[{"nodes":[0]}],"nodes":[{"matrix":[1,0,0,9,0,1,0,9,0,0,1,9,5,6,7,1]}]}'],
      ['a translation of two numbers', '{"scenes":[{"nodes":[0]}],"nodes":[{"translation":[1,2]}]}'],
      ['a rotation of three numbers', '{"scenes":[{"nodes":[0]}],"nodes":[{"rotation":[0,0,0]}]}'],
      ['a scale holding null', '{"scenes":[{"nodes":[0]}],"nodes":[{"scale":[1,null,1]}]}'],
    ])('refuses %s', async (_, text) => {
      await fails(glbFile(text), 'parse-failed');
    });

    it('reads a document with nothing in it as an empty model', async () => {
      for (const text of ['{}', '{"asset":{"version":"2.0"}}', '{"scenes":[{}]}', '{"nodes":[{},{"children":[0]}]}', '\ufeff{}']) {
        const result = await read(glbFile(text));
        expect(result).toMatchObject({ bodies: [], declaredUnit: 'm', scaleToMm: 1000, nanDropped: 0 });
        expectValid(result);
      }
    });

    it('is not misled by keys of Object.prototype', async () => {
      const result = await read(glbFile('{"__proto__":{"nodes":[{"mesh":0}]},"constructor":1,"toString":2,"scenes":[{"nodes":[],"__proto__":{"nodes":[0]}}]}'));
      expect(result.bodies).toEqual([]);
    });
  });

  describe('budget', () => {
    it('counts triangles over every instance, before allocating', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      doc.node({ mesh });
      expect((await read(doc.file(), 12)).mesh.indices.length).toBe(36);
      expect((await fails(doc.file(), 'too-large', 11)).detail).toEqual({ limit: 11, say: LESS_DETAIL });
      doc.node({ mesh });
      expect((await read(doc.file(), 24)).mesh.indices.length).toBe(72);
      await fails(doc.file(), 'too-large', 23);
    });

    it('refuses no vertex count for itself: one vertex over the memory rule is refused', async () => {
      const doc = new Doc();
      const POSITION = doc.positions(new Float32Array(3 * 10));
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices: doc.indices([0, 1, 2, 2, 1, 3, 4, 5, 6]) }]) });
      const file = doc.file();
      expect((await read(file, 4)).mesh.positions.length).toBe(30);
      // Where HEAD answered too-large { vertices: 10, limit: 9 }.
      expect((await read(file, 3)).mesh.positions.length).toBe(30);
      expect((await read(file, 3, ruleFor(file.length, 3, 10))).mesh.positions.length).toBe(30);
      const rule = ruleFor(file.length, 3, 9);
      expect((await fails(file, 'too-large', 3, rule)).detail).toEqual({ memory: estimateBytes(file.length, 3, 10), limit: limitOf(rule), triangles: 3, vertices: 10, say: 'Export it with less detail.' });
    });

    it('counts the vertices of every copy of an instancing node', async () => {
      const doc = new Doc();
      const POSITION = doc.positions(new Float32Array(3 * 10));
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices: doc.indices([0, 1, 2, 2, 1, 3, 4, 5, 6]) }]), ...instanced({ SCALE: doc.attribute([1, 1, 1, 2, 2, 2], 'VEC3') }) });
      const file = doc.file();
      expect((await read(file, 7)).mesh.positions.length).toBe(60);
      // Where HEAD answered too-large { vertices: 20, limit: 18 }.
      expect((await read(file, 6)).mesh.positions.length).toBe(60);
      // N × triangles over the limit is the triangle refusal, not the memory one.
      expect((await fails(file, 'too-large', 5, { bytes: 1 })).detail).toEqual({ limit: 5, say: LESS_DETAIL });
      // The two copies have 20 vertices and 6 triangles, the mesh alone 10 and 3.
      expect((await read(file, 6, ruleFor(file.length, 6, 20))).mesh.positions.length).toBe(60);
      const rule = ruleFor(file.length, 6, 19);
      expect((await fails(file, 'too-large', 6, rule)).detail).toMatchObject({ memory: estimateBytes(file.length, 6, 20), limit: limitOf(rule), triangles: 6, vertices: 20 });
      delete doc.json.nodes[0]?.['extensions'];
      expect((await read(doc.file(), 6, rule)).mesh.positions.length).toBe(30);
    });

    it('counts a POSITION accessor once per node, however many primitives share it', async () => {
      const { positions, indices } = box();
      const doc = new Doc();
      const POSITION = doc.positions(positions);
      const primitives = Array.from({ length: 12 }, (_, t) => ({ attributes: { POSITION }, indices: doc.indices(indices.subarray(3 * t, 3 * t + 3)) }));
      const mesh = doc.mesh(primitives);
      // The node has 8 vertices, where a copy per primitive would be 96.
      doc.node({ mesh });
      expect((await read(doc.file(), 12)).mesh.positions.length).toBe(3 * 8);
      expect((await read(doc.file(), 12, ruleFor(doc.file().length, 12, 8))).mesh.positions.length).toBe(3 * 8);
      for (let i = 1; i < 4; i++) doc.node({ mesh });
      const four = doc.file();
      expect((await read(four, 48)).mesh.positions.length).toBe(3 * 32);
      expect((await read(four, 48, ruleFor(four.length, 48, 32))).mesh.positions.length).toBe(3 * 32);
      expect((await fails(four, 'too-large', 48, ruleFor(four.length, 48, 31))).detail).toMatchObject({ memory: estimateBytes(four.length, 48, 32), vertices: 32 });
      // One triangle a node: 4 triangles of 32 vertices, where HEAD answered too-large { vertices: 32, limit: 30 }.
      doc.json.meshes[0]?.primitives.splice(1);
      expect((await read(doc.file(), 11)).mesh.positions.length).toBe(3 * 32);
      expect((await read(doc.file(), 10)).mesh.positions.length).toBe(3 * 32);
    });

    /** One indexed triangle on a sparse POSITION with no bufferView: only the two entries are in the file. */
    const declaring = (count: number): Uint8Array => {
      const doc = new Doc();
      const POSITION = doc.accessor({ componentType: FLOAT, count, type: 'VEC3', sparse: doc.sparse([[1, [1, 0, 0]], [2, [0, 1, 0]]]) });
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices: doc.indices([0, 1, 2]) }]) });
      return doc.file();
    };

    it('refuses a small file that declares a great many vertices, before any array is made', async () => {
      const file = declaring(250_000_000);
      expect(file.length).toBeLessThan(2000);
      // The default rule is the floor, refusing: nothing is allocated, or this test would need 3 GB.
      const error = await fails(file, 'too-large');
      expect(error.detail).toEqual({ memory: estimateBytes(file.length, 1, 250_000_000), limit: limitOf({ bytes: 3_800_000_000 }), triangles: 1, vertices: 250_000_000, say: 'Export it with less detail.' });
      expect(error.message).toBe('This model needs about 4.3 GB of memory to open, and skadify can only count on about 3.4 GB here.');
      expect(await fails(file, 'too-large', undefined, { bytes: 3_800_000_000, ask: true })).toMatchObject({
        message: 'This model may need about 4.3 GB of memory to open, and skadify cannot tell whether this device has that much to spare.',
        detail: { yes: 'Open anyway', no: 'Don’t open' },
      });
      // Past what 32-bit indices can name: refused, never asked about, answered or not.
      for (const rule of [{ bytes: 1e12, ask: true }, { bytes: 1e12, ask: true, anyway: true }, { bytes: 1e12 }]) {
        expect((await fails(declaring(4_294_967_296), 'too-large', undefined, rule)).detail).not.toHaveProperty('yes');
      }

      const small = declaring(1000);
      const result = await read(small);
      expect(result.mesh.positions.length).toBe(3000);
      expect([...result.mesh.positions.subarray(0, 9)]).toEqual([0, 0, 0, 1000, 0, 0, 0, 0, 1000]);
      expect(result.mesh.positions.subarray(9).every((v) => v === 0)).toBe(true);
      expectValid(result);
      expect((await read(small, undefined, ruleFor(small.length, 1, 1000))).mesh.positions.length).toBe(3000);
      expect((await fails(small, 'too-large', undefined, ruleFor(small.length, 1, 999))).detail).toMatchObject({ memory: estimateBytes(small.length, 1, 1000), vertices: 1000 });
    });

    it('checks memory once, with the whole file: sixteen nodes are refused or asked about with the sixteen counted', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      for (let i = 0; i < 16; i++) doc.node({ mesh, translation: [10 * i, 0, 0] });
      const file = doc.file();
      // A rule the first four nodes pass.
      const rule = ruleFor(file.length, 4 * 12, 4 * 8);
      const over = { memory: estimateBytes(file.length, 16 * 12, 16 * 8), limit: limitOf(rule), triangles: 16 * 12, vertices: 16 * 8 };
      const refused = await fails(file, 'too-large', undefined, rule);
      expect(refused.detail).toEqual({ ...over, say: 'Export it with less detail.' });
      const asked = await fails(file, 'too-large', undefined, { ...rule, ask: true });
      expect(asked.detail).toMatchObject({ ...over, yes: 'Open anyway', no: 'Don’t open' });
      expect((await fails(file, 'too-large', undefined, { ...rule, anyway: true })).detail).toEqual(refused.detail);
      const result = await read(file, undefined, { ...rule, ask: true, anyway: true });
      expect(result.bodies.length).toBe(16);
      expect(result.mesh.positions.length).toBe(3 * 16 * 8);
      expectValid(result);
      // Over the triangle limit too, the triangle refusal comes first, as before.
      expect((await fails(file, 'too-large', 16 * 12 - 1, rule)).detail).toEqual({ limit: 16 * 12 - 1, say: LESS_DETAIL });
    });

    it('does not count what gives no triangle', async () => {
      const doc = new Doc();
      const big = doc.positions(new Float32Array(3 * 100));
      const POSITION = doc.positions(QUAD);
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION: big }, mode: 0 }, { attributes: { POSITION: big }, mode: 5, indices: doc.indices([0, 1]) }, { attributes: { POSITION }, mode: 5 }]) });
      const result = await read(doc.file(), 2);
      expect(result.mesh.positions.length).toBe(12);
    });

    it('answers too-large over MAX_BODIES bodies', async () => {
      const doc = new Doc();
      const mesh = doc.mesh([{ attributes: { POSITION: doc.positions([0, 0, 0, 1, 0, 0, 0, 1, 0]) } }]);
      doc.json.nodes = Array.from({ length: MAX_BODIES + 1 }, () => ({ mesh }));
      doc.json.scenes = [{ nodes: doc.json.nodes.map((_, i) => i) }];
      expect((await fails(doc.file(), 'too-large')).detail).toEqual({ bodies: MAX_BODIES + 1, limit: MAX_BODIES, say: 'Join parts in the program that made it, or export fewer of them.' });
      doc.json.scenes[0]?.nodes.pop();
      const result = await read(doc.file());
      expect(result.bodies.length).toBe(MAX_BODIES);
      expect(result.bodies[MAX_BODIES - 1]).toMatchObject({ name: `Body ${MAX_BODIES}`, triStart: MAX_BODIES - 1, triCount: 1 });
      expect(result.mesh.bodyOfTri?.[MAX_BODIES - 1]).toBe(MAX_BODIES - 1);
    });
  });

  describe('non-finite positions', () => {
    it.each([
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['−Infinity', Number.NEGATIVE_INFINITY],
    ])('drops the triangles at a vertex with %s in the file', async (_, value) => {
      const { positions, indices } = box();
      positions[3 * 7 + 1] = value;
      const doc = new Doc();
      doc.node({ mesh: doc.meshOf({ positions, indices }) });
      doc.node({ mesh: doc.meshOf(box()), name: 'Whole' });
      const result = await read(doc.file());
      const using = [...indices].filter((_v, i) => [indices[i - (i % 3)], indices[i - (i % 3) + 1], indices[i - (i % 3) + 2]].includes(7)).length / 3;
      expect(using).toBeGreaterThan(0);
      expect(result.nanDropped).toBe(using);
      expect(result.bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([
        { name: 'Body 1', triStart: 0, triCount: 12 - using },
        { name: 'Whole', triStart: 12 - using, triCount: 12 },
      ]);
      expect([...result.mesh.positions.subarray(21, 24)]).toEqual([0, 0, 0]);
      expectValid(result);
    });

    it('marks a bad vertex in its own slot: no array of one flag a vertex is made', async () => {
      const { positions, indices } = gridCube(6, 2);
      const count = positions.length / 3;
      positions[3 * 5 + 2] = Number.NaN;
      const doc = new Doc();
      doc.node({ mesh: doc.meshOf({ positions, indices }) });
      const file = doc.file();
      const made: unknown[] = [];
      const original = globalThis.Uint8Array;
      vi.stubGlobal('Uint8Array', new Proxy(original, { construct: (target, args, newTarget) => (made.push(args[0]), Reflect.construct(target, args, newTarget) as object) }));
      let result: ParseResult;
      try {
        result = await read(file);
      } finally {
        vi.unstubAllGlobals();
      }
      expect(made).not.toContain(count);
      expect(result.nanDropped).toBeGreaterThan(0);
      expect([...result.mesh.positions.subarray(15, 18)]).toEqual([0, 0, 0]);
      expectValid(result);
    });

    it('drops what a transform takes out of float32 or makes NaN, body and all', async () => {
      const doc = new Doc();
      const mesh = doc.meshOf(box());
      doc.node({ mesh, name: 'Far', scale: [1e36, 1, 1] });
      doc.node({ mesh, name: 'Near' });
      doc.node({ mesh, name: 'Lost', translation: [0, 0, 0] });
      // 1e999 is valid JSON and parses to Infinity.
      const text = JSON.stringify(doc.json).replace('"translation":[0,0,0]', '"translation":[0,1e999,0]');
      const result = await read(doc.file(text));
      expect(result.nanDropped).toBe(24);
      expect(result.bodies.map(({ name, triStart, triCount }) => ({ name, triStart, triCount }))).toEqual([{ name: 'Near', triStart: 0, triCount: 12 }]);
      expect(result.mesh.bodyOfTri).toBeUndefined();
      expectValid(result);
    });
  });

  it('awaits the pace as it goes', async () => {
    const n = 20;
    const mesh = gridCube(n, 2);
    const doc = new Doc();
    doc.node({ mesh: doc.meshOf(mesh, UINT) });
    let paced = 0;
    const result = await parseGlb(doc.file(), LIMITS.maxTriangles, async () => {
      paced++;
    });
    expect(result.mesh.indices.length).toBe(3 * 12 * n * n);
    // 4,800 triangles: more than one pace point's worth.
    expect(paced).toBeGreaterThanOrEqual(4);
    expect((await solidOf(result.mesh)).status).toBe('NoError');
  });

  it('passes on what the pace throws', async () => {
    const cancelled = new AppError('cancelled', 'Cancelled.');
    await expect(
      parseGlb(boxDoc().file(), LIMITS.maxTriangles, async () => {
        throw cancelled;
      }),
    ).rejects.toBe(cancelled);
  });

  describe('notes', () => {
    const notesOf = async (doc: Doc): Promise<ParseResult['notes']> => (await read(doc.file())).notes;
    /** How many times the reader awaits the pace for the file. */
    const paceCalls = async (bytes: Uint8Array): Promise<number> => {
      let paced = 0;
      await parseGlb(bytes, LIMITS.maxTriangles, async () => {
        paced++;
      });
      return paced;
    };
    /** The rejection of a read whose pace throws on call `at` (counted from 1). */
    const cancelledAt = async (bytes: Uint8Array, at: number): Promise<[thrown: AppError, got: unknown]> => {
      const cancelled = new AppError('cancelled', 'Cancelled.');
      let paced = 0;
      const got: unknown = await parseGlb(bytes, LIMITS.maxTriangles, async () => {
        if (++paced === at) throw cancelled;
      }).then(
        () => undefined,
        (e: unknown) => e,
      );
      return [cancelled, got];
    };
    /** The box with one morph target on its primitive: the box's own positions again. */
    const morphDoc = (node: Json = {}, target: Json = { POSITION: 0 }): Doc => {
      const doc = boxDoc(node);
      doc.json.meshes[0]?.primitives.forEach((primitive) => (primitive['targets'] = [target]));
      return doc;
    };
    const weigh = (doc: Doc, weights: unknown): Doc => {
      const [mesh] = doc.json.meshes as Json[];
      if (mesh) mesh['weights'] = weights;
      return doc;
    };
    const channelOn = (node: unknown, path = 'translation'): Json => ({ samplers: [{ input: 99, output: 99 }], channels: [{ sampler: 0, target: { node, path } }] });
    /** Nodes 0 to n − 1, each the child of the one before; scene 0 holds node 0. `last` is merged into the last. */
    const chain = (doc: Doc, n: number, last: Json = {}): void => {
      for (let i = 0; i < n; i++) doc.json.nodes.push(i < n - 1 ? { children: [i + 1] } : last);
      doc.json.scenes[0]?.nodes.push(0);
    };

    it('gives an empty list for a file with nothing to say', async () => {
      expect(await notesOf(boxDoc())).toEqual([]);
      expect((await read(glbFile('{}'))).notes).toEqual([]);
    });

    it('says lines and points apart, of the meshes a node of the scene names', async () => {
      const withModes = (modes: number[], named = true): Doc => {
        const doc = boxDoc();
        const mesh = doc.mesh(modes.map((mode) => ({ attributes: { POSITION: 0 }, mode })));
        if (named) doc.node({ mesh });
        else doc.json.nodes.push({ mesh });
        return doc;
      };
      for (const mode of [1, 2, 3]) expect(await notesOf(withModes([mode])), `mode ${mode}`).toEqual([{ kind: 'lines', lines: true, points: false }]);
      expect(await notesOf(withModes([1, 2, 3]))).toEqual([{ kind: 'lines', lines: true, points: false }]);
      expect(await notesOf(withModes([0]))).toEqual([{ kind: 'lines', lines: false, points: true }]);
      expect(await notesOf(withModes([0, 1]))).toEqual([{ kind: 'lines', lines: true, points: true }]);
      // A mesh no node of the scene names is not planned, and says nothing.
      expect(await notesOf(withModes([0, 1], false))).toEqual([]);
      // Beside the triangles of the one mesh, the result is the box's.
      const beside = boxDoc();
      beside.json.meshes[0]?.primitives.push({ attributes: { POSITION: 0 }, mode: 1 }, { attributes: { POSITION: 0 }, mode: 0 });
      const result = await read(beside.file());
      expect(result.mesh.indices).toEqual(box().indices);
      expect(result.notes).toEqual([{ kind: 'lines', lines: true, points: true }]);
    });

    it('counts the strips and fans of one or two corners, once a mesh', async () => {
      const doc = boxDoc();
      const attributes = { POSITION: 0 };
      doc.json.meshes[0]?.primitives.push({ attributes, mode: 5, indices: doc.indices([0, 1]) }, { attributes, mode: 6, indices: doc.indices([0]) });
      const one = await read(doc.file());
      expect(one.mesh.indices.length).toBe(36);
      expect(one.notes).toEqual([{ kind: 'short-faces', count: 2 }]);
      // Instanced by a second node: the mesh is planned once.
      doc.node({ mesh: 0 });
      const two = await read(doc.file());
      expect(two.mesh.indices.length).toBe(72);
      expect(two.notes).toEqual([{ kind: 'short-faces', count: 2 }]);
      // A strip, a fan and a list on no index have no corner to leave out.
      const none = boxDoc();
      const empty = none.indices([]);
      none.json.meshes[0]?.primitives.push({ attributes, mode: 5, indices: empty }, { attributes, mode: 6, indices: empty }, { attributes, indices: empty });
      const result = await read(none.file());
      expect(result.mesh.indices.length).toBe(36);
      expect(result.notes).toEqual([]);
    });

    describe('another scene', () => {
      /** The document of 'reads the nodes of the default scene': First in scene 0, Second in scene 1, Orphan in none. */
      const twoScenes = (): Doc => {
        const doc = new Doc();
        const mesh = doc.meshOf(box());
        doc.node({ mesh, name: 'First' });
        doc.json.nodes.push({ mesh, name: 'Second' }, { mesh, name: 'Orphan' });
        doc.json.scenes.push({ nodes: [1] });
        return doc;
      };

      it('says a scene that is not read and reaches a node with a mesh the read scene does not', async () => {
        const doc = twoScenes();
        const first = await read(doc.file());
        expect(first.bodies.map((b) => b.name)).toEqual(['First']);
        expect(first.notes).toEqual([{ kind: 'scenes' }]);
        doc.json['scene'] = 1;
        const second = await read(doc.file());
        expect(second.bodies.map((b) => b.name)).toEqual(['Second']);
        expect(second.notes).toEqual([{ kind: 'scenes' }]);
        // With no default scene named, the first is read.
        delete doc.json['scene'];
        expect(await notesOf(doc)).toEqual([{ kind: 'scenes' }]);
        // Under a node with no mesh, and whatever the mesh holds.
        const under = twoScenes();
        under.json.nodes.push({ children: [1] }, { mesh: under.mesh([]) });
        under.json.scenes[1] = { nodes: [3] };
        expect(await notesOf(under)).toEqual([{ kind: 'scenes' }]);
        under.json.scenes[1] = { nodes: [4] };
        expect(await notesOf(under)).toEqual([{ kind: 'scenes' }]);
        // In a third scene, after one that has nothing.
        under.json.scenes[1] = { nodes: [] };
        under.json.scenes.push({ nodes: [1] });
        expect(await notesOf(under)).toEqual([{ kind: 'scenes' }]);
      });

      it.each<[string, (doc: Doc) => void]>([
        ['shows the read scene\'s node again', (doc) => (doc.json.scenes[1] = { nodes: [0] })],
        ['is empty', (doc) => (doc.json.scenes[1] = { nodes: [] })],
        ['has no nodes', (doc) => (doc.json.scenes as unknown[])[1] = {}],
        ['holds a node with no mesh', (doc) => (doc.json.nodes.push({ name: 'Empty' }), (doc.json.scenes[1] = { nodes: [3] }))],
        ['holds a node whose mesh is no mesh', (doc) => (doc.json.nodes.push({ mesh: 99 }, { mesh: 'x' }, { mesh: null }, { mesh: 0.5 }), (doc.json.scenes[1] = { nodes: [3, 4, 5, 6] }))],
        ['has a root out of range', (doc) => (doc.json.scenes[1] = { nodes: [99, -1, 1.5, '1', null] as number[] })],
        ['is a number', (doc) => ((doc.json.scenes as unknown[])[1] = 5)],
        ['has nodes that are no array', (doc) => ((doc.json.scenes as unknown[])[1] = { nodes: 1 })],
        ['has children that loop', (doc) => (doc.json.nodes.push({ children: [4] }, { children: [3, 4, 0, 99, 'x'] }), (doc.json.scenes[1] = { nodes: [3, 3] }))],
        ['has a node that is no object', (doc) => ((doc.json.nodes as unknown[]).push(5, null, [1]), (doc.json.scenes[1] = { nodes: [3, 4, 5] }))],
      ])('says nothing when the other scene %s, and the load is the one-scene file\'s', async (_, change) => {
        const one = twoScenes();
        one.json.scenes.splice(1);
        const expected = await read(one.file());
        const doc = twoScenes();
        change(doc);
        const result = await read(doc.file());
        expect(result.notes).toEqual([]);
        expect(result.bodies).toEqual(expected.bodies);
        expect(result.mesh).toEqual(expected.mesh);
      });

      it('walks no scene when the file has none: every root is read', async () => {
        const doc = twoScenes();
        delete (doc.json as Json)['scenes'];
        delete doc.json['scene'];
        const result = await read(doc.file());
        expect(result.bodies.map((b) => b.name)).toEqual(['First', 'Second', 'Orphan']);
        expect(result.notes).toEqual([]);
      });
    });

    it('says a rig on a node that gives a body, and applies the node\'s transform as without it', async () => {
      const plain = await read(boxDoc({ translation: [1, 0, 0] }).file());
      const rigged = await read(boxDoc({ translation: [1, 0, 0], skin: 0 }).file());
      expect(rigged.notes).toEqual([{ kind: 'rig' }]);
      expect(rigged.mesh).toEqual(plain.mesh);
      expect(boundsOf(rigged.mesh).min[0]).toBe(0);
      // No `skins` stands behind it, and nothing is asked of it.
      expect(await notesOf(boxDoc({ skin: 99 }))).toEqual([{ kind: 'rig' }]);
      for (const skin of ['x', null, [0], {}]) expect(await notesOf(boxDoc({ skin })), JSON.stringify(skin)).toEqual([]);
      // A skinned node that gives no body: a mesh with no triangle, and instancing that asks for no copy.
      const doc = boxDoc();
      doc.node({ mesh: doc.mesh([]), skin: 0 });
      doc.node({ mesh: 0, skin: 0, ...instanced({ TRANSLATION: doc.attribute([], 'VEC3') }) });
      doc.node({ skin: 0 });
      const result = await read(doc.file());
      expect(result.bodies.length).toBe(1);
      expect(result.notes).toEqual([]);
    });

    it('says shape keys when a target moves points and a weight is switched on', async () => {
      expect(await notesOf(weigh(morphDoc(), [0]))).toEqual([]);
      expect(await notesOf(morphDoc())).toEqual([]);
      expect(await notesOf(weigh(morphDoc(), [1]))).toEqual([{ kind: 'shape-keys' }]);
      // The node's own weights stand for the mesh's.
      expect(await notesOf(weigh(morphDoc({ weights: [0] }), [1]))).toEqual([]);
      expect(await notesOf(weigh(morphDoc({ weights: [] }), [1]))).toEqual([]);
      expect(await notesOf(morphDoc({ weights: [0.5] }))).toEqual([{ kind: 'shape-keys' }]);
      expect(await notesOf(morphDoc({ weights: [0, 0, -1] }))).toEqual([{ kind: 'shape-keys' }]);
      // A target of normals moves no point; weights with no target have nothing to move.
      expect(await notesOf(weigh(morphDoc({}, { NORMAL: 0 }), [1]))).toEqual([]);
      expect(await notesOf(weigh(boxDoc({ weights: [1] }), [1]))).toEqual([]);
      // The target is not resolved: accessor 99 does not exist.
      const unresolved = await read(weigh(morphDoc({}, { POSITION: 99 }), [1]).file());
      expect(unresolved.mesh.indices).toEqual(box().indices);
      expect(unresolved.notes).toEqual([{ kind: 'shape-keys' }]);
      // A target on a primitive that gives no triangle moves nothing that is read: a short strip, and a line.
      const skipped = weigh(boxDoc(), [1]);
      const attributes = { POSITION: 0 };
      skipped.json.meshes[0]?.primitives.push({ attributes, mode: 5, indices: skipped.indices([0, 1]), targets: [{ POSITION: 0 }] }, { attributes, mode: 1, targets: [{ POSITION: 0 }] });
      expect(await notesOf(skipped)).toEqual([
        { kind: 'short-faces', count: 1 },
        { kind: 'lines', lines: true, points: false },
      ]);
      // Two nodes on the mesh, one with its weights off: said once.
      const two = weigh(morphDoc({ weights: [0] }), [1]);
      two.node({ mesh: 0 });
      const result = await read(two.file());
      expect(result.bodies.length).toBe(2);
      expect(result.notes).toEqual([{ kind: 'shape-keys' }]);
    });

    it('loads malformed targets and weights as it does today, with nothing said', async () => {
      const targets: unknown[] = [5, 'x', null, {}, [5], [null], [[]], [{ NORMAL: 0 }, 7]];
      for (const value of targets) {
        const doc = weigh(boxDoc({ weights: 'x' }), 'x');
        doc.json.meshes[0]?.primitives.forEach((primitive) => (primitive['targets'] = value));
        const result = await read(doc.file());
        expect(result.mesh.indices, JSON.stringify(value)).toEqual(box().indices);
        expect(result.notes, JSON.stringify(value)).toEqual([]);
      }
      for (const weights of ['x', 5, null, {}, ['1'], [null], [[1]], [true]]) {
        expect(await notesOf(weigh(morphDoc(), weights)), JSON.stringify(weights)).toEqual([]);
        expect(await notesOf(morphDoc({ weights })), JSON.stringify(weights)).toEqual([]);
      }
      // A node's weights that are no array do not stand for the mesh's.
      expect(await notesOf(weigh(morphDoc({ weights: 'x' }), [1]))).toEqual([{ kind: 'shape-keys' }]);
    });

    describe('animation', () => {
      it('says a channel on a body\'s node or on a node above it, whatever its path', async () => {
        for (const path of ['translation', 'rotation', 'scale', 'weights', 'x']) {
          const doc = boxDoc();
          doc.json['animations'] = [channelOn(0, path)];
          const result = await read(doc.file());
          expect(result.notes, path).toEqual([{ kind: 'animation' }]);
          expect(result.mesh.indices).toEqual(box().indices);
        }
        // On its parent, in a second animation and after channels that name no node.
        const doc = new Doc();
        const parent = doc.node({ name: 'Parent' });
        doc.node({ mesh: doc.meshOf(box()) }, parent);
        doc.json['animations'] = [{}, { channels: [7, {}, { target: {} }, { target: { node: parent } }] }];
        expect(await notesOf(doc)).toEqual([{ kind: 'animation' }]);
      });

      it('says a channel on the root of a chain of 30,000 nodes with the body at its end', async () => {
        const doc = new Doc();
        chain(doc, 30_000, { mesh: doc.meshOf(box()) });
        doc.json['animations'] = [channelOn(0)];
        const result = await read(doc.file());
        expect(result.bodies.length).toBe(1);
        expect(result.notes).toEqual([{ kind: 'animation' }]);
        // On the node next to last too, and not without a channel.
        doc.json['animations'] = [channelOn(29_998)];
        expect(await notesOf(doc)).toEqual([{ kind: 'animation' }]);
        doc.json['animations'] = [{ channels: [] }];
        expect(await notesOf(doc)).toEqual([]);
      });

      it('says nothing of a channel that is not on a body\'s node or above one', async () => {
        const doc = new Doc();
        const mesh = doc.meshOf(box());
        const body = doc.node({ mesh });
        const child = doc.node({ name: 'Child' }, body);
        const sibling = doc.node({ name: 'Camera' });
        const under = doc.node({ name: 'Bone' }, sibling);
        doc.json.nodes.push({ mesh, name: 'Orphan' });
        const orphan = doc.json.nodes.length - 1;
        // A body that gives no triangle and one that asks for no copy are no bodies.
        const empty = doc.node({ mesh: doc.mesh([]) });
        const copyless = doc.node({ mesh, ...instanced({ TRANSLATION: doc.attribute([], 'VEC3') }) });
        for (const node of [child, sibling, under, orphan, empty, copyless]) {
          doc.json['animations'] = [channelOn(node)];
          const result = await read(doc.file());
          expect(result.notes, `node ${node}`).toEqual([]);
          expect(result.bodies.length).toBe(1);
        }
        doc.json['animations'] = [channelOn(child), channelOn(sibling), channelOn(orphan)];
        expect(await notesOf(doc)).toEqual([]);
        doc.json['animations'] = [channelOn(child), channelOn(body)];
        expect(await notesOf(doc)).toEqual([{ kind: 'animation' }]);
      });

      it('loads malformed animations as it does today, with nothing said', async () => {
        const values: unknown[] = [
          [{}], [], {}, 5, 'x', null, [5, null, 'x', []], [{ channels: 5 }], [{ channels: {} }], [{ channels: [7] }], [{ channels: [null, [], 'x'] }],
          [{ channels: [{ sampler: 0, target: { path: 'translation' } }] }], [{ channels: [{ target: 0 }] }], [{ channels: [{ target: [0] }] }],
          ...[-1, 1.5, 99, 1, '0', null, [0], {}, true].map((node) => [channelOn(node)]),
        ];
        for (const animations of values) {
          const doc = boxDoc();
          doc.json['animations'] = animations;
          const result = await read(doc.file());
          expect(result.notes, JSON.stringify(animations)).toEqual([]);
          expect(result.mesh.indices, JSON.stringify(animations)).toEqual(box().indices);
        }
      });
    });

    describe('extensions', () => {
      const using = (used: unknown, required?: unknown): Doc => {
        const doc = boxDoc();
        if (used !== undefined) doc.json['extensionsUsed'] = used;
        if (required !== undefined) doc.json['extensionsRequired'] = required;
        return doc;
      };

      it('says nothing of the extensions that are read, refused in their own words, or passed over', async () => {
        const passed = ['KHR_materials_unlit', 'KHR_texture_transform', 'EXT_texture_webp', 'KHR_lights_punctual', 'EXT_lights_image_based', 'KHR_xmp_json_ld', 'KHR_mesh_quantization', INSTANCING, DRACO];
        const result = await read(using(passed).file());
        expect(result.mesh.indices.length).toBe(36);
        expect(result.notes).toEqual([]);
        expect(await notesOf(using([MESHOPT], ['KHR_mesh_quantization', 'KHR_materials_unlit']))).toEqual([]);
      });

      it('names the first three in the file\'s order, used then required, and says when there are more', async () => {
        expect(await notesOf(using(['EXT_b', 'KHR_materials_unlit', 'EXT_a']))).toEqual([{ kind: 'extensions', names: ['EXT_b', 'EXT_a'], more: false }]);
        expect(await notesOf(using(['EXT_1', 'EXT_2', 'EXT_3']))).toEqual([{ kind: 'extensions', names: ['EXT_1', 'EXT_2', 'EXT_3'], more: false }]);
        expect(await notesOf(using(['EXT_1', 'EXT_2', 'EXT_3', 'EXT_4', 'EXT_5']))).toEqual([{ kind: 'extensions', names: ['EXT_1', 'EXT_2', 'EXT_3'], more: true }]);
        expect(await notesOf(using(['EXT_1'], ['EXT_2']))).toEqual([{ kind: 'extensions', names: ['EXT_1', 'EXT_2'], more: false }]);
        expect(await notesOf(using(undefined, ['EXT_2']))).toEqual([{ kind: 'extensions', names: ['EXT_2'], more: false }]);
        // A name in both arrays, or twice in one, counts once: three names, no fourth.
        expect(await notesOf(using(['EXT_1', 'EXT_1', 'EXT_2', 'EXT_3'], ['EXT_3', 'EXT_1']))).toEqual([{ kind: 'extensions', names: ['EXT_1', 'EXT_2', 'EXT_3'], more: false }]);
        expect(await notesOf(using(['EXT_1', 'EXT_2', 'EXT_3'], ['EXT_3', 'EXT_4']))).toEqual([{ kind: 'extensions', names: ['EXT_1', 'EXT_2', 'EXT_3'], more: true }]);
      });

      it('shows a name made safe and bounded, and counts two names shown alike as one', async () => {
        const long = 'VENDOR_'.padEnd(50, 'x');
        const shown = `VENDOR_xxxxx\u200bxxxxxxxxxxxx\u200bxxxxxxxxxxxx\u200bxxxx…`;
        expect(await notesOf(using(['<b>', long, `${long}y`, 'a b']))).toEqual([{ kind: 'extensions', names: ['?b?', shown, 'a?b'], more: false }]);
        // A vendor's name is never passed over, and the pass-list is by the start of the name, in its case.
        expect(await notesOf(using(['MSFT_texture_dds', 'khr_materials_unlit', 'XKHR_materials_unlit']))).toEqual([
          { kind: 'extensions', names: ['MSFT_texture_dds', 'khr_materials_unlit', 'XKHR_materials_unlit'], more: false },
        ]);
      });

      it('loads malformed lists as it does today', async () => {
        for (const used of [5, 'EXT_unknown', null, {}, [7, null, '', [], {}, ['EXT_unknown'], true]]) {
          const result = await read(using(used).file());
          expect(result.mesh.indices.length, JSON.stringify(used)).toBe(36);
          expect(result.notes, JSON.stringify(used)).toEqual([]);
        }
        expect(await notesOf(using([7, null, '', 'EXT_unknown'], [7]))).toEqual([{ kind: 'extensions', names: ['EXT_unknown'], more: false }]);
        // What is required is an array or the file is refused, as before the notes.
        await fails(using(['EXT_unknown'], 5).file(), 'parse-failed');
        await fails(using(['EXT_unknown'], [DRACO]).file(), 'compressed-glb');
      });
    });

    it('says everything at once, and loadModel its sentences in the order of the list', async () => {
      const doc = boxDoc({ skin: 0 });
      const attributes = { POSITION: 0 };
      doc.json.meshes[0]?.primitives.forEach((primitive) => (primitive['targets'] = [{ POSITION: 0 }]));
      doc.json.meshes[0]?.primitives.push({ attributes, mode: 5, indices: doc.indices([0, 1]) }, { attributes, mode: 1 }, { attributes, mode: 0 });
      weigh(doc, [1]);
      doc.json.nodes.push({ mesh: 0 });
      doc.json.scenes.push({ nodes: [1] });
      doc.json['animations'] = [channelOn(0)];
      doc.json['extensionsUsed'] = ['EXT_unknown'];
      const result = await read(doc.file());
      expect(result.mesh.indices).toEqual(box().indices);
      expect(result.notes).toEqual([
        { kind: 'short-faces', count: 1 },
        { kind: 'lines', lines: true, points: true },
        { kind: 'scenes' },
        { kind: 'rig' },
        { kind: 'shape-keys' },
        { kind: 'animation' },
        { kind: 'extensions', names: ['EXT_unknown'], more: false },
      ]);
      const model = await loadModel(doc.file(), 'all.glb', tick);
      expect(model.notes).toEqual([
        'A face or strip in the file has fewer than 3 corners. It has no surface and was left out.',
        'This file also has lines and points, which have no surface. They were left out.',
        'This file has more than one scene. skadify read the one the file opens with; another scene has objects that were not read.',
        'This file has a rig (a skeleton that poses the model). skadify does not apply it: the part is read as it was modelled, and its size or pose may differ from what other programs show.',
        'This file has shape keys (morph targets) that are switched on. skadify does not apply them: the part is read in its base shape.',
        'This file has animation for the part. The part is read as it stands before any animation plays.',
        'This file uses glTF features skadify does not read: “EXT_unknown”. The part may differ from what other programs show.',
      ]);
    });

    describe('bounds', () => {
      /** Scene 0 empty, then 30,000 scenes each rooted at node 0 of a chain of 30,000 nodes with no mesh. */
      const manyScenes = (others = 30_000): Doc => {
        const doc = new Doc();
        chain(doc, 30_000);
        doc.json.scenes[0]?.nodes.splice(0);
        for (let i = 0; i < others; i++) doc.json.scenes.push({ nodes: [0] });
        return doc;
      };

      it('enters a node once, however many scenes reach it', async () => {
        const file = manyScenes().file();
        const started = performance.now();
        const result = await read(file);
        expect(result.bodies).toEqual([]);
        expect(result.notes).toEqual([]);
        // 9 × 10⁸ node visits if each scene's walk started afresh.
        expect(performance.now() - started).toBeLessThan(20_000);
      });

      it('stops the extension scan at a fourth name', async () => {
        const doc = boxDoc();
        doc.json['extensionsUsed'] = Array.from({ length: 30_000 }, (_, i) => `EXT_${i}`);
        const file = doc.file();
        expect((await read(file)).notes).toEqual([{ kind: 'extensions', names: ['EXT_0', 'EXT_1', 'EXT_2'], more: true }]);
        // Four entries are looked at: one pace point, as for a list of four.
        doc.json['extensionsUsed'] = ['EXT_0', 'EXT_1', 'EXT_2', 'EXT_3'];
        expect(await paceCalls(file)).toBe(await paceCalls(doc.file()));
      });

      it('reads a mesh\'s weights once, however many nodes instance it', async () => {
        const doc = weigh(morphDoc(), Array.from({ length: 30_000 }, () => 0));
        for (let i = 1; i < 30_000; i++) doc.node({ mesh: 0 });
        const file = doc.file();
        const started = performance.now();
        const result = await read(file);
        expect(result.bodies.length).toBe(30_000);
        expect(result.notes).toEqual([]);
        // 9 × 10⁸ weights otherwise.
        expect(performance.now() - started).toBeLessThan(20_000);
      });

      it('can be cancelled in the extension scan, which runs first', async () => {
        const doc = boxDoc();
        const plain = await paceCalls(doc.file());
        doc.json['extensionsUsed'] = Array.from({ length: 30_000 }, () => 'KHR_materials_a');
        const file = doc.file();
        expect((await read(file)).notes).toEqual([]);
        expect(await paceCalls(file)).toBeGreaterThanOrEqual(plain + 7);
        const [cancelled, got] = await cancelledAt(file, 2);
        expect(got).toBe(cancelled);
      });

      it('paces the extension scan every 4,096 entries of each list, and looks at every entry', async () => {
        const doc = boxDoc();
        const plain = await paceCalls(doc.file());
        const entries = (n: number): string[] => Array.from({ length: n }, () => 'KHR_materials_a');
        doc.json['extensionsUsed'] = entries(4096);
        expect(await paceCalls(doc.file())).toBe(plain + 1);
        doc.json['extensionsUsed'] = entries(4097);
        expect(await paceCalls(doc.file())).toBe(plain + 2);
        doc.json['extensionsRequired'] = entries(4097);
        expect(await paceCalls(doc.file())).toBe(plain + 4);
        // 30,000 names shown as three are, and neither read nor passed; then one more, last of all.
        const alike = Array.from({ length: 30_000 }, (_, i) => ['a<b', 'a>b', 'a b', 'EXT_x', 'KHR_xmp', INSTANCING, 7, 'EXT_y', 'a\nb', ''][i % 10]);
        doc.json['extensionsUsed'] = alike;
        doc.json['extensionsRequired'] = [...alike].reverse();
        expect((await read(doc.file())).notes).toEqual([{ kind: 'extensions', names: ['a?b', 'EXT_x', 'EXT_y'], more: false }]);
        doc.json['extensionsRequired'] = [...alike, 'a?c'];
        expect((await read(doc.file())).notes).toEqual([{ kind: 'extensions', names: ['a?b', 'EXT_x', 'EXT_y'], more: true }]);
      });

      it('paces the passes over weights, targets, animations and another scene\'s roots', async () => {
        const many = <T>(value: T): T[] => Array.from({ length: 30_000 }, () => value);
        const plain = await paceCalls(morphDoc().file());
        // A node's weights, and its mesh's.
        expect(await paceCalls(morphDoc({ weights: many(0) }).file())).toBeGreaterThanOrEqual(plain + 7);
        expect(await paceCalls(weigh(morphDoc(), many(0)).file())).toBeGreaterThanOrEqual(plain + 7);
        // Targets that move no point, on every primitive of the box.
        const targets = boxDoc();
        const primitives = targets.json.meshes[0]?.primitives ?? [];
        primitives.forEach((primitive) => (primitive['targets'] = many(0)));
        expect(await paceCalls(targets.file())).toBeGreaterThanOrEqual(plain + 7 * primitives.length);
        expect((await read(targets.file())).notes).toEqual([]);
        // Animations that are none, and a second scene that names the box's node 30,000 times.
        const animations = morphDoc();
        animations.json['animations'] = many(0);
        expect(await paceCalls(animations.file())).toBeGreaterThanOrEqual(plain + 7);
        const roots = morphDoc();
        roots.json.scenes.push({ nodes: many(0) });
        expect(await paceCalls(roots.file())).toBeGreaterThanOrEqual(plain + 7);
        expect((await read(roots.file())).notes).toEqual([]);
        // The weights are passed in the walk: with the pace thrown among them the read is cancelled.
        const weights = morphDoc({ weights: many(0) }).file();
        const [cancelled, got] = await cancelledAt(weights, (await paceCalls(weights)) - 4);
        expect(got).toBe(cancelled);
      });

      it('paces the pass over the channels', async () => {
        const doc = boxDoc();
        const plain = await paceCalls(doc.file());
        doc.json['animations'] = [{ channels: Array.from({ length: 30_000 }, () => ({ sampler: 0, target: { node: 0, path: 'scale' } })) }];
        const file = doc.file();
        expect(await paceCalls(file)).toBeGreaterThanOrEqual(plain + 7);
        expect((await read(file)).notes).toEqual([{ kind: 'animation' }]);
        // The channels are passed before the walk: the second pace point is among them.
        const [cancelled, got] = await cancelledAt(file, 2);
        expect(got).toBe(cancelled);
      });

      it('can be cancelled in the walk of the other scenes', async () => {
        const one = manyScenes(0);
        const without = await paceCalls(one.file());
        const file = manyScenes(1).file();
        const calls = await paceCalls(file);
        // 30,000 more nodes entered.
        expect(calls).toBeGreaterThanOrEqual(without + 7);
        const [cancelled, got] = await cancelledAt(file, without + 1);
        expect(got).toBe(cancelled);
        // Up to there the file reads as the one-scene file does.
        const [, before] = await cancelledAt(one.file(), without + 1);
        expect(before).toBeUndefined();
      });
    });
  });

  describe('damage', () => {
    /** A document that uses every form the reader has. */
    function everything(): Doc {
      const { positions, indices } = box();
      const doc = new Doc();
      const crate = doc.meshOf(box(), USHORT, 'Crate');
      const root = doc.node({ name: 'Root', translation: [1, 2, 3], rotation: QUARTER_TURN_Y, scale: [2, 2, 2] });
      doc.node({ mesh: crate, matrix: [...multiply(translate(0, 5, 0), scale(-1))] }, root);
      doc.node({ mesh: crate, name: 'Again' }, root);
      const quad = doc.positions(QUAD, SHORT, { normalized: true });
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION: quad }, mode: 5 }, { attributes: { POSITION: quad }, mode: 6, indices: doc.indices([0, 1, 3, 2], UBYTE) }, { attributes: { POSITION: quad }, mode: 1 }]) });
      // Two copies of a patched quad: a sparse POSITION, and each instancing attribute, one of them sparse over nothing.
      const patched = doc.positions(QUAD, FLOAT, { sparse: doc.sparse([[1, [1, 0, 0.5]], [3, [1, 1, 0.5]]], UBYTE) });
      const TRANSLATION = doc.accessor({ componentType: FLOAT, count: 2, type: 'VEC3', sparse: doc.sparse([[1, [0, 0, 4]]]) });
      const ROTATION = doc.attribute([0, 0, 0, 32767, 0, 23170, 0, 23170], 'VEC4', SHORT, { normalized: true });
      const SCALE = doc.attribute([1, 1, 1, -1, 2, 2], 'VEC3');
      doc.node({ name: 'Copies', mesh: doc.mesh([{ attributes: { POSITION: patched }, indices: doc.indices(QUAD_INDICES, UBYTE) }]), ...instanced({ TRANSLATION, ROTATION, SCALE }) });
      const interleaved = new Float32Array(6 * 8);
      for (let v = 0; v < 8; v++) interleaved.set(positions.subarray(3 * v, 3 * v + 3), 6 * v);
      const POSITION = doc.accessor({ bufferView: doc.view(interleaved, { byteStride: 24 }), byteOffset: 0, componentType: FLOAT, count: 8, type: 'VEC3' });
      doc.node({ mesh: doc.mesh([{ attributes: { POSITION }, indices: doc.indices(indices, UINT), extensions: {} }]), children: [] });
      doc.json['extensionsRequired'] = ['KHR_mesh_quantization'];
      return doc;
    }

    it('reads the undamaged document', async () => {
      const result = await read(everything().file(), 44);
      expect(result.bodies.map((b) => [b.name, b.triCount])).toEqual([['Crate', 12], ['Again', 12], ['Body 3', 4], ['Copies', 4], ['Body 5', 12]]);
      expectValid(result);
      expect(result.notes).toEqual([{ kind: 'lines', lines: true, points: false }]);
    });

    it('answers a file cut at any byte with parse-failed', async () => {
      const file = boxDoc().file();
      for (let length = 0; length < file.length; length++) await fails(file.subarray(0, length), 'parse-failed');
      // And with nothing of the JSON chunk's content, or the BIN chunk's, to rely on.
      for (let length = 0; length < file.length; length++) await fails(file.slice(0, length), 'parse-failed');
    });

    it('answers a file cut at any byte, its declared lengths cut to match, with parse-failed', async () => {
      const file = everything().file();
      const jsonEnd = 20 + new DataView(file.buffer).getUint32(12, true);
      for (let length = 12; length < file.length; length++) {
        const cut = file.slice(0, length);
        new DataView(cut.buffer).setUint32(8, length, true);
        // A chunk now runs past the declared length, or the BIN chunk is gone.
        await fails(cut, 'parse-failed');
        if (length < jsonEnd + 8) continue;
        // With the BIN chunk's own length cut as well, the container is whole and the last view is past its end.
        new DataView(cut.buffer).setUint32(jsonEnd, length - jsonEnd - 8, true);
        await fails(cut, 'parse-failed');
      }
    });

    it('answers any damaged byte of the container with an AppError or a valid result', async () => {
      const file = boxDoc().file();
      const jsonEnd = 20 + new DataView(file.buffer).getUint32(12, true);
      const random = mulberry32(7);
      for (let at = 0; at < file.length; at++) {
        // Every byte of the headers and the BIN chunk; the JSON text is damaged as text below.
        if (at >= 20 && at < jsonEnd) continue;
        for (const value of [0x00, 0xff, Math.floor(256 * random())]) {
          const damaged = file.slice();
          damaged[at] = value;
          try {
            expectValid(await read(damaged));
          } catch (e) {
            expect(e).toBeInstanceOf(AppError);
          }
        }
      }
    });

    it('answers damaged JSON text with an AppError or a valid result', async () => {
      const doc = everything();
      doc.file(); // sets the buffer's byteLength
      const text = JSON.stringify(doc.json);
      const random = mulberry32(11);
      const pick = (n: number): number => Math.floor(n * random());
      for (let round = 0; round < 1500; round++) {
        const at = pick(text.length);
        const damaged = round % 3 === 0 ? text.slice(0, at) + text.slice(at + 1 + pick(4)) : round % 3 === 1 ? text.slice(0, at) + '[]{}",:0-.e9ntf'.charAt(pick(16)) + text.slice(at + 1) : text.slice(0, at) + text.slice(at, at + pick(40)) + text.slice(at);
        try {
          expectValid(await read(glbFile(damaged, doc.bin())));
        } catch (e) {
          expect(e).toBeInstanceOf(AppError);
        }
      }
    });

    it('answers randomly corrupted JSON values with an AppError or a valid result', async () => {
      const INFINITE = '@@1e999@@';
      const values: readonly unknown[] = [
        -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 35, 36, 37, 255, 65536, 1e9, 4294967295, 4294967296, 2 ** 53, -(2 ** 53), 1e300, -1e300, 5e-324, 0.5, -0.5, 1.5,
        INFINITE, null, true, false, '', 'x', '0', 'VEC3', 'SCALAR', 'MAT4', DRACO, [], [0], [0, 0, 0], [1, 2, 3, 4], [[]], [null], {}, { 0: 0 }, { bufferView: 0 }, { nodes: [0] },
        Array.from({ length: 16 }, () => 1e308), Array.from({ length: 16 }, () => 0), [INFINITE, 0, 0], [0, 0, 0, 0], 5120, 5121, 5122, 5123, 5125, 5126, 5127,
      ];
      const outcomes = new Map<string, number>();
      const random = mulberry32(20261223);
      const pick = (n: number): number => Math.floor(n * random());
      for (let round = 0; round < 4000; round++) {
        const doc = everything();
        doc.file(); // sets the buffer's byteLength
        // A copy: the document shares arrays with the constants above.
        const json = structuredClone(doc.json);
        // Every (owner, key) of the document, the root's own keys included.
        const slots: [owner: Json | unknown[], key: string | number][] = [];
        const walk = (value: unknown): void => {
          if (typeof value !== 'object' || value === null) return;
          const owner = value as Json | unknown[];
          for (const key of Array.isArray(owner) ? owner.keys() : Object.keys(owner)) {
            slots.push([owner, key]);
            walk((owner as Json)[key as string]);
          }
        };
        walk(json);
        for (let changes = 1 + pick(3); changes > 0; changes--) {
          const [owner, key] = slots[pick(slots.length)] ?? [json, 'nodes'];
          const action = pick(10);
          if (action === 0) {
            if (Array.isArray(owner)) owner.splice(key as number, 1);
            else delete owner[key as string];
          } else if (action === 1 && Array.isArray(owner)) {
            owner.push(owner[key as number]);
          } else {
            // Mostly a value of the kind that was there, so that the damage gets past the type checks.
            const old: unknown = (owner as Json)[key as string];
            const kind = (value: unknown): string => (Array.isArray(value) ? 'array' : typeof value);
            const alike = pick(4) === 0 ? values : values.filter((value) => kind(value) === kind(old));
            (owner as Json)[key as string] = structuredClone(alike[pick(alike.length)]);
          }
        }
        // Now and then the damaged document is also marked compressed, as the first thing looked for.
        if (round % 40 === 0) json['extensionsRequired'] = [round % 80 === 0 ? DRACO : MESHOPT];
        const text = JSON.stringify(json).replaceAll(`"${INFINITE}"`, '1e999');
        let outcome = 'ok';
        try {
          const result = await read(glbFile(text, doc.bin()), 44);
          expectValid(result);
          expect(Array.isArray(result.notes), `round ${round}`).toBe(true);
        } catch (e) {
          if (!(e instanceof AppError)) throw new Error(`round ${round}: ${String(e)} for ${text}`, { cause: e });
          outcome = e.code;
        }
        outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
      }
      // The damage reaches both ends: files that still read, and each refusal the reader has.
      expect([...outcomes.keys()].sort()).toEqual(['compressed-glb', 'ok', 'parse-failed', 'too-large']);
      expect(outcomes.get('ok')).toBeGreaterThan(200);
      expect(outcomes.get('parse-failed')).toBeGreaterThan(200);
      expect(outcomes.get('compressed-glb')).toBeGreaterThanOrEqual(100);
    });
  });
});
