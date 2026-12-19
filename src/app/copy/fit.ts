// Fit (step 7): how tight (B4; combined spec §8; fable-review changes 1, 5 and 8). What the first load reads: the
// three words, and the step's value and its reasons. The panel's and the fit
// test's own lines are in copy/fitPanel.ts, which loads with the later steps. The words only: every number in a line
// is passed in, read from the engine by `app/fitValue.ts`. The three words themselves are in copy/fitWords.ts.
import type { FitWord } from '../store';
import { FIT_WORD } from './fitWords';

export { FIT_WORD, mm, testedReason } from './fitWords';

/** The step's reason for the first visit's Normal. */
export const FIT_DEFAULT_REASON = 'the usual fit; not tested on your board';
/** A remembered fit that was never tested. */
export const FIT_REMEMBERED_UNTESTED = 'from your last visit; not tested on your board';
/**
 * The step's value: `Normal`, `Normal · untested`, `Normal · untested, no board to test on`, then what else the part
 * is built with away from the fit as set (owner decision 20): hooks narrowed for the print position, Fit's Spacing.
 */
export function fitStepValue(word: FitWord, tested: boolean, noBoard: boolean, also: ReadonlyArray<string | null> = []): string {
  const state = tested ? '' : noBoard ? ' · untested, no board to test on' : ' · untested';
  return [`${FIT_WORD[word]}${state}`, ...also.filter((part) => part !== null)].join(' · ');
}
/** Shown in the Fit step's value while the print position narrows the hooks (owner decision 32). */
export const fitNarrower = (by: string): string => `hooks ${by} narrower`;
