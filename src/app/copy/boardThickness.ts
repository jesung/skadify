// The board-thickness setting's words (L4c1, L4c2; owner decision 20: what is built is said). In the `steps` chunk: only its
// components import this, never the first load. The label is the registry's.
import { BOARD_T } from '../boardThickness';
import { mm } from './fitWords';

export const BOARD_T_LABEL = BOARD_T.label;
export const BOARD_T_RESET = 'Reset';
/** The fold's summary: the problem the setting solves. */
export const BOARD_T_SUMMARY = 'Board thicker or thinner than usual?';
export const BOARD_T_HELP = 'Measure your board: the hooks are built to reach that far behind it.';
/** Reset's accessible name: "Reset Board thickness to 5 mm". */
export const BOARD_T_RESET_NAME = `${BOARD_T_RESET} ${BOARD_T_LABEL} to ${mm(BOARD_T.default)}`;
/** The slider's aria-valuetext. */
export const boardTValueText = (v: number): string =>
  v === BOARD_T.default ? `${mm(v)}, the usual board` : `${mm(v)}, ${v < BOARD_T.default ? 'thinner' : 'thicker'} than usual`;
/**
 * A thickness that is not the standard is named as a warning wherever a build is named (L4c2; owner, 2026-12-24: "make
 * the non-standard value prominent"): the cards, the fit test and its pop-up.
 */
export const boardTBuilt = (v: number): string => `Not the standard board: built for a board ${mm(v)} thick.`;
/** The Fit panel's line, above the control. */
export const boardTBuiltBelow = (v: number): string => `Not the standard board: built for a board ${mm(v)} thick, set below.`;

// L4c2: the box and the slider are drafts, and a draft is put in use only by its button. Nothing typed is changed.
export const boardTUse = (v: number): string => `Use ${mm(v)}`;
/** Under the row while a valid draft waits. */
export const boardTDraft = (v: number): string => `${mm(v)} is not in use yet. Press ${boardTUse(v)}.`;
const RANGE = `${BOARD_T.min} to ${mm(BOARD_T.max)}`;
/** As much of what was typed as a line repeats: 12 characters, counted whole (no half of a surrogate pair). */
const typed = (text: string): string => {
  const chars = [...text];
  return chars.length > 12 ? `${chars.slice(0, 12).join('')}…` : text;
};
/** Why a typed value cannot be used, and what is still in use (`set`). */
export const BOARD_T_REFUSED: Readonly<Record<'number' | 'range' | 'decimals', (text: string, set: number) => string>> = {
  number: (text, set) => `“${typed(text)}” is not a number, so it cannot be used. The thickness is still ${mm(set)}.`,
  range: (text, set) => `${typed(text)} is outside ${RANGE}, so it cannot be used. The thickness is still ${mm(set)}.`,
  decimals: (text, set) => `${typed(text)} has more than two decimals, so it cannot be used. The thickness is still ${mm(set)}.`,
};

// The pop-up asked as the thickness leaves the standard (owner, 2026-12-24).
export const BOARD_T_ASK_TITLE = 'Outside the SKÅDIS standard';
export const boardTAskLines = (v: number): readonly string[] => [
  `A SKÅDIS board is ${mm(BOARD_T.default)} thick. You set ${mm(v)}.`,
  'Measure your board first: hooks built for the wrong thickness may not go in, or may hang loose.',
  `Only ${mm(BOARD_T.default)} hooks have been printed and tried. Other thicknesses were checked on a computer model, at sample sizes from ${RANGE}.`,
];
export const boardTAskUse = (v: number): string => `Build for a ${mm(v)} board`;
export const BOARD_T_ASK_KEEP = `Keep the standard ${mm(BOARD_T.default)}`;
