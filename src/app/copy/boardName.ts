// The boards' short names (B1), in a module of their own so that a page that only names a board (the /fit-test/ page)
// does not load Board's cards and lines with them. copy/board.ts re-exports both.
import type { BoardId } from '../settings';

/** The board's short name: the board card's, and the step's value. */
export const BOARD_NAME: Readonly<Record<BoardId, string>> = { skadis: 'SKADIS', multiboard: 'Multiboard', opengrid: 'openGrid' };
/** The short name of system `id`; an id that is not a board reads as itself. */
export const boardName = (id: string): string => (BOARD_NAME as Readonly<Record<string, string>>)[id] ?? id;
