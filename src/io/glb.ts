// Binary glTF 2.0 (DESIGN §6.1): the JSON chunk and the BIN chunk, the triangles of every mesh the
// scene's nodes reach, each node's world transform baked in, then the model frame of §5 (Z up,
// mm). One body per mesh-bearing node, holding every copy `EXT_mesh_gpu_instancing` gives it.
// Sparse accessors are read in place, a sparse index list read out once. Triangles and vertices
// are counted, every copy included, and the load's memory estimated (io/memory.ts) before any
// output array exists. Only the file's own BIN chunk is read: a buffer with a `uri` is refused,
// never fetched. Materials, skins, morph targets and animations are not applied. What is left
// out or not applied is returned as notes (io/notes.ts): points and lines, strips and fans too
// short for a triangle, another scene with objects, a rig, shape keys that are switched on,
// animation of a body and extensions not read. Every look the notes take at the JSON is soft: a
// value that is not as expected counts as absent and nothing is refused for it.
import { det3, fromBasis, multiply, transformPoints } from '../geom/mat4';
import { PACE_EVERY, type Pace } from '../geom/pace';
import type { Body, Mat4, Vec3 } from '../geom/types';
import { AppError } from '../rpc/protocol';
import { dropTriangles, matchesAt, MAX_BODIES, meshWithBodies, newBody, parseFailed, textOf, type ParseResult } from './common';
import type { MemoryRule } from './limits';
import { MEMORY, refuseOverMemory } from './memory';
import { UnreadNames, type ImportNote } from './notes';
import { compressedWith, needsUnread, outsideFile, overBodies, overJson, overTriangles } from './refusals';

const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
// Chunk types, little-endian: 'JSON' and 'BIN\0'.
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const MAX_JSON_BYTES = 64_000_000;
const DRACO = 'KHR_draco_mesh_compression';
const INSTANCING = 'EXT_mesh_gpu_instancing';
const MESHOPT = 'EXT_meshopt_compression';
/** The extensions that get no note: the two that are read, and the two refused in their own words where they matter. */
const KNOWN_EXTENSIONS: readonly string[] = ['KHR_mesh_quantization', INSTANCING, DRACO, MESHOPT];
// Accessor component types.
const BYTE = 5120;
const UBYTE = 5121;
const SHORT = 5122;
const USHORT = 5123;
const UINT = 5125;
const FLOAT = 5126;
const COMPONENT_BYTES = new Map([[BYTE, 1], [UBYTE, 1], [SHORT, 2], [USHORT, 2], [UINT, 4], [FLOAT, 4]]);
const POSITION_TYPES: readonly number[] = [FLOAT, BYTE, UBYTE, SHORT, USHORT];
const INDEX_TYPES: readonly number[] = [UBYTE, USHORT, UINT];
const FLOAT_ONLY: readonly number[] = [FLOAT];
/** An instance's rotation: float, or a normalized byte or short. */
const ROTATION_TYPES: readonly number[] = [FLOAT, BYTE, SHORT];
const COMPONENTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC3: 3, VEC4: 4 };
/** The largest `byteStride` glTF allows. */
const MAX_STRIDE = 252;
const POINTS = 0;
const TRIANGLES = 4;
const TRIANGLE_STRIP = 5;
const TRIANGLE_FAN = 6;
/** glTF (Y up, metres) to the model frame (Z up, mm): x' = x, y' = −z, z' = y, × 1000 (§5). */
const TO_MODEL = fromBasis([1000, 0, 0], [0, 0, 1000], [0, -1000, 0], [0, 0, 0]);
const IDENTITY = fromBasis([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]);

type Json = Record<string, unknown>;

/**
 * An accessor's elements in the file: element i is at `offset + i · stride` of the whole file, or,
 * with no bufferView (`offset` −1), all zeros; then the elements `sparse` names take its values.
 */
interface View {
  offset: number;
  stride: number;
  count: number;
  componentType: number;
  normalized: boolean;
  sparse: Sparse | null;
}

/** A sparse accessor's replacements, both packed: entry k's element index and its value. */
interface Sparse {
  count: number;
  indices: number;
  indexType: number;
  values: number;
}

/** A node's `EXT_mesh_gpu_instancing` attributes: copy i is at T(i) · R(i) · S(i) under the node. */
interface Copies {
  count: number;
  translation: View | null;
  rotation: View | null;
  scale: View | null;
}

interface Primitive {
  mode: number;
  /** Which of the mesh's position accessors it uses: an index into `MeshPlan.positions`. */
  slot: number;
  indices: View | null;
  triangles: number;
}

