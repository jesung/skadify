// Hooks (step 6; "Slots" on slot boards): the layout. B3a adds the comparison, B3b hand editing.
import type { Use } from '../store';

/** One question on every board: the comparison is the same screen on Skadis and on slot boards, and it names no connector. */
export const HOOKS_QUESTION = 'How should it hold on?';
export const hooksPrimary = (slots: boolean): string => (slots ? 'These slots are right' : 'These hooks are right');
export const HOOKS_WAITING = 'Finding where the connectors go…';

// ── B3a: the comparison (combined spec §7a; fable-review changes 1, 2, 3 and 8) ──
/** Slot boards never say "hook" (change 8). */
export const compareHelp = (slots: boolean): string =>
  slots ? 'Pick it to go on. You can still move every slot.' : 'Pick one. You can still move every hook.';
/**
 * The layouts' plain names, by the registry's style id. A style without a name here (a new one from the engine) shows
 * the registry's own label: no fixed set is assumed.
 */
export const LAYOUT_NAME: Readonly<Record<string, string>> = {
  top: 'Top hooks only',
  balanced: 'Top and bottom hooks',
  'all-rows': 'Hooks in every row',
  'hook-tab': 'Hook and anti-swing foot',
};
/** The single column of a board whose connectors are slots. */
export const SLOTS_NAME = 'Slots on a backing plate';
/**
 * The style the Use answer suggests, and the reason shown with the mark (change 1). Skipped: no mark. `plug`: the
 * reason names a lock plug, so it holds only for a layout with room for one (`Suggestion.lockFree`; GF14).
 */
export const USE_SUGGESTS: Readonly<Partial<Record<Use, { style: string; reason: string; plug?: true }>>> = {
  often: { style: 'balanced', reason: 'only a lock plug stops it lifting off when you pull things out', plug: true },
  rarely: { style: 'balanced', reason: 'steady, but it lifts off if pulled straight up' },
  light: { style: 'top', reason: 'quickest to hang and take off, but it can swing' },
};
export const COMPARE_CAPTION = 'The ways it can hold on';
export const COMPARE_PICK = 'Pick this one';
/** The row of pick buttons, for screen readers. */
export const COMPARE_PICK_ROW = 'Pick';
export const notBuilt = (reason: string): string => `Not built: ${reason}`;
/** Why a style has no layout on this part. The engine gives no reason of its own, so every style reads the same. */
export const UNFIT_REASON = 'it does not fit on this side of your part.';
export const COMPARE_OTHERS = 'Not built for this part';
export const NARROW_TOP = 'Your part is narrow at the top: one hook on top, two wider apart below.';
export const COMPARE_SUPPORTS = 'Every option prints with supports.';
// The lock-plug link, its address and the caveat (fable-review change 2): under each layout with room for a lock plug,
// and on the hooks card after "I pull things out of it often" (GF14).
export const LOCK_PLUG_LINK = 'Lock plugs that fit (MakerWorld, new tab)';
/** Owner decision 3; fable-review change 2. A plain anchor: the app never requests it. */
export const LOCK_PLUG_URL = 'https://makerworld.com/en/models/92747';
export const LOCK_PLUG_UNTESTED = 'skadify has not test-printed these plugs.';
export const COMPARE_AGAIN = 'Compare the options again';
// ── end B3a ──

// ── B3b: hand editing (combined spec §7b; fable-review changes 4 and 8; brief B3b) ──
// Only what the first load reads of it (app/hookGround.ts for the flow, the board and the review; app/flow.ts): the
// edited layout's name and the sentence of a hook or a layout that blocks. The edit screen's own words are in
// copy/hooksEdit.ts, which loads with the later steps (DESIGN §3.4).
import type { ItemReason, PlacementIssue } from '../../placement/check';

/** What the added piece is called: slot boards never say "hook" (change 8). */
export const noun = (slots: boolean): string => (slots ? 'slot' : 'hook');

/** The picked layout's name after a hand edit. */
export const editedName = (name: string): string => `${name}, edited`;
export const emptyLine = (slots: boolean): string => `The part cannot hang with no ${noun(slots)}s. Add at least one.`;
export const LOCK_ROOM_LOST = 'No room is left for a lock plug above this hook, so the part can lift off.';
/**
 * A hook's status in one sentence, by `placement/check.ts`'s reasons. `hollow` and `no-lock-room` are the design's
 * own; the others are written here in the same voice (listed for the owner in the landing's report).
 */
export function statusLine(reason: ItemReason, slots: boolean): string {
  const a = `This ${noun(slots)}`;
  switch (reason) {
    case 'hollow':
      return `${a} is over a hollow in the back, so it would not be attached.`;
    case 'off-part':
      return `${a} is off the part, so it would not be attached.`;
    case 'edge':
      return `${a} is too close to the edge of the part to be fully attached.`;
    case 'below-bed':
      return `${a} reaches below the part as it lies in your file, so it could not be printed.`;
    case 'overlap':
      return `${a} overlaps another ${noun(slots)}.`;
    case 'off-row':
      return slots ? 'This slot is not in the same row as the others. All slots share one row.' : 'This hook is not in the same row as the others. They have to share one row.';
    case 'lift-room':
      // The engine's rule (systems/skadis.ts MAX_ROW_SPAN): rows that far apart bind when the print's size is a little off.
      return `${a} is too far below the top row. Rows that far apart may not all go into their holes.`;
    case 'no-lock-room':
      return LOCK_ROOM_LOST;
  }
}

/** A problem of the whole layout other than "no hooks left" (`emptyLine`). */
export function issueLine(issue: Exclude<PlacementIssue, 'empty'>, slots: boolean): string {
  return issue === 'no-primary'
    ? 'Feet alone cannot hold the part. Add at least one hook.'
    : `skadify cannot build that many ${noun(slots)}s on one part. Remove one.`;
}
// ── end B3b ──
