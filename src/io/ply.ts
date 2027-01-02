// PLY, ASCII and binary of either byte order (DESIGN §6.1): the `vertex` element's x, y, z, the
// `face` element's index list, and the `tristrips` element's, as strips. In a file with neither,
// `triangle`, `faces` and `polygon` are read as `face` is. A face of four or more
// corners is fanned as it is read and cut once the vertices are known (io/polygon.ts). Every other
// element and property is skipped by its declared size; what gives no triangle or keeps a fan that
// may be wrong is returned as notes (io/notes.ts). Positions are the vertices in file order,
// indexed as written, in one array of exactly their number, made once the rows are seen to fit the
// bytes left; triangles are in file order, faces and strips alike. No vertex count is refused for
// itself: the load's memory is estimated (io/memory.ts) and refused or asked about.
import { PACE_EVERY, TEXT_PACE_EVERY, type Pace } from '../geom/pace';
import {
  afterBom,
  dropTriangles,
  isSpace,
  matchesAt,
  newBody,
  parseFailed,
  readCoordinate,
  textOf,
  uintBuilder,
  type ParseResult,
} from './common';
import { cutPolygons } from './polygon';
import type { MemoryRule } from './limits';
import { MEMORY, refuseOverMemory } from './memory';
import type { ImportNote } from './notes';
import { overTriangles } from './refusals';

const LF = 0x0a;
const CR = 0x0d;

/** The header, up to and including the terminator of `end_header`. */
const MAX_HEADER_BYTES = 1_048_576;
const MAX_ELEMENTS = 64;
const MAX_PROPERTIES = 1024;
/** Counts and indices are below 2³². */
const MAX_UINT32 = 4_294_967_295;

// Scalar kinds, by the DataView getter that reads them.
const INT8 = 0;
const UINT8 = 1;
const INT16 = 2;
const UINT16 = 3;
const INT32 = 4;
const UINT32 = 5;
const FLOAT32 = 6;
const FLOAT64 = 7;
const SIZE: readonly number[] = [1, 1, 2, 2, 4, 4, 4, 8];
const SIGNED: readonly number[] = [INT8, INT16, INT32];
const KIND = new Map<string, number>([
  ['char', INT8],
  ['int8', INT8],
  ['uchar', UINT8],
  ['uint8', UINT8],
  ['short', INT16],
  ['int16', INT16],
  ['ushort', UINT16],
  ['uint16', UINT16],
  ['int', INT32],
  ['int32', INT32],
  ['uint', UINT32],
  ['uint32', UINT32],
  ['float', FLOAT32],
  ['float32', FLOAT32],
  ['double', FLOAT64],
  ['float64', FLOAT64],
]);
/** 10⁰ to 10²²: each exact as a double. */
const TENS: readonly number[] = Array.from({ length: 23 }, (_, power) => Number(`1e${power}`));
/** The longest ASCII coordinate read from its bytes, and the largest power of ten it is scaled by. */
const MAX_DIGITS = 40;
const MAX_POWER = 66;
/** Over the relative error of such a read: under 2⁻⁵² a digit past the fifteenth and a scaling step, 2⁻⁴⁷ in all. */
const SLACK = 2 ** -44;
const INDEX_LISTS: readonly string[] = ['vertex_indices', 'vertex_index'];
/** Read as `face` is, in a file with no `face` and no `tristrips` element. */
const FACE_NAMES: readonly string[] = ['triangle', 'faces', 'polygon'];
/** In a strip's list of a signed type, the index that ends a run. */
const RESTART = -1;

type Format = 'ascii' | 'binary_little_endian' | 'binary_big_endian';

interface Property {
  name: string;
  /** The scalar's kind, or the kind of a list's items. */
  kind: number;
  /** The kind of a list's count; -1 for a scalar. */
  countKind: number;
}

interface Element {
  name: string;
  count: number;
  properties: Property[];
  /** The line of its `element` line. */
  line: number;
}

interface Header {
  format: Format;
  elements: Element[];
  /** The offset of the byte after the terminator of `end_header`. */
  dataStart: number;
  /** The header's lines, `end_header` included. */
  lines: number;
}

