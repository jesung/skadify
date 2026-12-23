// Binary glTF 2.0 (DESIGN §6.1): the JSON chunk and the BIN chunk, the triangles of every mesh the
// scene's nodes reach, each node's world transform baked in, then the model frame of §5 (Z up,
// mm). One body per mesh-bearing node. Only the file's own BIN chunk is read: a buffer with a
// `uri` is refused, never fetched. Materials, skins, morph targets and animations are not applied.
import { det3, fromBasis, multiply, transformPoints } from '../geom/mat4';
import { PACE_EVERY, type Pace } from '../geom/pace';
import type { Body, Mat4, Vec3 } from '../geom/types';
import { AppError } from '../rpc/protocol';
import { dropTriangles, matchesAt, MAX_BODIES, meshWithBodies, newBody, parseFailed, textOf, tooLarge, type ParseResult } from './common';

const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
// Chunk types, little-endian: 'JSON' and 'BIN\0'.
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const MAX_JSON_BYTES = 64_000_000;
const DRACO = 'KHR_draco_mesh_compression';
const MESHOPT = 'EXT_meshopt_compression';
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
/** The largest `byteStride` glTF allows. */
const MAX_STRIDE = 252;
const TRIANGLES = 4;
const TRIANGLE_STRIP = 5;
const TRIANGLE_FAN = 6;
/** glTF (Y up, metres) to the model frame (Z up, mm): x' = x, y' = −z, z' = y, × 1000 (§5). */
const TO_MODEL = fromBasis([1000, 0, 0], [0, 0, 1000], [0, -1000, 0], [0, 0, 0]);
const IDENTITY = fromBasis([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]);

type Json = Record<string, unknown>;

/** An accessor's elements in the file: element i is at `offset + i · stride` of the whole file. */
interface View {
  offset: number;
  stride: number;
  count: number;
  componentType: number;
  normalized: boolean;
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
}

interface Instance {
  name: string;
  /** Mesh coordinates to the model frame in mm. */
  toModel: Mat4;
  plan: MeshPlan;
}

