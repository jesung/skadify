// B1's controller regions: the board picked, remembered and forgotten through app/settings.ts, the empty board the
// view draws before a model, the sample, and Model's Continue.
import { afterEach, describe, expect, it } from 'vitest';
import { boardSpec, emptyBoardSpec, setEmptyBoard } from '../../src/app/board';
import { Controller, type GeomClient } from '../../src/app/controller';
import { activeStepOf, flowView, reconcile } from '../../src/app/flow';
import { sampleName } from '../../src/app/sample';
import { createSettingsStore, REMEMBER_OFF, SETTINGS_KEY, today, type StorageLike } from '../../src/app/settings';
import { createStore, initialState, type Store } from '../../src/app/store';
import type { ModelData } from '../../src/geom/types';
import { AppError } from '../../src/rpc/protocol';
/** A stored record as the settings write it: the values and the day of the last change (owner decision 28). */
const kept = (settings: object): string => JSON.stringify({ ...settings, changed: today() });

function fakeStorage(initial?: string): StorageLike & { raw: () => string | null; writes: number } {
  let value: string | null = initial ?? null;
  const storage = {
    writes: 0,
    raw: () => value,
    getItem: () => value,
    setItem: (_key: string, v: string) => {
      storage.writes += 1;
      value = v;
    },
    removeItem: () => {
      value = null;
    },
  };
  return storage;
}

const model = (size: [number, number, number], name = 'a'): ModelData =>
  ({
    mesh: { positions: new Float32Array(9), indices: new Uint32Array(3) },
    bodies: [{ name, triCount: 1, solid: true, included: true }],
    format: 'stl',
    unit: { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null },
    bbox: { min: [0, 0, 0], max: size },
    volume: 1,
    comM: [0, 0, 0],
    proxy: null,
    notes: [],
  }) as unknown as ModelData;

/** A client whose session.load answers `loaded` and whose every other call stays pending until aborted. */
function setup(stored?: string, loaded: ModelData = model([100, 45, 110])): { store: Store; controller: Controller; storage: ReturnType<typeof fakeStorage>; ops: string[] } {
  const storage = fakeStorage(stored);
  const ops: string[] = [];
  const client: GeomClient = {
    call: ((op: string, _args: unknown, options: { signal?: AbortSignal } = {}) => {
      ops.push(op);
      if (op === 'session.load') return Promise.resolve(loaded);
      // Pending until its caller aborts it, as the real client's calls are.
      return new Promise((_resolve, reject) => options.signal?.addEventListener('abort', () => reject(new AppError('cancelled', 'Cancelled.'))));
    }) as GeomClient['call'],
    setReplay: () => {},
  };
  const store = createStore(initialState, reconcile);
  const controller = new Controller(store, () => client);
  controller.useSettings(createSettingsStore(storage, null));
  return { store, controller, storage, ops };
}

afterEach(() => setEmptyBoard(null));

/** The board the view draws before any model: the empty board the controller set, or none. */
const emptyShown = () => boardSpec({ mount: null, model: null, place: null, choice: initialState.choice });

