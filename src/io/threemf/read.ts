// Core 3MF and the production extension's parts (DESIGN §6.1): meshes, components, build items,
// transforms and `unit` of the root model part, and the objects that its `p:path` references name
// in other model parts. Each build item becomes one body, its instances baked into the model
// frame in mm. Nothing of the archive outlives the call.
import { unzipSync, type UnzipFileFilter, type UnzipFileInfo, type Unzipped } from 'fflate';
import { det3, from3mf, multiply, multiply3mfInto, scale, transformPoints } from '../../geom/mat4';
import { PACE_EVERY, type Pace } from '../../geom/pace';
import type { Body, Mat4, Unit } from '../../geom/types';
import { AppError } from '../../rpc/protocol';
import {
  float64Builder,
  floatBuilder,
  MAX_BODIES,
  meshWithBodies,
  newBody,
  parseFailed,
  readCoordinate,
  tooLarge,
  uintBuilder,
  type ParseResult,
} from '../common';
import type { Limits } from '../limits';
import { UNIT_SCALE } from '../units';
import { scanXml, type XmlAttrs } from './xmlscan';

// The 3D model relationship type and the production namespace, matched by their scheme-less
// tails so no URL enters the bundle.
const MODEL_TYPE = '/3dmanufacturing/2013/01/3dmodel';
const PRODUCTION_NS = '/3dmanufacturing/production/2015/06';
const MODEL_TAGS = new Set(['model', 'object', 'mesh', 'vertex', 'triangle', 'components', 'component', 'build', 'item']);
const UNITS = new Map<string, readonly [Unit, number]>([
  ['micron', ['micron', UNIT_SCALE.micron]],
  ['millimeter', ['mm', UNIT_SCALE.mm]],
  ['centimeter', ['cm', UNIT_SCALE.cm]],
  ['inch', ['inch', UNIT_SCALE.inch]],
  ['foot', ['foot', UNIT_SCALE.foot]],
  ['meter', ['m', UNIT_SCALE.m]],
]);
/** Deeper component nesting is taken for a cycle, which the specification forbids. */
const MAX_DEPTH = 32;
/** A zip entry name is at most 65,535 bytes, each written in a part name as at most three characters (`%XX`). */
const MAX_PART_NAME = 3 * 0xffff + 1;
/** More `requiredextensions` tokens than this is a malformed file: 3MF defines a handful of extensions. */
const MAX_EXTENSIONS = 64;
const AXES = ['x', 'y', 'z'];
const CORNERS = ['v1', 'v2', 'v3'];
/** The twelve numbers of an absent `transform`. */
const IDENTITY: readonly number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

const due = (i: number): boolean => (i & (PACE_EVERY - 1)) === 0;

/**
 * References to objects (components, or build items), stored flat because a part can hold
 * millions: reference r names object `ids[r]` of part `parts[r]` (0 the root, k the k-th part
 * the root names) through the 3MF transform `transforms[12r, 12r + 12)`.
 */
interface Refs {
  ids: Float64Array;
  parts: Uint32Array;
  transforms: Float64Array;
}

interface MeshPart {
  positions: Float32Array; // a non-finite coordinate is stored as 0 and its vertex marked bad
  bad: Uint8Array | null;
  triangles: Uint32Array;
}

interface ModelObject {
  name: string; // trimmed, possibly empty
  mesh: MeshPart | null;
  /** Its components are the part's components [componentStart, componentEnd). */
  componentStart: number;
  componentEnd: number;
}

/** One model part. Only the root's items are read; the root's unit applies to every part. */
interface ModelDoc {
  unit: readonly [Unit, number];
  objects: Map<number, ModelObject>;
  components: Refs;
  items: Refs;
}

export async function parse3mf(
  bytes: Uint8Array,
  limits: Pick<Limits, 'maxTriangles' | 'maxUnzippedBytes'>,
  pace: Pace,
): Promise<ParseResult> {
  const budget = new Budget(limits);
  const { entries, root } = await rootTarget(bytes, limits.maxUnzippedBytes, pace);
  // The other parts the root names: entry name → part number, from 1 in order of first mention.
  const parts = new Map<string, number>();
  const rootDoc = await readRoot(bytes, entries, root, parts, budget, pace);
  const docs = [rootDoc, ...(await readParts(bytes, parts, budget, pace))];
  return bake(docs, limits.maxTriangles, pace);
}