/** Where the data is read from: the binary rows, or the ASCII tokens. */
interface Source {
  /** A coordinate; NaN for one that is not finite as a float32. */
  coordinate(kind: number): number;
  /** A list count or an index; negative for a negative one. */
  integer(kind: number): number;
  skip(kind: number): void;
  /** Where the last value read is, or the next when none was: a byte offset, or a line. */
  where(): number;
}

export async function parsePly(
  bytes: Uint8Array,
  maxTriangles: number,
  pace: Pace,
  memory: MemoryRule = { bytes: MEMORY.floorBytes },
): Promise<ParseResult> {
  const { format, elements, dataStart, lines } = readHeader(bytes);
  const ascii = format === 'ascii';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const littleEndian = format === 'binary_little_endian';
  const binary = new Binary(view, dataStart, littleEndian);
  const text = new Tokens(bytes, dataStart, lines + 1);
  const source: Source = ascii ? text : binary;
  const located = (at: number): Record<string, number> => (ascii ? { line: at } : { offset: at });
  const fail = (): never => {
    throw parseFailed(located(source.where()));
  };
  // Rows, list items and skipped ASCII tokens since the start: one row can hold millions.
  const mask = (ascii ? TEXT_PACE_EVERY : PACE_EVERY) - 1;
  let work = 0;
  const due = (): boolean => (work++ & mask) === 0;

  // A bad vertex (a non-finite coordinate) is NaN, 0, 0 until the end, then 0, 0, 0.
  let positions = new Float32Array(0);
  let bad = 0;
  const indices = uintBuilder();
  // Faces of four or more corners, as pairs (first triangle, corners): cut once the vertices are known.
  const polygons = uintBuilder();
  let triangles = 0;
  // For the notes: `face` rows and strip runs of one or two indices, and face rows of none; an `edge` element with rows that hold data.
  let short = 0;
  let edges = false;
  // `face` may come before `vertex`: the largest index is checked against the final count.
  let maxIndex = -1;
  let maxIndexAt = 0;
  const named = !elements.some((e) => e.name === 'face' || e.name === 'tristrips');
  let unread = false;

  for (const element of elements) {
    const { properties, count } = element;
    const xyz = element.name === 'vertex' ? coordinatesOf(element) : null;
    const strips = element.name === 'tristrips';
    // Rows with no property hold no data: such an element has no line to speak of.
    if (element.name === 'edge' && count > 0 && properties.length > 0) edges = true;
    const other = FACE_NAMES.includes(element.name);
    const indexList = element.name === 'face' || strips ? indexListOf(element) : other && named ? indexListOf(element, false) : -1;
    // Rows nobody read that may hold faces: one of the names (whatever it holds), or any element with a list.
    if (indexList === -1 && count > 0 && !xyz && element.name !== 'edge' && (other || properties.some((q) => q.countKind !== -1))) unread = true;
    const rowSize = ascii ? null : fixedRowSize(properties);

    if (rowSize !== null) {
      // Binary rows of one size: checked against the bytes left before anything is allocated.
      const total = count * rowSize;
      binary.need(total);
      if (xyz) {
        // A row of three uchar is 3 bytes in the file and 12 as positions: the estimate counts them.
        refuseOverMemory(memory, bytes.length, triangles, count);
        positions = new Float32Array(3 * count);
        const starts = xyz.map((p) => offsetIn(properties, p));
        const kinds = xyz.map((p) => properties[p]?.kind ?? 0);
        for (let row = 0; row < count; row++) {
          if (due()) await pace();
          const at = binary.offset + row * rowSize;
          let finite = true;
          for (let k = 0; k < 3; k++) {
            const value = scalarAt(view, at + (starts[k] ?? 0), kinds[k] ?? 0, littleEndian);
            finite &&= Number.isFinite(Math.fround(value));
            positions[3 * row + k] = value;
          }
          if (!finite) {
            positions.fill(0, 3 * row, 3 * row + 3);
            positions[3 * row] = Number.NaN;
            bad++;
          }
        }
      }
      binary.offset += total;
      continue;
    }
    if (properties.length === 0) continue; // ASCII rows with no token: nothing to pass over

    // The vertices' array is made only when the bytes left can hold the rows, each at its smallest. When they
    // cannot, the rows are read and not kept: the load ends where its bytes run out, or at a bad token before.
    let keep: Float32Array | null = null;
    if (xyz && count * smallestRow(properties, ascii) - (ascii ? 1 : 0) <= bytes.length - (ascii ? text.offset : binary.offset)) {
      refuseOverMemory(memory, bytes.length, triangles, count);
      keep = positions = new Float32Array(3 * count);
    }
    const point = [0, 0, 0];
    for (let row = 0; row < count; row++) {
      if (due()) await pace();
      for (let p = 0; p < properties.length; p++) {
        const property = properties[p];
        if (!property) continue;
        if (property.countKind === -1) {
          const axis = xyz ? xyz.indexOf(p) : -1;
          if (axis === -1) source.skip(property.kind);
          else point[axis] = source.coordinate(property.kind);
          continue;
        }
        const n = source.integer(property.countKind);
        if (n < 0) fail();
        if (p !== indexList) {
          if (!ascii) binary.skipBytes(n * (SIZE[property.kind] ?? 0));
          else {
            for (let k = 0; k < n; k++) {
              if (due()) await pace();
              text.skip();
            }
          }
          continue;
        }
        // A declared count is no reason to loop: the items must be there.
        if (!ascii) binary.need(n * (SIZE[property.kind] ?? 0));
        // A face of four or more corners is fanned from its first as its indices are read, which
        // counts its triangles against the limit and holds its ring; `face` may come before `vertex`,
        // so it is cut at the end. A strip row is one or more runs: every three consecutive indices
        // of a run are a triangle, the odd ones wound the other way (as glb.ts's mode 5), one that
        // names a vertex twice included.
        const restarts = strips && SIGNED.includes(property.kind);
        let [first, previous] = [0, 0];
        // The indices read of this face, or of this run.
        let run = 0;
        for (let k = 0; k < n; k++) {
          if (due()) await pace();
          const index = source.integer(property.kind);
          if (index === RESTART && restarts) {
            if (run === 1 || run === 2) short++;
            run = 0;
            continue;
          }
          if (index < 0) fail();
          if (index > maxIndex) {
            maxIndex = index;
            maxIndexAt = source.where();
          }
          if (run >= 2) {
            if (++triangles > maxTriangles) throw overTriangles(maxTriangles);
            const odd = strips && (run & 1) === 1;
            indices.push(first);
            indices.push(odd ? index : previous);
            indices.push(odd ? previous : index);
          }
          if (strips) {
            if (run >= 1) first = previous;
          } else if (run === 0) first = index;
          previous = index;
          run++;
        }
        // A face of no index is counted; an empty run is not (a strip row usually ends in a restart).
        if (run < 3 && (run > 0 || !strips)) short++;
        if (!strips && run >= 4) {
          polygons.push(triangles - (run - 2));
          polygons.push(run);
        }
      }
      if (keep) {
        const [x = 0, y = 0, z = 0] = point;
        if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) {
          bad++;
          keep[3 * row] = Number.NaN;
        } else keep.set(point, 3 * row);
      }
    }
    // Not reached: rows that cannot fit run out of bytes above.
    if (xyz && !keep) fail();
  }

  if (maxIndex >= positions.length / 3) throw parseFailed(located(maxIndexAt));
  // With the file's final counts, before repair spends what the estimate counts for each triangle.
  refuseOverMemory(memory, bytes.length, triangles, positions.length / 3);
  const body = newBody('Body 1', 0, triangles);
  let kept = indices.finish();
  // After the memory check: a file that is refused or asked about is not cut first. Before the
  // triangles at a bad vertex are dropped, which moves the rest.
  let fans = 0;
  if (polygons.length > 0) {
    fans = await cutPolygons(kept, positions, polygons.finish(), { has: (vertex) => Number.isNaN(positions[3 * vertex]) }, pace);
  }
  if (bad > 0) {
    kept = dropTriangles(kept, [body], { has: (vertex) => Number.isNaN(positions[3 * vertex]) });
    for (let i = 0; i < positions.length; i += 3) {
      if (due()) await pace();
      if (Number.isNaN(positions[i])) positions[i] = 0;
    }
  }
  const notes: ImportNote[] = [];
  if (short > 0) notes.push({ kind: 'short-faces', count: short });
  if (fans > 0) notes.push({ kind: 'fans', count: fans });
  if (edges) notes.push({ kind: 'lines', lines: true, points: false });
  return { mesh: { positions, indices: kept }, bodies: [body], declaredUnit: null, scaleToMm: 1, nanDropped: triangles - body.triCount, notes, unread };
}

