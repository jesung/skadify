// The board hole's width, for the Fit panel's small print (B4). Apart from app/fit.ts so that the /fit-test/ page, which
// is at its size budget (DESIGN §3.4), does not load it; it loads with the later steps.
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';

/** The board hole's width (mm) the Skadis hook goes into. */
export function holeWidth(): number {
  const system = systemOf('skadis');
  const def = system && connectorOf(system, 'skadis.hook');
  const slotW = system && def ? effectiveParams(system, def, {}).params.slotW : undefined;
  return Math.round((slotW ?? Number.NaN) * 100) / 100;
}
