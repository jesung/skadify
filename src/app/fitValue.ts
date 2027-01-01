// The fit of a board's connectors as the first load needs it (B4; combined spec §8; fable-review change 1): three words,
// the one number behind them, and what is stored. The flow (the step's value) and the controller (place.suggest's
// params, the stored fit) read this; what only the Fit panel and the fit test read is in `app/fit.ts`, which loads with
// the later steps (DESIGN §3.4). Nothing here is a table of its own: the test pieces' letter, notch and value are read
// from the engine's `COUPON_LETTERS`, the Skadis hook width from the connector's own seat at a `fitXy`, the ranges from
// `FIT_RANGE` and the engine's param steps.
//
// The value is the board's own number, as `settings.ts` stores it: on Skadis the hook width in mm, on Multiboard and
// openGrid the Slot fit in percent. Words run tight → loose, as every set of test pieces does: Snug is the first piece,
// Normal the second, Loose the third. A value that is none of the three is `custom`.
import { COUPON_LETTERS, markLabel, type CouponMark } from '../build/couponLetters';
import { clampSlotPct, SLOT_PCT } from '../systems/multiconnect';
import { connectorOf, effectiveParams, GLOBAL_PARAMS, systemOf } from '../systems/registry';
import { seat } from '../systems/skadis';
import type { Params } from '../systems/types';
import { FIT_RANGE, isDay, type BoardFit, type BoardId, type SettingsStore, type SaveStatus } from './settings';
import { hasSlotFit } from './slotFit';
import type { FitState, FitWord } from './store';

/** The three words, tight → loose: the order of every set of test pieces. */
export const FIT_WORDS = ['snug', 'normal', 'loose'] as const;
export type FitName = (typeof FIT_WORDS)[number];

const SKADIS_HOOK = { system: 'skadis', connector: 'skadis.hook' } as const;
const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits + 0;
/** A part of the engine's map this module reads; missing only if the engine changed under it. */
function need<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('fit: the engine has no such fit');
  return v;
}

/** The board's connectors are slots, whose fit is the Slot fit in percent; else hooks, whose fit is their width. */
export const slotFitBoard = (board: string): boolean => hasSlotFit(board);

/** The Skadis hook's params at a printer fit. */
function hookParams(fitXy: number): Params {
  const system = need(systemOf(SKADIS_HOOK.system));
  return effectiveParams(system, need(connectorOf(system, SKADIS_HOOK.connector)), { fitXy }).params;
}

/** The width (mm) the engine builds a Skadis hook at for a printer fit `fitXy`. */
export const hookWidthAt = (fitXy: number): number => round(seat(hookParams(fitXy)).w, 2);

/** Every `fitXy` the engine takes, tight → loose. */
function fitXySteps(): number[] {
  const def = need(GLOBAL_PARAMS.find((p) => p.key === 'fitXy'));
  const n = Math.round((def.max - def.min) / def.step);
  return Array.from({ length: n + 1 }, (_, i) => round(def.min + i * def.step, 4));
}

/**
 * Every value the engine takes for a board, tight → loose (what Adjust offers is `adjustSteps`, app/fit.ts): on Skadis the hook widths the engine's `fitXy` steps give
 * within `FIT_RANGE` (narrower is looser, so they fall); on slot boards the Slot fit's steps (a higher percent is
 * looser, so they rise).
 */
export function fitSteps(board: string): number[] {
  if (slotFitBoard(board)) {
    const n = Math.round((SLOT_PCT.max - SLOT_PCT.min) / SLOT_PCT.step);
    return Array.from({ length: n + 1 }, (_, i) => clampSlotPct(SLOT_PCT.min + i * SLOT_PCT.step));
  }
  const { min, max } = FIT_RANGE.skadis;
  const widths = fitXySteps()
    .map(hookWidthAt)
    .filter((w) => w >= min && w <= max);
  return [...new Set(widths)];
}

/** `v` as the nearest of the board's `fitSteps`. */
export function clampFit(board: string, v: number): number {
  const steps = fitSteps(board);
  let best = steps[0] ?? v;
  for (const s of steps) if (Math.abs(s - v) < Math.abs(best - v) - 1e-9) best = s;
  return best;
}

/** The printer fit (`fitXy`, mm) that builds Skadis hooks `width` mm wide: the engine's own step that gives it. */
export function fitXyOfWidth(width: number): number {
  const target = clampFit(SKADIS_HOOK.system, width);
  return fitXySteps().find((f) => hookWidthAt(f) === target) ?? 0;
}