/** What one mesh gives each node that instances it; the primitives that give no triangle are left out. */
interface MeshPlan {
  name: unknown;
  /** The distinct POSITION accessors of `primitives`, each copied once per node. */
  positions: View[];
  primitives: Primitive[];
  vertices: number;
  triangles: number;
  /** A kept primitive has a morph target that moves points. */
  morphs: boolean;
  /** With `morphs`: one of the mesh's own `weights` is a number other than 0. */
  weighted: boolean;
}

interface Instance {
  name: string;
  /** The node's coordinates to the model frame in mm. */
  toModel: Mat4;
  plan: MeshPlan;
  /** Null for the one copy at the node itself. */
  copies: Copies | null;
}

function objectOf(value: unknown): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw parseFailed();
  return value as Json;
}

/** An optional array property: absent reads as empty. */
function arrayOf(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw parseFailed();
  return value as unknown[];
}

/** A non-negative integer below `below`. */
function integerOf(value: unknown, below = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= below) throw parseFailed();
  return value;
}

/** `length` numbers, or undefined when the property is absent. Not necessarily finite: 1e999 parses to Infinity. */
function numbersOf(value: unknown, length: number): number[] | undefined {
  if (value === undefined) return undefined;
  const list = arrayOf(value);
  if (list.length !== length) throw parseFailed();
  for (const item of list) {
    if (typeof item !== 'number') throw parseFailed();
  }
  return list as number[];
}

/**
 * `(work++ & PACE_MASK) === 0` is the house idiom's pace point. The notes' loops are over what a
 * file can hold tens of millions of, so they go by index with this mask: `for…of` there costs more
 * than the file's own `JSON.parse`.
 */
const PACE_MASK = PACE_EVERY - 1;

/** For the notes: the value when it is an object, else null. Never refuses. */
function soft(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

/** For the notes: whether the value is a whole number from 0 below `below`. */
function whole(value: unknown, below: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < below;
}

/** Whether morph weights are switched on: an array holding a number other than 0. */
async function switchedOn(weights: unknown, pace: Pace): Promise<boolean> {
  if (!Array.isArray(weights)) return false;
  const list = weights as unknown[];
  // By index, the faster loop: a file can hold tens of millions of weights.
  for (let work = 0; work < list.length; ) {
    if ((work & PACE_MASK) === 0) await pace();
    const weight = list[work++];
    if (typeof weight === 'number' && weight !== 0) return true;
  }
  return false;
}

function hasExtension(owner: Json, name: string): boolean {
  if (owner['extensions'] === undefined) return false;
  return objectOf(owner['extensions'])[name] !== undefined;
}

/** The node's local matrix, or null for the identity: `matrix`, else T · R · S. */
function localMatrix(node: Json): Mat4 | null {
  const matrix = numbersOf(node['matrix'], 16);
  if (matrix) {
    // An affine matrix: a bottom row other than 0, 0, 0, 1 is a projection, which no node may have.
    if (matrix[3] !== 0 || matrix[7] !== 0 || matrix[11] !== 0 || matrix[15] !== 1) throw parseFailed();
    return Float64Array.from(matrix);
  }
  const t = numbersOf(node['translation'], 3);
  const r = numbersOf(node['rotation'], 4);
  const s = numbersOf(node['scale'], 3);
  if (!t && !r && !s) return null;
  return trs(t, r, s);
}

/** T · R · S of a translation, a quaternion (x, y, z, w) and a scale; one that is absent is the identity. */
function trs(t: ArrayLike<number> | undefined, r: ArrayLike<number> | undefined, s: ArrayLike<number> | undefined): Mat4 {
  let [x, y, z, w] = [r?.[0] ?? 0, r?.[1] ?? 0, r?.[2] ?? 0, r?.[3] ?? 1];
  // The rotation matrix below is a rotation only for a unit quaternion.
  const length = Math.hypot(x, y, z, w);
  if (length > 0 && Number.isFinite(length)) [x, y, z, w] = [x / length, y / length, z / length, w / length];
  const [sx, sy, sz] = [s?.[0] ?? 1, s?.[1] ?? 1, s?.[2] ?? 1];
  const column = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];
  return fromBasis(
    column([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], sx),
    column([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], sy),
    column([2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)], sz),
    [t?.[0] ?? 0, t?.[1] ?? 0, t?.[2] ?? 0],
  );
}

/** Reads one component at a byte offset of the file; a normalized integer as its float (KHR_mesh_quantization). */
function componentReader(data: DataView, componentType: number, normalized: boolean): (offset: number) => number {
  switch (componentType) {
    case BYTE:
      return normalized ? (o) => Math.max(data.getInt8(o) / 127, -1) : (o) => data.getInt8(o);
    case UBYTE:
      return normalized ? (o) => data.getUint8(o) / 255 : (o) => data.getUint8(o);
    case SHORT:
      return normalized ? (o) => Math.max(data.getInt16(o, true) / 32767, -1) : (o) => data.getInt16(o, true);
    case USHORT:
      return normalized ? (o) => data.getUint16(o, true) / 65535 : (o) => data.getUint16(o, true);
    case UINT:
      return (o) => data.getUint32(o, true);
    default:
      return (o) => data.getFloat32(o, true);
  }
}

