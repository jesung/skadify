// The board thickness as the control reads, asks about and applies it (L4c2): nothing typed is changed, a value is
// refused or used exactly; leaving the standard is asked; an applied value is remembered. L4c2b: a remembered one is
// asked about again once per visit, unless "don't ask" stands for that value.
import { describe, expect, it } from 'vitest';
import { BOARD_T } from '../../src/app/boardThickness';
import { applyBoardThickness, asksAgain, asksFor, boardTConfirmed, neverAskAgain, neverAsked, readBoardT } from '../../src/app/boardThicknessAsk';
import { Controller, type GeomClient } from '../../src/app/controller';
import { createSettingsStore, REMEMBER_OFF, SETTINGS_KEY, today, type SaveStatus, type SettingsPatch, type StorageLike } from '../../src/app/settings';
import { createStore, initialState, type AppState } from '../../src/app/store';
import type { ModelData } from '../../src/geom/types';

describe('readBoardT', () => {
  it('takes a number as typed: a point or a comma, spaces, the unit beside the box, trailing zeros', () => {
    expect(readBoardT('4.83')).toEqual({ mm: 4.83 });
    expect(readBoardT('4,83')).toEqual({ mm: 4.83 });
    expect(readBoardT(' 4.83 mm ')).toEqual({ mm: 4.83 });
    expect(readBoardT('4.830')).toEqual({ mm: 4.83 });
    expect(readBoardT('5')).toEqual({ mm: 5 });
    expect(readBoardT('4mm')).toEqual({ mm: 4 });
    expect(readBoardT(' 4,5 MM ')).toEqual({ mm: 4.5 });
    expect(readBoardT('3')).toEqual({ mm: BOARD_T.min });
    expect(readBoardT('6.00')).toEqual({ mm: BOARD_T.max });
  });

  it('refuses what is not a number', () => {
    for (const text of ['x', '-4', '1e1', '', 'mm', '4 cm', '4 mm mm', 'thick', '4..5']) expect(readBoardT(text), text).toEqual({ refused: 'number' });
  });

  it('refuses a number outside 3 to 6 mm, of any length: never read as the nearest end', () => {
    for (const text of ['45', '2.99', '6.01', '0', '9', `1${'0'.repeat(400)}`, '9'.repeat(309), `0.${'0'.repeat(400)}1`, '2.999', '6.001']) {
      expect(readBoardT(text), text.slice(0, 20)).toEqual({ refused: 'range' });
    }
  });

  it('refuses more than two decimals in range: never moved to the nearest hundredth', () => {
    for (const text of ['4.834', '4.825', '5.001', '3.0001']) expect(readBoardT(text), text).toEqual({ refused: 'decimals' });
  });

  it('judges the digits typed, not the number they round to: more digits than a number holds are still refused', () => {
    for (const text of ['2.99999999999999999999', '6.00000000000000000001', `6.${'0'.repeat(400)}1`, '2.9900000000000000001']) {
      expect(readBoardT(text), text.slice(0, 24)).toEqual({ refused: 'range' });
    }
    for (const text of ['4.8300000000000000001', '4.8299999999999999999', '5.0000000000000000001', '5.99999999999999999999', '3.00000000000000000001', '4,8300000000000000001 mm']) {
      expect(readBoardT(text), text).toEqual({ refused: 'decimals' });
    }
    // Zeros after the second decimal are no finer than it, however many.
    expect(readBoardT(`4.83${'0'.repeat(40)}`)).toEqual({ mm: 4.83 });
    expect(readBoardT(`6.${'0'.repeat(40)}`)).toEqual({ mm: 6 });
  });

  it('every thickness to 0.01 mm reads as itself', () => {
    for (let i = 300; i <= 600; i++) expect(readBoardT((i / 100).toFixed(2)), String(i)).toEqual({ mm: i / 100 });
  });
});

describe('asksFor', () => {
  it('asks each time the thickness leaves the standard, not between two other values, never on the way back', () => {
    expect(asksFor(null, 4)).toBe(true);
    expect(asksFor(4, 4.5)).toBe(false);
    expect(asksFor(4.5, 5)).toBe(false);
    expect(asksFor(null, 5)).toBe(false);
    // Again after a return to 5.
    expect(asksFor(null, 4.5)).toBe(true);
    expect(asksFor(5, 4)).toBe(true);
  });
});

