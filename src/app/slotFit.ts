// Step 1's Slot fit (owner, 2026-12-16: "instead of static values, give the user the ability to change settings via
// slider/text box"): the Multiconnect slot's tolerance as a percent of nominal, sent to place.suggest as the
// placement's `slotTolerance`, so the layouts, the preview, the build and the export all use it.
import { systemOf } from '../systems/registry';
import { slotToleranceOf } from '../systems/multiconnect';
import type { Params } from '../systems/types';
import type { ConnectorChoice } from './store';

/** Whether a system's connector takes a Slot fit: it has the `slotTolerance` parameter (Multiboard, openGrid). */
export function hasSlotFit(systemId: string): boolean {
  return !!systemOf(systemId)?.connectors.some((c) => c.params.some((p) => p.key === 'slotTolerance'));
}

/** The params step 1's choice sends with place.suggest: the Slot fit's `slotTolerance` where the system has one. */
export function choiceParams(choice: Pick<ConnectorChoice, 'system' | 'slotPct'>): Params {
  return hasSlotFit(choice.system) ? { slotTolerance: slotToleranceOf(choice.slotPct) } : {};
}