/**
 * What the model parts hold together, counted as their tags are read, used or not: components
 * and triangles up to the triangle limit (each component in use adds a triangle), vertices up to
 * three times it, and inflated bytes. Each fails at the first past its limit.
 */
class Budget {
  private readonly limits: Record<'components' | 'triangles' | 'vertices', number>;
  private readonly used = { components: 0, triangles: 0, vertices: 0 };
  private readonly maxBytes: number;
  private bytes = 0;

  constructor({ maxTriangles, maxUnzippedBytes }: Pick<Limits, 'maxTriangles' | 'maxUnzippedBytes'>) {
    this.limits = { components: maxTriangles, triangles: maxTriangles, vertices: 3 * maxTriangles };
    this.maxBytes = maxUnzippedBytes;
  }

  take(tag: 'components' | 'triangles' | 'vertices'): void {
    const limit = this.limits[tag];
    if (++this.used[tag] > limit) throw tooLarge({ [tag]: limit + 1, limit });
  }

  inflate(size: number): void {
    this.bytes += size;
    if (this.bytes > this.maxBytes) throw tooLarge({ bytes: this.bytes, limit: this.maxBytes });
  }
}

/**
 * The bytes fflate allocates for an entry: a stored entry is copied at its compressed size,
 * whatever its declared size, and any number of names can point at one stored entry.
 */
const inflatedSize = ({ compression, size, originalSize }: UnzipFileInfo): number => (compression === 0 ? size : originalSize);

/** The entries `filter` accepts, inflated. An archive fflate cannot read is `parse-failed`. */
function inflate(bytes: Uint8Array, filter: UnzipFileFilter): Unzipped {
  try {
    return unzipSync(bytes, { filter });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw parseFailed();
  }
}

/**
 * Lists the archive and inflates the first `_rels/.rels`, whatever its case (checked alone
 * against the byte limit, uncounted). Returns every entry, lowercased name → the first entry of
 * that name (a central directory can list one name any number of times), and the part name of
 * the first 3D model relationship's target, absolute whether or not it starts with a slash.
 */
async function rootTarget(bytes: Uint8Array, maxUnzippedBytes: number, pace: Pace): Promise<{ entries: Map<string, string>; root: string }> {
  const entries = new Map<string, string>();
  let rels: string | undefined;
  const files = inflate(bytes, (entry) => {
    const key = entry.name.toLowerCase();
    if (!entries.has(key)) entries.set(key, entry.name);
    if (rels !== undefined || key !== '_rels/.rels') return false;
    const size = inflatedSize(entry);
    if (size > maxUnzippedBytes) throw tooLarge({ bytes: size, limit: maxUnzippedBytes });
    rels = entry.name;
    return true;
  });
  const data = rels === undefined ? undefined : files[rels];
  if (!data) throw parseFailed();
  let target: string | undefined;
  await scanXml(
    data,
    new Set(['Relationship']),
    {
      open: (_, attrs) => {
        if (target === undefined && attrs.get('Type')?.endsWith(MODEL_TYPE)) target = attrs.get('Target') ?? '';
      },
      close: () => {},
    },
    pace,
  );
  if (target === undefined) throw parseFailed();
  return { entries, root: partName(target, true) };
}

/**
 * An absolute part name as an entry key: percent-decoded, the leading slash removed, lowercase
 * (part names match case-insensitively). A relative name (read from the root when `fromRoot`, as
 * the root relationship's target is), an empty, `.` or `..` segment, a backslash, a malformed
 * escape or a name longer than any entry's is `parse-failed`; the length is checked first, so an
 * attribute of any size is never decoded or split.
 */
function partName(path: string, fromRoot = false): string {
  if (path.length > MAX_PART_NAME) throw parseFailed();
  let decoded: string;
  try {
    decoded = decodeURIComponent(fromRoot && !path.startsWith('/') ? `/${path}` : path);
  } catch {
    throw parseFailed();
  }
  const name = decoded.slice(1);
  if (!decoded.startsWith('/') || decoded.includes('\\') || name.split('/').some((s) => s === '' || s === '.' || s === '..')) {
    throw parseFailed();
  }
  return name.toLowerCase();
}