/**
 * The header's lines. The terminator (LF, CR LF or a lone CR) is the one the `ply` line ends
 * with, so the data of a CR-only binary file that starts with an LF byte is not shifted.
 */
function readHeader(bytes: Uint8Array): Header {
  const start = afterBom(bytes);
  if (!matchesAt(bytes, 'ply', start)) throw parseFailed({ line: 1 });
  let at = start + 3;
  while (bytes[at] === 0x20 || bytes[at] === 0x09) at++;
  const cr = bytes[at] === CR;
  if (!cr && bytes[at] !== LF) throw parseFailed({ line: 1 });
  const crlf = cr && bytes[at + 1] === LF;
  const last = cr ? CR : LF;
  const width = crlf ? 2 : 1;
  at += width;

  const head = bytes.subarray(0, Math.min(bytes.length, MAX_HEADER_BYTES));
  const elements: Element[] = [];
  const elementNames = new Set<string>();
  let propertyNames = new Set<string>();
  let element: Element | undefined;
  let format: Format | undefined;
  for (let line = 2; ; line++) {
    let end = head.indexOf(last, at);
    while (crlf && end !== -1 && head[end + 1] !== LF) end = head.indexOf(CR, end + 1);
    // No `end_header` within the limit, or none at all.
    if (end === -1) throw parseFailed(bytes.length > head.length ? { offset: MAX_HEADER_BYTES } : { line });
    const words = wordsOf(bytes, at, end);
    at = end + width;
    const fail = (): never => {
      throw parseFailed({ line });
    };
    const [keyword, a = '', b = '', c = '', d = ''] = words;

    if (keyword === undefined || keyword === 'comment' || keyword === 'obj_info') continue;
    if (keyword === 'end_header') {
      if (words.length !== 1 || format === undefined) return fail();
      return { format, elements, dataStart: at, lines: line };
    }
    if (keyword === 'format') {
      if (words.length !== 3 || format !== undefined || b !== '1.0') fail();
      if (a !== 'ascii' && a !== 'binary_little_endian' && a !== 'binary_big_endian') return fail();
      format = a;
    } else if (keyword === 'element') {
      if (words.length !== 3 || elements.length === MAX_ELEMENTS || elementNames.has(a)) fail();
      // Up to ten digits is below 2⁵³, so the comparison is exact.
      if (!/^\d{1,10}$/.test(b) || Number(b) > MAX_UINT32) fail();
      element = { name: a, count: Number(b), properties: [], line };
      elements.push(element);
      elementNames.add(a);
      propertyNames = new Set();
    } else if (keyword === 'property') {
      if (!element || element.properties.length === MAX_PROPERTIES) return fail();
      const list = a === 'list';
      if (words.length !== (list ? 5 : 3)) fail();
      const name = list ? d : b;
      const kind = KIND.get(list ? c : a);
      const countKind = list ? KIND.get(b) : -1;
      if (kind === undefined || countKind === undefined || countKind >= FLOAT32 || propertyNames.has(name)) return fail();
      element.properties.push({ name, kind, countKind });
      propertyNames.add(name);
    } else fail();
  }
}

