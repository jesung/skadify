// What a reader left out, did not apply, or cut in a way that may be wrong (owner decision 20;
// DESIGN §6.1). A reader returns typed notes; `sayNotes` makes the sentences Model's list shows.
// The words are written here and reach the page in `ModelData.notes`: the first load carries none.

export type ImportNote =
  /** PLY faces and strip runs of fewer than three indices; GLB strips and fans of one or two corners. */
  | { kind: 'short-faces'; count: number }
  /** Faces of four or more corners whose fan is not known to be right: what `cutPolygons` returns. */
  | { kind: 'fans'; count: number }
  /** Geometry with no surface that was passed over. */
  | { kind: 'lines'; lines: boolean; points: boolean }
  /** GLB: a scene other than the one read reaches a node with a mesh that the read scene does not. */
  | { kind: 'scenes' }
  /** GLB: a node that gives a body has a skin, which is not applied. */
  | { kind: 'rig' }
  /** GLB: a body's mesh has a morph target that moves points and a weight other than 0. */
  | { kind: 'shape-keys' }
  /** GLB: an animation channel targets a body's node or a node above it. */
  | { kind: 'animation' }
  /** GLB: extensions the file names that are neither read nor passed over; `names` as `shownName` gives them. */
  | { kind: 'extensions'; names: string[]; more: boolean };

/** The kinds in the order their sentences are shown. */
const ORDER: readonly ImportNote['kind'][] = ['short-faces', 'fans', 'lines', 'scenes', 'rig', 'shape-keys', 'animation', 'extensions'];

/**
 * glTF extensions taken to have nothing to do with shape, by the start of their name: materials,
 * textures, lights and metadata under Khronos's own prefixes. A guess read off the names in
 * Khronos's registry (22 of its 57 on 2026-12-25), not off real files; a vendor's name never passes.
 */
const PASSED = ['KHR_materials_', 'KHR_texture_', 'EXT_texture_', 'KHR_lights_', 'EXT_lights_', 'KHR_xmp'];

/** The longest name shown with no place to break. */
const UNBROKEN_UNITS = 24;
/** The units of a name that are shown; "…" stands for the rest. */
const SHOWN_UNITS = 40;
/** A UTF-16 unit that is shown as "?": any but A-Z a-z 0-9 _ . and -. */
const NOT_SHOWN = '[^\\w.-]';
const NOT_SHOWN_UNITS = new RegExp(NOT_SHOWN, 'g');

/**
 * An extension's name as the list shows it. It is the file's text: its first 40 UTF-16 units, "…"
 * after them when there were more, and "?" for every unit outside A-Z a-z 0-9 _ . and -. The list
 * has no rule to break a long word, so what is longer than `UNBROKEN_UNITS` gets a zero-width
 * space after every 12th unit that another follows. Constant work, however long the name.
 */
export function shownName(name: string): string {
  const safe = name.slice(0, SHOWN_UNITS).replace(NOT_SHOWN_UNITS, '?');
  let out = safe.slice(0, safe.length > UNBROKEN_UNITS ? 12 : SHOWN_UNITS);
  for (let i = out.length; i < safe.length; i += 12) out += `\u200b${safe.slice(i, i + 12)}`;
  return name.length > SHOWN_UNITS ? `${out}…` : out;
}

// One pattern answers, of a name met for the first time or the ten millionth, whether it is one
// of a set: the engine reads the name once, and no string is made. A name of the set is a list
// of pattern pieces, one a unit, and an end.
type Pieces = string[];
/** The names that `shownName` shows as it shows `name`. */
const shownAs = (name: string): Pieces => [
  ...name
    .slice(0, SHOWN_UNITS)
    .split('')
    .map((unit) => (/[\w-]/.test(unit) ? unit : unit === '.' ? '\\.' : NOT_SHOWN)),
  name.length > SHOWN_UNITS ? '[^]' : '$',
];
/** The names that start with `name`, which is not cut and has only units shown as written. */
const startOf = (name: string): Pieces => [...shownAs(name).slice(0, -1), ''];

