// The fit's three words and the two forms every fit line shares (B4): what the flow, the Fit step, the dialog and the
// /fit-test/ page all read. In a module of its own so that the page loads these and not the step's value and reasons
// (copy/fit.ts).
import type { FitWord } from '../store';
import { boardName } from './boardName';

export const FIT_WORD: Readonly<Record<FitWord, string>> = { snug: 'Snug', normal: 'Normal', loose: 'Loose', custom: 'Custom' };

export const mm = (v: number): string => `${Number(v.toFixed(2))} mm`;

/** `tested 16 Dec on your SKADIS board`: where a tested or remembered fit came from. */
export const testedReason = (day: string, board: string): string => `tested ${day} on your ${boardName(board)} board`;
