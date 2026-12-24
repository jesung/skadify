// Remembering choices on this device (owner decision 28, 2026-12-17; docs/research/storage-and-loads-2026-12-17.md §2):
// the one paragraph about this device (`ui/DeviceNote.tsx`: beside the remembered controls on the board and use cards
// and Fit, at the drawer's foot elsewhere) and the privacy page's switch and Forget. Not a step's copy: shared by the
// steps that show the paragraph and by /privacy/.

// The paragraph (owner, 2026-12-17: "Consolidate into one continuous paragraph"): the first sentence always, then one
// of the three that follow, then `Change` and, while something is stored, `Forget now`.
/** The file never leaves: said once, on every screen that shows the paragraph. */
export const DEVICE_FILE = 'Your file stays on this device and nothing is uploaded.';
/** Remembering is on and something is stored: named in plain words, `(board, tips hidden)`. */
export const deviceRemembered = (what: readonly string[]): string => `Your choices are remembered here too (${what.join(', ')}).`;
/** Remembering is on and nothing is stored yet. */
export const DEVICE_WILL_REMEMBER = 'Your choices will be remembered here.';
/** Remembering is switched off, or this browser's storage cannot be used. */
export const DEVICE_NOT_REMEMBERED = 'Your choices are not remembered.';
/** What is stored, by settings.ts's key names, in the paragraph's words (owner: `tips hidden`, not `tips`). */
export const STORED_WORD: Readonly<Record<string, string>> = { board: 'board', fit: 'fit', thickness: 'board thickness', thicknessAsk: 'thickness question off', use: 'use', tips: 'tips hidden' };
/** Where a fit could not be saved while remembering is off (in `copy/rememberOff.ts`); the tips have their own two lines (`copy/tips.ts`). */
export { REMEMBER_OFF_LINE } from './rememberOff';
/** The line's link to the privacy page's switch. */
export const REMEMBER_CHANGE = 'Change';
/** Where it goes: the privacy page's "Saved on this device" section, relative to the app at the site's root. */
export const REMEMBER_HREF = './privacy/#saved';

/** The privacy page's switch. */
export const REMEMBER_SWITCH = 'Remember my choices on this device';
/** Forget's button and the sentence after it: remembering stays on (decision 28). */
export const FORGET_BUTTON = 'Forget now';
export const FORGET_AFTER = 'Later choices are remembered unless you switch remembering off.';
