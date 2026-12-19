// The Model step's size rule (B1; combined spec §3, review §3 B1): pure, measured against the chosen board. A file that
// declares no unit is read as mm; when the part is then smaller than one hole of the board, the size cannot be right
// and the step asks before anything else. Sizes are worked out here for the screen only and are never stored.
import type { ModelData, Vec3 } from '../geom/types';
import { systemOf } from '../systems/registry';

/** What the rule needs of a board: the hole's longer side and the distance between holes along a row, mm. */
export interface BoardMeasure {
  hole: number;
  pitch: number;
}

/** The measure of system `id`; null for a system that is not a board with holes. */
export function boardMeasure(id: string): BoardMeasure | null {
  const system = systemOf(id);
  if (!system || system.lattice.kind !== 'points') return null;
  return { hole: Math.max(system.board.holeW, system.board.holeH), pitch: system.lattice.a[0] };
}

/** mm per inch. */
export const INCH = 25.4;

export type Size = readonly [number, number, number];

/** The extents of a box along x, y and z. */
export const sizeOf = ({ min, max }: { min: Vec3; max: Vec3 }): Size => [max[0] - min[0], max[1] - min[1], max[2] - min[2]];

/** How many holes a width spans along a row, to the nearest whole one. */
export const holesWide = (width: number, board: BoardMeasure): number => Math.round(width / board.pitch);

/** Smaller than one hole: the part's longest side is shorter than the hole is long. */
export const smallerThanAHole = (size: Size, board: BoardMeasure): boolean => Math.max(...size) < board.hole;

export interface SizeCheck {
  /** The part as it is read now, mm. */
  size: Size;
  /** Holes its width (x) spans on this board. */
  holes: number;
  /** The size cannot be right: the question to ask, with the part as it would be if it was made in inches. */
  ask: { inches: Size; holes: number } | null;
}

/**
 * The size of a model against a board. `ask` is set only while the file declares no unit, mm is applied and the part
 * is smaller than one hole; `answered` (the user said it really is this small) clears it.
 */
export function checkSize(model: Pick<ModelData, 'bbox' | 'unit'>, systemId: string, answered = false): SizeCheck | null {
  const board = boardMeasure(systemId);
  if (!board) return null;
  const size = sizeOf(model.bbox);
  const holes = holesWide(size[0], board);
  const open = !answered && model.unit.declared === null && model.unit.applied === 'mm' && smallerThanAHole(size, board);
  if (!open) return { size, holes, ask: null };
  const inches: Size = [size[0] * INCH, size[1] * INCH, size[2] * INCH];
  return { size, holes, ask: { inches, holes: holesWide(inches[0], board) } };
}

/** The size question is open for the store's model (the unit banner's dismissal is its "really this small" answer). */
export function sizeAsked(s: { model: Pick<ModelData, 'bbox' | 'unit'> | null; dismissed: readonly string[]; choice: { system: string } }): boolean {
  return s.model !== null && checkSize(s.model, s.choice.system, s.dismissed.includes('unit'))?.ask != null;
}
