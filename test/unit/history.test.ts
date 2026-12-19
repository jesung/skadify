// Undo history (revamp A6): a log of choices; undo restores them and the controller re-derives.
import { describe, expect, it, vi } from 'vitest';
import type { Vec2 } from '../../src/geom/types';
import { createHistory, historyLabel, sameChoices, type HistoryAdapter, type HistoryCommand } from '../../src/app/history';

/** The user's choices as the revamp's store holds them: plain data, stable identities, no geometry. */
interface Choices {
  system: string;
  connector: string;
  attach: string;
  slotPct: number;
  side: number | { n: [number, number, number]; d: number } | null;
  upChosen: number;
  rollDeg: number;
  confirmed: boolean;
  layout: string | null;
  edits: Vec2[];
  orientation: string;
}

const initial: Choices = {
  system: 'skadis',
  connector: 'auto',
  attach: 'auto',
  slotPct: 0,
  side: 0,
  upChosen: 0,
  rollDeg: 0,
  confirmed: false,
  layout: null,
  edits: [],
  orientation: 'auto',
};

/**
 * A store-backed adapter like the controller's: writes the choices synchronously, then derives after an await, and the
 * latest derive wins. `model` stands for the loaded model; the derive records what it derived from.
 */
function setup(start: Partial<Choices> = {}) {
  const store = { choices: { ...initial, ...start }, derived: null as Choices | null, model: 1 };
  let seq = 0;
  const pending: Array<() => void> = [];
  const apply = vi.fn((choices: Choices, _how: Parameters<HistoryAdapter<Choices>['apply']>[1]) => {
    store.choices = choices;
    const mine = ++seq;
    return new Promise<void>((resolve) => {
      pending.push(() => {
        if (mine === seq) store.derived = store.choices;
        resolve();
      });
    });
  });
  const adapter: HistoryAdapter<Choices> = { read: () => store.choices, apply };
  const history = createHistory(adapter);
  const settle = async () => {
    while (pending.length) pending.shift()!();
    await Promise.resolve();
  };
  /** An action: builds next from the history's choices when the user acts. */
  const act = (command: HistoryCommand, patch: (c: Choices) => Partial<Choices>) => {
    const now = history.choices();
    return history.apply(command, { ...now, ...patch(now) });
  };
  return { store, history, apply, settle, act };
}

const hook = 'hook' as const;

describe('app/history: every command', () => {
  const cases: Array<[HistoryCommand, (c: Choices) => Partial<Choices>, string]> = [
    [{ kind: 'add-connector', noun: hook, site: [2, 3] }, (c) => ({ edits: [...c.edits, [2, 3]] }), 'Undo: add hook'],
    [{ kind: 'move-connector', noun: hook, item: 0, from: [0, 0], to: [1, 0] }, () => ({ edits: [[1, 0]] }), 'Undo: move hook'],
    [{ kind: 'remove-connector', noun: hook, item: 0, site: [0, 0] }, () => ({ edits: [] }), 'Undo: remove hook'],
    [{ kind: 'remove-all', noun: hook }, () => ({ edits: [] }), 'Undo: remove all added hooks'],
    [{ kind: 'pick-layout', layout: 'balanced' }, () => ({ layout: 'balanced' }), 'Undo: pick layout'],
    [{ kind: 'turn', deg: 90 }, (c) => ({ rollDeg: c.rollDeg + 90, confirmed: false }), 'Undo: turn'],
    [{ kind: 'flip' }, (c) => ({ rollDeg: c.rollDeg + 180, confirmed: false }), 'Undo: flip'],
    [{ kind: 'pick-side' }, () => ({ side: { n: [0, 1, 0], d: 4 }, upChosen: 0, rollDeg: 0, confirmed: false }), 'Undo: pick side'],
    [{ kind: 'confirm' }, () => ({ confirmed: true }), 'Undo: confirm how it hangs'],
    [{ kind: 'board', system: 'multiboard' }, () => ({ system: 'multiboard' }), 'Undo: change board'],
    [{ kind: 'pick-connector', connector: 'clip', attach: 'insert' }, () => ({ connector: 'clip', attach: 'insert' }), 'Undo: change connector'],
    [{ kind: 'fit', system: 'skadis' }, () => ({ slotPct: 4 }), 'Undo: change fit'],
    [{ kind: 'print-position', orientation: 'on-side' }, () => ({ orientation: 'on-side' }), 'Undo: change print position'],
  ];

  it.each(cases)('%o: apply, undo restores the before choices, redo the after ones', async (command, patch, label) => {
    const { store, history, apply, settle, act } = setup({ edits: [[0, 0]], rollDeg: 90 });
    const before = store.choices;
    await Promise.all([act(command, patch), settle()]);
    const after = store.choices;
    expect(sameChoices(before, after)).toBe(false);
    expect(store.derived).toBe(after);
    expect(history.undoCommand()).toEqual(command);
    expect(historyLabel('undo', history.undoCommand()!)).toBe(label);

    await Promise.all([history.undo(), settle()]);
    expect(store.choices).toEqual(before);
    expect(store.derived).toEqual(before);
    expect(history.canUndo()).toBe(false);
    expect(historyLabel('redo', history.redoCommand()!)).toBe(label.replace('Undo', 'Redo'));

    await Promise.all([history.redo(), settle()]);
    expect(store.choices).toEqual(after);
    expect(history.canRedo()).toBe(false);
    expect(apply.mock.calls.map(([, how]) => how.cause)).toEqual(['do', 'undo', 'redo']);
  });

  it('says slot on Multiboard and openGrid', () => {
    expect(historyLabel('undo', { kind: 'remove-connector', noun: 'slot', item: 1, site: [0, 0] })).toBe('Undo: remove slot');
    expect(historyLabel('undo', { kind: 'add-connector', noun: 'slot', site: [0, 0] })).toBe('Undo: add slot');
  });
});

