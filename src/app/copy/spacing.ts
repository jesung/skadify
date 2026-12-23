// Spacing and the wide-spread warning (owner decision 19), and the changes the app made to the part or its connectors
// (owner decision 20: "Never adjust the model without telling the user"): Model's repairs, the comparison's Spacing.
import type { SpreadWarning } from '../spacing';
import type { RepairReport } from '../../geom/types';
import { spacingLabel } from '../../systems/spacing';

export const SPACING_LABEL = 'Spacing';
export const SPACING_RESET = 'Reset';
/** The fold's summary: the problem Spacing solves, in the board's own word. */
export const spacingSummary = (slots: boolean): string => `${slots ? 'Slots' : 'Hooks'} far apart don’t line up?`;
export const spacingHelp = (slots: boolean): string =>
  `Your print shrank. Spread the ${slots ? 'slots' : 'hooks'} by this much, or use your slicer’s filament shrinkage setting. Not both.`;
/** The flow's Fit value and Feedback's line: "Spacing +0.3%". */
export const spacingValue = (pct: number): string => `${SPACING_LABEL} ${spacingLabel(pct)}`;
/** The box's text for a percent: what a user types back ("0.3", "-0.2"). */
export const spacingText = (pct: number): string => String(pct);
/** The slider's aria-valuetext. */
export const spacingValueText = (pct: number): string => (pct === 0 ? '0%, as designed' : `${spacingLabel(pct)}, ${pct > 0 ? 'wider' : 'closer'} apart`);

const pctText = (v: number): string => `${v.toFixed(2)} %`;
const mmText = (v: number): string => `${Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} mm`;

/**
 * The warning, plain words (owner decision 19). Across: "Hooks 160 mm apart"; along the rows: "Top and bottom hooks
 * 120 mm apart". With Spacing set, the band of shrinkage it fits is said instead.
 */
export function spreadWarningText(w: SpreadWarning): string {
  const Noun = w.noun === 'slots' ? 'Slots' : 'Hooks';
  const what = w.axis === 'x' ? `${Noun} ${mmText(w.spread)} apart` : `Top and bottom ${w.noun} ${mmText(w.spread)} apart`;
  if (w.spacing === 0 || w.axis === 'z') {
    return `${what}: the outer ones may not go in if your print shrinks more than ${pctText(w.tolerated)}. Check your slicer’s filament shrinkage setting, or set Spacing in Fit (not both).`;
  }
  const lo = w.spacing - w.tolerated;
  const hi = w.spacing + w.tolerated;
  const band =
    lo >= 0 ? `if your print shrinks by between ${pctText(lo)} and ${pctText(hi)}`
    : hi > 0 ? `if your print shrinks by no more than ${pctText(hi)}, or grows by no more than ${pctText(-lo)}`
    : `only if your print grows, by between ${pctText(-hi)} and ${pctText(-lo)}`;
  return `${what}, with ${spacingValue(w.spacing)}: the outer ones go in ${band}. Use Spacing or your slicer’s filament shrinkage setting, not both.`;
}

/** The title over what the app changed (owner decision 20): Model's repairs. */
export const CHANGES_TITLE = 'What skadify changed';
export const changeSpacing = (pct: number): string =>
  `${spacingValue(pct)}: the connectors are built ${pct > 0 ? 'further' : 'closer'} apart sideways by ${Math.abs(pct).toFixed(1)}% (set in Fit).`;
/** The mesh repairs that change the shape: welding the STL's loose corners does not. */
export function changeRepairs(r: RepairReport): string[] {
  const n = (k: number, one: string, many: string): string => (k === 1 ? one : many.replace('#', String(k)));
  return [
    r.holesFilled > 0 && n(r.holesFilled, 'A hole in the model’s surface was filled.', '# holes in the model’s surface were filled.'),
    r.flipped > 0 && n(r.flipped, 'A triangle facing inward was turned to face out.', '# triangles facing inward were turned to face out.'),
    r.degenerate + r.duplicate > 0 &&
      n(r.degenerate + r.duplicate, 'A triangle with no area, or repeated, was left out.', '# triangles with no area, or repeated, were left out.'),
    r.nanDropped > 0 && n(r.nanDropped, 'A corner with no valid position was left out.', '# corners with no valid position were left out.'),
  ].filter((t): t is string => t !== false);
}

/** The removal of the connectors a part already had (§8.4), in Model's list (`changesOf`, copy/model.ts). */
export const CHANGE_REMOVED = 'Removed the old connectors from the surface you marked.';