/**
 * The accessor's elements in order, `width` components each: `fill(first, n, out)` writes elements
 * [first, first + n) to the start of `out`. Calls must go forward from element 0, the cursor over
 * the sparse indices moving with them; a sparse index that does not rise, or is not below the
 * count, fails where it is read.
 */
function elementsOf(data: DataView, view: View, width: number): (first: number, n: number, out: Float64Array) => void {
  const read = componentReader(data, view.componentType, view.normalized);
  const componentBytes = COMPONENT_BYTES.get(view.componentType) ?? 0;
  const { sparse } = view;
  const readIndex = componentReader(data, sparse?.indexType ?? UINT, false);
  const indexBytes = COMPONENT_BYTES.get(sparse?.indexType ?? UINT) ?? 0;
  // The entry the cursor is at, and the element it names: none once the entries are used up.
  let cursor = -1;
  let next = -1;
  const advance = (): void => {
    if (!sparse || ++cursor >= sparse.count) {
      next = Number.POSITIVE_INFINITY;
      return;
    }
    const at = sparse.indices + cursor * indexBytes;
    const index = readIndex(at);
    if (index <= next || index >= view.count) throw parseFailed({ offset: at });
    next = index;
  };
  advance();
  return (first, n, out) => {
    if (view.offset < 0) out.fill(0, 0, width * n);
    else {
      for (let i = 0; i < n; i++) {
        const at = view.offset + (first + i) * view.stride;
        for (let k = 0; k < width; k++) out[width * i + k] = read(at + k * componentBytes);
      }
    }
    while (sparse && next < first + n) {
      const at = sparse.values + cursor * width * componentBytes;
      for (let k = 0; k < width; k++) out[width * (next - first) + k] = read(at + k * componentBytes);
      advance();
    }
  };
}

/** The JSON and the BIN chunk's range, with the accessors and meshes resolved so far. */
class Gltf {
  readonly nodes: unknown[];
  private readonly meshes: unknown[];
  private readonly accessors: unknown[];
  private readonly bufferViews: unknown[];
  private readonly buffers: unknown[];
  private readonly binStart: number;
  /** −1 when the file has no BIN chunk. */
  private readonly binLength: number;
  private readonly positionViews = new Map<number, View>();
  private readonly plans = new Map<number, MeshPlan>();
  /** For the notes, of the meshes planned so far: primitives of points and of lines that have a POSITION. */
  points = false;
  lines = false;
  /** Strips and fans of one or two corners. */
  shortStrips = 0;

  constructor(root: Json, binStart: number, binLength: number) {
    this.nodes = arrayOf(root['nodes']);
    this.meshes = arrayOf(root['meshes']);
    this.accessors = arrayOf(root['accessors']);
    this.bufferViews = arrayOf(root['bufferViews']);
    this.buffers = arrayOf(root['buffers']);
    this.binStart = binStart;
    this.binLength = binLength;
  }

  /** The bufferView's range in the BIN chunk, checked against it, and its `byteStride` as written. */
  private bufferView(index: unknown): { offset: number; length: number; stride: unknown } {
    const bufferView = objectOf(this.bufferViews[integerOf(index, this.bufferViews.length)]);
    // Before the buffer check: a meshopt fallback buffer is one this reader refuses, and the file is compressed.
    if (hasExtension(bufferView, MESHOPT)) throw compressedWith('meshopt');
    // Buffer 0 without a uri is the BIN chunk; any other buffer's data is outside the file.
    // A buffer with a `uri` is said in its own words (io/refusals.ts); the look at it is soft and refuses nothing more.
    const buffer = integerOf(bufferView['buffer'], this.buffers.length);
    if (buffer !== 0 || this.binLength < 0) throw outsideFile(soft(this.buffers[buffer])?.['uri']) ?? parseFailed();
    const uri = objectOf(this.buffers[0])['uri'];
    if (uri !== undefined) throw outsideFile(uri) ?? parseFailed();
    const offset = bufferView['byteOffset'] === undefined ? 0 : integerOf(bufferView['byteOffset']);
    const length = integerOf(bufferView['byteLength']);
    if (offset + length > this.binLength) throw parseFailed();
    return { offset, length, stride: bufferView['byteStride'] };
  }

  /** `count` packed entries of `entryBytes` in a sparse accessor's `indices` or `values`: their offset in the file. */
  private sparseRange(part: unknown, count: number, entryBytes: number): number {
    const { bufferView, byteOffset } = objectOf(part);
    const range = this.bufferView(bufferView);
    if (range.stride !== undefined) throw parseFailed();
    const offset = byteOffset === undefined ? 0 : integerOf(byteOffset);
    if (offset + count * entryBytes > range.length) throw parseFailed();
    return this.binStart + range.offset + offset;
  }

