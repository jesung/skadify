// The SKADIS board's thickness as the user sets it (L4c1): the engine param `boardT`, its range and label read from
// the registry's ParamDef. Null is the standard board, which sends no param. Kept for the visit, never stored.
import { SKADIS_PARAMS } from '../systems/skadis';
import type { ParamDef, Params } from '../systems/types';

/** `boardT`'s label, range, step and default. */
export const BOARD_T = SKADIS_PARAMS.find((d) => d.key === 'boardT') as ParamDef;

/** A thickness on the step and in range, mm; null at the default or for a non-number. */
export function clampBoardT(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  // Steps counted in whole thousandths, so a typed half step (3.025) always goes up, whatever its float.
  const step = Math.round(BOARD_T.step * 1000);
  const t = Math.min(BOARD_T.max, Math.max(BOARD_T.min, (Math.round(Math.round(v * 1000) / step) * step) / 1000));
  return t === BOARD_T.default ? null : t;
}

/**
 * A typed thickness ("4.5", "4,5", "4 mm": the unit beside the box may be typed too), clamped, the default as
 * itself; null when it is not a number.
 */
export function parseBoardT(text: string): number | null {
  const t = text.trim().replace(/\s*mm$/i, '').replace(',', '.');
  // Digits too many for a number are still more than the thickest board.
  return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? (clampBoardT(Math.min(Number(t), BOARD_T.max)) ?? BOARD_T.default) : null;
}

/** The thickness the board is built for: null off Skadis or at the default. It is what every screen names. */
export const setBoardT = (board: string, boardT: number | null): number | null => (board === 'skadis' ? boardT : null);

/** What `place.suggest` and the fit test are sent: nothing unless a Skadis thickness is set. */
export function boardTParams(board: string, boardT: number | null): Params {
  const v = setBoardT(board, boardT);
  return v === null ? {} : { boardT: v };
}
