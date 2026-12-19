// Units (DESIGN §6.1): the scale of each to mm, and the suggestion for a file that declares none.
import type { Unit, UnitSuggestion } from '../geom/types';

export const UNIT_SCALE: Readonly<Record<Unit, number>> = { mm: 1, cm: 10, m: 1000, inch: 25.4, micron: 0.001, foot: 304.8 };

const suggestion = (unit: Unit, L: number, alternatives: Unit[] = []): UnitSuggestion => ({
  unit,
  scaleToMm: UNIT_SCALE[unit],
  resultingMaxExtent: L * UNIT_SCALE[unit],
  alternatives,
});

/** §6.1, for an undeclared unit only. `L` is the largest bbox extent in mm as applied (the repaired mesh's). */
export function suggestUnit(L: number, declared: Unit | null): UnitSuggestion | null {
  if (declared !== null) return null;
  if (L < 0.5) return suggestion('m', L);
  if (L < 12) return suggestion('inch', L, ['cm', 'm']);
  if (L > 3000) return suggestion('micron', L);
  return null;
}