describe('app/history: grouping', () => {
  it('a bulk remove of three hooks is one step', async () => {
    const { store, history, settle, act } = setup({ edits: [[0, 0], [1, 0], [2, 0]] });
    await Promise.all([act({ kind: 'remove-all', noun: hook }, () => ({ edits: [] })), settle()]);
    expect(store.choices.edits).toEqual([]);
    await Promise.all([history.undo(), settle()]);
    expect(store.choices.edits).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect(history.canUndo()).toBe(false);
  });

  it('a side change that drops the hand-placed hooks is one step and undo brings both back', async () => {
    const { store, history, settle, act } = setup({ side: 0, edits: [[1, 1]], confirmed: true, layout: 'balanced' });
    await Promise.all([act({ kind: 'pick-side' }, () => ({ side: 2, edits: [], confirmed: false })), settle()]);
    expect(history.undoCommand()?.kind).toBe('pick-side');
    await Promise.all([history.undo(), settle()]);
    expect(store.choices).toMatchObject({ side: 0, edits: [[1, 1]], confirmed: true, layout: 'balanced' });
    expect(history.canUndo()).toBe(false);
  });

  it('pick side, confirm, turn, undo: still confirmed', async () => {
    const { store, history, settle, act } = setup();
    void act({ kind: 'pick-side' }, () => ({ side: 1, confirmed: false }));
    void act({ kind: 'confirm' }, () => ({ confirmed: true }));
    void act({ kind: 'turn', deg: 90 }, (c) => ({ rollDeg: c.rollDeg + 90, confirmed: false }));
    await settle();
    await Promise.all([history.undo(), settle()]);
    expect(store.choices).toMatchObject({ side: 1, rollDeg: 0, confirmed: true });
  });
});

describe('app/history: redo', () => {
  it('a new apply drops the redo branch', async () => {
    const { history, act } = setup();
    void act({ kind: 'pick-layout', layout: 'a' }, () => ({ layout: 'a' }));
    void act({ kind: 'pick-layout', layout: 'b' }, () => ({ layout: 'b' }));
    void history.undo();
    expect(history.canRedo()).toBe(true);
    void act({ kind: 'pick-layout', layout: 'c' }, () => ({ layout: 'c' }));
    expect(history.canRedo()).toBe(false);
    expect(history.redoCommand()).toBeNull();
  });

  it('an apply that changes nothing adds no step, keeps redo and does not call the adapter', async () => {
    const { history, apply, act } = setup();
    void act({ kind: 'pick-layout', layout: 'a' }, () => ({ layout: 'a' }));
    void history.undo();
    apply.mockClear();
    void act({ kind: 'pick-layout', layout: null as unknown as string }, () => ({}));
    expect(apply).not.toHaveBeenCalled();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
  });

  it('undo and redo walk several steps in order', async () => {
    const { store, history, settle, act } = setup();
    for (const site of [[0, 0], [1, 0], [2, 0]] as Vec2[]) void act({ kind: 'add-connector', noun: hook, site }, (c) => ({ edits: [...c.edits, site] }));
    void history.undo();
    void history.undo();
    expect(store.choices.edits).toEqual([[0, 0]]);
    void history.redo();
    expect(store.choices.edits).toEqual([[0, 0], [1, 0]]);
    await settle();
    expect(store.derived?.edits).toEqual([[0, 0], [1, 0]]);
  });

  it('nothing to undo or redo is a resolved no-op', async () => {
    const { history, apply } = setup();
    await history.undo();
    await history.redo();
    expect(apply).not.toHaveBeenCalled();
    expect(history.undoCommand()).toBeNull();
  });
});