/** Inflates the root part (counted) and reads it, numbering the parts its references name. */
async function readRoot(
  bytes: Uint8Array,
  entries: Map<string, string>,
  root: string,
  parts: Map<string, number>,
  budget: Budget,
  pace: Pace,
): Promise<ModelDoc> {
  const entry = entries.get(root);
  if (entry === undefined) throw parseFailed();
  let taken = false;
  const files = inflate(bytes, (info) => {
    if (taken || info.name !== entry) return false;
    budget.inflate(inflatedSize(info));
    taken = true;
    return true;
  });
  const data = files[entry];
  if (!data) throw parseFailed();
  // A part with no entry, or the root itself, fails where it is named.
  const partOf = (path: string): number => {
    const key = partName(path);
    const name = entries.get(key);
    if (name === undefined || key === root) throw parseFailed();
    let part = parts.get(name);
    if (part === undefined) parts.set(name, (part = parts.size + 1));
    return part;
  };
  return readModel(data, 0, partOf, budget, pace);
}

/**
 * Inflates every part the root names in one call, each counted before it is inflated, and reads
 * them in order, dropping each one's bytes as it is read.
 */
async function readParts(bytes: Uint8Array, parts: Map<string, number>, budget: Budget, pace: Pace): Promise<ModelDoc[]> {
  if (parts.size === 0) return [];
  const taken = new Set<string>();
  const files = inflate(bytes, (info) => {
    if (taken.has(info.name) || !parts.has(info.name)) return false;
    budget.inflate(inflatedSize(info));
    taken.add(info.name);
    return true;
  });
  const docs: ModelDoc[] = [];
  for (const [name, part] of parts) {
    const data = files[name];
    if (!data) throw parseFailed();
    delete files[name];
    docs.push(await readModel(data, part, null, budget, pace));
  }
  return docs;
}

function positiveInteger(value: string | undefined): number {
  const text = value?.trim() ?? '';
  const n = Number(text);
  if (!/^\d+$/.test(text) || n === 0 || !Number.isSafeInteger(n)) throw parseFailed();
  return n;
}

/** A `transform`'s twelve finite numbers, or identity's when absent. */
function readTransform(value: string | undefined): readonly number[] {
  if (value === undefined) return IDENTITY;
  // Thirteen tokens at most are split off, however long the value is.
  const tokens = value.trim().split(/\s+/, 13);
  if (tokens.length !== 12) throw parseFailed();
  const numbers = tokens.map((token) => readCoordinate(token, {}));
  if (numbers.some(Number.isNaN)) throw parseFailed();
  return numbers;
}

/** Reference r's transform as a Mat4. */
function transformOf({ transforms }: Refs, r: number): Mat4 {
  return from3mf(transforms.subarray(12 * r, 12 * r + 12));
}

/** Collects `component` or `item` tags as Refs. */
class RefsBuilder {
  private readonly ids = float64Builder();
  private readonly parts = uintBuilder();
  private readonly transforms = float64Builder();

  get length(): number {
    return this.ids.length;
  }

  push(attrs: XmlAttrs, part: number): void {
    this.ids.push(positiveInteger(attrs.get('objectid')));
    this.parts.push(part);
    for (const n of readTransform(attrs.get('transform'))) this.transforms.push(n);
  }

  finish(): Refs {
    return { ids: this.ids.finish(), parts: this.parts.finish(), transforms: this.transforms.finish() };
  }
}

/** One `object` while its tags are being read. */
class ObjectReader {
  readonly id: number;
  private readonly name: string;
  private kind: 'mesh' | 'components' | null = null;
  private readonly positions = floatBuilder();
  private readonly badVertices: number[] = [];
  private readonly triangles = uintBuilder();
  private maxIndex = -1;
  private readonly components: RefsBuilder;
  private readonly componentStart: number;
  private readonly budget: Budget;

  /** `components` collects the components of every object in the part. */
  constructor(attrs: XmlAttrs, components: RefsBuilder, budget: Budget) {
    this.id = positiveInteger(attrs.get('id'));
    this.name = attrs.get('name')?.trim() ?? '';
    this.components = components;
    this.componentStart = components.length;
    this.budget = budget;
  }

  /** An object holds a mesh or components, never both. */
  setKind(kind: 'mesh' | 'components'): void {
    if (this.kind !== null && this.kind !== kind) throw parseFailed({ object: this.id });
    this.kind = kind;
  }

