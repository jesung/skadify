// What a reader left out, did not apply, or cut in a way that may be wrong (owner decision 20;
// DESIGN §6.1). A reader returns typed notes; `sayNotes` makes the sentences Model's list shows.
// The words are written here and reach the page in `ModelData.notes`: the first load carries none.

export type ImportNote =
  /** PLY faces and strip runs of fewer than three indices. */
  | { kind: 'short-faces'; count: number }
  /** Faces of four or more corners whose fan is not known to be right: what `cutPolygons` returns. */
  | { kind: 'fans'; count: number }
  /** Geometry with no surface that was passed over. */
  | { kind: 'lines'; lines: boolean; points: boolean };

/** The kinds in the order their sentences are shown. */
const ORDER: readonly ImportNote['kind'][] = ['short-faces', 'fans', 'lines'];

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
  if (!note.lines && !note.points) return null;
  const what = note.lines && note.points ? 'lines and points' : note.lines ? 'lines' : 'points';
  return `This file also has ${what}, which have no surface. They were left out.`;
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
