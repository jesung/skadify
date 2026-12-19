// The fit test's line that only the app shows (B4): in the Fit step, never in the dialog of "I printed a fit test" or
// on the /fit-test/ page, which have no part loaded. It loads with the later steps.
import { connectors } from './fitTestPieces';

/** `Your part has 4 hooks. If you are between two letters, take the looser one.` Only with a model loaded. */
export const fitTestTip = (n: number, slots: boolean): string =>
  `Between two letters? Take the looser one: your part has ${n} ${n === 1 ? connectors(slots).slice(0, -1) : connectors(slots)}.`;
