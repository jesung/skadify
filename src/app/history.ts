// Undo history (revamp A6; owner decision 4: "Click a slot to add, remove or move a hook; undo is included").
//
// A log of the user's choices, never geometry. The history is the single writer of the choices `C`: a user action
// computes its next choices when the user acts and hands them to `apply`; the history records the step and passes the
// choices to the adapter, which writes them to the store synchronously and lets the controller re-derive the mount,
// layouts and builds (async, latest-wins). Undo and redo hand a stored snapshot to the same adapter.
//
// Contract for the adapter and the action layer:
// - `C` is plain data (JSON-like): only values user actions write, with stable identities (a layout by style or key,
//   never an index into a derived list). The controller derives from `C` and never writes it.
// - `adapter.apply` writes every field of `C` before its first await; only derivation is async. It should never
//   reject. If it throws or rejects, the move stands (redo or undo reverses it) and the error reaches the caller.
// - One `apply` per user action: a bulk action (Remove all; a side change that also drops hand-placed hooks) builds
//   one `next`, so it is one undo step. A slider applies on release, not per tick.
// - `clear()` on every model change: a file load, a unit change, a body included or excluded.
// - `apply`, `undo`, `redo` and `clear` made inside `adapter.apply` or a listener are refused: neither may write choices.

import type { Vec2 } from '../geom/types';
import type { Orientation } from '../export/orient';
import type { AttachMode } from '../systems/types';

/** What the added part is called on the board: Multiboard / openGrid say `slot` (revamp review, change 8). */
export type ConnectorNoun = 'hook' | 'tab' | 'slot' | 'connector';

/**
 * One user action. The payload describes it for the label and for a reader of the log; undo and redo never read it,
 * they use the snapshots. Connector sites are lattice indices (i, j), as `PlacedItem.site`.
 */
export type HistoryCommand =
  | { kind: 'add-connector'; noun: ConnectorNoun; site: Vec2 }
  | { kind: 'move-connector'; noun: ConnectorNoun; item: number; from: Vec2; to: Vec2 }
  | { kind: 'remove-connector'; noun: ConnectorNoun; item: number; site: Vec2 }
  | { kind: 'remove-all'; noun: ConnectorNoun }
  | { kind: 'pick-layout'; layout: string }
  | { kind: 'turn'; deg: number }
  | { kind: 'flip' }
  | { kind: 'pick-side' }
  | { kind: 'confirm' }
  | { kind: 'board'; system: string }
  | { kind: 'pick-connector'; connector: string | 'auto'; attach: AttachMode | 'auto' }
  | { kind: 'fit'; system: string }
  | { kind: 'print-position'; orientation: 'auto' | Orientation };

export type HistoryCause = 'do' | 'undo' | 'redo';

export interface HistoryAdapter<C> {
  /** The user's choices now; read by `clear()` (and at creation) to take the baseline of the loaded model. */
  read(): C;
  /** Writes `choices` to the store synchronously, then lets the controller re-derive; see the contract above. */
  apply(choices: C, how: { cause: HistoryCause; command: HistoryCommand }): void | Promise<void>;
}

export interface History<C> {
  /**
   * Records one step from the current choices to `next`, drops the redo branch and hands `next` to the adapter. With
   * no change, does nothing (the redo branch stays).
   */
  apply(command: HistoryCommand, next: C): Promise<void>;
  /** Moves one step back and hands the earlier choices to the adapter; resolved no-op with nothing to undo. */
  undo(): Promise<void>;
  /** Moves one step forward and hands the later choices to the adapter; resolved no-op with nothing to redo. */
  redo(): Promise<void>;
  canUndo(): boolean;
  canRedo(): boolean;
  /** The command the next undo reverses; null with none. */
  undoCommand(): HistoryCommand | null;
  /** The command the next redo repeats; null with none. */
  redoCommand(): HistoryCommand | null;
  /** The current choices: what the last apply, undo or redo set, or the baseline read by `clear()`. */
  choices(): C;
  /** Empties both stacks and reads the baseline again. Call on every model change. */
  clear(): void;
  /** Called after every change of the history, before the adapter runs; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

interface Step<C> {
  command: HistoryCommand;
  before: C;
  after: C;
}

/** Structural equality of plain data (objects, arrays, primitives). */
export function sameChoices(a: unknown, b: unknown): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && sameChoices(ra[k], rb[k]));
}

