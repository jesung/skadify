// What the import parsers share: their result, number reading, exact-size array builders and
// byte search.
import type { Body, TriMesh, Unit } from '../geom/types';
import { AppError } from '../rpc/protocol';
import type { ImportNote } from './notes';

export type { Tick } from '../geom/pace';

/**
 * A parser's output. Positions are in mm in the model frame and always finite; `bodyOfTri`
 * is set exactly when there is more than one body. Every array owns its buffer exactly, since
 * a structured clone of a view copies the whole buffer behind it.
 */
export interface ParseResult {
  mesh: TriMesh;
  bodies: Body[];
  declaredUnit: Unit | null;
  scaleToMm: number;
  /** Triangles dropped because a vertex had a non-finite coordinate. */
  nanDropped: number;
  /** What the reader left out or cut in a way that may be wrong, at most one of a kind. STL and 3MF return none. */
  notes?: ImportNote[];
  /** PLY: an element that was not read has rows and may hold faces. Read only of a file that gave no triangle. */
  unread?: boolean;
  /** 3MF, of a file that gave no triangle: an object with triangles is placed by no build item. */
  unplaced?: boolean;
}

/** `bodyOfTri` is a Uint16Array. */
export const MAX_BODIES = 65_535;

export function newBody(name: string, triStart: number, triCount: number): Body {
  return { name, triStart, triCount, solid: false, included: true };
}

export function parseFailed(detail: Record<string, number> = {}): AppError {
  return new AppError('parse-failed', 'The file could not be parsed.', { detail });
}

export function tooLarge(detail: Record<string, number>): AppError {
  return new AppError('too-large', 'The model is over the import limits.', { detail });
}

/** The mesh, with `bodyOfTri` when there is more than one body. */
export function meshWithBodies(positions: Float32Array, indices: Uint32Array, bodies: Body[]): TriMesh {
  if (bodies.length <= 1) return { positions, indices };
  const bodyOfTri = new Uint16Array(indices.length / 3);
  bodies.forEach((body, i) => bodyOfTri.fill(i, body.triStart, body.triStart + body.triCount));
  return { positions, indices, bodyOfTri };
}

// The language of /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/, written without the nested
// ambiguity that makes that form backtrack quadratically on a long run of digits.
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const NON_FINITE = /^[+-]?(nan|inf|infinity)$/i;

/**
 * One coordinate token: a decimal number, or NaN for a non-finite one (the caller drops the
 * triangles that use it), including a decimal beyond the float32 range positions are stored
 * in. Anything else, including what Number() alone would accept (hex, binary, blank), fails
 * with `detail`.
 */
export function readCoordinate(token: string, detail: Record<string, number>): number {
  if (DECIMAL.test(token)) {
    const value = Number(token);
    return Number.isFinite(Math.fround(value)) ? value : Number.NaN;
  }
  if (NON_FINITE.test(token)) return Number.NaN;
  throw parseFailed(detail);
}

/** A growable typed array whose finish() returns an exact-length copy. */
class ArrayBuilder<A extends Float32Array | Float64Array | Uint32Array> {
  length = 0;
  private data: A;
  private readonly alloc: (length: number) => A;

  constructor(alloc: (length: number) => A) {
    this.alloc = alloc;
    this.data = alloc(1024);
  }

  push(value: number): void {
    if (this.length === this.data.length) {
      const grown = this.alloc(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length++] = value;
  }

  finish(): A {
    return this.data.slice(0, this.length) as A;
  }
}

export const floatBuilder = (): ArrayBuilder<Float32Array> => new ArrayBuilder((n) => new Float32Array(n));
export const float64Builder = (): ArrayBuilder<Float64Array> => new ArrayBuilder((n) => new Float64Array(n));
export const uintBuilder = (): ArrayBuilder<Uint32Array> => new ArrayBuilder((n) => new Uint32Array(n));

/** The indices without the triangles that use a bad vertex; the bodies' ranges are updated. */
export function dropTriangles(indices: Uint32Array, bodies: Body[], bad: { has(vertex: number): boolean }): Uint32Array {
  const out = new Uint32Array(indices.length);
  let n = 0;
  for (const body of bodies) {
    const first = n / 3;
    for (let i = 3 * body.triStart; i < 3 * (body.triStart + body.triCount); i += 3) {
      const a = indices[i] ?? 0;
      const b = indices[i + 1] ?? 0;
      const c = indices[i + 2] ?? 0;
      if (bad.has(a) || bad.has(b) || bad.has(c)) continue;
      out[n++] = a;
      out[n++] = b;
      out[n++] = c;
    }
    body.triStart = first;
    body.triCount = n / 3 - first;
  }
  return out.slice(0, n);
}

/** Space, tab, LF, VT, FF, CR. */
export function isSpace(byte: number): boolean {
  return byte === 0x20 || (byte >= 0x09 && byte <= 0x0d);
}

/** Whether `text` (ASCII) is at bytes[offset]. */
export function matchesAt(bytes: Uint8Array, text: string, offset: number): boolean {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/** The offset after an optional UTF-8 byte order mark. */
export function afterBom(bytes: Uint8Array): number {
  return matchesAt(bytes, '\xEF\xBB\xBF', 0) ? 3 : 0;
}

/** Whether the content, after an optional BOM and ASCII whitespace, starts with `text`. */
export function startsWith(bytes: Uint8Array, text: string): boolean {
  let i = afterBom(bytes);
  while (i < bytes.length && isSpace(bytes[i] ?? 0)) i++;
  return matchesAt(bytes, text, i);
}

/** The offset of `text` (ASCII) within bytes[from, to), or -1. */
export function indexOf(bytes: Uint8Array, text: string, from: number, to: number): number {
  const range = bytes.subarray(0, to);
  const first = text.charCodeAt(0);
  for (let i = range.indexOf(first, from); i !== -1; i = range.indexOf(first, i + 1)) {
    if (matchesAt(range, text, i)) return i;
  }
  return -1;
}

const utf8 = new TextDecoder();

/** bytes[start, end) decoded as UTF-8. */
export function textOf(bytes: Uint8Array, start: number, end: number): string {
  return utf8.decode(bytes.subarray(start, end));
}
