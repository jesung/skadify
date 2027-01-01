// The words of the card that removes the connectors a part already has, and of the seat card's line about the ones
// skadify found (§8.2, §8.4): in the `steps` chunk. They say "connectors", never "hooks", so slot boards read right.
// The names of the button, of the line's link and of the primary are in `copy/oldMountNames.ts`, which the help page
// reads too.
import type { RemovalBlock } from '../../rpc/protocol';
import { describeError } from '../errors';
import type { RemovalState } from '../store';
import type { PointerVerb } from './pointer';

export { FOUND_SHOW, OLD_MOUNT_GO, OLD_MOUNT_LINK } from './oldMountNames';

export const OLD_MOUNT_TITLE = 'Which surface has the old connectors?';
export const oldMountHelp = (verb: PointerVerb): string => `${verb} the flat surface they stand on, or pick one from the list.`;
export const OLD_MOUNT_KEY = 'Comes off';
export const OLD_MOUNT_LIST = 'Surfaces with something sticking out';
/** The chips of the listed surfaces: "Surface A" to "Surface D". */
export const surfaceName = (index: number): string => `Surface ${'ABCD'[index] ?? index + 1}`;
export const OLD_MOUNT_PICKED = 'The surface you picked';
/** The extra chip when the card opens on a surface skadify found that the list does not have. */
export const OLD_MOUNT_FOUND = 'The surface skadify found';

const millimetres = new Intl.NumberFormat('en', { maximumFractionDigits: 1, useGrouping: false });

export const OLD_MOUNT_LISTING = 'Looking for surfaces…';
export const OLD_MOUNT_PREVIEWING = 'Working out what comes off…';
export const OLD_MOUNT_REMOVING = 'Removing…';
/** What the preview shows, in words: "pieces", the removed solid's separate parts, not a count of connectors. */
export const removesLine = (pieces: number, depth: number): string =>
  pieces === 1 ? `This removes 1 piece that sticks out ${millimetres.format(depth)} mm.` : `This removes ${pieces} pieces that stick out up to ${millimetres.format(depth)} mm.`;
export const noSurfaceLine = (verb: PointerVerb): string => `skadify found no surface with something sticking out. ${verb} the surface yourself.`;
export const OLD_MOUNT_NOT_FLAT = 'That spot is not on a flat surface.';
/** Why a cut is refused (`RemovalBlock`): the primary stays disabled. */
export const OLD_MOUNT_BLOCKED: Readonly<Record<RemovalBlock, string>> = {
  nothing: 'Nothing sticks out of this surface.',
  'too-much': 'Cutting here would go through the part itself. Pick the flat surface the connectors stand on.',
  splits: 'Removing these would leave the part in separate pieces, so skadify has left it alone.',
  'removes-body': 'Cutting here would remove a whole body of this model. Leave that body out, or pick another surface.',
  'not-solid': 'This part has gaps in its surface, so nothing can be cut from it.',
};
/** A list, a preview or a removal that another call's respawn interrupted twice: never the load's "Loading was cancelled". */
export const OLD_MOUNT_INTERRUPTED = 'That was interrupted. Pick the surface again.';

/** The card's status line for a state; empty while there is nothing to say. */
export function statusText(r: RemovalState, verb: PointerVerb): string {
  if (r.working !== null) return r.working === 'remove' ? OLD_MOUNT_REMOVING : r.working === 'list' ? OLD_MOUNT_LISTING : OLD_MOUNT_PREVIEWING;
  if (r.failed) {
    if (r.failed.code === 'cancelled') return OLD_MOUNT_INTERRUPTED;
    if (r.failed.code === 'not-solid') return OLD_MOUNT_BLOCKED['not-solid'];
    const { message, action } = describeError(r.failed);
    return `${message} ${action}`;
  }
  if (r.notFlat) return OLD_MOUNT_NOT_FLAT;
  if (r.preview) return r.preview.blocked ? OLD_MOUNT_BLOCKED[r.preview.blocked] : removesLine(r.preview.pieces, r.preview.depth);
  return r.surfaces?.length === 0 ? noSurfaceLine(verb) : '';
}

/** Said afterwards (owner decision 20): on the seat card, with the way back, and on the download card. */
export const REMOVED_LINE = 'skadify removed the old connectors.';
export const PUT_BACK = 'Put them back';
export const PUTTING_BACK = 'Putting them back…';
export const DOWNLOAD_REMOVED = 'skadify removed the old connectors from this part.';

/**
 * The seat card's line about connectors the scan found (§8.4): a statement for a sure find, a hedged sentence for a
 * maybe, and one sentence for either after a removal that left some. `FOUND_SHOW` is its link.
 */
export const FOUND_SURE = 'skadify found connectors this part already has.';
export const FOUND_MAYBE = 'This part may already have connectors.';
export const FOUND_STILL = 'This part may still have connectors.';
/** On the wait card, with its bar, while the seat card waits for a scan that takes long. */
export const FOUND_CHECKING = 'Checking for connectors the part already has…';

/**
 * The card a sure find brings before the seat card (§8.4; owner, 2026-12-24): its title, the sentence after
 * `FOUND_SURE` in its help, and its second button. `FOUND_SHOW` is its primary.
 */
export const FOUND_TITLE = 'Remove the old connectors first?';
export const FOUND_WHY = 'The side that goes on the board is easier to find without them.';
export const FOUND_KEEP = 'Keep them';
