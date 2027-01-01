// The fit test and Adjust in words (B4; combined spec §8b; fable-review changes 5 and 8): what the Fit step, the "I
// printed a fit test" dialog and the /fit-test/ page share. The fit test's objects are "test pieces" (owner decision
// 22). The Fit panel's own lines are in copy/fitPanel.ts, what the first load reads in copy/fit.ts, and the fit test's
// line that only the app shows (the tip for the loaded part) in copy/fitTestApp.ts.
import type { FitWord } from '../store';
import { boardName } from './boardName';
import { FIT_WORD } from './fitWords';
import type { PointerVerb } from './pointer';

/** Hooks on Skadis, slots on Multiboard and openGrid (change 8). */
export const connectors = (slots: boolean): string => (slots ? 'slots' : 'hooks');

// ── Values ──
/** A Slot fit as the fit lines write it: `0 %`, `−1.0 %`, `+2.5 %` (a true minus sign). */
export const pct = (v: number): string => (v === 0 ? '0 %' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} %`);
/** After `None of them fit`, a slot board: which way to go (its slider's ends say Snug and Loose; Skadis: `HOOK_NONE_HELP`). */
export const FIT_NONE_HELP = 'All too tight? Move toward Loose. All rattle? Move toward Snug.';

// ── The fit test ──
const listOf = (letters: readonly string[]): string => (letters.length < 2 ? letters.join('') : `${letters.slice(0, -1).join(', ')} and ${letters[letters.length - 1] ?? ''}`);
/**
 * What the fit test is, in one sentence, wherever it is offered (owner, 2026-12-17 evening: "Make it clear what it
 * is"): the Fit step, Review, the dialog of "I printed a fit test" and /fit-test/.
 */
export const fitTestWhat = (slots: boolean): string =>
  `A fit test is a few small test pieces. Print them once to find how tight ${connectors(slots)} should be for your board and printer.`;
/** The one button under it: it opens the pop-up with the details and the download (ui/FitTestDetails.tsx). */
export const FIT_TEST_GET = 'Get the fit test pieces';
/** The pop-up's title, its heading over the reading instructions, and its close button. */
export const FIT_TEST_DETAILS = 'The fit test pieces';
export const FIT_TEST_PIECES = 'Telling the test pieces apart';
export const FIT_TEST_CLOSE = 'Close';
/** The pop-up's download button. */
export const FIT_TEST_DOWNLOAD = 'Download the fit test pieces';
export const FIT_TEST_BUILDING = 'Making the test pieces…';
/**
 * In the pop-up. What the file holds, said as it is (owner decisions 20 and 33: the download is the fit question's own
 * test pieces): `The file holds 3 test pieces: A, B and C; they need no supports. Print them as they lie in the file.`
 * Slot pieces lie slot face down.
 */
export const fitTestFile = (letters: readonly string[], slots: boolean): string =>
  slots
    ? `The file holds ${letters.length} test pieces: ${listOf(letters)}. Print them as they lie in the file, slot face down.`
    : `The file holds ${letters.length} test pieces: ${listOf(letters)}. Print them as they lie in the file, without supports.`;
export const fitTestFailed = (message: string): string => `The test pieces could not be made: ${message}`;
/** `On your real board, push A, B and C into a hole, one at a time.`; slot test pieces slide onto a snap (change 8). */
export const fitTestTry = (letters: readonly string[], slots: boolean): string =>
  slots ? `On your real board, slide ${listOf(letters)} down onto a snap, one at a time.` : `On your real board, push ${listOf(letters)} into a hole, one at a time.`;
/** `Click the letter that slides in with a little resistance and does not wobble.` */
export const fitTestPick = (verb: PointerVerb, slots: boolean): string =>
  `${verb} the letter that slides ${slots ? 'on' : 'in'} with a little resistance and does not wobble.`;
export const FIT_TEST_LETTERS_LEGEND = 'The letter that fits';
export const FIT_TEST_READING = 'Had to force it? Try the next letter. Rattles or falls out? Go back a letter.';
export const FIT_TEST_NONE = 'None of them fit';
/** `C fits: hooks set to Loose.` */
export const fitResult = (letter: string, word: FitWord, slots: boolean): string => `${letter} fits: ${connectors(slots)} set to ${FIT_WORD[word]}.`;
/** `Saved for your SKADIS board on this device.` */
export const fitSaved = (board: string): string => `Saved for your ${boardName(board)} board on this device.`;
/** The browser's storage cannot be used: the fit holds for this visit only. */
export const FIT_NOT_SAVED = 'Not saved: this browser keeps no settings, so it lasts for this visit only.';

// ── Without a model ──
export const fitTestFor = (board: string): string => `Fit test for your ${boardName(board)} board`;
export const FIT_PAGE_TITLE = 'Fit test';
export const FIT_PAGE_BOARD = 'Your board';
/** The Remembered mark's word, as copy/marks.ts has it (the page does not load the app's marks). */
export const FIT_PAGE_REMEMBERED = 'Remembered';
