// The marks vocabulary (combined spec §1; change 7): one word each, used in the panels and on the canvas.
import type { Mark } from '../flow';

export const MARK_WORD: Readonly<Record<Mark, string>> = {
  suggested: 'Suggested',
  'chosen-for-you': 'Chosen for you',
  'you-chose': 'You chose',
  'you-confirmed': 'You confirmed',
  remembered: 'Remembered',
};

/** The mark and its reason on one line: `Chosen for you: the usual fit`. */
export const markLine = (mark: Mark, reason: string | null): string => (reason ? `${MARK_WORD[mark]}: ${reason}` : MARK_WORD[mark]);
