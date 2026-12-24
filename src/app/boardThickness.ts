// The SKADIS board's thickness as the user sets it (L4c1): the engine param `boardT`, its range and label read from
// the registry's ParamDef. Null is the standard board, which sends no param. Stored as `thickness` (app/settings.ts).
import { SKADIS_PARAMS } from '../systems/skadis';
import type { ParamDef, Params } from '../systems/types';

/** `boardT`'s label, range, step and default. */
export const BOARD_T = SKADIS_PARAMS.find((d) => d.key === 'boardT') as ParamDef;

/**
 * Whether a thickness can be used as it is, mm: in range and to 0.01 mm (L4c2). Nothing is moved onto a step or into
 * range: a value that is not valid is refused. The default is valid and means the standard board.
 */
export const validBoardT = (v: number): boolean => v >= BOARD_T.min && v <= BOARD_T.max && Math.round(v * 100) / 100 === v;

/** The thickness the board is built for: null off Skadis or at the default. It is what every screen names. */
export const setBoardT = (board: string, boardT: number | null): number | null => (board === 'skadis' ? boardT : null);

/** What `place.suggest` and the fit test are sent: nothing unless a Skadis thickness is set. */
export function boardTParams(board: string, boardT: number | null): Params {
  const v = setBoardT(board, boardT);
  return v === null ? {} : { boardT: v };
}
