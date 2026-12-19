// A forward-only tag scanner over the UTF-8 bytes of an XML document (DESIGN §6.1): no
// DOMParser and no whole-file string. It reports the start and end tags whose names it is
// given and skips everything else. Nesting is not checked; the reader tracks its own context.
import { NO_PACE, PACE_EVERY, type Pace } from '../../geom/pace';
import { afterBom, indexOf, isSpace, matchesAt, parseFailed, textOf } from '../common';

/** A start tag's attributes, valid only during the `open` call that receives them. */
export interface XmlAttrs {
  get(name: string): string | undefined;
  /** Calls back with each attribute's name and a function that decodes its value, in document order. */
  forEach(visit: (name: string, value: () => string) => void): void;
}

export interface XmlHandler {
  open(name: string, attrs: XmlAttrs): void;
  close(name: string): void;
}

const LT = 0x3c;
const GT = 0x3e;
const SLASH = 0x2f;
const EQUALS = 0x3d;
const QUOTE = 0x22;
const APOSTROPHE = 0x27;

const ENTITY = /&(lt|gt|amp|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g;
const NAMED = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
]);

/** The five predefined entities and character references; any other entity stays as written. */
function decodeEntities(value: string): string {
  return value.replace(ENTITY, (whole, ref: string) => {
    if (!ref.startsWith('#')) return NAMED.get(ref) ?? whole;
    const code = ref.startsWith('#x') ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/**
 * More attributes than this on one reported tag is a malformed file: a 3MF element has a dozen at most, and a
 * handler reads them in one unpaced call (10 M of them held a Chromium worker 3.4–3.8 s).
 */
export const MAX_ATTRIBUTES = 65_536;

/** Reused for every reported tag: names decoded, values decoded only when asked for. */
class Attributes implements XmlAttrs {
  private readonly entries: { name: string; start: number; end: number }[] = [];
  private count = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
  }

  add(name: string, start: number, end: number): void {
    const entry = this.entries[this.count];
    if (entry) {
      entry.name = name;
      entry.start = start;
      entry.end = end;
    } else {
      this.entries.push({ name, start, end });
    }
    this.count++;
  }

  get(name: string): string | undefined {
    for (let k = 0; k < this.count; k++) {
      const entry = this.entries[k];
      if (entry?.name === name) return this.value(entry);
    }
    return undefined;
  }

  forEach(visit: (name: string, value: () => string) => void): void {
    for (let k = 0; k < this.count; k++) {
      const entry = this.entries[k];
      if (entry) visit(entry.name, () => this.value(entry));
    }
  }

  private value({ start, end }: { start: number; end: number }): string {
    const value = textOf(this.bytes, start, end);
    return value.includes('&') ? decodeEntities(value) : value;
  }
}

/**
 * Awaits `pace` before every PACE_EVERY-th markup construct (reported or not, the first included)
 * or attribute of a reported tag: one tag can hold millions.
 */
export async function scanXml(bytes: Uint8Array, names: ReadonlySet<string>, handler: XmlHandler, pace: Pace = NO_PACE): Promise<void> {
  const length = bytes.length;
  const failAt = (offset: number): never => {
    throw parseFailed({ offset });
  };
  const byteAt = (i: number): number => (i < length ? (bytes[i] ?? 0) : failAt(length));
  const skipSpace = (i: number): number => {
    while (i < length && isSpace(bytes[i] ?? 0)) i++;
    return i;
  };
  /** The offset just after the next `end` at or after `from`. */
  const skipPast = (end: string, from: number): number => {
    const at = indexOf(bytes, end, from, length);
    return at === -1 ? failAt(length) : at + end.length;
  };
  /** The offset just after the `>` that ends a tag or declaration, past quoted values and `[…]`. */
  const skipTag = (from: number): number => {
    let quote = 0;
    let depth = 0;
    for (let i = from; i < length; i++) {
      const b = bytes[i] ?? 0;
      if (quote !== 0) {
        if (b === quote) quote = 0;
      } else if (b === QUOTE || b === APOSTROPHE) quote = b;
      else if (b === 0x5b) depth++;
      else if (b === 0x5d) depth--;
      else if (b === GT && depth <= 0) return i + 1;
    }
    return failAt(length);
  };
  const nameEnd = (from: number): number => {
    let i = from;
    while (i < length && !isSpace(bytes[i] ?? 0) && bytes[i] !== GT && bytes[i] !== SLASH) i++;
    return i;
  };
  const attrs = new Attributes(bytes);

  let i = afterBom(bytes);
  let work = 0; // constructs and attributes
  for (;;) {
    const lt = bytes.indexOf(LT, i);
    if (lt === -1) return; // the rest is text
    if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
    if (matchesAt(bytes, '<?', lt)) i = skipPast('?>', lt + 2);
    else if (matchesAt(bytes, '<!--', lt)) i = skipPast('-->', lt + 4);
    else if (matchesAt(bytes, '<![CDATA[', lt)) i = skipPast(']]>', lt + 9);
    else if (matchesAt(bytes, '<!', lt)) i = skipTag(lt + 2); // DOCTYPE, with its internal subset
    else if (bytes[lt + 1] === SLASH) {
      const end = nameEnd(lt + 2);
      const name = textOf(bytes, lt + 2, end);
      i = skipTag(end);
      if (names.has(name)) handler.close(name);
    } else {
      const end = nameEnd(lt + 1);
      const name = textOf(bytes, lt + 1, end);
      if (!names.has(name)) {
        i = skipTag(end);
        continue;
      }
      attrs.clear();
      let j = skipSpace(end);
      let selfClosing = false;
      for (;;) {
        const b = byteAt(j);
        if (b === GT) break;
        if (b === SLASH) {
          if (byteAt(j + 1) !== GT) failAt(j);
          selfClosing = true;
          j++;
          break;
        }
        const keyStart = j;
        if (attrs.size === MAX_ATTRIBUTES) failAt(keyStart);
        while (j < length && !isSpace(bytes[j] ?? 0) && bytes[j] !== EQUALS && bytes[j] !== GT && bytes[j] !== SLASH) j++;
        const key = textOf(bytes, keyStart, j);
        j = skipSpace(j);
        if (byteAt(j) !== EQUALS) failAt(j);
        j = skipSpace(j + 1);
        const quote = byteAt(j);
        if (quote !== QUOTE && quote !== APOSTROPHE) failAt(j);
        const close = bytes.indexOf(quote, j + 1);
        if (close === -1) failAt(length);
        if ((work++ & (PACE_EVERY - 1)) === 0) await pace();
        attrs.add(key, j + 1, close);
        j = skipSpace(close + 1);
      }
      i = j + 1;
      handler.open(name, attrs);
      if (selfClosing) handler.close(name);
    }
  }
}
