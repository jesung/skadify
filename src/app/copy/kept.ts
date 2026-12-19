// Kept answers (B6; fable-review change 9; owner decisions 17 and 20): what a step says when a change of an earlier
// answer asks it again, and what became of a value that could not be kept. In the first load: `app/flow.ts` reads it
// for the panels' line.
import type { StepId } from '../store';

const CAUSE: Readonly<Partial<Record<StepId, string>>> = {
  board: 'You changed the board',
  model: 'You changed the model',
  side: 'You changed the side',
  hangs: 'You changed how it hangs',
  fit: 'The fit changed',
};
/** What changed, by the step it was changed at; a change at Hooks (another pick, a hand edit, layouts found again) by its noun. */
export const keptCause = (after: StepId, slots: boolean): string => CAUSE[after] ?? `The ${slots ? 'slots' : 'hooks'} changed`;
/** The cause at Hooks itself, when the layouts were found again without the layout the user confirmed. */
export const keptRerun = (slots: boolean): string => `skadify placed the ${slots ? 'slots' : 'hooks'} again`;
/** The panel's line: `You changed the board, so check this again.`, then what became of the step's value. */
export const askedAgain = (cause: string, rest: string | null): string => `${cause}, so check this again.${rest === null ? '' : ` ${rest}`}`;
/** The value came through: `Your answer is kept: On its side.` */
export const keptAnswer = (value: string): string => `Your answer is kept: ${value}.`;
/** Hangs after another side, when the old top points into or out of it. */
export const TOP_NOT_KEPT = 'The old top cannot be the top on this side, so skadify chose a new one.';
export const LAYOUT_NOT_KEPT = 'Your pick could not be kept.';
/** Fit after another board. */
export const fitOfBoard = (board: string): string => `Each board keeps its own fit: this is the one for ${board}.`;
/** Review's note under a row: `You changed the side. The top you had …`. */
export const changedNote = (cause: string, what: string): string => `${cause}. ${what}`;
/** Review's note under Hooks when a hand edit went with the change. */
export const editsRemovedBy = (cause: string, slots: boolean): string => `${cause}, so your own changes to the ${slots ? 'slots' : 'hooks'} were removed.`;