  vertex(attrs: XmlAttrs): void {
    this.setKind('mesh');
    this.budget.take('vertices');
    const vertex = this.positions.length / 3;
    let finite = true;
    for (const axis of AXES) {
      const value = readCoordinate(attrs.get(axis)?.trim() ?? '', { object: this.id });
      finite &&= !Number.isNaN(value);
      this.positions.push(Number.isNaN(value) ? 0 : value);
    }
    if (!finite) this.badVertices.push(vertex);
  }

  triangle(attrs: XmlAttrs): void {
    this.setKind('mesh');
    this.budget.take('triangles');
    for (const corner of CORNERS) {
      const text = attrs.get(corner)?.trim() ?? '';
      if (!/^\d+$/.test(text)) throw parseFailed({ object: this.id });
      const index = Number(text);
      this.maxIndex = Math.max(this.maxIndex, index);
      this.triangles.push(index);
    }
  }

  /** `target` gives the part the component's object is in. */
  component(attrs: XmlAttrs, target: (attrs: XmlAttrs) => number): void {
    this.setKind('components');
    this.budget.take('components');
    this.components.push(attrs, target(attrs));
  }

  finish(): ModelObject {
    const vertices = this.positions.length / 3;
    if (this.maxIndex >= vertices) throw parseFailed({ object: this.id });
    const object: ModelObject = {
      name: this.name,
      mesh: null,
      componentStart: this.componentStart,
      componentEnd: this.components.length,
    };
    if (this.kind !== 'mesh') return object;
    let bad: Uint8Array | null = null;
    if (this.badVertices.length > 0) {
      bad = new Uint8Array(vertices);
      for (const v of this.badVertices) bad[v] = 1;
    }
    return { ...object, mesh: { positions: this.positions.finish(), bad, triangles: this.triangles.finish() } };
  }
}

/**
 * The mesh without the vertices no triangle uses, the triangles renumbered: each instance
 * copies its object's vertices, and only the used ones are bounded by the triangle limit.
 * Paced, as one object can hold millions: `tally` counts the work since the part's scan.
 */
async function withoutUnused(mesh: MeshPart, tally: { work: number }, pace: Pace): Promise<MeshPart> {
  const { positions, bad, triangles } = mesh;
  const count = positions.length / 3;
  const renumber = new Uint32Array(count); // a used vertex's new number + 1; 0 if unused
  for (let i = 0; i < triangles.length; i++) {
    if (due(++tally.work)) await pace();
    renumber[triangles[i] ?? 0] = 1;
  }
  let kept = 0;
  for (let v = 0; v < count; v++) {
    if (due(++tally.work)) await pace();
    if (renumber[v]) renumber[v] = ++kept;
  }
  if (kept === count) return mesh;
  const keptPositions = new Float32Array(3 * kept);
  const keptBad = bad && new Uint8Array(kept);
  for (let v = 0; v < count; v++) {
    if (due(++tally.work)) await pace();
    const k = (renumber[v] ?? 0) - 1;
    if (k < 0) continue;
    for (let c = 0; c < 3; c++) keptPositions[3 * k + c] = positions[3 * v + c] ?? 0;
    if (keptBad) keptBad[k] = bad?.[v] ?? 0;
  }
  const keptTriangles = new Uint32Array(triangles.length);
  for (let i = 0; i < triangles.length; i++) {
    if (due(++tally.work)) await pace();
    keptTriangles[i] = (renumber[triangles[i] ?? 0] ?? 1) - 1;
  }
  return { positions: keptPositions, bad: keptBad, triangles: keptTriangles };
}

/**
 * The model tag's attributes that name another part: `<prefix>:path` for `p` and every prefix it
 * declares for the production namespace. Refuses a required extension other than production.
 */
function pathAttributes(model: XmlAttrs): Set<string> {
  const production = new Set<string>();
  model.forEach((name, value) => {
    if (name.startsWith('xmlns:') && value().endsWith(PRODUCTION_NS)) production.add(name.slice('xmlns:'.length));
  });
  // Split off one token more than allowed at most, however long the value is.
  const required = (model.get('requiredextensions') ?? '').trim().split(/\s+/, MAX_EXTENSIONS + 1).filter((token) => token !== '');
  if (required.length > MAX_EXTENSIONS) throw parseFailed();
  const others = required.filter((token) => !production.has(token));
  if (others.length > 0) {
    throw new AppError('threemf-required-extension', 'The file requires a 3MF extension.', {
      detail: { extensions: others.join(' ') },
    });
  }
  // A `p:path` names another part whatever is declared: ignored, it would read the wrong object.
  production.add('p');
  return new Set([...production].map((prefix) => `${prefix}:path`));
}

