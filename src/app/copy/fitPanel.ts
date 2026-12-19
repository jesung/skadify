// The Fit panel in words (B4; combined spec §8; fable-review changes 1 and 8): what only the Fit step shows. It loads
// with the later steps (DESIGN §3.4). What the first load reads is in copy/fit.ts; the fit test's and Adjust's lines,
// which the dialog and the /fit-test/ page show too, are in copy/fitTestPieces.ts.
import type { FitWord } from '../store';
import { FIT_WORD, mm } from './fitWords';
import { pct } from './fitTestPieces';

export const fitQuestion = (slots: boolean): string => (slots ? 'How tight should the slots be?' : 'How tight should the hooks be?');
export const FIT_HELP = 'Too tight scrapes the board. Too loose wobbles.';

export const FIT_WORDS_LEGEND = 'Fit';

// ── Marks and the untested state ──
/** The mark's reason on the first visit: `Chosen for you: the usual fit.` */
export const FIT_USUAL_REASON = 'the usual fit.';
/** In the warning colour while the fit is untested. */
export const FIT_UNTESTED = 'Not tested on your board.';
/** The hooks narrowed for the print position, in the panel, under the small print (owner decisions 20 and 32). */
export const fitNarrowerLine = (built: string, by: string): string => `Built ${built} wide: the hooks are ${by} narrower for the print position you chose.`;
/** Spacing in the panel, beside the fit it is built with (owner decision 20): `Also built with Spacing +0.3%, set below.` */
export const fitSpacingLine = (spacing: string): string => `Also built with ${spacing}, set below.`;

// ── Buttons ──
export const FIT_TEST_FIRST = 'Print a fit test first';
/** Before the two ways on without a test. */
export const FIT_SKIP = 'Or skip the test:';
export const FIT_TEST_AGAIN = 'Print the fit test again';
export const FIT_USE = 'Use this fit';
export const fitUseUntested = (word: FitWord): string => `Use ${FIT_WORD[word]}, untested`;
export const FIT_NO_BOARD = 'No board nearby? Keep Normal';
export const FIT_ADJUST = 'Adjust…';
export const FIT_ADJUST_CLOSE = 'Close Adjust';
export const FIT_TEST_BACK = 'Back';

// ── Small print ──
/** `Hook 4.6 mm wide for a 5 mm hole.` */
export const hookLine = (width: number, hole: number): string => `Hook ${mm(width)} wide for a ${mm(hole)} hole.`;
/** `Slot fit 0 %.` */
export const slotLine = (v: number): string => `Slot fit ${pct(v)}.`;
/** Under the Slot fit slider in Adjust. */
export const SLOT_ADJUST_HELP = 'Slot wiggles on your board? Go tighter (−). Won’t slide on? Go looser (+).';