describe('app/history: clearing on a new model', () => {
  it('a file load clears both stacks and takes the new model as the baseline', async () => {
    const { store, history, settle, act } = setup();
    void act({ kind: 'pick-layout', layout: 'a' }, () => ({ layout: 'a' }));
    void act({ kind: 'pick-layout', layout: 'b' }, () => ({ layout: 'b' }));
    void history.undo();
    // The controller loads a new model: its own reset of the choices, then clear().
    store.choices = { ...initial, system: store.choices.system };
    history.clear();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    // The first action on the new model is undoable, with no call in between.
    await Promise.all([act({ kind: 'add-connector', noun: hook, site: [4, 4] }, (c) => ({ edits: [...c.edits, [4, 4]] })), settle()]);
    await Promise.all([history.undo(), settle()]);
    expect(store.choices).toEqual(initial);
  });

  it('a model update (unit, bodies) clears too: no index outlives its candidate list', async () => {
    const { store, history, settle, act } = setup();
    void act({ kind: 'pick-side' }, () => ({ side: 3 }));
    store.choices = { ...store.choices, side: 0 };
    history.clear();
    expect(history.choices().side).toBe(0);
    void act({ kind: 'flip' }, (c) => ({ rollDeg: c.rollDeg + 180 }));
    await Promise.all([history.undo(), settle()]);
    expect(store.choices).toMatchObject({ side: 0, rollDeg: 0 });
    expect(history.canUndo()).toBe(false);
  });
});

describe('app/history: async and re-entrancy', () => {
  it('a turn superseded by a flip before its derive answers stays its own step', async () => {
    const { store, history, settle, act } = setup();
    void act({ kind: 'turn', deg: 90 }, (c) => ({ rollDeg: c.rollDeg + 90 }));
    void act({ kind: 'flip' }, (c) => ({ rollDeg: c.rollDeg + 180 }));
    expect(history.undoCommand()?.kind).toBe('flip');
    await Promise.all([history.undo(), settle()]);
    expect(store.choices.rollDeg).toBe(90);
    expect(store.derived?.rollDeg).toBe(90);
    expect(history.undoCommand()?.kind).toBe('turn');
  });

  it('undo while a derive is pending, and a double undo, set the snapshot synchronously; the latest derive wins', async () => {
    const { store, history, settle, act } = setup();
    void act({ kind: 'add-connector', noun: hook, site: [0, 0] }, (c) => ({ edits: [...c.edits, [0, 0]] }));
    void act({ kind: 'add-connector', noun: hook, site: [1, 0] }, (c) => ({ edits: [...c.edits, [1, 0]] }));
    void history.undo();
    expect(store.choices.edits).toEqual([[0, 0]]);
    void history.undo();
    expect(store.choices.edits).toEqual([]);
    expect(history.choices()).toBe(store.choices);
    await settle();
    expect(store.derived?.edits).toEqual([]);
  });

  it('an action during a pending undo records from the restored snapshot', async () => {
    const { store, history, settle, act } = setup();
    void act({ kind: 'pick-layout', layout: 'a' }, () => ({ layout: 'a' }));
    void act({ kind: 'board', system: 'multiboard' }, () => ({ system: 'multiboard' }));
    void history.undo();
    void act({ kind: 'print-position', orientation: 'as-hung' }, () => ({ orientation: 'as-hung' }));
    await settle();
    expect(store.choices).toMatchObject({ system: 'skadis', layout: 'a', orientation: 'as-hung' });
    await Promise.all([history.undo(), settle()]);
    expect(store.choices).toMatchObject({ system: 'skadis', layout: 'a', orientation: 'auto' });
  });

  it('the baseline after undo is the snapshot, not a re-read of the store', () => {
    const { store, history, act } = setup();
    void act({ kind: 'pick-layout', layout: 'a' }, () => ({ layout: 'a' }));
    void history.undo();
    store.choices = { ...store.choices, layout: 'normalised-by-controller' };
    expect(history.choices().layout).toBeNull();
  });

  it('refuses apply, undo, redo and clear from inside the adapter', async () => {
    const ops: Array<(h: ReturnType<typeof createHistory<{ v: number }>>) => unknown> = [
      (h) => h.apply({ kind: 'flip' }, { v: 9 }),
      (h) => h.undo(),
      (h) => h.redo(),
      (h) => h.clear(),
    ];
    for (const op of ops) {
      let state = { v: 0 };
      const h = createHistory<{ v: number }>({
        read: () => state,
        apply: (c) => {
          state = c;
          op(h);
        },
      });
      await expect(h.apply({ kind: 'turn', deg: 90 }, { v: 1 })).rejects.toThrow(/inside the adapter/);
      expect(h.canUndo()).toBe(true);
    }
  });

  it('a throwing or rejecting adapter: the move stands and the error reaches the caller', async () => {
    let state = { v: 0 };
    let fail: 'throw' | 'reject' | null = null;
    const h = createHistory<{ v: number }>({
      read: () => state,
      apply: (c) => {
        state = c;
        if (fail === 'throw') throw new Error('boom');
        if (fail === 'reject') return Promise.reject(new Error('later'));
      },
    });
    fail = 'throw';
    await expect(h.apply({ kind: 'flip' }, { v: 1 })).rejects.toThrow('boom');
    expect(h.choices()).toEqual({ v: 1 });
    fail = 'reject';
    await expect(h.undo()).rejects.toThrow('later');
    expect(h.choices()).toEqual({ v: 0 });
    expect(h.canRedo()).toBe(true);
    fail = null;
    await h.redo();
    expect(state).toEqual({ v: 1 });
  });
});