/**
 * Reads model part number `part`. `partOf` numbers the part a path names; it is null outside the
 * root, where a path is `parse-failed` (one level only) and the build items are ignored.
 */
async function readModel(
  data: Uint8Array,
  part: number,
  partOf: ((path: string) => number) | null,
  budget: Budget,
  pace: Pace,
): Promise<ModelDoc> {
  let unit: readonly [Unit, number] = ['mm', 1];
  let paths = new Set(['p:path']);
  const objects = new Map<number, ModelObject>();
  const components = new RefsBuilder();
  const items = new RefsBuilder();
  let object: ObjectReader | null = null;
  let inBuild = false;
  const inObject = (): ObjectReader => {
    if (object === null) throw parseFailed();
    return object;
  };
  /**
   * The part a component's or item's object is in: this one, or the one its path attribute names.
   * One walk over the element's attributes, however many prefixes the model declares.
   */
  const target = (attrs: XmlAttrs): number => {
    let path: string | undefined;
    attrs.forEach((name, value) => {
      if (!paths.has(name)) return;
      if (path !== undefined) throw parseFailed(); // two path attributes
      path = value();
    });
    if (path === undefined) return part;
    if (partOf === null) throw parseFailed(); // one level only
    return partOf(path);
  };

  await scanXml(
    data,
    MODEL_TAGS,
    {
      open(name, attrs) {
        switch (name) {
          case 'model': {
            const declared = UNITS.get(attrs.get('unit') ?? 'millimeter');
            if (!declared) throw parseFailed();
            unit = declared;
            paths = pathAttributes(attrs);
            break;
          }
          case 'object':
            if (object !== null) throw parseFailed();
            object = new ObjectReader(attrs, components, budget);
            if (objects.has(object.id)) throw parseFailed({ object: object.id });
            break;
          case 'mesh':
            inObject().setKind('mesh');
            break;
          case 'components':
            inObject().setKind('components');
            break;
          case 'vertex':
            inObject().vertex(attrs);
            break;
          case 'triangle':
            inObject().triangle(attrs);
            break;
          case 'component':
            inObject().component(attrs, target);
            break;
          case 'build':
            inBuild = true;
            break;
          case 'item':
            if (!inBuild) throw parseFailed();
            if (partOf === null) break;
            if (items.length === MAX_BODIES) throw tooLarge({ bodies: MAX_BODIES + 1, limit: MAX_BODIES });
            items.push(attrs, target(attrs));
            break;
        }
      },
      close(name) {
        if (name === 'object' && object !== null) {
          objects.set(object.id, object.finish());
          object = null;
        } else if (name === 'build') {
          inBuild = false;
        }
      },
    },
    pace,
  );
  const tally = { work: 0 };
  for (const object of objects.values()) if (object.mesh) object.mesh = await withoutUnused(object.mesh, tally, pace);
  return { unit, objects, components: components.finish(), items: items.finish() };
}

/** What one instance of an object emits. */
interface Size {
  triangles: number;
  vertices: number;
  /**
   * The components that emit a triangle, by their number among their part's components: the
   * only ones the expansion visits.
   */
  children: number[];
}

/** An object whose size is being summed, up to its component `next`. */
interface SizeFrame {
  part: number;
  id: number;
  object: ModelObject;
  size: Size;
  next: number;
}

/**
 * The size of every object the build reaches, memoised per part, and the build's total: pre-order,
 * children in component order, without recursion. A chain deeper than MAX_DEPTH is `parse-failed`.
 */
