// The board-thickness setting's words (L4c1; owner decision 20: what is built is said). In the `steps` chunk: only its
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
/** The download card's line. */
export const boardTBuilt = (v: number): string => `Built for a board ${mm(v)} thick.`;
/** The Fit panel's line, above the control. */
export const boardTBuiltBelow = (v: number): string => `Built for a board ${mm(v)} thick, set below.`;