/** The whitespace-separated words of bytes[start, end): the first six, and a seventh when there are more. */
function wordsOf(bytes: Uint8Array, start: number, end: number): string[] {
  const words: string[] = [];
  for (let i = start; words.length < 7; ) {
    while (i < end && isSpace(bytes[i] ?? 0)) i++;
    if (i === end) break;
    const from = i;
    while (i < end && !isSpace(bytes[i] ?? 0)) i++;
    words.push(textOf(bytes, from, i));
  }
  return words;
}

/** The properties of `vertex` that are its x, y and z: each a scalar. */
function coordinatesOf(element: Element): number[] {
  return ['x', 'y', 'z'].map((name) => {
    const p = element.properties.findIndex((property) => property.name === name && property.countKind === -1);
    if (p === -1) throw parseFailed({ line: element.line });
    return p;
  });
}

/** The property of `face` or `tristrips` that lists its vertices: a list of integers. Without `must`, -1 where there is none. */
function indexListOf(element: Element, must = true): number {
  const p = element.properties.findIndex((property) => INDEX_LISTS.includes(property.name) && property.countKind !== -1);
  if (p !== -1 && (element.properties[p]?.kind ?? FLOAT32) < FLOAT32) return p;
  if (must) throw parseFailed({ line: element.line });
  return -1;
}