async function sizesOf(docs: ModelDoc[], pace: Pace): Promise<{ sizes: Map<number, Size>[]; triangles: number; vertices: number }> {
  const sizes = docs.map(() => new Map<number, Size>());
  const stack: SizeFrame[] = [];
  let visits = 0;
  /** The object's size when known; else null, its frame pushed. */
  const enter = (part: number, id: number): Size | null => {
    if (stack.length > MAX_DEPTH) throw parseFailed();
    const known = sizes[part]?.get(id);
    if (known) return known;
    const object = docs[part]?.objects.get(id);
    if (!object) throw parseFailed();
    const mesh = object.mesh && object.mesh.triangles.length > 0 ? object.mesh : null;
    const size = { triangles: mesh ? mesh.triangles.length / 3 : 0, vertices: mesh ? mesh.positions.length / 3 : 0, children: [] };
    stack.push({ part, id, object, size, next: object.componentStart });
    return null;
  };
  const add = (frame: SizeFrame, child: Size): void => {
    if (child.triangles > 0) {
      frame.size.triangles += child.triangles;
      frame.size.vertices += child.vertices;
      frame.size.children.push(frame.next);
    }
    frame.next++;
  };

  let triangles = 0;
  let vertices = 0;
  const { items } = docs[0] as ModelDoc;
  for (let r = 0; r < items.ids.length; r++) {
    const [part, id] = [items.parts[r] ?? 0, items.ids[r] ?? 0];
    if (due(visits++)) await pace();
    enter(part, id);
    for (let frame = stack.at(-1); frame; frame = stack.at(-1)) {
      if (frame.next < frame.object.componentEnd) {
        const { components } = docs[frame.part] as ModelDoc;
        if (due(visits++)) await pace();
        const child = enter(components.parts[frame.next] ?? 0, components.ids[frame.next] ?? 0);
        if (child) add(frame, child);
        continue;
      }
      stack.pop();
      sizes[frame.part]?.set(frame.id, frame.size);
      const parent = stack.at(-1);
      if (parent) add(parent, frame.size);
    }
    const size = sizes[part]?.get(id);
    triangles += size?.triangles ?? 0;
    vertices += size?.vertices ?? 0;
  }
  return { sizes, triangles, vertices };
}

/** The output arrays, filled instance by instance. */
interface Output {
  positions: Float32Array;
  indices: Uint32Array;
  vertices: number;
  indexCount: number;
  nanDropped: number;
}

/** One body per build item of the root, every instance baked into the model frame in mm. */
async function bake(docs: ModelDoc[], maxTriangles: number, pace: Pace): Promise<ParseResult> {
  const { unit: [unit, scaleToMm], items } = docs[0] as ModelDoc;
  // Measured before anything is allocated.
  const { sizes, triangles, vertices } = await sizesOf(docs, pace);
  if (triangles > maxTriangles) throw tooLarge({ triangles, limit: maxTriangles });

  const out: Output = {
    positions: new Float32Array(3 * vertices),
    indices: new Uint32Array(3 * triangles),
    vertices: 0,
    indexCount: 0,
    nanDropped: 0,
  };
  // Down the component tree T_AC = T_AB · T_BC (§5), from the model frame in mm, without
  // recursion. The instance at depth d is transformed by scratch[d]: one matrix per depth, as a
  // Float64Array is allocated off the V8 heap, about 3 µs each.
  const scratch = Array.from({ length: MAX_DEPTH + 1 }, () => new Float64Array(16));
  const stack: { part: number; children: number[]; next: number }[] = [];
  let work = 0; // instances plus their triangles since the last pace point
  const toMm = scale(scaleToMm);
  const bodies: Body[] = [];
  for (let r = 0; r < items.ids.length; r++) {
    const triStart = out.indexCount / 3;
    (scratch[0] as Mat4).set(multiply(toMm, transformOf(items, r)));
    // The instance to bake, at depth stack.length: the item's object, then its tree in pre-order.
    let part = items.parts[r] ?? 0;
    let id = items.ids[r] ?? 0; // 0 once the tree is done: ids are positive
    while (id > 0) {
      const mesh = docs[part]?.objects.get(id)?.mesh;
      if (mesh && mesh.triangles.length > 0) {
        const instance = new Instance(out, mesh, scratch[stack.length] as Mat4);
        while (!instance.step()) await pace();
        work += mesh.triangles.length / 3;
      }
      stack.push({ part, children: sizes[part]?.get(id)?.children ?? [], next: 0 });
      if (++work >= PACE_EVERY) {
        work = 0;
        await pace();
      }
      id = 0;
      for (let frame = stack.at(-1); frame && id === 0; frame = stack.at(-1)) {
        const c = frame.children[frame.next++];
        if (c === undefined) {
          stack.pop();
          continue;
        }
        // A memoised object can be reached deeper than where the size pass met it.
        if (stack.length > MAX_DEPTH) throw parseFailed();
        const { components } = docs[frame.part] as ModelDoc;
        multiply3mfInto(scratch[stack.length] as Mat4, scratch[stack.length - 1] as Mat4, components.transforms, 12 * c);
        part = components.parts[c] ?? 0;
        id = components.ids[c] ?? 0;
      }
    }
    const triCount = out.indexCount / 3 - triStart;
    const object = items.ids[r] ?? 0;
    if (triCount > 0) bodies.push(newBody(docs[items.parts[r] ?? 0]?.objects.get(object)?.name || `Object ${object}`, triStart, triCount));
  }
  const indices = out.indexCount === out.indices.length ? out.indices : out.indices.slice(0, out.indexCount);
  // Only of a file that gave no triangle: whether an object the build does not reach holds one.
  let unplaced = false;
  if (out.indexCount === 0 && out.nanDropped > 0) {
    for (let part = 0; part < docs.length && !unplaced; part++) {
      for (const [id, object] of docs[part]?.objects ?? []) {
        if (++work >= PACE_EVERY) {
          work = 0;
          await pace();
        }
        if (object.mesh && object.mesh.triangles.length > 0 && !sizes[part]?.has(id)) {
          unplaced = true;
          break;
        }
      }
    }
  }
  return {
    mesh: meshWithBodies(out.positions, indices, bodies),
    bodies,
    declaredUnit: unit,
    scaleToMm,
    nanDropped: out.nanDropped,
    unplaced,
  };
}

