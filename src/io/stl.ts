// STL, binary and ASCII (DESIGN §6.1). The result is a soup: three vertices per triangle in
// file order (the session's repair welds them). File normals are ignored.
import { PACE_EVERY, TEXT_PACE_EVERY, type Pace } from '../geom/pace';
import {
  afterBom,
  floatBuilder,
  isSpace,
  matchesAt,
  newBody,
  parseFailed,
  readCoordinate,
  startsWith,
  textOf,
  tooLarge,
  type ParseResult,
} from './common';

/** n when the file is exactly a binary STL of n triangles (84 + 50·n bytes), else null. */
export function binaryTriangleCount(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 84) return null;
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
  return 84 + 50 * n === bytes.byteLength ? n : null;
}

export async function parseStl(bytes: Uint8Array, maxTriangles: number, pace: Pace): Promise<ParseResult> {
  const n = binaryTriangleCount(bytes);
  if (n !== null) return readBinary(bytes, n, maxTriangles, pace);
  if (startsWith(bytes, 'solid')) return readAscii(bytes, maxTriangles, pace);
  // A binary STL cut short or padded, or not an STL at all.
  throw parseFailed({ offset: bytes.byteLength >= 84 ? bytes.byteLength : 0 });
}

function soup(positions: Float32Array, nanDropped: number): ParseResult {
  const indices = new Uint32Array(positions.length / 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  const body = newBody('Body 1', 0, indices.length / 3);
  return { mesh: { positions, indices }, bodies: [body], declaredUnit: null, scaleToMm: 1, nanDropped };
}

async function readBinary(bytes: Uint8Array, n: number, maxTriangles: number, pace: Pace): Promise<ParseResult> {
  if (n > maxTriangles) throw tooLarge({ triangles: n, limit: maxTriangles });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const positions = new Float32Array(9 * n);
  let kept = 0;
  for (let t = 0; t < n; t++) {
    if ((t & (PACE_EVERY - 1)) === 0) await pace();
    const vertices = 84 + 50 * t + 12; // after the normal
    let finite = true;
    // A dropped triangle's values are overwritten by the next kept one, or cut off below.
    for (let k = 0; k < 9; k++) {
      const value = view.getFloat32(vertices + 4 * k, true);
      finite &&= Number.isFinite(value);
      positions[9 * kept + k] = value;
    }
    if (finite) kept++;
  }
  return soup(kept === n ? positions : positions.slice(0, 9 * kept), n - kept);
}

/** Whitespace-separated tokens; the current one is bytes[start, end). */
class Tokens {
  start = 0;
  end: number;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array, from: number) {
    this.bytes = bytes;
    this.end = from;
  }

  /** Moves to the next token; false at the end of the file, with start = byteLength. */
  next(): boolean {
    const { bytes } = this;
    let i = this.end;
    while (i < bytes.length && isSpace(bytes[i] ?? 0)) i++;
    let j = i;
    while (j < bytes.length && !isSpace(bytes[j] ?? 0)) j++;
    this.start = i;
    this.end = j;
    return i < j;
  }

  is(word: string): boolean {
    return this.end - this.start === word.length && matchesAt(this.bytes, word, this.start);
  }

  text(): string {
    return textOf(this.bytes, this.start, this.end);
  }

  /** Moves to the end of the current line, its LF or CR; next() skips that, and the LF of a CR LF, as space. */
  skipLine(): void {
    const { bytes } = this;
    let i = this.end;
    while (i < bytes.length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
    this.end = i;
  }
}

/**
 * `solid name` … `endsolid name` blocks of `facet normal i j k / outer loop / vertex x y z
 * (three times) / endloop / endfacet`. EOF is accepted after a whole facet or `endsolid`.
 */
async function readAscii(bytes: Uint8Array, maxTriangles: number, pace: Pace): Promise<ParseResult> {
  const tokens = new Tokens(bytes, afterBom(bytes));
  const fail = (): never => {
    throw parseFailed({ offset: tokens.start });
  };
  const expect = (word: string): void => {
    if (!tokens.next() || !tokens.is(word)) fail();
  };
  const positions = floatBuilder();
  const corners = new Float64Array(9);
  let triangles = 0;
  let nanDropped = 0;
  let inSolid = false;
  let step = 0;

  while (tokens.next()) {
    if ((step++ & (TEXT_PACE_EVERY - 1)) === 0) await pace();
    if (tokens.is(inSolid ? 'endsolid' : 'solid')) {
      tokens.skipLine(); // the rest of the line is the solid's name
      inSolid = !inSolid;
      continue;
    }
    if (!inSolid || !tokens.is('facet')) fail();
    expect('normal');
    for (let k = 0; k < 3; k++) if (!tokens.next()) fail();
    expect('outer');
    expect('loop');
    let finite = true;
    for (let v = 0; v < 3; v++) {
      expect('vertex');
      for (let k = 0; k < 3; k++) {
        if (!tokens.next()) fail();
        const value = readCoordinate(tokens.text(), { offset: tokens.start });
        finite &&= !Number.isNaN(value);
        corners[3 * v + k] = value;
      }
    }
    expect('endloop');
    expect('endfacet');
    if (++triangles > maxTriangles) throw tooLarge({ limit: maxTriangles });
    if (finite) corners.forEach((value) => positions.push(value));
    else nanDropped++;
  }
  return soup(positions.finish(), nanDropped);
}
