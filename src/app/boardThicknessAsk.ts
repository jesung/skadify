// The board thickness as the control reads, asks about and applies it (L4c2). In the `steps` chunk: only the Fit
// step's files and the later cards import this. Its one piece of state: which controllers had their thickness
// confirmed this visit (L4c2b), so the return visit's pop-up asks once per load of the page.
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

// L4c2b: a remembered thickness is asked about again, once per visit (owner, 2026-12-24: "Use it, ask again, with the
// option to dismiss this popup"; dismiss is a "Lasting dont ask me again setting Saved on device").
const confirmed = new WeakSet<Controller>();
/** The thickness in use was answered for in this visit: applied by the user, or kept in the return visit's pop-up. */
export const confirmBoardT = (controller: Controller): void => void confirmed.add(controller);
/** False while the thickness in use is the one start-up restored, unanswered. */
export const boardTConfirmed = (controller: Controller): boolean => confirmed.has(controller);

/** "Don't ask me again on this device" stands for `thick`, by this tab's copy of the settings: only for the value it was pressed for. */
export function neverAsked(controller: Controller, thick: number): boolean {
  const { thickness, thicknessAsk } = controller.useSettings().settings;
  return thicknessAsk === 'off' && thickness === thick;
}

/**
 * Whether the return visit's pop-up is wanted: a thickness in use on Skadis (`thick`, null on a slot board or at the
 * standard), on a card that names it, not answered for in this visit, and no "don't ask" standing for it.
 */
export const asksAgain = (thick: number | null, named: boolean, confirmed: boolean, never: boolean): boolean => thick !== null && named && !confirmed && !never;

/**
 * "Don't ask me again on this device", for `thick`: stored only beside that thickness, so nothing is written when it
 * is not the one stored (remembering off, forgotten, or changed elsewhere). Whether it is stored now is read back
 * (`update` says 'saved' even where the codec dropped the flag), then the panels are drawn again. A failed write
 * removed the whole record; the thickness stays in use for the visit.
 */
export function neverAskAgain(controller: Controller, thick: number): boolean {
  const settings = controller.useSettings();
  const stored = settings.storedThickness() === thick;
  if (stored) settings.update({ thicknessAsk: 'off' });
  const saved = stored && settings.storedKeys().includes('thicknessAsk');
  controller.settingsChanged();
  return saved;
}

/**
 * A thickness put in use and remembered: saved first (removed at the standard), then used, then the panels drawn
 * again so the device paragraph names what is stored now. Where it cannot be saved it is used for the visit. It
 * counts as answered for this visit, and a "don't ask" stored for the old value goes. Nothing
 * at all for a value that is not `validBoardT`, so a bad value never reaches the settings, whose codec would drop
 * the stored one.
 */
export function applyBoardThickness(controller: Controller, mm: number): void {
  if (!validBoardT(mm)) return;
  confirmBoardT(controller);
  // "Don't ask" belongs to the value it was pressed for: any applied change clears it.
  controller.useSettings().update({ thickness: mm === BOARD_T.default ? undefined : mm, thicknessAsk: undefined });
  void controller.setBoardThickness(mm);
  controller.settingsChanged();
}