/** The size of a binary row with no list; null when it has one. */
function fixedRowSize(properties: Property[]): number | null {
  if (properties.some((property) => property.countKind !== -1)) return null;
  return offsetIn(properties, properties.length);
}

/** The fewest bytes a row can take: in ASCII two a token (a list's count alone), in binary the scalars and each list's count. */
function smallestRow(properties: Property[], ascii: boolean): number {
  let size = 0;
  for (const { kind, countKind } of properties) size += ascii ? 2 : (SIZE[countKind === -1 ? kind : countKind] ?? 0);
  return size;
}

/** The offset of property `p` in a row of scalars. */
function offsetIn(properties: Property[], p: number): number {
  let offset = 0;
  for (let i = 0; i < p; i++) offset += SIZE[properties[i]?.kind ?? 0] ?? 0;
  return offset;
}

function scalarAt(view: DataView, offset: number, kind: number, littleEndian: boolean): number {
  switch (kind) {
    case INT8:
      return view.getInt8(offset);
    case UINT8:
      return view.getUint8(offset);
    case INT16:
      return view.getInt16(offset, littleEndian);
    case UINT16:
      return view.getUint16(offset, littleEndian);
    case INT32:
      return view.getInt32(offset, littleEndian);
    case UINT32:
      return view.getUint32(offset, littleEndian);
    case FLOAT32:
      return view.getFloat32(offset, littleEndian);
    default:
      return view.getFloat64(offset, littleEndian);
  }
}

/** The binary data, read forward. Every read is checked against the end of the file. */
class Binary implements Source {
  offset: number;
  private readonly view: DataView;
  private readonly littleEndian: boolean;
  private last: number;

  constructor(view: DataView, offset: number, littleEndian: boolean) {
    this.view = view;
    this.offset = offset;
    this.littleEndian = littleEndian;
    this.last = offset;
  }

  /** Fails, at the end of the file, unless `size` more bytes are there. */
  need(size: number): void {
    if (size > this.view.byteLength - this.offset) throw parseFailed({ offset: this.view.byteLength });
  }

  skipBytes(size: number): void {
    this.need(size);
    this.offset += size;
  }

  skip(kind: number): void {
    this.skipBytes(SIZE[kind] ?? 0);
  }

  integer(kind: number): number {
    const size = SIZE[kind] ?? 0;
    this.need(size);
    const value = scalarAt(this.view, this.offset, kind, this.littleEndian);
    this.last = this.offset;
    this.offset += size;
    return value;
  }

  coordinate(kind: number): number {
    const value = this.integer(kind);
    return Number.isFinite(Math.fround(value)) ? value : Number.NaN;
  }

  where(): number {
    return this.last;
  }
}