/**
 * The pattern of the names from piece `at` on, which are alike before it. The pieces at one place
 * are apart (two units shown as written, or one and `NOT_SHOWN`), so the names are told apart
 * there and a name is matched in one pass, whatever the set.
 */
function patternOf(names: Pieces[], at: number): string {
  const byPiece = new Map<string, Pieces[]>();
  for (const name of names) {
    const piece = name[at] ?? '';
    byPiece.set(piece, [...(byPiece.get(piece) ?? []), name]);
  }
  const parts = [...byPiece].map(([piece, group]) => piece + (group.some((name) => name.length > at + 1) ? patternOf(group, at + 1) : ''));
  return parts.length === 1 ? (parts[0] ?? '') : `(?:${parts.join('|')})`;
}

const matcher = (names: Pieces[]): RegExp => new RegExp(`^${patternOf(names, 0)}`);

// The shortest names cost the file least to hold, so a match is too dear for them: such a name
// is a whole number, the same for two names exactly when they are shown alike.
const SHORT_UNITS = 3;
/** 1 to 65 for the units shown as written, 0 for one shown as "?". */
const CODES = new Uint8Array(128);
for (let unit = 0, code = 0; unit < CODES.length; unit++) {
  if (/[\w.-]/.test(String.fromCharCode(unit))) CODES[unit] = ++code;
}

/** The number of a name of 1 to `SHORT_UNITS` units: its length and seven bits a unit. */
function shortKey(name: string): number {
  let key = name.length;
  for (let i = 0; i < name.length; i++) {
    const unit = name.charCodeAt(i);
    key = (key << 7) | (unit < CODES.length ? (CODES[unit] ?? 0) : 0);
  }
  return key;
}

const PASSED_START = matcher(PASSED.map(startOf));

/** Whether a GLB may use the extension without a sentence. */
export const passedExtension = (name: string): boolean => PASSED_START.test(name);

/** The names of extensions not read that a note shows. */
const MAX_NAMES = 3;

/**
 * The names a GLB lists, as an `extensions` note: the first `MAX_NAMES` distinct shown names that
 * are neither one of `read` nor passed over, in the order met, and whether there was one more.
 * A file can list tens of millions, so a name that adds nothing costs one comparison with the
 * name before it, then a few whole numbers when it is short, or one match that reads no more than
 * its shown units. Nothing is made for it.
 */
export class UnreadNames {
  private readonly names: string[] = [];
  private readonly known: Pieces[];
  /** Matches a name that adds nothing: one read, passed, or shown as a kept name is. */
  private nothingNew: RegExp;
  /** The numbers of the kept names that are short. */
  private readonly short: number[] = [];
  private more = false;

  /** `read`: the names that get no sentence beside the passed ones. Each is shown as written. */
  constructor(read: readonly string[]) {
    this.known = [...read.map(shownAs), ...PASSED.map(startOf)];
    this.nothingNew = matcher(this.known);
  }

  /** Takes `list[from]` to `list[to - 1]`; what is no name is passed over. True when a name is one more than are shown: no later name changes the note. */
  take(list: readonly unknown[], from: number, to: number): boolean {
    const { short } = this;
    let last = '';
    let nothingNew = this.nothingNew;
    scan: for (let i = from; i < to; i++) {
      const name = list[i];
      if (typeof name !== 'string' || name === '' || name === last) continue;
      last = name;
      if (name.length <= SHORT_UNITS) {
        const key = shortKey(name);
        for (let k = 0; k < short.length; k++) {
          if (short[k] === key) continue scan;
        }
      }
      if (nothingNew.test(name)) continue;
      if (this.names.length === MAX_NAMES) {
        this.more = true;
        return true;
      }
      this.names.push(shownName(name));
      this.known.push(shownAs(name));
      nothingNew = this.nothingNew = matcher(this.known);
      if (name.length <= SHORT_UNITS) short.push(shortKey(name));
    }
    return false;
  }

