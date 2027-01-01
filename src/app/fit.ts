// What only the Fit panel and the fit test read of the fit (B4): it loads with the later steps (DESIGN §3.4), and on
// the /fit-test/ page. The words, the values and what is stored are in `app/fitValue.ts`, which the first load reads.
// The hole's width, which only the Fit panel shows, is in `app/fitHole.ts`, so that the page does not load it.
export * from './fitValue';

import { fitSteps, slotFitBoard } from './fitValue';
/** The widest hook Adjust offers, mm. */
export const ADJUST_MAX = 4.7;
/** Adjust's stops, tight → loose. */
export const adjustSteps = (board: string): number[] => (slotFitBoard(board) ? fitSteps(board) : fitSteps(board).filter((w) => w <= ADJUST_MAX));
