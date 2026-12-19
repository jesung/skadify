// Hand editing in words (B3b; combined spec §7b; fable-review changes 4 and 8; brief B3b): what only the edit screen
// shows (ui/steps/HooksEdit.tsx, app/hookEdit.ts and the view's hole marks). It loads with the later steps (DESIGN
// §3.4): nothing in the first load imports this file. The sentences the first load reads (a blocking hook's, the edited
// layout's name) are in copy/hooks.ts's B3b block.
import type { Role } from '../../systems/types';
import { noun } from './hooks';
import { lower, type PointerVerb } from './pointer';

export const editHint = (verb: PointerVerb, slots: boolean): string =>
  `${verb} an empty hole to add a ${noun(slots)}. ${verb} a ${noun(slots)} to move or remove it.`;
/** The line by the pointer over an empty hole under the part. */
export const editAddTip = (verb: PointerVerb, slots: boolean): string => `${verb}: add a ${noun(slots)} here`;
/** Rows of holes are `row 1 (top)`, `row 2`, … everywhere (change 3). */
export const rowName = (row: number): string => (row === 1 ? 'row 1 (top)' : `row ${row}`);
export const holeName = ({ row, hole }: { row: number; hole: number }): string => `${rowName(row)}, hole ${hole}`;
/** What a list entry is: a hook, a slot, or (Skadis's second piece) an anti-swing foot. */
export const pieceWord = (role: Role, slots: boolean): string => (slots ? 'Slot' : role === 'secondary' ? 'Foot' : 'Hook');
/** A list entry: `Hook 1: row 1 (top), hole 2`. */
export const hookName = (h: { n: number; role: Role; row: number; hole: number }, slots: boolean): string => `${pieceWord(h.role, slots)} ${h.n}: ${holeName(h)}`;
/** The list's name, for screen readers. */
export const editListLabel = (slots: boolean): string => (slots ? 'The slots' : 'The hooks');
export const EDIT_MOVE = 'Move';
export const EDIT_REMOVE = 'Remove';
/** The buttons' accessible names in the list: `Move hook 1`, `Remove hook 1`. */
export const editMoveLabel = (h: { n: number; role: Role }, slots: boolean): string => `${EDIT_MOVE} ${pieceWord(h.role, slots).toLowerCase()} ${h.n}`;
export const editRemoveLabel = (h: { n: number; role: Role }, slots: boolean): string => `${EDIT_REMOVE} ${pieceWord(h.role, slots).toLowerCase()} ${h.n}`;
/** On a selected hook. */
export const removeThis = (slots: boolean): string => `Remove this ${noun(slots)}`;
export const removeAllLabel = (slots: boolean): string => `Remove all added ${noun(slots)}s`;
/** The primary while a hook is red. */
export const fixFirst = (slots: boolean): string => `Fix the red ${noun(slots)} first`;
export const FIX_NEAREST = 'Move it to the nearest good hole';
export const EDIT_UNDO = 'Undo';

// Words the design does not give, written for the list's keyboard path (listed in the landing's report).
/** The label of the empty-hole menu for adding. */
export const editAddAt = (slots: boolean): string => `Add a ${noun(slots)} at`;
export const editAddButton = (slots: boolean): string => `Add ${noun(slots)}`;
/** The label of the empty-hole menu while a hook is moved. */
export const editMoveTo = (name: string): string => `Move ${name} to`;
export const EDIT_MOVE_HERE = 'Move here';
export const EDIT_MOVE_CANCEL = 'Cancel';
/** Under a hook being moved, for the view. */
export const editMoveHint = (verb: PointerVerb): string => `Or ${lower(verb)} the hole it should move to.`;
export const editFull = (slots: boolean): string => `skadify cannot build more ${noun(slots)}s on one part.`;
// The status line: what skadify did to the user's hooks away from what the user set (owner decision 20). Written for
// this landing (listed in its report).
/** After `Move it to the nearest good hole`: where the hook went. */
export const fixedTo = (h: { n: number; role: Role; row: number; hole: number }, slots: boolean): string =>
  `Moved to the nearest good hole. It is now ${hookName(h, slots)}.`;
/** The user's edit was taken away because the layout was worked out again (a new fit, board or side). */
export const editsRemoved = (slots: boolean): string =>
  `skadify placed the ${noun(slots)}s again, so your own changes were removed.`;
