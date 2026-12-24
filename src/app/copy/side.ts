// Side (step 3; B2): which side goes against the board. Copy from docs/launch/briefs/B2-side-hangs.md.
import type { PointerVerb } from './pointer';

export const SIDE_QUESTION = 'Which side goes against the board?';
export const SIDE_PRIMARY = 'Use this side';
/** The Suggested mark's reason, in the list and on the seat card (`side.sideReason`): the side old connectors were
 *  removed from, which goes first when hooks fit it (§6.6; owner's word awaited, TODO); */
export const SIDE_REASON_CUT = 'it is where the old connectors were.';
/** a wall of the part's opening; */
export const SIDE_REASON_OPENING = 'it keeps the opening facing up.';
/** no opening, and no listed side has more contact; */
export const SIDE_REASON_LARGEST = 'it is the largest flat side.';
/** no opening, and a larger side ranks under it (a frame's bed face, §6.6); slot boards say slots (owner, OS5). */
export const sideReasonHolds = (slots: boolean): string => (slots ? 'it holds slots best.' : 'it holds hooks best.');
/** Unsure (a cube, several equal sides): nothing is selected. */
export const sideUnsure = (verb: PointerVerb): string => `skadify can’t tell which side is the back. ${verb} the side that goes against the board.`;
/** No flat side: the product cannot add a flat back (change 1). */
export const SIDE_NONE = 'This part has no flat side, and skadify needs one to attach to.';
export const SIDE_NONE_BUTTON = 'Choose another file';

/**
 * A row of the list of sides, by rank: Side A, Side B, … (the list itself is named by the question). The suggested
 * side's row goes by `SIDE_VALUE_SUGGESTED` in its place, so the list and the step's value name it alike; the
 * other rows keep their letters.
 */
export const sideLabel = (index: number): string => `Side ${String.fromCharCode(65 + index)}`;
/** The row of a side picked in the view that is not one of the listed sides. */
export const SIDE_OTHER = 'The side you picked in the view';
/** The engine's facts about the selected side, one disclosure away from the primary level. */
export const SIDE_DETAILS = 'Technical details';
/** The suggested side's name, in the list and the step's value; any other side goes by its letter. */
export const SIDE_VALUE_SUGGESTED = 'Suggested side';
