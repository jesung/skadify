// What a dropped file is: by its content first, its name second (DESIGN §6.1). Runs in the
// geometry worker only.
import { unzipSync } from 'fflate';
import { indexOf, matchesAt, startsWith } from './common';
import { binaryTriangleCount } from './stl';

export type Sniffed = 'stl' | 'obj' | '3mf' | 'ply' | 'glb' | 'step' | 'iges' | 'brep' | 'f3d-archive' | 'unknown';

/** How far into a file the text markers are looked for. */
const HEAD = 65_536;

const BY_EXTENSION = new Map<string, Sniffed>([
  ['stl', 'stl'],
  ['obj', 'obj'],
  ['3mf', '3mf'],
  ['ply', 'ply'],
  ['glb', 'glb'],
  ['step', 'step'],
  ['stp', 'step'],
  ['brep', 'brep'],
  ['brp', 'brep'],
  ['f3d', 'f3d-archive'],
  ['f3z', 'f3d-archive'],
]);

export function sniff(bytes: Uint8Array, name: string): Sniffed {
  const dot = name.lastIndexOf('.');
  const extension = dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
  const byExtension = (): Sniffed => BY_EXTENSION.get(extension) ?? 'unknown';
  const head = Math.min(bytes.length, HEAD);

  if (matchesAt(bytes, 'PK\x03\x04', 0)) {
    const entries = zipEntryNames(bytes);
    return entries ? zipKind(entries) : byExtension();
  }
  if (matchesAt(bytes, 'glTF', 0)) return 'glb';
  if (startsWith(bytes, 'ISO-10303-21')) return 'step';
  // Before the ASCII test: binary headers often begin with "solid".
  if (binaryTriangleCount(bytes) !== null) return 'stl';
  if (startsWith(bytes, 'solid') && indexOf(bytes, 'facet', 0, head) !== -1) return 'stl';
  // LF, CR LF, or the lone CR of old Mac exporters.
  if (startsWith(bytes, 'ply\n') || startsWith(bytes, 'ply\r')) return 'ply';
  if (indexOf(bytes, 'DBRep_DrawableShape', 0, head) !== -1) return 'brep';
  // Column 73 of an IGES line holds its section letter; the first line is in section S.
  if ((extension === 'igs' || extension === 'iges') && bytes.length >= 73 && bytes[72] === 0x53) return 'iges';
  return byExtension();
}

/** The entry names, lowercase, without inflating anything; null if fflate cannot list them. */
function zipEntryNames(bytes: Uint8Array): string[] | null {
  const names: string[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        names.push(file.name.toLowerCase());
        return false;
      },
    });
  } catch {
    return null;
  }
  return names;
}

function zipKind(names: string[]): Sniffed {
  // Fusion first: a stray [Content_Types].xml must not send a Fusion archive to the 3MF reader.
  if (names.some((n) => n.endsWith('.smb') || n.endsWith('.smbh') || n.endsWith('.f3d'))) return 'f3d-archive';
  if (names.some((n) => n === '[content_types].xml' || (n.startsWith('3d/') && n.endsWith('.model')))) return '3mf';
  return 'unknown';
}