export const HISTORY_LIMIT = 100;

export function createHistory<C>(adapter: HistoryAdapter<C>, { limit = HISTORY_LIMIT }: { limit?: number } = {}): History<C> {
  let done: Step<C>[] = [];
  let undone: Step<C>[] = [];
  let current = adapter.read();
  let inAdapter = false;
  let listeners: ReadonlyArray<() => void> = [];

  const guard = (op: string): void => {
    if (inAdapter) throw new Error(`history.${op} called inside the adapter's apply or a listener: neither may write choices`);
  };
  const notify = (): void => {
    inAdapter = true;
    try {
      for (const listener of listeners) listener();
    } finally {
      inAdapter = false;
    }
  };
  const run = (choices: C, cause: HistoryCause, command: HistoryCommand): Promise<void> => {
    inAdapter = true;
    try {
      return Promise.resolve(adapter.apply(choices, { cause, command }));
    } catch (error) {
      return Promise.reject(error);
    } finally {
      inAdapter = false;
    }
  };

  return {
    apply(command, next) {
      guard('apply');
      if (sameChoices(current, next)) return Promise.resolve();
      done = [...done, { command, before: current, after: next }].slice(-Math.max(1, limit));
      undone = [];
      current = next;
      notify();
      return run(next, 'do', command);
    },
    undo() {
      guard('undo');
      const step = done.at(-1);
      if (!step) return Promise.resolve();
      done = done.slice(0, -1);
      undone = [...undone, step];
      current = step.before;
      notify();
      return run(step.before, 'undo', step.command);
    },
    redo() {
      guard('redo');
      const step = undone.at(-1);
      if (!step) return Promise.resolve();
      undone = undone.slice(0, -1);
      done = [...done, step];
      current = step.after;
      notify();
      return run(step.after, 'redo', step.command);
    },
    canUndo: () => done.length > 0,
    canRedo: () => undone.length > 0,
    undoCommand: () => done.at(-1)?.command ?? null,
    redoCommand: () => undone.at(-1)?.command ?? null,
    choices: () => current,
    clear() {
      guard('clear');
      done = [];
      undone = [];
      current = adapter.read();
      notify();
    },
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  };
}

/**
 * What the command did, in the words of the Undo button: `remove hook`, `pick layout`. The words live here while
 * `strings.ts` is frozen for the revamp's wave A; L1 / B3b may move them to the Hooks step's copy file.
 */
export function commandPhrase(command: HistoryCommand): string {
  switch (command.kind) {
    case 'add-connector':
      return `add ${command.noun}`;
    case 'move-connector':
      return `move ${command.noun}`;
    case 'remove-connector':
      return `remove ${command.noun}`;
    case 'remove-all':
      return `remove all added ${command.noun}s`;
    case 'pick-layout':
      return 'pick layout';
    case 'turn':
      return 'turn';
    case 'flip':
      return 'flip';
    case 'pick-side':
      return 'pick side';
    case 'confirm':
      return 'confirm how it hangs';
    case 'board':
      return 'change board';
    case 'pick-connector':
      return 'change connector';
    case 'fit':
      return 'change fit';
    case 'print-position':
      return 'change print position';
  }
}

/** The Undo or Redo button's label for `command`: `Undo: remove hook`. */
export function historyLabel(direction: 'undo' | 'redo', command: HistoryCommand): string {
  return `${direction === 'undo' ? 'Undo' : 'Redo'}: ${commandPhrase(command)}`;
}