describe('Board (B1)', () => {
  it('a first visit has nothing picked, answers nothing and writes nothing', () => {
    const { store, controller, storage } = setup();
    controller.restoreBoard();
    expect(controller.pickedBoard()).toBeNull();
    expect(controller.savedKeys()).toEqual([]);
    expect(store.get().flow.answered.board).toBeUndefined();
    expect(activeStepOf(store.get())).toBe('board');
    expect(storage.writes).toBe(0);
    expect(emptyShown()).toBeNull();
  });

  it('a pick is stored through the settings, shown in the view, and does not answer the step', async () => {
    const { store, controller, storage } = setup();
    await controller.pickBoard('multiboard');
    expect(storage.raw()).toBe(kept({ board: 'multiboard' }));
    expect(controller.pickedBoard()).toBe('multiboard');
    expect(store.get().choice).toMatchObject({ system: 'multiboard', connector: 'auto', slotPct: 0 });
    expect(store.get().remembered.board).toBe(false);
    expect(emptyShown()).toEqual(emptyBoardSpec('multiboard'));
    expect(activeStepOf(store.get())).toBe('board');
    expect(controller.savedKeys()).toEqual(['board']);
    // Its card clicked: the board picked answers the step.
    await controller.answerBoard('multiboard');
    expect(activeStepOf(store.get())).toBe('model');
    expect(flowView(store.get()).steps[0]).toMatchObject({ value: 'Multiboard', mark: 'you-chose' });
  });

  it('a clicked card is the answer (owner, 2026-12-17 evening): picked, stored, and Board answered by the same press', async () => {
    const { store, controller, storage } = setup();
    await controller.answerBoard('multiboard');
    expect(storage.raw()).toBe(kept({ board: 'multiboard' }));
    expect(controller.pickedBoard()).toBe('multiboard');
    expect(store.get().choice.system).toBe('multiboard');
    expect(store.get().flow.answered.board).toBe(true);
    // Exactly one step on.
    expect(activeStepOf(store.get())).toBe('model');
    expect(flowView(store.get()).steps[0]).toMatchObject({ value: 'Multiboard', mark: 'you-chose' });
    // Remembering off: the click is still the answer, and nothing is stored.
    const off = setup(JSON.stringify({ remember: false }));
    await off.controller.answerBoard('skadis');
    expect(off.controller.pickedBoard()).toBe('skadis');
    expect(off.store.get().flow.answered.board).toBe(true);
    expect(off.controller.savedKeys()).toEqual([]);
  });

  it('a remembered board waits; a click on its own card answers and keeps it Remembered, a click on another is the user’s', async () => {
    const { store, controller } = setup(kept({ board: 'opengrid' }));
    controller.restoreBoard();
    expect(store.get().flow.answered.board).toBeUndefined();
    await controller.answerBoard('opengrid');
    expect(store.get().flow.answered.board).toBe(true);
    expect(store.get().remembered.board).toBe(true);
    const other = setup(kept({ board: 'opengrid' }));
    other.controller.restoreBoard();
    await other.controller.answerBoard('skadis');
    expect(other.store.get()).toMatchObject({ choice: { system: 'skadis' }, remembered: { board: false }, flow: { answered: { board: true } } });
  });

  it('a return visit: the stored board is picked and Remembered, and Board still waits for its button', async () => {
    const { store, controller, storage } = setup(kept({ board: 'opengrid' }));
    controller.restoreBoard();
    expect(controller.pickedBoard()).toBe('opengrid');
    expect(store.get().choice.system).toBe('opengrid');
    expect(store.get().remembered.board).toBe(true);
    expect(store.get().flow.answered.board).toBeUndefined();
    expect(activeStepOf(store.get())).toBe('board');
    expect(flowView(store.get()).steps[0]).toMatchObject({ status: 'active', value: 'openGrid', mark: 'remembered' });
    expect(storage.writes).toBe(0);
    // The card already picked changes nothing: it stays Remembered.
    await controller.pickBoard('opengrid');
    expect(store.get().remembered.board).toBe(true);
    expect(storage.writes).toBe(0);
    // Another card is the user's own choice.
    await controller.pickBoard('skadis');
    expect(store.get().remembered.board).toBe(false);
    expect(storage.raw()).toBe(kept({ board: 'skadis' }));
  });

  it('Forget empties the storage and the visit is a first visit again', async () => {
    const { store, controller, storage } = setup(kept({ board: 'multiboard', use: 'stays-put' }));
    controller.restoreBoard();
    controller.restoreUse();
    expect(store.get()).toMatchObject({ use: 'rarely', remembered: { use: true } });
    // The line names what is stored and nothing else: no fit is stored here.
    expect(controller.savedKeys()).toEqual(['board', 'use']);
    await controller.answerBoard('multiboard');
    expect(activeStepOf(store.get())).toBe('model');
    controller.forgetSettings();
    expect(storage.raw()).toBeNull();
    expect(controller.savedKeys()).toEqual([]);
    expect(controller.pickedBoard()).toBeNull();
    expect(store.get().remembered).toEqual({ board: false, use: false, fit: false });
    expect(activeStepOf(store.get())).toBe('board');
    expect(flowView(store.get()).steps[0]).toMatchObject({ value: null, mark: null });
    expect(emptyShown()).toBeNull();
    // The Use answer that came from storage went with it: Use is not pre-filled with a forgotten answer.
    expect(store.get().use).toBeNull();
    // A later pick is stored again (decision 2: on by default).
    await controller.pickBoard('skadis');
    expect(storage.raw()).toBe(kept({ board: 'skadis' }));
  });

  it('a file dropped on a first visit answers nothing, picks no board and stores nothing (owner decision 17)', async () => {
    const { store, controller, storage } = setup();
    await controller.loadFile(new File([new Uint8Array(4)], 'part.stl'));
    expect(store.get().model).not.toBeNull();
    expect(controller.pickedBoard()).toBeNull();
    expect(activeStepOf(store.get())).toBe('board');
    expect(flowView(store.get()).steps[0]).toMatchObject({ status: 'active', value: null, mark: null });
    expect(storage.raw()).toBeNull();
    // The user's own click answers it; Forget with a model loaded keeps that board in use for this visit.
    await controller.answerBoard('skadis');
    expect(activeStepOf(store.get())).toBe('model');
    controller.forgetSettings();
    expect(controller.pickedBoard()).toBe('skadis');
    expect(activeStepOf(store.get())).toBe('model');
  });

  it('Continue is the user’s word on this model’s size: a board picked later does not open the size question on an answered Model', async () => {
    // 17 mm: longer than a Skadis hole (15 mm), shorter than a Multiboard hole (20 mm).
    const { store, controller } = setup(undefined, model([17, 6, 6]));
    await controller.answerBoard('skadis');
    await controller.loadFile(new File([new Uint8Array(4)], 'small.stl'));
    controller.confirmModel();
    expect(activeStepOf(store.get())).toBe('side');
    await controller.pickBoard('multiboard');
    expect(store.get().flow.answered).toMatchObject({ board: true, model: true });
    expect(activeStepOf(store.get())).toBe('side');
  });

  it('skadify’s own answer to Model is not the user’s word on the size: a board picked later asks (GF17)', async () => {
    const { store, controller } = setup(undefined, model([17, 6, 6]));
    await controller.answerBoard('skadis');
    await controller.loadFile(new File([new Uint8Array(4)], 'small.stl'));
    controller.autoAnswerModel();
    expect(activeStepOf(store.get())).toBe('side');
    expect(store.get().dismissed).not.toContain('unit');
    await controller.pickBoard('multiboard');
    expect(activeStepOf(store.get())).toBe('model');
    // The question's own answer ("Keep mm") then passes it, as ever.
    controller.dismissBanner('unit');
    controller.confirmModel();
    expect(activeStepOf(store.get())).toBe('side');
    // And it answers nothing while the size question is open.
    const small = setup(undefined, model([3.9, 0.8, 2.4]));
    await small.controller.loadFile(new File([new Uint8Array(4)], 'inches.stl'));
    small.controller.autoAnswerModel();
    expect(small.store.get().flow.answered.model).toBeUndefined();
  });

  it('a pick that could not be saved is the board in use, and is not said to be saved', async () => {
    const { store, controller, storage } = setup();
    storage.setItem = () => {
      throw new Error('full');
    };
    await controller.pickBoard('multiboard');
    expect(controller.useSettings().lastSave).toBe('unavailable');
    expect(controller.pickedBoard()).toBe('multiboard');
    expect(store.get().choice.system).toBe('multiboard');
    expect(controller.savedKeys()).toEqual([]);
    expect(storage.raw()).toBeNull();
  });

  it('Forget with a model loaded keeps a remembered Use in use for this visit', async () => {
    const { store, controller } = setup(kept({ board: 'skadis', use: 'light-moved' }));
    controller.restoreBoard();
    controller.restoreUse();
    await controller.loadFile(new File([new Uint8Array(4)], 'part.stl'));
    controller.forgetSettings();
    expect(store.get()).toMatchObject({ use: 'light', remembered: { board: false, use: false, fit: false } });
    expect(controller.savedKeys()).toEqual([]);
  });

  it('remembering switched off (owner decision 28): a pick is in use for the visit, nothing is saved and the saved line names nothing', async () => {
    const { store, controller, storage } = setup(REMEMBER_OFF);
    controller.restoreBoard();
    controller.restoreUse();
    expect(controller.pickedBoard()).toBeNull();
    expect(store.get()).toMatchObject({ use: null, remembered: { board: false, use: false, fit: false } });
    await controller.pickBoard('multiboard');
    controller.setUse('often');
    expect(controller.useSettings().lastSave).toBe('off');
    expect(storage.raw()).toBe(REMEMBER_OFF);
    expect(controller.pickedBoard()).toBe('multiboard');
    expect(store.get()).toMatchObject({ use: 'often', remembered: { board: false, use: false } });
    expect(controller.savedKeys()).toEqual([]);
    // Forget leaves the marker: remembering stays off.
    controller.forgetSettings();
    expect(storage.raw()).toBe(REMEMBER_OFF);
  });

  it('a record with no day, or one 12 months old, is not pre-filled (owner decision 28)', () => {
    for (const raw of ['{"board":"opengrid","use":"stays-put"}', '{"board":"opengrid","use":"stays-put","changed":"2020-01-01"}']) {
      const { store, controller, storage } = setup(raw);
      controller.restoreBoard();
      controller.restoreUse();
      expect(controller.pickedBoard()).toBeNull();
      expect(store.get()).toMatchObject({ use: null, remembered: { board: false, use: false } });
      expect(controller.savedKeys()).toEqual([]);
      expect(storage.raw()).toBeNull();
    }
  });

  it('remembering switched off elsewhere during the visit: the Remembered marks go and nothing is named as saved', () => {
    const { store, controller, storage } = setup(kept({ board: 'multiboard', use: 'stays-put' }));
    controller.restoreBoard();
    controller.restoreUse();
    expect(store.get().remembered).toMatchObject({ board: true, use: true });
    // Nothing changed in storage: only drawn again.
    controller.settingsChanged();
    expect(store.get().remembered).toMatchObject({ board: true, use: true });
    expect(controller.savedKeys()).toEqual(['board', 'use']);
    // The privacy page's switch, in another tab.
    storage.setItem(SETTINGS_KEY, REMEMBER_OFF);
    controller.settingsChanged();
    expect(store.get()).toMatchObject({ use: null, remembered: { board: false, use: false, fit: false } });
    expect(controller.pickedBoard()).toBeNull();
    expect(controller.savedKeys()).toEqual([]);
    expect(storage.raw()).toBe(REMEMBER_OFF);
  });

  it('the saved line names the tips’ "Don’t show again" once it is stored', async () => {
    const { controller, storage } = setup(kept({ board: 'skadis', tips: 'off' }));
    expect(controller.savedKeys()).toEqual(['board', 'tips']);
    controller.forgetSettings();
    expect(storage.raw()).toBeNull();
  });

  it(`the stored JSON holds only the settings' keys (key ${SETTINGS_KEY})`, async () => {
    const { controller, storage } = setup();
    await controller.pickBoard('skadis');
    await controller.loadFile(new File([new Uint8Array(4)], 'SECRET_name.stl'));
    controller.confirmModel();
    expect(Object.keys(JSON.parse(storage.raw() ?? '{}') as object)).toEqual(['board', 'changed']);
    expect((storage.raw() ?? '').replace(/"changed":"[-0-9]+"/, '')).not.toMatch(/SECRET|100|45|110/);
  });
});