function compressed(): AppError {
  return new AppError('compressed-glb', 'The GLB is Draco or meshopt compressed.');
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

  constructor(root: Json, binStart: number, binLength: number) {
    this.nodes = arrayOf(root['nodes']);
    this.meshes = arrayOf(root['meshes']);
    this.accessors = arrayOf(root['accessors']);
    this.bufferViews = arrayOf(root['bufferViews']);
    this.buffers = arrayOf(root['buffers']);
    this.binStart = binStart;
    this.binLength = binLength;
  }

  /**
   * The accessor's range, checked against the BIN chunk. `draco` is whether the primitive carries
   * the Draco extension: its accessors then have no bufferView, the data being in the extension.
   */
  private view(index: unknown, type: string, componentTypes: readonly number[], draco: boolean): View {
    const accessor = objectOf(this.accessors[integerOf(index, this.accessors.length)]);
    if (accessor['bufferView'] === undefined) throw draco ? compressed() : parseFailed();
    if (accessor['sparse'] !== undefined) throw parseFailed();
    const componentType = accessor['componentType'];
    if (accessor['type'] !== type || typeof componentType !== 'number' || !componentTypes.includes(componentType)) throw parseFailed();
    // A null is not an absent property: only undefined takes a default.
    const normalized = accessor['normalized'] === undefined ? false : accessor['normalized'];
    if (typeof normalized !== 'boolean') throw parseFailed();
    const count = integerOf(accessor['count']);
    const accessorOffset = accessor['byteOffset'] === undefined ? 0 : integerOf(accessor['byteOffset']);

    const bufferView = objectOf(this.bufferViews[integerOf(accessor['bufferView'], this.bufferViews.length)]);
    // Before the buffer check: a meshopt fallback buffer is one this reader refuses, and the file is compressed.
    if (hasExtension(bufferView, MESHOPT)) throw compressed();
    // Buffer 0 without a uri is the BIN chunk; any other buffer's data is outside the file.
    if (integerOf(bufferView['buffer'], this.buffers.length) !== 0 || this.binLength < 0) throw parseFailed();
    if (objectOf(this.buffers[0])['uri'] !== undefined) throw parseFailed();
    const viewOffset = bufferView['byteOffset'] === undefined ? 0 : integerOf(bufferView['byteOffset']);
    const viewLength = integerOf(bufferView['byteLength']);
    if (viewOffset + viewLength > this.binLength) throw parseFailed();
    const elementBytes = (COMPONENT_BYTES.get(componentType) ?? 0) * (type === 'VEC3' ? 3 : 1);
    const stride = bufferView['byteStride'] === undefined ? elementBytes : integerOf(bufferView['byteStride'], MAX_STRIDE + 1);
    if (stride < elementBytes) throw parseFailed();
    // The products and sums are exact or far over any file's length.
    if (count > 0 && accessorOffset + stride * (count - 1) + elementBytes > viewLength) throw parseFailed();
    return { offset: this.binStart + viewOffset + accessorOffset, stride, count, componentType, normalized };
  }

  /** The mesh's plan, made on its first use: every node instancing it shares the work. */
  async plan(index: unknown, pace: Pace): Promise<MeshPlan> {
    const meshIndex = integerOf(index, this.meshes.length);
    const known = this.plans.get(meshIndex);
    if (known) return known;
    const mesh = objectOf(this.meshes[meshIndex]);
    if (!Array.isArray(mesh['primitives'])) throw parseFailed();
    const plan: MeshPlan = { name: mesh['name'], positions: [], primitives: [], vertices: 0, triangles: 0 };
    const slots = new Map<number, number>(); // POSITION accessor → its place in plan.positions
    let work = 0;
    for (const item of mesh['primitives'] as unknown[]) {
      if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
      const primitive = objectOf(item);
      const mode = primitive['mode'] === undefined ? TRIANGLES : integerOf(primitive['mode'], TRIANGLE_FAN + 1);
      const attributes = objectOf(primitive['attributes']);
      // Points and lines, and a primitive without positions, have no triangles.
      if (mode < TRIANGLES || attributes['POSITION'] === undefined) continue;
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
      if (triangles === 0) continue;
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
      if (chunkLength > MAX_JSON_BYTES) throw tooLarge({ jsonBytes: chunkLength, limit: MAX_JSON_BYTES });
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

export async function parseGlb(bytes: Uint8Array, maxTriangles: number, pace: Pace): Promise<ParseResult> {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { root, binStart, binLength } = readContainer(bytes, data);
  const required = arrayOf(root['extensionsRequired']);
  if (required.includes(DRACO) || required.includes(MESHOPT)) throw compressed();
  const gltf = new Gltf(root, binStart, binLength);
  const { nodes } = gltf;

  // First pass: walk the scene and count, before any output array exists. A node enters the
  // stack once (a second reach is a cycle or a shared child), so the walk ends within the node count.
  const instances: Instance[] = [];
  let [vertices, triangles] = [0, 0];
  const reached = new Uint8Array(nodes.length);
  // The pending nodes, each with its parent's world matrix: a node without a transform shares its parent's.
  const pending: number[] = [];
  const parents: Mat4[] = [];
  const enter = (node: number, parent: Mat4): void => {
    if (reached[node] !== 0) throw parseFailed({ node });
    reached[node] = 1;
    pending.push(node);
    parents.push(parent);
  };
  const roots = await rootNodes(root, nodes, pace);
  // Pushed in reverse, so that nodes are visited, and bodies numbered, in the order the file lists them.
  for (let i = roots.length - 1; i >= 0; i--) enter(roots[i] ?? 0, IDENTITY);
  let work = 0;
  for (;;) {
    const index = pending.pop();
    const parent = parents.pop();
    if (index === undefined || parent === undefined) break;
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    const node = objectOf(nodes[index]);
    const local = localMatrix(node);
    const world = local ? multiply(parent, local) : parent;
    const children = arrayOf(node['children']);
    for (let i = children.length - 1; i >= 0; i--) enter(integerOf(children[i], nodes.length), world);
    if (node['mesh'] === undefined) continue;
    const plan = await gltf.plan(node['mesh'], pace);
    if (plan.triangles === 0) continue;
    triangles += plan.triangles;
    vertices += plan.vertices;
    if (triangles > maxTriangles) throw tooLarge({ limit: maxTriangles });
    if (vertices > 3 * maxTriangles) throw tooLarge({ vertices, limit: 3 * maxTriangles });
    if (instances.length >= MAX_BODIES) throw tooLarge({ bodies: instances.length + 1, limit: MAX_BODIES });
    const name = [node['name'], plan.name].find((n) => typeof n === 'string' && n !== '');
    instances.push({ name: typeof name === 'string' ? name : `Body ${instances.length + 1}`, toModel: multiply(TO_MODEL, world), plan });
  }

  // Second pass: copy. Every range was checked against the BIN chunk when its accessor was resolved.
  const positions = new Float32Array(3 * vertices);
  const indices = new Uint32Array(3 * triangles);
  const bodies: Body[] = [];
  // Vertices with a non-finite coordinate, stored as 0; made when the first is met.
  let bad: Uint8Array | null = null;
  const scratch = new Float64Array(3 * PACE_EVERY);
  let [vertex, corner] = [0, 0];
  for (const { name, toModel, plan } of instances) {
    const bases: number[] = [];
    for (const view of plan.positions) {
      bases.push(vertex);
      const read = componentReader(data, view.componentType, view.normalized);
      const componentBytes = COMPONENT_BYTES.get(view.componentType) ?? 0;
      for (let done = 0; done < view.count; ) {
        await pace();
        const n = Math.min(PACE_EVERY, view.count - done);
        for (let i = 0; i < n; i++) {
          const at = view.offset + (done + i) * view.stride;
          scratch[3 * i] = read(at);
          scratch[3 * i + 1] = read(at + componentBytes);
          scratch[3 * i + 2] = read(at + 2 * componentBytes);
        }
        transformPoints(toModel, scratch.subarray(0, 3 * n), positions, 3 * vertex);
        for (let i = 3 * vertex; i < 3 * (vertex + n); i += 3) {
          if (Number.isFinite(positions[i]) && Number.isFinite(positions[i + 1]) && Number.isFinite(positions[i + 2])) continue;
          bad ??= new Uint8Array(vertices);
          bad[i / 3] = 1;
          positions.fill(0, i, i + 3);
        }
        vertex += n;
        done += n;
      }
    }
    // A mirroring transform turns the triangles inside out: swap two corners to keep them outward.
    const mirrored = det3(toModel) < 0;
    const body = newBody(name, corner / 3, plan.triangles);
    bodies.push(body);
    for (const primitive of plan.primitives) {
      const { mode, indices: view } = primitive;
      const position = plan.positions[primitive.slot];
      const base = bases[primitive.slot];
      if (position === undefined || base === undefined) throw parseFailed();
      const read = view ? componentReader(data, view.componentType, false) : null;
      const vertexAt = (k: number): number => {
        if (!view || !read) return base + k;
        const v = read(view.offset + k * view.stride);
        if (v >= position.count) throw parseFailed({ offset: view.offset + k * view.stride });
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

  let nanDropped = 0;
  let kept: Uint32Array = indices;
  if (bad) {
    const flags = bad;
    kept = dropTriangles(indices, bodies, { has: (v) => flags[v] === 1 });
    nanDropped = (indices.length - kept.length) / 3;
  }
  const nonEmpty = bodies.filter((b) => b.triCount > 0);
  return { mesh: meshWithBodies(positions, kept, nonEmpty), bodies: nonEmpty, declaredUnit: 'm', scaleToMm: 1000, nanDropped };
}