  /**
   * The accessor's range, checked against the BIN chunk. `draco` is whether the primitive carries
   * the Draco extension: its accessors then have no bufferView, the data being in the extension.
   * A sparse accessor may have no bufferView.
   */
  view(index: unknown, type: string, componentTypes: readonly number[], draco: boolean): View {
    const accessor = objectOf(this.accessors[integerOf(index, this.accessors.length)]);
    if (accessor['bufferView'] === undefined && (draco || accessor['sparse'] === undefined)) throw draco ? compressedWith('Draco') : parseFailed();
    const componentType = accessor['componentType'];
    if (accessor['type'] !== type || typeof componentType !== 'number' || !componentTypes.includes(componentType)) throw parseFailed();
    // A null is not an absent property: only undefined takes a default.
    const normalized = accessor['normalized'] === undefined ? false : accessor['normalized'];
    if (typeof normalized !== 'boolean') throw parseFailed();
    const count = integerOf(accessor['count']);
    const elementBytes = (COMPONENT_BYTES.get(componentType) ?? 0) * (COMPONENTS[type] ?? 1);

    let [offset, stride] = [-1, elementBytes];
    if (accessor['bufferView'] !== undefined) {
      const accessorOffset = accessor['byteOffset'] === undefined ? 0 : integerOf(accessor['byteOffset']);
      const range = this.bufferView(accessor['bufferView']);
      if (range.stride !== undefined) stride = integerOf(range.stride, MAX_STRIDE + 1);
      if (stride < elementBytes) throw parseFailed();
      // The products and sums are exact or far over any file's length.
      if (count > 0 && accessorOffset + stride * (count - 1) + elementBytes > range.length) throw parseFailed();
      offset = this.binStart + range.offset + accessorOffset;
    }
    if (accessor['sparse'] === undefined) return { offset, stride, count, componentType, normalized, sparse: null };

    // Only the entries are in the file: with no bufferView nothing stands behind `count` (the caller counts it).
    const part = objectOf(accessor['sparse']);
    const entries = integerOf(part['count'], count + 1);
    const indexType = objectOf(part['indices'])['componentType'];
    if (typeof indexType !== 'number' || !INDEX_TYPES.includes(indexType)) throw parseFailed();
    const indices = this.sparseRange(part['indices'], entries, COMPONENT_BYTES.get(indexType) ?? 0);
    const values = this.sparseRange(part['values'], entries, elementBytes);
    return { offset, stride, count, componentType, normalized, sparse: { count: entries, indices, indexType, values } };
  }

  /** The `count` of any accessor, whatever it holds. */
  countOf(index: unknown): number {
    return integerOf(objectOf(this.accessors[integerOf(index, this.accessors.length)])['count']);
  }

  /** For the notes: whether the value names a mesh. */
  isMesh(value: unknown): boolean {
    return whole(value, this.meshes.length);
  }

  /** The mesh's plan, made on its first use: every node instancing it shares the work. */
  async plan(index: unknown, pace: Pace): Promise<MeshPlan> {
    const meshIndex = integerOf(index, this.meshes.length);
    const known = this.plans.get(meshIndex);
    if (known) return known;
    const mesh = objectOf(this.meshes[meshIndex]);
    if (!Array.isArray(mesh['primitives'])) throw parseFailed();
    const plan: MeshPlan = { name: mesh['name'], positions: [], primitives: [], vertices: 0, triangles: 0, morphs: false, weighted: false };
    const slots = new Map<number, number>(); // POSITION accessor → its place in plan.positions
    let work = 0;
    for (const item of mesh['primitives'] as unknown[]) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      const primitive = objectOf(item);
      const mode = primitive['mode'] === undefined ? TRIANGLES : integerOf(primitive['mode'], TRIANGLE_FAN + 1);
      const attributes = objectOf(primitive['attributes']);
      // Points and lines, and a primitive without positions, have no triangles. Their accessors are not looked at.
      if (attributes['POSITION'] === undefined) continue;
      if (mode < TRIANGLES) {
        if (mode === POINTS) this.points = true;
        else this.lines = true;
        continue;
      }
      const draco = hasExtension(primitive, DRACO);
      const accessor = integerOf(attributes['POSITION'], this.accessors.length);
      let position = this.positionViews.get(accessor);
      if (!position) {
        position = this.view(accessor, 'VEC3', POSITION_TYPES, draco);
        this.positionViews.set(accessor, position);
      }
      const indices = primitive['indices'] === undefined ? null : this.view(primitive['indices'], 'SCALAR', INDEX_TYPES, draco);
      const corners = indices ? indices.count : position.count;
      if (mode === TRIANGLES && corners % 3 !== 0) throw parseFailed();
      const triangles = mode === TRIANGLES ? corners / 3 : Math.max(0, corners - 2);
      if (triangles === 0) {
        // A strip or a fan of one or two corners (a list has none here).
        if (corners > 0) this.shortStrips++;
        continue;
      }
      const targets: unknown = primitive['targets'];
      if (!plan.morphs && Array.isArray(targets)) {
        for (let t = 0; t < targets.length; t++) {
          if ((work++ & PACE_MASK) === 0) await pace();
          if (soft(targets[t])?.['POSITION'] === undefined) continue;
          plan.morphs = true;
          break;
        }
      }
      let slot = slots.get(accessor);
      if (slot === undefined) {
        slot = plan.positions.length;
        slots.set(accessor, slot);
        plan.positions.push(position);
        plan.vertices += position.count;
      }
      plan.primitives.push({ mode, slot, indices, triangles });
      plan.triangles += triangles;
    }
    if (plan.morphs) plan.weighted = await switchedOn(mesh['weights'], pace);
    this.plans.set(meshIndex, plan);
    return plan;
  }
}