  note(): Extract<ImportNote, { kind: 'extensions' }> | null {
    return this.names.length > 0 ? { kind: 'extensions', names: this.names, more: this.more } : null;
  }
}

/** The names of an `extensions` note as a sentence writes them: each in “ ”, then " and others" when there were more. */
export const quotedNames = ({ names, more }: Extract<ImportNote, { kind: 'extensions' }>): string =>
  `${names.map((name) => `“${name}”`).join(', ')}${more ? ' and others' : ''}`;

const counted = (k: number, one: string, many: string): string => (k === 1 ? one : many.replace('#', String(k)));

function say(note: ImportNote): string | null {
  if (note.kind === 'short-faces') {
    if (note.count < 1) return null;
    return counted(
      note.count,
      'A face or strip in the file has fewer than 3 corners. It has no surface and was left out.',
      '# faces or strips in the file have fewer than 3 corners. They have no surface and were left out.',
    );
  }
  if (note.kind === 'fans') {
    if (note.count < 1) return null;
    return counted(
      note.count,
      'skadify could not find a right way to cut a face with 4 or more corners into triangles. It was cut from its first corner, which may be wrong.',
      'skadify could not find a right way to cut # faces with 4 or more corners into triangles. They were cut from their first corner, which may be wrong.',
    );
  }
  if (note.kind === 'lines') {
    if (!note.lines && !note.points) return null;
    const what = note.lines && note.points ? 'lines and points' : note.lines ? 'lines' : 'points';
    return `This file also has ${what}, which have no surface. They were left out.`;
  }
  if (note.kind === 'scenes') {
    return 'This file has more than one scene. skadify read the one the file opens with; another scene has objects that were not read.';
  }
  if (note.kind === 'rig') {
    return 'This file has a rig (a skeleton that poses the model). skadify does not apply it: the part is read as it was modelled, and its size or pose may differ from what other programs show.';
  }
  if (note.kind === 'shape-keys') {
    return 'This file has shape keys (morph targets) that are switched on. skadify does not apply them: the part is read in its base shape.';
  }
  if (note.kind === 'animation') return 'This file has animation for the part. The part is read as it stands before any animation plays.';
  if (note.names.length < 1) return null;
  return `This file uses glTF features skadify does not read: ${quotedNames(note)}. The part may differ from what other programs show.`;
}

/** The repairs that change the part's shape (holes filled, triangles left out), as sentences: first in the list. */
export function sayRepairs(r: { holesFilled: number; degenerate: number; duplicate: number }): string[] {
  const out: string[] = [];
  if (r.holesFilled > 0) out.push(counted(r.holesFilled, 'A hole in the model’s surface was filled.', '# holes in the model’s surface were filled.'));
  const left = r.degenerate + r.duplicate;
  if (left > 0) out.push(counted(left, 'A triangle with no area, or repeated, was left out.', '# triangles with no area, or repeated, were left out.'));
  return out;
}

/**
 * The sentences for a load, in the order shown: the triangles dropped for a corner with no valid
 * position (`nanDropped`), then one for each kind in `notes`, in this file's order whatever order
 * the reader found them in. The first note of a kind is the one said.
 */
export function sayNotes(nanDropped: number, notes: readonly ImportNote[]): string[] {
  const out: string[] = [];
  if (nanDropped > 0) {
    out.push(
      counted(
        nanDropped,
        'A triangle with a corner that has no valid position was left out.',
        '# triangles with a corner that has no valid position were left out.',
      ),
    );
  }
  for (const kind of ORDER) {
    const note = notes.find((n) => n.kind === kind);
    const text = note ? say(note) : null;
    if (text !== null) out.push(text);
  }
  return out;
}
