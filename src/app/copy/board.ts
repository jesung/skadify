// Board (step 1; B1): which board the user has, asked before anything else: at `/`, the board card's three boards.
import type { BoardId } from '../settings';
import { FORGET_AFTER, FORGET_BUTTON } from './remember';

export const BOARD_QUESTION = 'Which board do you have?';

// The short names live in copy/boardName.ts (B4: the /fit-test/ page reads them without the rest of this file).
import { BOARD_NAME, boardName } from './boardName';
export { BOARD_NAME, boardName };

/** The cards, in order (review change 1: one openGrid, no Lite or Full). `beta` adds the Beta tag. */
export const BOARD_CARDS: ReadonlyArray<{ id: BoardId; title: string; line: string; beta: boolean }> = [
  { id: 'skadis', title: 'IKEA SKADIS', line: 'long holes, 40 mm apart diagonally', beta: false },
  { id: 'multiboard', title: 'Multiboard', line: '25 mm grid', beta: true },
  { id: 'opengrid', title: 'openGrid', line: '28 mm grid', beta: true },
];
export const BOARD_BETA = 'Beta';

/**
 * Forget's one confirmation, in the paragraph about this device (`ui/DeviceNote.tsx`; its sentences are in
 * `copy/remember.ts`). Forget's words are the privacy page's (owner decision 28): the button, and the sentence that
 * says remembering stays on.
 */
export const SAVED = {
  forget: FORGET_BUTTON,
  confirm: 'Forget your board, fit and usual choices on this device?',
  after: FORGET_AFTER,
  yes: 'Forget them',
  no: 'Keep them',
} as const;
