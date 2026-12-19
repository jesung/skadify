// What the flow and the Fit drawer read of the print advice: the hooks' width where a print position narrows them.
// Pure: safe on the main thread and in tests.
import type { OrientationAdvice } from '../build/apply';
import type { Orientation } from '../export/orient';

/**
 * Whether the hooks are built narrower for a print in `position` (owner decision 32: supports touch their sides
 * there). From the build's own widths, never from a number written here.
 */
export const narrowsIn = (advice: Pick<OrientationAdvice, 'width' | 'widthAt'>, position: Orientation): boolean => {
  const at = advice.widthAt[position];
  return advice.width !== null && at !== null && advice.width - at > 1e-6;
};

/**
 * The hooks' width while the shown build has them narrower than set for its print position (owner decision 32), mm: as
 * built for that position (`widthAt`) and as set. null where they are built as set, and on a backing plate.
 */
export function builtNarrower(
  summary: { widthMargin: number; orientation: Pick<OrientationAdvice, 'auto' | 'width' | 'widthAt' | 'plate'> },
  orientation: 'auto' | Orientation,
): { built: number; set: number } | null {
  const advice = summary.orientation;
  const position = orientation === 'auto' ? advice.auto : orientation;
  const built = advice.widthAt[position];
  if (summary.widthMargin <= 0 || advice.plate || advice.width === null || built === null || !narrowsIn(advice, position)) return null;
  return { built, set: advice.width };
}
