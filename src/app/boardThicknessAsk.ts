// The board thickness as the control reads, asks about and applies it (L4c2). In the `steps` chunk: only the Fit
// step's files import this. No state of its own.
import { BOARD_T, validBoardT } from './boardThickness';
import type { Controller } from './controller';

/** A typed thickness as it can be used, mm, or why it cannot. */
export type BoardTRead = { mm: number } | { refused: 'number' | 'range' | 'decimals' };

/**
 * What a typed thickness says: "4.83", "4,83", " 4.83 mm " (the unit beside the box may be typed too). The number is
 * the one typed, or it is refused: not a number, outside the range, or finer than 0.01 mm ("4.830" is 4.83). The
 * digits typed are judged, not the number they round to: "2.99999999999999999999" is not 3.
 */
export function readBoardT(text: string): BoardTRead {
  const t = text.trim().replace(/\s*mm$/i, '').replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return { refused: 'number' };
  const [whole = '', decimals = ''] = t.split('.');
  const fine = decimals.replace(/0+$/, '');
  if (fine.length > 2) {
    // Finer than 0.01: it lies above its first two decimals and below the next hundredth.
    const below = Number(`${whole}.${fine.slice(0, 2)}`);
    return { refused: below < BOARD_T.min || below >= BOARD_T.max ? 'range' : 'decimals' };
  }
  // Digits too many for a number read as Infinity: out of range.
  const v = Number(t);
  if (v < BOARD_T.min || v > BOARD_T.max) return { refused: 'range' };
  return validBoardT(v) ? { mm: v } : { refused: 'decimals' };
}

/**
 * Whether the pop-up is asked before `next` is applied: each time the thickness leaves the standard. Not between two
 * other values, and never on the way back. `applied`: null is the standard board.
 */
export const asksFor = (applied: number | null, next: number): boolean => (applied ?? BOARD_T.default) === BOARD_T.default && next !== BOARD_T.default;

/**
 * A thickness put in use and remembered: saved first (removed at the standard), then used, then the panels drawn
 * again so the device paragraph names what is stored now. Where it cannot be saved it is used for the visit. Nothing
 * at all for a value that is not `validBoardT`, so a bad value never reaches the settings, whose codec would drop
 * the stored one.
 */
export function applyBoardThickness(controller: Controller, mm: number): void {
  if (!validBoardT(mm)) return;
  controller.useSettings().update({ thickness: mm === BOARD_T.default ? undefined : mm });
  void controller.setBoardThickness(mm);
  controller.settingsChanged();
}