/** The file's JSON and the range of its BIN chunk (length −1 when it has none). */
function readContainer(bytes: Uint8Array, data: DataView): { root: Json; binStart: number; binLength: number } {
  if (bytes.length < HEADER_BYTES || !matchesAt(bytes, 'glTF', 0)) throw parseFailed({ offset: 0 });
  if (data.getUint32(4, true) !== 2) throw parseFailed({ offset: 4 });
  const length = data.getUint32(8, true);
  if (length > bytes.length) throw parseFailed({ offset: 8 });
  let json: [start: number, end: number] | null = null;
  let [binStart, binLength] = [0, -1];
  // Bytes past the declared length are ignored.
  for (let offset = HEADER_BYTES; offset < length; ) {
    if (offset + CHUNK_HEADER_BYTES > length) throw parseFailed({ offset });
    const chunkLength = data.getUint32(offset, true);
    const type = data.getUint32(offset + 4, true);
    const start = offset + CHUNK_HEADER_BYTES;
    if (start + chunkLength > length) throw parseFailed({ offset });
    if (json === null) {
      if (type !== JSON_CHUNK) throw parseFailed({ offset });
      if (chunkLength > MAX_JSON_BYTES) throw overJson(chunkLength, MAX_JSON_BYTES);
      json = [start, start + chunkLength];
    } else if (type === BIN_CHUNK && binLength < 0) {
      [binStart, binLength] = [start, chunkLength];
    }
    offset = start + chunkLength;
  }
  if (json === null) throw parseFailed({ offset: HEADER_BYTES });
  let root: unknown;
  try {
    root = JSON.parse(textOf(bytes, json[0], json[1]));
  } catch {
    // A syntax error, or the engine's stack or string limit.
    throw parseFailed({ offset: json[0] });
  }
  return { root: objectOf(root), binStart, binLength };
}

/** The scene's root nodes; with no scenes, the nodes that are no node's child. */
async function rootNodes(root: Json, nodes: unknown[], pace: Pace): Promise<number[]> {
  const scenes = arrayOf(root['scenes']);
  let work = 0;
  const roots: number[] = [];
  if (scenes.length > 0 || root['scene'] !== undefined) {
    const scene = objectOf(scenes[root['scene'] === undefined ? 0 : integerOf(root['scene'], scenes.length)]);
    for (const node of arrayOf(scene['nodes'])) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      roots.push(integerOf(node, nodes.length));
    }
    return roots;
  }
  const isChild = new Uint8Array(nodes.length);
  for (const node of nodes) {
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    for (const child of arrayOf(objectOf(node)['children'])) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      isChild[integerOf(child, nodes.length)] = 1;
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    if (isChild[i] === 0) roots.push(i);
  }
  return roots;
}

/**
 * The node's `EXT_mesh_gpu_instancing`, or null without it: TRANSLATION, ROTATION and SCALE are
 * read, any other attribute for its count only. All must have one count; an object that lists
 * none is malformed.
 */
function copiesOf(node: Json, gltf: Gltf): Copies | null {
  if (!hasExtension(node, INSTANCING)) return null;
  const attributes = objectOf(objectOf(objectOf(node['extensions'])[INSTANCING])['attributes']);
  const copies: Copies = { count: -1, translation: null, rotation: null, scale: null };
  for (const [name, accessor] of Object.entries(attributes)) {
    let count: number;
    if (name === 'TRANSLATION') count = (copies.translation = gltf.view(accessor, 'VEC3', FLOAT_ONLY, false)).count;
    else if (name === 'SCALE') count = (copies.scale = gltf.view(accessor, 'VEC3', FLOAT_ONLY, false)).count;
    else if (name === 'ROTATION') {
      const rotation = gltf.view(accessor, 'VEC4', ROTATION_TYPES, false);
      if (rotation.componentType !== FLOAT && !rotation.normalized) throw parseFailed();
      copies.rotation = rotation;
      count = rotation.count;
    } else count = gltf.countOf(accessor);
    if (copies.count !== -1 && count !== copies.count) throw parseFailed();
    copies.count = count;
  }
  if (copies.count === -1) throw parseFailed();
  return copies;
}