/**
 * One instance appended in steps of PACE_EVERY vertices and triangles, so that a large one paces:
 * its own copy of the vertices, transformed, then its triangles offset to them.
 */
class Instance {
  private readonly out: Output;
  private readonly mesh: MeshPart;
  private readonly transform: Mat4;
  private readonly first: number;
  // A mirroring transform turns the winding; swapping two corners keeps it CCW from outside.
  private readonly flip: boolean;
  /** The bad vertices: the part's own, then a copy with those the transform moved beyond float32. */
  private dropped: Uint8Array | null;
  private copied = false;
  private vertex = 0;
  private triangle = 0;

  constructor(out: Output, mesh: MeshPart, transform: Mat4) {
    this.out = out;
    this.mesh = mesh;
    this.transform = transform;
    this.first = out.vertices;
    this.flip = det3(transform) < 0;
    this.dropped = mesh.bad;
    out.vertices += mesh.positions.length / 3;
  }

  /** Bakes the next PACE_EVERY vertices and triangles, vertices first; true when all are baked. */
  step(): boolean {
    const vertices = this.mesh.positions.length / 3;
    const to = Math.min(vertices, this.vertex + PACE_EVERY);
    if (to > this.vertex) this.vertices(this.vertex, to);
    const room = PACE_EVERY - (to - this.vertex);
    this.vertex = to;
    const triangles = this.mesh.triangles.length / 3;
    if (to < vertices || room === 0) return false;
    const end = Math.min(triangles, this.triangle + room);
    this.triangles(this.triangle, end);
    this.triangle = end;
    return end === triangles;
  }

  /** Vertices [from, to), transformed; one moved beyond the float32 range is set to 0 and dropped. */
  private vertices(from: number, to: number): void {
    const { positions, bad } = this.mesh;
    const whole = from === 0 && 3 * to === positions.length;
    transformPoints(this.transform, whole ? positions : positions.subarray(3 * from, 3 * to), this.out.positions, 3 * (this.first + from));
    for (let i = 3 * (this.first + from); i < 3 * (this.first + to); i++) {
      if (Number.isFinite(this.out.positions[i])) continue;
      this.out.positions[i] = 0;
      if (!this.copied) [this.dropped, this.copied] = [bad ? bad.slice() : new Uint8Array(positions.length / 3), true];
      (this.dropped as Uint8Array)[Math.floor(i / 3) - this.first] = 1;
    }
  }

  /** Triangles [from, to), but those that use a dropped vertex. */
  private triangles(from: number, to: number): void {
    const { out, first, flip, dropped } = this;
    const { triangles } = this.mesh;
    for (let t = 3 * from; t < 3 * to; t += 3) {
      const a = triangles[t] ?? 0;
      const b = triangles[t + 1] ?? 0;
      const c = triangles[t + 2] ?? 0;
      if (dropped && (dropped[a] || dropped[b] || dropped[c])) {
        out.nanDropped++;
        continue;
      }
      out.indices[out.indexCount++] = first + a;
      out.indices[out.indexCount++] = first + (flip ? c : b);
      out.indices[out.indexCount++] = first + (flip ? b : c);
    }
  }
}
