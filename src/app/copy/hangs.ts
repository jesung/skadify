// Hangs (step 4; B2): the hanging pose, which the seat card asks at `/` with Side. Copy from
// docs/launch/briefs/B2-side-hangs.md. What `flow.ts` says of the answer: its mark's reason and its value.
/** The Chosen for you mark's reason (change 7: what the engine knows): the up is the part's opening (§6.7); */
export const HANGS_OPENING_REASON = 'the opening faces up.';
/** it is the file's own top. */
export const HANGS_FILE_REASON = 'as it stands in your file.';
/** The reason for an unturned up; null when skadify cannot tell the top (no mark). */
export const hangsReason = (opening: boolean, asFile: boolean): string | null => (opening ? HANGS_OPENING_REASON : asFile ? HANGS_FILE_REASON : null);
/** The step's value, in the user's own terms: what they did to the pose, never an axis name. */
export const HANGS_VALUE_FILE = 'As in your file';
/** Unturned, on a side where the file's own top cannot be the top. */
export const HANGS_VALUE_SHOWN = 'As shown';
export const HANGS_VALUE_LEFT = 'Turned left';
export const HANGS_VALUE_RIGHT = 'Turned right';
export const HANGS_VALUE_FLIPPED = 'Flipped';
export const HANGS_VALUE_TURNED = 'Turned';
/** The value for a turn of `rollDeg` degrees (the turn buttons' sum: +90 is Turn left); `asFile`: the up is the file's own. */
export function hangsValue(rollDeg: number, asFile: boolean): string {
  const deg = Math.round((((rollDeg % 360) + 360) % 360) * 100) / 100;
  if (deg === 0) return asFile ? HANGS_VALUE_FILE : HANGS_VALUE_SHOWN;
  return deg === 90 ? HANGS_VALUE_LEFT : deg === 270 ? HANGS_VALUE_RIGHT : deg === 180 ? HANGS_VALUE_FLIPPED : HANGS_VALUE_TURNED;
}