describe('the empty board (B1)', () => {
  it.each(['skadis', 'multiboard', 'opengrid'] as const)('%s: its own holes at true size, none used, on a slab that faces the first camera', (id) => {
    const spec = emptyBoardSpec(id);
    expect(spec).not.toBeNull();
    if (!spec) return;
    expect(spec.holes.length / 2).toBeGreaterThan(10);
    expect(spec.used).toHaveLength(0);
    expect([spec.rect.x0 + spec.rect.x1, spec.rect.z0 + spec.rect.z1]).toEqual([0, 0]);
    // W's Y axis (into the board) is the first camera's line of sight, (1, 1, −0.8) normalised.
    const sight = [1, 1, -0.8].map((x) => x / Math.hypot(1, 1, 0.8));
    [4, 5, 6].forEach((k, i) => expect(spec.T_MW[k]).toBeCloseTo(sight[i] ?? 0, 9));
    // Every hole lies wholly on the slab.
    for (let k = 0; k < spec.holes.length; k += 2) {
      expect(Math.abs(spec.holes[k] ?? 0) + spec.holeW / 2).toBeLessThan(spec.rect.x1);
      expect(Math.abs(spec.holes[k + 1] ?? 0) + spec.holeH / 2).toBeLessThan(spec.rect.z1);
    }
  });

  it('is drawn only before a model, and only once a board is shown', () => {
    const state = { mount: null, place: null, choice: initialState.choice };
    expect(boardSpec({ ...state, model: null })).toBeNull();
    setEmptyBoard('multiboard');
    expect(boardSpec({ ...state, model: null })?.holeW).toBe(20);
    expect(boardSpec({ ...state, model: model([1, 1, 1]) })).toBeNull();
    expect(boardSpec(state)).toBeNull();
  });
});