/**
 * The extensions `lists` name that are neither read nor passed over, as a note; what is no list is
 * passed over. Paced every `PACE_EVERY` entries, and those taken in one go: a list can hold tens of millions.
 */
async function unreadExtensions(lists: readonly unknown[], pace: Pace): Promise<Extract<ImportNote, { kind: 'extensions' }> | null> {
  const unread = new UnreadNames(KNOWN_EXTENSIONS);
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (let from = 0; from < list.length; from += PACE_EVERY) {
      await pace();
      if (unread.take(list, from, Math.min(list.length, from + PACE_EVERY))) return unread.note();
    }
  }
  return unread.note();
}

/** One byte a node, 1 where an animation channel targets it; null when no channel names a node. */
async function animatedNodes(root: Json, nodeCount: number, pace: Pace): Promise<Uint8Array | null> {
  const animations: unknown = root['animations'];
  if (!Array.isArray(animations)) return null;
  let marks: Uint8Array | null = null;
  let work = 0;
  for (let a = 0; a < animations.length; a++) {
    if ((work++ & PACE_MASK) === 0) await pace();
    const channels = soft(animations[a])?.['channels'];
    if (!Array.isArray(channels)) continue;
    for (let c = 0; c < channels.length; c++) {
      if ((work++ & PACE_MASK) === 0) await pace();
      const node = soft(soft(channels[c])?.['target'])?.['node'];
      if (!whole(node, nodeCount)) continue;
      marks ??= new Uint8Array(nodeCount);
      marks[node] = 1;
    }
  }
  return marks;
}

/**
 * Whether a scene other than `read` reaches a node with a mesh that the read scene did not reach.
 * `reached` is 1 where the read scene's walk went; this walk marks 2, so a node is entered once
 * whatever the scenes share, and stops at the first such node.
 */
async function otherSceneHasMesh(scenes: unknown[], read: unknown, gltf: Gltf, reached: Uint8Array, pace: Pace): Promise<boolean> {
  const { nodes } = gltf;
  const pending: number[] = [];
  let work = 0;
  for (let s = 0; s < scenes.length; s++) {
    if ((work++ & PACE_MASK) === 0) await pace();
    if (s === read) continue;
    // The scene's roots, then the children of each node entered: one that names no node, or a node reached before, is passed over.
    let from: unknown = soft(scenes[s])?.['nodes'];
    for (;;) {
      if (Array.isArray(from)) {
        for (let i = 0; i < from.length; i++) {
          if ((work++ & PACE_MASK) === 0) await pace();
          const index: unknown = from[i];
          if (!whole(index, nodes.length) || reached[index] !== 0) continue;
          reached[index] = 2;
          pending.push(index);
        }
      }
      const index = pending.pop();
      if (index === undefined) break;
      if ((work++ & PACE_MASK) === 0) await pace();
      const node = soft(nodes[index]);
      if (node && gltf.isMesh(node['mesh'])) return true;
      from = node?.['children'];
    }
  }
  return false;
}

export async function parseGlb(
  bytes: Uint8Array,
  maxTriangles: number,
  pace: Pace,
  memory: MemoryRule = { bytes: MEMORY.floorBytes },
): Promise<ParseResult> {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { root, binStart, binLength } = readContainer(bytes, data);
  const required = arrayOf(root['extensionsRequired']);
  if (required.includes(DRACO)) throw compressedWith('Draco');
  if (required.includes(MESHOPT)) throw compressedWith('meshopt');
  try {
    return await readScene(bytes, data, root, binStart, binLength, maxTriangles, pace, memory);
  } catch (error) {
    // A file that could not be parsed and has no words of its own: when it requires an extension
    // that is not read, the refusal names it. One paced scan of one list, after the refusal.
    if (!(error instanceof AppError) || error.code !== 'parse-failed' || error.detail?.['say'] !== undefined) throw error;
    const unread = await unreadExtensions([required], pace);
    throw unread ? needsUnread(error, unread) : error;
  }
}