/** The ASCII data as whitespace-separated tokens, whatever the line they are on. */
class Tokens implements Source {
  /** The current token, [start, end), and its line. */
  private start = 0;
  private end: number;
  /** The offset after the last token read. */
  get offset(): number {
    return this.end;
  }
  private line: number;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array, from: number, line: number) {
    this.bytes = bytes;
    this.end = from;
    this.line = line;
  }

  /** Moves to the next token; the end of the file is a truncation. */
  private next(): void {
    const { bytes } = this;
    let i = this.end;
    for (; i < bytes.length; i++) {
      const byte = bytes[i] ?? 0;
      if (byte === LF) this.line++;
      else if (byte === CR) {
        this.line++;
        if (bytes[i + 1] === LF) i++;
      } else if (!isSpace(byte)) break;
    }
    if (i >= bytes.length) throw parseFailed({ line: this.line });
    this.start = i;
    while (i < bytes.length && !isSpace(bytes[i] ?? 0)) i++;
    this.end = i;
  }

  skip(): void {
    this.next();
  }

  /**
   * A decimal is read from its bytes, with no string made (a string a token cost a 30 M-vertex file
   * 0.1 GB of peak and most of its time). Up to 15 digits are an exact integer and a power of ten
   * up to 10²² is exact, so their one multiplication or division rounds as Number() does, inside
   * the float32 range. A longer token is read to within SLACK and is the float32 both ends of that
   * round to: the float32 of what Number() gives. Any other token (the two ends differ, over 40
   * digits, a power past 66, inf, nan, or no number) goes through readCoordinate.
   */
  coordinate(): number {
    this.next();
    const { bytes, end } = this;
    let i = this.start;
    const negative = bytes[i] === 0x2d;
    if (negative || bytes[i] === 0x2b) i++;
    let value = 0;
    let digits = 0;
    // The digits after the point; −1 before one.
    let decimals = -1;
    for (; i < end && digits <= MAX_DIGITS; i++) {
      const byte = bytes[i] ?? 0;
      if (byte >= 0x30 && byte <= 0x39) {
        value = 10 * value + (byte - 0x30);
        digits++;
        if (decimals !== -1) decimals++;
      } else if (byte === 0x2e && decimals === -1) decimals = 0;
      else break;
    }
    let power = decimals === -1 ? 0 : -decimals;
    if (digits > 0 && i < end && ((bytes[i] ?? 0) | 0x20) === 0x65) {
      let at = i + 1;
      const down = bytes[at] === 0x2d;
      if (down || bytes[at] === 0x2b) at++;
      let exponent = 0;
      const from = at;
      for (; at < end && at - from < 3; at++) {
        const digit = (bytes[at] ?? 0) - 0x30;
        if (digit < 0 || digit > 9) break;
        exponent = 10 * exponent + digit;
      }
      if (at === end && at > from) {
        power += down ? -exponent : exponent;
        i = end;
      }
    }
    if (i === end && digits > 0 && digits <= MAX_DIGITS && power >= -MAX_POWER && power <= MAX_POWER) {
      const exact = digits <= 15 && power >= -22 && power <= 22;
      for (let left = power; left > 0; left -= 22) value *= TENS[Math.min(left, 22)] ?? 1;
      for (let left = -power; left > 0; left -= 22) value /= TENS[Math.min(left, 22)] ?? 1;
      if (exact) return negative ? -value : value;
      const low = Math.fround(value * (1 - SLACK));
      if (low === Math.fround(value * (1 + SLACK))) {
        if (!Number.isFinite(low)) return Number.NaN;
        return negative ? -low : low;
      }
    }
    return readCoordinate(textOf(bytes, this.start, end), { line: this.line });
  }

  /** A decimal integer of magnitude below 2³², negative as written (−0 is 0). */
  integer(): number {
    this.next();
    const { bytes, end } = this;
    let i = this.start;
    const negative = bytes[i] === 0x2d;
    if (negative || bytes[i] === 0x2b) i++;
    if (i === end) throw parseFailed({ line: this.line });
    let value = 0;
    for (; i < end; i++) {
      const digit = (bytes[i] ?? 0) - 0x30;
      if (digit < 0 || digit > 9) throw parseFailed({ line: this.line });
      value = 10 * value + digit;
      if (value > MAX_UINT32) throw parseFailed({ line: this.line });
    }
    return negative && value > 0 ? -value : value;
  }

  where(): number {
    return this.line;
  }
}
