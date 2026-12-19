// Use (step 5, Skadis only; change 8 skips it on slot boards): the answer sets the one Suggested mark at Hooks (B3a).
import type { Use } from '../store';

export const USE_QUESTION = 'How will you use it?';
export const USE_ANSWER: Readonly<Record<Use, string>> = {
  often: 'I pull things out of it often',
  rarely: 'Things sit in it; I rarely pull at it',
  light: 'It’s light and I move it around',
  unsure: 'Not sure: show me all the options',
};
/** The step's value in the list. */
export const USE_VALUE: Readonly<Record<Use, string>> = {
  often: 'Pulled often',
  rarely: 'Rarely pulled',
  light: 'Light, moved around',
  unsure: 'Not sure',
};
