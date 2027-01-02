// The refusals of a PLY or GLB that say their cause (DESIGN §6.1), and the one every reader shares
// (a file whose every triangle has a corner with no valid position). Each is today's error with
// today's code and detail, and the two lines to show: `message` and `detail.say`. The words are
// written here and reach the page in the error: the first load carries none of them. Nothing here
// decides whether a file is refused; each is made on a path that already ends in a refusal.
import { AppError } from '../rpc/protocol';
import type { ParseResult } from './common';
import { quotedNames, type ImportNote } from './notes';
import type { Sniffed } from './sniff';

type Unread = Extract<ImportNote, { kind: 'extensions' }>;

const WITHOUT_FEATURES = 'Export it again without those features, or as STL or 3MF.';

/**
 * The refusal of a file that gave no triangle, when its cause is known: the first that holds of a
 * corner with no valid position, faces too short, lines, points alone, and (GLB) extensions not
 * read. Null when none is known, and for a GLB with objects in a scene that was not read: what the
 * scene read holds is then not what the file holds, and none of these is true of the file. So too
 * of a 3MF with triangles in an object no build item places (`unplaced`), whose bad corners are not
 * the file's; and a PLY with rows that were not read and may hold faces (`unread`) is not called a
 * point cloud.
 */
export function noSurface(format: Sniffed, { mesh, nanDropped, notes = [], unread: skipped, unplaced }: ParseResult): AppError | null {
  const empty = (message: string, say: string): AppError => new AppError('empty-model', message, { detail: { say } });
  const note = <K extends ImportNote['kind']>(kind: K): Extract<ImportNote, { kind: K }> | undefined =>
    notes.find((n): n is Extract<ImportNote, { kind: K }> => n.kind === kind);
  if (note('scenes')) return null;
  if (nanDropped > 0) {
    if (unplaced) return null;
    return empty('Every triangle in this file has a corner with no valid position, so none could be read.', 'Export it again from the program that made it.');
  }
  if ((note('short-faces')?.count ?? 0) > 0) {
    return empty(
      'Every face or strip in this file has fewer than 3 corners, so the file has no surface.',
      'Export the model again and check that it contains geometry.',
    );
  }
  const lines = note('lines');
  if (lines?.lines) {
    return empty(
      `This file has only ${lines.points ? 'lines and points' : 'lines'}, which have no surface.`,
      'Export the model as a mesh or a solid, not as a wireframe or a sketch.',
    );
  }
  if (lines?.points || (format === 'ply' && mesh.positions.length > 0 && !skipped)) {
    return empty(
      'This file is a point cloud: it has points but no surface.',
      'skadify needs a surface. Turn the points into a mesh in the program that made the file (often called “point cloud to mesh” or surface reconstruction), then export it again.',
    );
  }
  const unread = note('extensions');
  if (format === 'glb' && unread && unread.names.length > 0) {
    return empty(`skadify found no surface in this file. The file uses glTF features skadify does not read: ${quotedNames(unread)}.`, WITHOUT_FEATURES);
  }
  return null;
}

/** A limit as the sentences write it: a whole number of millions in words, any other as `String` gives it. */
const limitOf = (limit: number): string => (limit > 0 && limit % 1e6 === 0 ? `${limit / 1e6} million` : String(limit));

/** More triangles than `limit`; how many is not known, the count stops at the first one over. */
export function overTriangles(limit: number): AppError {
  return new AppError('too-large', `This model has more than ${limitOf(limit)} triangles, the most skadify reads.`, {
    detail: { limit, say: 'Export it with less detail.' },
  });
}

/** A GLB with more bodies than `limit`; `bodies` is the count where the reader stopped. */
export function overBodies(bodies: number, limit: number): AppError {
  return new AppError('too-large', `This file has more than ${limit} separate parts, the most skadify reads.`, {
    detail: { bodies, limit, say: 'Join parts in the program that made it, or export fewer of them.' },
  });
}

/** A GLB whose JSON chunk is over `limit` bytes. Decimal MB with one decimal, rounded up: a chunk just over is never shown as the limit. */
export function overJson(jsonBytes: number, limit: number): AppError {
  const mb = (Math.ceil(jsonBytes / 1e5) / 10).toFixed(1);
  return new AppError('too-large', `This GLB file’s scene description (its JSON chunk) is ${mb} MB, and skadify reads up to ${limit / 1e6} MB of it.`, {
    detail: { jsonBytes, limit, say: 'Export it again with fewer objects, or with its data stored as binary rather than as text.' },
  });
}

/**
 * A GLB whose geometry is in a buffer with a `uri`, by what the uri is; null for a value that is
 * no string. The uri is the file's text: it is looked at for how it starts, never shown, resolved or fetched.
 */
export function outsideFile(uri: unknown): AppError | null {
  if (typeof uri !== 'string') return null;
  if (/^data:/i.test(uri)) {
    return new AppError('parse-failed', 'This GLB file keeps its geometry as text inside the file (a data: URI), which skadify does not read.', {
      detail: { say: 'Export it again as binary glTF (.glb) with its data stored as binary.' },
    });
  }
  return new AppError(
    'parse-failed',
    'This GLB file keeps its geometry in a separate file, which skadify cannot see: it reads only the file you drop and fetches nothing.',
    { detail: { say: 'Export it again as a single .glb file with everything inside.' } },
  );
}

/** A file named .gltf that starts as JSON does. */
export function textGltf(): AppError {
  return new AppError(
    'unsupported-format',
    'This is a glTF file in its text form (.gltf). skadify reads only the binary form (.glb), which holds everything in one file.',
    { detail: { say: 'Export it as binary glTF (.glb) and drop that.' } },
  );
}

export function compressedWith(which: 'Draco' | 'meshopt'): AppError {
  return new AppError('compressed-glb', `This GLB file is compressed with ${which}, which skadify cannot read.`, {
    detail: { say: 'Export it again with compression switched off.' },
  });
}

/** `error`, a GLB's `parse-failed` with no words of its own, naming the extensions the file requires that are not read. */
export function needsUnread(error: AppError, unread: Unread): AppError {
  return new AppError('parse-failed', `This GLB file could not be read. It says it needs glTF features skadify does not read: ${quotedNames(unread)}.`, {
    detail: { ...error.detail, say: WITHOUT_FEATURES },
    recoverable: error.recoverable,
  });
}