/** One test piece of the board's fit question: its marks, the word it stands for and the value it sets. */
export interface FitLetter {
  letter: string;
  notches: number;
  /** `A · 1 notch`: the letter and its backup mark, as the engine names them. */
  label: string;
  word: FitName;
  value: number;
}

/** The board's three test pieces for the fit question, tight → loose, from the engine's map. */
export function fitLetters(board: string): FitLetter[] {
  const slots = slotFitBoard(board);
  const marks: readonly CouponMark[] = slots ? COUPON_LETTERS.slotFit : COUPON_LETTERS.skadisFit;
  return FIT_WORDS.map((word, i) => {
    const mark = need(marks[i]);
    return { letter: mark.letter, notches: mark.notches, label: markLabel(mark), word, value: slots ? mark.value : hookWidthAt(mark.value) };
  });
}

/** The value a word stands for on a board. */
export function valueOfWord(board: string, word: FitName): number {
  return need(fitLetters(board).find((l) => l.word === word)).value;
}

/** The word of a value on a board; `custom` for a value that is none of the three. */
export function wordOfValue(board: string, value: number): FitWord {
  return fitLetters(board).find((l) => Math.abs(l.value - value) < 1e-6)?.word ?? 'custom';
}

/** The board's Normal. */
export const normalValue = (board: string): number => valueOfWord(board, 'normal');

/** The value in use: the fit's, or the board's Normal before any. */
export const fitValue = (board: string, fit: FitState | null): number => fit?.value ?? normalValue(board);

/** The word in use: read from the value, so it cannot disagree with it. */
export const fitWord = (board: string, fit: FitState | null): FitWord => wordOfValue(board, fitValue(board, fit));

/** The fit of a value on a board: its word; untested unless `testedOn` says otherwise. */
export function fitOfValue(board: string, value: number, testedOn: string | null = null): FitState {
  const v = clampFit(board, value);
  return { word: wordOfValue(board, v), value: v, testedOn, noBoard: false };
}

/**
 * What the placement is asked with for the fit: on Skadis the printer fit that builds the hook width; nothing on a
 * slot board, whose Slot fit travels as `choice.slotPct` (`app/slotFit.ts`).
 */
export function fitParams(board: string, fit: FitState | null): Params {
  if (slotFitBoard(board) || board !== SKADIS_HOOK.system) return {};
  const fitXy = fitXyOfWidth(fitValue(board, fit));
  return fitXy === 0 ? {} : { fitXy };
}

const isBoardId = (board: string): board is BoardId => board in FIT_RANGE;

/** A board's stored fit as the Fit step's state; null without one. */
export function fitFromStored(board: string, stored: BoardFit | undefined): FitState | null {
  return stored ? fitOfValue(board, stored.value, stored.testedOn) : null;
}

/** The stored fit of a board, read from the settings; undefined without one. */
export function storedFit(settings: Pick<SettingsStore, 'settings'>, board: string): BoardFit | undefined {
  return isBoardId(board) ? settings.settings.fit?.[board] : undefined;
}

/**
 * A board's fit where it is in storage as `fit` has it (value and test day): the only fit called Remembered or already
 * saved. The settings' copy in memory also holds a fit that was never saved (remembering off, or no storage).
 */
export function fitInStorage(settings: Pick<SettingsStore, 'storedFit'>, board: string, fit: Pick<BoardFit, 'value' | 'testedOn'> | undefined): boolean {
  const saved = isBoardId(board) ? settings.storedFit(board) : undefined;
  return saved !== undefined && fit !== undefined && saved.value === fit.value && saved.testedOn === fit.testedOn;
}

/** Saves a board's fit (value and test day, nothing else). 'unavailable' for a board the settings do not know. */
export function saveFit(settings: Pick<SettingsStore, 'setFit'>, board: string, fit: Pick<FitState, 'value' | 'testedOn'>): SaveStatus {
  if (!isBoardId(board)) return 'unavailable';
  return settings.setFit(board, { value: fit.value ?? normalValue(board), testedOn: fit.testedOn });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** A stored day as `16 Dec`; the day as stored when it is not one. */
export function dayText(day: string): string {
  if (!isDay(day)) return day;
  const [, m = 1, d = 1] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1] ?? ''}`;
}