describe('Model (B1)', () => {
  it('the sample loads as a dropped file does', async () => {
    const { store, controller, ops } = setup();
    await controller.loadSample('planter');
    expect(ops[0]).toBe('session.load');
    expect(store.get()).toMatchObject({ phase: 'ready', fileName: sampleName('planter') });
  });

  it('Continue answers Model; it does nothing while the size question is open', async () => {
    const small = setup(undefined, model([3.9, 0.8, 2.4]));
    await small.controller.loadFile(new File([new Uint8Array(4)], 'inches.stl'));
    small.controller.confirmModel();
    expect(small.store.get().flow.answered.model).toBeUndefined();
    // "No, it really is this small" (the unit question's dismissal) answers it; then Continue goes on.
    small.controller.dismissBanner('unit');
    // Answering the question does not answer the step (owner decision 17): Model waits for Continue.
    expect(small.store.get().flow.answered.model).toBeUndefined();
    small.controller.confirmModel();
    expect(small.store.get().flow.answered.model).toBe(true);

    const plain = setup();
    plain.controller.confirmModel();
    expect(plain.store.get().flow.answered.model).toBeUndefined();
    await plain.controller.loadFile(new File([new Uint8Array(4)], 'part.stl'));
    plain.controller.confirmModel();
    expect(plain.store.get().flow.answered.model).toBe(true);
  });
});
