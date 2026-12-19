// The way back to the download card (combined spec §10; the Review step's, before the guided flow): a step opened from
// it whose primary leads straight back. Pure.
import { activeStepOf, flowView, type FlowView } from './flow';
import type { AppState, StepId } from './store';

/**
 * A step reopened from the download card (`changeFromReview`: its Fit link) whose primary leads straight back: the
 * download card's step, Review, is still the active step. Once the user's change un-answers a step, the flow goes on
 * from there under the step's own primary (change 9).
 */
export function returnsToReview(s: AppState, view: FlowView = flowView(s)): StepId | null {
  const { open, returnTo } = s.flow;
  return returnTo === 'review' && open !== null && open !== 'review' && view.shown === open && activeStepOf(s) === 'review' ? open : null;
}