describe('app/history: limit and subscribe', () => {
  it('drops the oldest steps past the limit', async () => {
    let state = { v: 0 };
    const h = createHistory<{ v: number }>({ read: () => state, apply: (c) => void (state = c) }, { limit: 3 });
    for (let v = 1; v <= 5; v++) await h.apply({ kind: 'turn', deg: 90 }, { v });
    await h.undo();
    await h.undo();
    await h.undo();
    expect(h.canUndo()).toBe(false);
    expect(state).toEqual({ v: 2 });
  });

  it('listeners fire after each move and before the adapter runs, until unsubscribed', async () => {
    const seen: string[] = [];
    let state = { v: 0 };
    const h = createHistory<{ v: number }>({ read: () => state, apply: (c) => void (seen.push(`apply ${c.v}`), (state = c)) });
    const off = h.subscribe(() => seen.push(`listen ${h.canUndo()} ${h.canRedo()}`));
    await h.apply({ kind: 'flip' }, { v: 1 });
    await h.undo();
    await h.redo();
    h.clear();
    off();
    await h.apply({ kind: 'flip' }, { v: 2 });
    expect(seen).toEqual(['listen true false', 'apply 1', 'listen false true', 'apply 0', 'listen true false', 'apply 1', 'listen false false', 'apply 2']);
  });
});

describe('app/history: listeners', () => {
  it('a listener cannot write choices', async () => {
    let state = { v: 0 };
    const h = createHistory<{ v: number }>({ read: () => state, apply: (c) => void (state = c) });
    h.subscribe(() => void h.undo());
    expect(() => h.apply({ kind: 'flip' }, { v: 1 })).toThrow(/a listener/);
  });
});

describe('app/history: sameChoices', () => {
  it('compares plain data structurally', () => {
    expect(sameChoices({ a: [1, [2, 3]], b: null }, { b: null, a: [1, [2, 3]] })).toBe(true);
    expect(sameChoices({ a: [1, 2] }, { a: [1, 2, 3] })).toBe(false);
    expect(sameChoices({ a: undefined }, { b: undefined })).toBe(false);
    expect(sameChoices([1], { 0: 1 })).toBe(false);
    expect(sameChoices({ roll: -0 }, { roll: 0 })).toBe(true);
    expect(sameChoices(NaN, NaN)).toBe(true);
  });
});
