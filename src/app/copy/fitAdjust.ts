// Adjust's slider in words (B4; combined spec §8a): the Fit step and the dialog of "I printed a fit test". Apart from
// copy/fitTestPieces.ts so that the /fit-test/ page, which has no slider, does not load it.
import type { FitWord } from '../store';
import { boardName } from './boardName';
import { FIT_WORD } from './fitWords';

export const HOOK_ADJUST_LABEL = 'Hook width';
export const SLOT_ADJUST_LABEL = 'Slot fit';
/** The slider's value for a screen reader: `4.6 mm, Loose`. */
export const adjustValueText = (value: string, word: FitWord): string => `${value}, ${FIT_WORD[word]}`;
/** The slot boards' slider ends; the Hook width slider's ends are its first and last number. */
export const ADJUST_TIGHT_END = 'Snug';
export const ADJUST_LOOSE_END = 'Loose';
/** A value set in Adjust with no model loaded, saved untested. */
export const fitAdjusted = (value: string, board: string): string => `Set to ${value}, untested. Saved for your ${boardName(board)} board on this device.`;

/** Under the Hook width slider after `None of them fit`: true at every stop (a slot board keeps `FIT_NONE_HELP`). */
export const HOOK_NONE_HELP = 'All too tight? Move left, to a narrower hook. All rattle? Move right, to a wider one.';
/** Under the Hook width slider: what its three marks are. */
export const adjustMarks = (marks: readonly (readonly [FitWord, number])[]): string => `Marks: ${marks.map(([w, v]) => `${FIT_WORD[w]} ${v}`).join(', ')}.`;
/** A width in use that Adjust no longer offers. */
export const fitNotOffered = (value: string): string => `${value} is no longer offered. It stays until you move the slider.`;