/** The scene of a container that is not refused as compressed. */
async function readScene(
  bytes: Uint8Array,
  data: DataView,
  root: Json,
  binStart: number,
  binLength: number,
  maxTriangles: number,
  pace: Pace,
  memory: MemoryRule,
): Promise<ParseResult> {
  const extensions = await unreadExtensions([root['extensionsUsed'], root['extensionsRequired']], pace);
  const gltf = new Gltf(root, binStart, binLength);
  const { nodes } = gltf;
  const animated = await animatedNodes(root, nodes.length, pace);
  // What the notes say of the nodes that give a body.
  let [rig, shapeKeys, animation] = [false, false, false];

  // First pass: walk the scene and count, before any output array exists. A node enters the
  // stack once (a second reach is a cycle or a shared child), so the walk ends within the node count.
  const instances: Instance[] = [];
  let [vertices, triangles] = [0, 0];
  const reached = new Uint8Array(nodes.length);
  // The pending nodes, each with its parent's world matrix: a node without a transform shares its parent's.
  // And with whether an animation channel targets a node above it.
  const pending: number[] = [];
  const parents: Mat4[] = [];
  const moved: boolean[] = [];
  const enter = (node: number, parent: Mat4, parentMoves: boolean): void => {
    if (reached[node] !== 0) throw parseFailed({ node });
    reached[node] = 1;
    pending.push(node);
    parents.push(parent);
    moved.push(parentMoves);
  };
  const roots = await rootNodes(root, nodes, pace);
  // Pushed in reverse, so that nodes are visited, and bodies numbered, in the order the file lists them.
  for (let i = roots.length - 1; i >= 0; i--) enter(roots[i] ?? 0, IDENTITY, false);
  let work = 0;
  for (;;) {
    const index = pending.pop();
    const parent = parents.pop();
    const moves = moved.pop() === true || animated?.[index ?? 0] === 1;
    if (index === undefined || parent === undefined) break;
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    const node = objectOf(nodes[index]);
    const local = localMatrix(node);
    const world = local ? multiply(parent, local) : parent;
    const children = arrayOf(node['children']);
    for (let i = children.length - 1; i >= 0; i--) enter(integerOf(children[i], nodes.length), world, moves);
    if (node['mesh'] === undefined) continue;
    const plan = await gltf.plan(node['mesh'], pace);
    if (plan.triangles === 0) continue;
    const copies = copiesOf(node, gltf);
    // Counted by arithmetic: exact, or far over every limit. No copy is no body.
    const n = copies ? copies.count : 1;
    if (n === 0) continue;
    triangles += n * plan.triangles;
    vertices += n * plan.vertices;
    if (triangles > maxTriangles) throw overTriangles(maxTriangles);
    if (instances.length >= MAX_BODIES) throw overBodies(instances.length + 1, MAX_BODIES);
    const name = [node['name'], plan.name].find((n) => typeof n === 'string' && n !== '');
    instances.push({ name: typeof name === 'string' ? name : `Body ${instances.length + 1}`, toModel: multiply(TO_MODEL, world), plan, copies });
    // The node gives a body. Its transform above is applied as written, with a skin or without.
    if (typeof node['skin'] === 'number') rig = true;
    if (moves) animation = true;
    // The node's own weights stand for the mesh's.
    if (plan.morphs && !shapeKeys) shapeKeys = Array.isArray(node['weights']) ? await switchedOn(node['weights'], pace) : plan.weighted;
  }

  // With the whole file's counts: a sparse accessor's count, and a copy's, have no bytes behind them.
  refuseOverMemory(memory, bytes.length, triangles, vertices);

  const notes: ImportNote[] = [];
  if (gltf.shortStrips > 0) notes.push({ kind: 'short-faces', count: gltf.shortStrips });
  if (gltf.lines || gltf.points) notes.push({ kind: 'lines', lines: gltf.lines, points: gltf.points });
  // With no `scenes` every root was read; with one there is no other.
  const scenes = root['scenes'];
  if (Array.isArray(scenes) && scenes.length > 1 && (await otherSceneHasMesh(scenes as unknown[], root['scene'] ?? 0, gltf, reached, pace))) notes.push({ kind: 'scenes' });
  if (rig) notes.push({ kind: 'rig' });
  if (shapeKeys) notes.push({ kind: 'shape-keys' });
  if (animation) notes.push({ kind: 'animation' });
  if (extensions) notes.push(extensions);

  // Second pass: copy. Every range was checked against the BIN chunk when its accessor was resolved.
  const positions = new Float32Array(3 * vertices);
  const indices = new Uint32Array(3 * triangles);
  const bodies: Body[] = [];
  // A bad vertex (a non-finite coordinate) is NaN, 0, 0 until the end, then 0, 0, 0.
  let bad = 0;
  const scratch = new Float64Array(3 * PACE_EVERY);
  const [translation, rotation, scale] = [new Float64Array(3), new Float64Array(4), new Float64Array(3)];
  let [vertex, corner] = [0, 0];
  // A primitive's sparse index list is read out once, forward (a strip, a fan and a mirrored list do not read
  // forward), and kept for its other nodes and copies. By primitive: two that share the accessor are each read out.
  const readOuts = new Map<View, Uint32Array>();
  const readOut = async (view: View): Promise<Uint32Array> => {
    let out = readOuts.get(view);
    if (out) return out;
    out = new Uint32Array(view.count);
    // An index is read as the integer it is, whatever `normalized` says: the list read from the file is.
    const fill = elementsOf(data, { ...view, normalized: false }, 1);
    for (let done = 0; done < view.count; ) {
      await pace();
      const n = Math.min(PACE_EVERY, view.count - done);
      fill(done, n, scratch);
      out.set(scratch.subarray(0, n), done);
      done += n;
    }
    readOuts.set(view, out);
    return out;
  };
  for (const { name, toModel: atNode, plan, copies } of instances) {
    const count = copies ? copies.count : 1;
    const body = newBody(name, corner / 3, count * plan.triangles);
    bodies.push(body);
    // An attribute the extension does not list is the identity; each is read forward, copy by copy.
    const translations = copies?.translation ? elementsOf(data, copies.translation, 3) : null;
    const rotations = copies?.rotation ? elementsOf(data, copies.rotation, 4) : null;
    const scales = copies?.scale ? elementsOf(data, copies.scale, 3) : null;
    for (let copy = 0; copy < count; copy++) {
      translations?.(copy, 1, translation);
      rotations?.(copy, 1, rotation);
      scales?.(copy, 1, scale);
      const toModel = copies ? multiply(atNode, trs(translations ? translation : undefined, rotations ? rotation : undefined, scales ? scale : undefined)) : atNode;
      const bases: number[] = [];
      for (const view of plan.positions) {
        bases.push(vertex);
        // From its first element for every copy: the cursor over a sparse accessor's indices starts again.
        const fill = elementsOf(data, view, 3);
        for (let done = 0; done < view.count; ) {
          await pace();
          const n = Math.min(PACE_EVERY, view.count - done);
          fill(done, n, scratch);
          transformPoints(toModel, scratch.subarray(0, 3 * n), positions, 3 * vertex);
          for (let i = 3 * vertex; i < 3 * (vertex + n); i += 3) {
            if (Number.isFinite(positions[i]) && Number.isFinite(positions[i + 1]) && Number.isFinite(positions[i + 2])) continue;
            bad++;
            positions.fill(0, i, i + 3);
            positions[i] = Number.NaN;
          }
          vertex += n;
          done += n;
        }
      }
      // A mirroring transform turns the triangles inside out: swap two corners to keep them outward.
      const mirrored = det3(toModel) < 0;
      for (const primitive of plan.primitives) {
        const { mode, indices: view } = primitive;
        const position = plan.positions[primitive.slot];
        const base = bases[primitive.slot];
        if (position === undefined || base === undefined) throw parseFailed();
        const read = view ? componentReader(data, view.componentType, false) : null;
        const list = view?.sparse ? await readOut(view) : null;
        const vertexAt = (k: number): number => {
          if (!view || !read) return base + k;
          const v = list ? (list[k] ?? 0) : read(view.offset + k * view.stride);
          if (v >= position.count) throw parseFailed(list ? {} : { offset: view.offset + k * view.stride });
          return base + v;
        };
        for (let t = 0; t < primitive.triangles; t++) {
          if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
          // Triangle t of a list, a strip (its odd triangles are wound the other way) and a fan.
          const a = mode === TRIANGLES ? 3 * t : mode === TRIANGLE_STRIP ? t : t + 1;
          const b = mode === TRIANGLES ? 3 * t + 1 : mode === TRIANGLE_STRIP ? t + 1 + (t & 1) : t + 2;
          const c = mode === TRIANGLES ? 3 * t + 2 : mode === TRIANGLE_STRIP ? t + 2 - (t & 1) : 0;
          indices[corner] = vertexAt(a);
          indices[corner + 1] = vertexAt(mirrored ? c : b);
          indices[corner + 2] = vertexAt(mirrored ? b : c);
          corner += 3;
        }
      }
    }
  }

  let nanDropped = 0;
  let kept: Uint32Array = indices;
  if (bad > 0) {
    kept = dropTriangles(indices, bodies, { has: (v) => Number.isNaN(positions[3 * v]) });
    nanDropped = (indices.length - kept.length) / 3;
    for (let i = 0; i < positions.length; i += 3) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      if (Number.isNaN(positions[i])) positions[i] = 0;
    }
  }
  const nonEmpty = bodies.filter((b) => b.triCount > 0);
  return { mesh: meshWithBodies(positions, kept, nonEmpty), bodies: nonEmpty, declaredUnit: 'm', scaleToMm: 1000, nanDropped, notes };
}