describe('applyBoardThickness', () => {
  const memory = (initial?: string) => {
    const data = new Map<string, string>(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
    const storage: StorageLike = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    return { storage, stored: () => data.get(SETTINGS_KEY) ?? null };
  };
  // No side is confirmed in these states, so no layout is asked for: the client is never called.
  const client: GeomClient = { call: () => Promise.reject(new Error('no call expected')), setReplay: () => {} };
  const loaded: AppState = { ...initialState, phase: 'ready', model: {} as ModelData, fileName: 'good.stl' };
  function setup(initial: AppState, record?: string) {
    const store = createStore(initial);
    const controller = new Controller(store, () => client, () => {});
    const mem = memory(record);
    const settings = createSettingsStore(mem.storage, null);
    controller.useSettings(settings);
    return { store, controller, settings, ...mem };
  }
  const thicknessOf = (raw: string | null): unknown => (JSON.parse(raw ?? '{}') as { thickness?: unknown }).thickness;

  it('saves, then sets: the thickness is stored exactly and in use', () => {
    const { store, controller, settings, stored } = setup(loaded);
    const seen: Array<[string, number | null, unknown]> = [];
    const update = settings.update.bind(settings);
    controller.useSettings({
      ...settings,
      storedKeys: () => settings.storedKeys(),
      update: (patch: SettingsPatch): SaveStatus => {
        seen.push(['update', store.get().boardT, patch.thickness]);
        return update(patch);
      },
    });
    store.subscribe((s) => seen.push(['store', s.boardT, thicknessOf(stored())]));
    applyBoardThickness(controller, 4.83);
    // The save came first, while the standard was still in use; when the store first changed it was already stored.
    expect(seen[0]).toEqual(['update', null, 4.83]);
    expect(seen[1]).toEqual(['store', 4.83, 4.83]);
    expect(store.get().boardT).toBe(4.83);
    expect(JSON.parse(stored() ?? '{}')).toEqual({ thickness: 4.83, changed: today() });
    expect(controller.savedKeys()).toEqual(['thickness']);
  });

  it('does nothing at all for a value that is not valid: a stored 4 is still stored and still in use', () => {
    const record = JSON.stringify({ board: 'skadis', thickness: 4, changed: today() });
    const { store, controller, stored } = setup(loaded, record);
    controller.restoreFit();
    let calls = 0;
    store.subscribe(() => calls++);
    for (const v of [45, 2.99, 6.01, 4.834, NaN, Infinity, -Infinity]) applyBoardThickness(controller, v);
    expect(stored()).toBe(record);
    expect(store.get().boardT).toBe(4);
    expect(calls).toBe(0);
  });

  it('removes the stored item at the standard 5, and keeps the rest of the record', () => {
    const { store, controller, stored } = setup(loaded, JSON.stringify({ board: 'skadis', thickness: 4, changed: today() }));
    controller.restoreFit();
    applyBoardThickness(controller, 5);
    expect(store.get().boardT).toBeNull();
    expect(JSON.parse(stored() ?? '{}')).toEqual({ board: 'skadis', changed: today() });
    // A record holding only a thickness goes with it.
    const only = setup(loaded, JSON.stringify({ thickness: 4, changed: today() }));
    only.controller.restoreFit();
    applyBoardThickness(only.controller, 5);
    expect(only.stored()).toBeNull();
  });

  it('remembering off: nothing is saved, the value is used for the visit, and nothing is named as stored', () => {
    const { store, controller, settings, stored } = setup(loaded, REMEMBER_OFF);
    applyBoardThickness(controller, 4);
    expect(settings.lastSave).toBe('off');
    expect(stored()).toBe(REMEMBER_OFF);
    expect(store.get().boardT).toBe(4);
    // The device paragraph names what `savedKeys` lists: nothing, so it reads "Your choices are not remembered."
    expect(controller.savedKeys()).toEqual([]);
  });

  it('a storage that is full or cannot be used: the value is used for the visit and nothing is named as stored', () => {
    for (const name of ['QuotaExceededError', 'SecurityError']) {
      const store = createStore(loaded);
      const controller = new Controller(store, () => client, () => {});
      const storage: StorageLike = {
        getItem: () => null,
        setItem: () => {
          throw new DOMException('no', name);
        },
        removeItem: () => {},
      };
      const settings = createSettingsStore(storage, null);
      controller.useSettings(settings);
      applyBoardThickness(controller, 4);
      expect(settings.lastSave, name).toBe(name === 'QuotaExceededError' ? 'quota' : 'unavailable');
      expect(store.get().boardT, name).toBe(4);
      expect(controller.savedKeys(), name).toEqual([]);
    }
  });

  it('draws the panels again even when the applied value did not change', () => {
    const { store, controller } = setup(loaded);
    applyBoardThickness(controller, 4);
    let calls = 0;
    store.subscribe(() => calls++);
    applyBoardThickness(controller, 4);
    expect(calls).toBeGreaterThan(0);
    expect(store.get().boardT).toBe(4);
  });

  it('with a model loaded, a Remembered mark standing and nothing stored: the marks go as on Forget, and the thickness just applied stays in use', () => {
    // Remembering was switched off elsewhere since the board was restored: the mark stands, nothing is stored.
    const { store, controller, stored } = setup({ ...loaded, remembered: { board: true, use: false, fit: false } }, REMEMBER_OFF);
    applyBoardThickness(controller, 4);
    expect(store.get().remembered).toEqual({ board: false, use: false, fit: false });
    expect(store.get().boardT).toBe(4);
    expect(store.get().model).not.toBeNull();
    expect(stored()).toBe(REMEMBER_OFF);
  });

  // L4c2b.
  const record = (settings: Record<string, unknown>): string => JSON.stringify({ ...settings, changed: today() });

  it('asksAgain: only for a thickness in use, on a card that names it, unconfirmed, with no "don\'t ask"', () => {
    expect(asksAgain(4, true, false, false)).toBe(true);
    expect(asksAgain(null, true, false, false)).toBe(false);
    expect(asksAgain(4, false, false, false)).toBe(false);
    expect(asksAgain(4, true, true, false)).toBe(false);
    expect(asksAgain(4, true, false, true)).toBe(false);
  });

  it('boardTConfirmed: not by start-up restoring a thickness, by every applied value, never by a refused one, per controller', () => {
    const { store, controller } = setup(loaded, record({ thickness: 4 }));
    expect(boardTConfirmed(controller)).toBe(false);
    controller.restoreFit();
    expect(store.get().boardT).toBe(4);
    expect(boardTConfirmed(controller)).toBe(false);
    applyBoardThickness(controller, 45);
    expect(boardTConfirmed(controller)).toBe(false);
    const other = setup(loaded, record({ thickness: 4 }));
    other.controller.restoreFit();
    applyBoardThickness(controller, 4.5);
    expect(boardTConfirmed(controller)).toBe(true);
    expect(boardTConfirmed(other.controller)).toBe(false);
    // Back to the standard confirms too.
    applyBoardThickness(other.controller, 5);
    expect(boardTConfirmed(other.controller)).toBe(true);
  });

  it('neverAsked: only for the value "don\'t ask" was pressed for, and not after Forget', () => {
    const { controller, settings } = setup(loaded, record({ thickness: 4, thicknessAsk: 'off' }));
    expect(neverAsked(controller, 4)).toBe(true);
    expect(neverAsked(controller, 4.5)).toBe(false);
    settings.forget();
    expect(neverAsked(controller, 4)).toBe(false);
    expect(neverAsked(setup(loaded, record({ thickness: 4 })).controller, 4)).toBe(false);
  });

  it('an applied thickness clears "don\'t ask": a new value keeps none, the standard leaves neither', () => {
    const changed = setup(loaded, record({ board: 'skadis', thickness: 4, thicknessAsk: 'off' }));
    changed.controller.restoreFit();
    applyBoardThickness(changed.controller, 4.5);
    expect(JSON.parse(changed.stored() ?? '{}')).toEqual({ board: 'skadis', thickness: 4.5, changed: today() });
    expect(neverAsked(changed.controller, 4.5)).toBe(false);
    const standard = setup(loaded, record({ board: 'skadis', thickness: 4, thicknessAsk: 'off' }));
    standard.controller.restoreFit();
    applyBoardThickness(standard.controller, 5);
    expect(JSON.parse(standard.stored() ?? '{}')).toEqual({ board: 'skadis', changed: today() });
  });

  it('neverAskAgain: stored beside the thickness it was pressed for, named as stored, and the panels drawn again', () => {
    const { store, controller, stored } = setup(loaded, record({ thickness: 4 }));
    controller.restoreFit();
    let calls = 0;
    store.subscribe(() => calls++);
    expect(neverAskAgain(controller, 4)).toBe(true);
    expect(JSON.parse(stored() ?? '{}')).toEqual({ thickness: 4, thicknessAsk: 'off', changed: today() });
    expect(controller.savedKeys()).toEqual(['thickness', 'thicknessAsk']);
    expect(calls).toBeGreaterThan(0);
    expect(neverAsked(controller, 4)).toBe(true);
    expect(store.get().boardT).toBe(4);
  });

  it('neverAskAgain: nothing is written and it says so when that thickness is not the one stored', () => {
    // Remembering off, nothing stored, and another value stored (with and without its own "don't ask").
    for (const raw of [REMEMBER_OFF, undefined, record({ thickness: 4.5 }), record({ thickness: 4.5, thicknessAsk: 'off' })]) {
      const { store, controller, stored } = setup({ ...loaded, boardT: 4 }, raw);
      let calls = 0;
      store.subscribe(() => calls++);
      expect(neverAskAgain(controller, 4), String(raw)).toBe(false);
      expect(stored(), String(raw)).toBe(raw ?? null);
      expect(store.get().boardT).toBe(4);
      expect(calls, String(raw)).toBeGreaterThan(0);
    }
  });

  it('neverAskAgain: a write that fails is not saved, and the thickness stays in use for the visit', () => {
    const store = createStore(loaded);
    const controller = new Controller(store, () => client, () => {});
    let raw: string | null = record({ thickness: 4 });
    const storage: StorageLike = {
      getItem: () => raw,
      setItem: () => {
        throw new DOMException('no', 'QuotaExceededError');
      },
      removeItem: () => void (raw = null),
    };
    controller.useSettings(createSettingsStore(storage, null));
    controller.restoreFit();
    expect(store.get().boardT).toBe(4);
    expect(neverAskAgain(controller, 4)).toBe(false);
    expect(store.get().boardT).toBe(4);
    expect(controller.savedKeys()).toEqual([]);
  });
});
