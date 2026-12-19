// Wavefront OBJ (DESIGN §6.1): `v` and `f` lines, and `o` starts a body; every other keyword is
// ignored, `g` among them: exporters write a group per material on a single shell, and a closed
// cube with a group per face would read as six open bodies. Positions are every `v` in file
// order, indexed as written.
import { TEXT_PACE_EVERY, type Pace } from '../geom/pace';
import type { Body } from '../geom/types';
import {
  afterBom,
  floatBuilder,
  isSpace,
  MAX_BODIES,
  meshWithBodies,
  newBody,
  parseFailed,
  readCoordinate,
  textOf,
  tooLarge,
  uintBuilder,
  type ParseResult,
} from './common';

const LF = 0x0a;
const CR = 0x0d;
const HASH = 0x23;
const SLASH = 0x2f;
// The keywords read; each is one letter long.
const V = 0x76;
const F = 0x66;
const O = 0x6f;

export async function parseObj(bytes: Uint8Array, maxTriangles: number, pace: Pace): Promise<ParseResult> {
  const positions = floatBuilder();
  const indices = uintBuilder();
  const bad = new Set<number>(); // vertices with a non-finite coordinate, stored as 0
  let body = newBody('Body 1', 0, 0);
  const bodies: Body[] = [body];
  let started = 1; // bodies started, for the default names
  let triangles = 0;
  // Positive indices may point forward: the largest is checked against the final count.
  let maxIndex = -1;
  let maxIndexLine = 0;
  const tokens = new LineTokens(bytes);
  // Lines, and the tokens of `f` and `o` lines, since the start: a line can hold millions.
  let work = 0;
  const due = (): boolean => (work++ & (TEXT_PACE_EVERY - 1)) === 0;

  // A line ends at LF, CR or CR LF. The next LF and CR at or after the line's start
  // (byteLength when there is none) are each searched for again only once passed.
  let line = 0;
  let lf = -1;
  let cr = -1;
  for (let start = afterBom(bytes); start < bytes.length; ) {
    if (due()) await pace();
    line++;
    if (lf < start) lf = nextOf(bytes, LF, start);
    if (cr < start) cr = nextOf(bytes, CR, start);
    const lineEnd = Math.min(lf, cr);
    tokens.reset(start, lineEnd);
    start = lineEnd + (lineEnd === cr && lf === cr + 1 ? 2 : 1);
    if (!tokens.next()) continue;
    const keyword = tokens.end - tokens.start === 1 ? bytes[tokens.start] : undefined;

    if (keyword === V) {
      const vertex = positions.length / 3;
      for (let k = 1; k <= 3; k++) {
        if (!tokens.next()) throw parseFailed({ line });
        const value = readCoordinate(tokens.text(), { line });
        if (Number.isNaN(value)) bad.add(vertex);
        positions.push(Number.isNaN(value) ? 0 : value);
      }
    } else if (keyword === F) {
      // An n-gon is fanned from its first vertex, as its indices are read.
      let [count, first, previous] = [0, 0, 0];
      while (tokens.next()) {
        if (due()) await pace();
        const index = vertexIndex(bytes, tokens.start, tokens.end, positions.length / 3, line);
        if (index > maxIndex) {
          maxIndex = index;
          maxIndexLine = line;
        }
        if (count === 0) first = index;
        else if (count >= 2) {
          if (body.triCount === 0 && bodies.length > MAX_BODIES) throw tooLarge({ bodies: bodies.length, limit: MAX_BODIES });
          if (++triangles > maxTriangles) throw tooLarge({ limit: maxTriangles });
          indices.push(first);
          indices.push(previous);
          indices.push(index);
          body.triCount++;
        }
        previous = index;
        count++;
      }
      if (count < 3) throw parseFailed({ line });
    } else if (keyword === O) {
      // The rest of the line, trimmed: from the second token to the end of the last.
      let [from, to] = [-1, -1];
      while (tokens.next()) {
        if (due()) await pace();
        if (from === -1) from = tokens.start;
        to = tokens.end;
      }
      const name = from === -1 ? '' : textOf(bytes, from, to);
      if (body.triCount > 0) {
        started++;
        body = newBody(name || `Body ${started}`, triangles, 0);
        bodies.push(body);
      } else {
        body.name = name || `Body ${started}`;
      }
    }
  }

  if (maxIndex >= positions.length / 3) throw parseFailed({ line: maxIndexLine });
  let nanDropped = 0;
  let kept = indices.finish();
  if (bad.size > 0) {
    const filtered = dropTriangles(kept, bodies, bad);
    nanDropped = (kept.length - filtered.length) / 3;
    kept = filtered;
  }
  const nonEmpty = bodies.filter((b) => b.triCount > 0);
  return { mesh: meshWithBodies(positions.finish(), kept, nonEmpty), bodies: nonEmpty, declaredUnit: null, scaleToMm: 1, nanDropped };
}

/** The offset of the first `byte` at or after `from`, or bytes.length. */
function nextOf(bytes: Uint8Array, byte: number, from: number): number {
  const i = bytes.indexOf(byte, from);
  return i === -1 ? bytes.length : i;
}

/** The whitespace-separated tokens of one line, up to a `#` comment, read one at a time. */
class LineTokens {
  /** The current token, [start, end). */
  start = 0;
  end = 0;
  private readonly bytes: Uint8Array;
  private lineEnd = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  reset(start: number, lineEnd: number): void {
    this.end = start;
    this.lineEnd = lineEnd;
  }

  /** Moves to the next token; false at the end of the line or a comment. */
  next(): boolean {
    const { bytes, lineEnd } = this;
    let i = this.end;
    while (i < lineEnd && isSpace(bytes[i] ?? 0)) i++;
    if (i === lineEnd || bytes[i] === HASH) return false;
    this.start = i;
    while (i < lineEnd && !isSpace(bytes[i] ?? 0) && bytes[i] !== HASH) i++;
    this.end = i;
    return true;
  }

  text(): string {
    return textOf(this.bytes, this.start, this.end);
  }
}

/**
 * The 0-based vertex of a face token (`i`, `i/j`, `i/j/k`, `i//k`): a non-zero integer before
 * the first slash, negative counting back from the vertices read so far.
 */
function vertexIndex(bytes: Uint8Array, start: number, end: number, vertices: number, line: number): number {
  let i = start;
  const negative = bytes[i] === 0x2d;
  if (negative || bytes[i] === 0x2b) i++;
  let value = 0;
  let digits = 0;
  for (; i < end && bytes[i] !== SLASH; i++, digits++) {
    const digit = (bytes[i] ?? 0) - 0x30;
    if (digit < 0 || digit > 9) throw parseFailed({ line });
    value = 10 * value + digit;
  }
  if (digits === 0 || value === 0) throw parseFailed({ line });
  if (!negative) return value - 1;
  if (value > vertices) throw parseFailed({ line });
  return vertices - value;
}

/** The indices without the triangles that use a bad vertex; the bodies' ranges are updated. */
function dropTriangles(indices: Uint32Array, bodies: Body[], bad: Set<number>): Uint32Array {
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
