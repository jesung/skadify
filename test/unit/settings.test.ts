import { describe, expect, it } from 'vitest';
import {
  ALLOWED_KEYS,
  BOARD_IDS,
  REMEMBER_OFF,
  isExpired,
  keptUntil,
  rememberState,
  setRemembering,
  FIT_RANGE,
  SETTINGS_KEY,
  createSettingsStore,
  forgetSettings,
  isDay,
  loadSettings,
  parseSettings,
  sanitizeSettings,
  saveSettings,
  serializeSettings,
  storedState,
  today,
  type StorageEvents,
  type StorageLike,
} from '../../src/app/settings';
import { SLOT_PCT } from '../../src/systems/multiconnect';
import { SYSTEMS } from '../../src/systems/registry';
import { BOARD_T } from '../../src/app/boardThickness';
import { storageProblems } from '../storageAudit';

/** An in-memory Storage that counts writes. */
class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  writes = 0;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes++;
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    this.writes++;
    this.data.delete(key);
  }
}

const quotaError = (): Error => Object.assign(new Error('full'), { name: 'QuotaExceededError', code: 22 });

class FullStorage extends MemoryStorage {
  override setItem(): void {
    throw quotaError();
  }
}

class Events implements StorageEvents {
  listeners = new Set<(e: { key: string | null }) => void>();
  addEventListener = (_: 'storage', l: (e: { key: string | null }) => void): void => void this.listeners.add(l);
  removeEventListener = (_: 'storage', l: (e: { key: string | null }) => void): void => void this.listeners.delete(l);
  fire(key: string | null): void {
    for (const l of this.listeners) l({ key });
  }
}

/** What is stored, without its last-change day (tested on its own below). */
const stored = (s: MemoryStorage): unknown => {
  const v = JSON.parse(s.getItem(SETTINGS_KEY) ?? 'null') as Record<string, unknown> | null;
  if (v === null) return null;
  const { changed: _changed, ...rest } = v;
  return rest;
};
const DAY = '2026-12-17';
const at = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
};

/** Every key at every level of the stored JSON is in the allowlist. */
function expectOnlyAllowedKeys(raw: string): void {
  const v = JSON.parse(raw) as Record<string, unknown>;
  expect(ALLOWED_KEYS.top).toEqual(expect.arrayContaining(Object.keys(v)));
  const fit = (v.fit ?? {}) as Record<string, Record<string, unknown>>;
  expect(ALLOWED_KEYS.fit).toEqual(expect.arrayContaining(Object.keys(fit)));
  for (const f of Object.values(fit)) {
    expect([...ALLOWED_KEYS.boardFit]).toEqual(expect.arrayContaining(Object.keys(f)));
    expect(Object.keys(f)).toEqual(expect.arrayContaining(['value', 'testedOn']));
  }
}

describe('settings schema', () => {
  it('names the registry’s boards, in order', () => {
    expect([...BOARD_IDS]).toEqual(SYSTEMS.map((s) => s.id));
  });

  it('keeps the slot boards’ fit range equal to the Slot fit range', () => {
    expect(FIT_RANGE.multiboard).toEqual({ min: SLOT_PCT.min, max: SLOT_PCT.max });
    expect(FIT_RANGE.opengrid).toEqual({ min: SLOT_PCT.min, max: SLOT_PCT.max });
  });

  it('round-trips the three settings and writes only the allowed keys', () => {
    const settings = {
      board: 'skadis',
      fit: { skadis: { value: 4.6, testedOn: '2026-12-16' }, multiboard: { value: -1, testedOn: null } },
      use: 'pulled-often',
    } as const;
    const raw = serializeSettings(settings, DAY);
    expectOnlyAllowedKeys(raw);
    expect(parseSettings(raw)).toEqual({ settings, ok: true, changed: DAY });
  });

  it('keeps Don’t show tips again as tips: off, alone or with the rest, and drops any other value', () => {
    const raw = serializeSettings({ tips: 'off' }, DAY);
    expectOnlyAllowedKeys(raw);
    expect(parseSettings(raw)).toEqual({ settings: { tips: 'off' }, ok: true, changed: DAY });
    const both = serializeSettings({ board: 'skadis', tips: 'off' }, DAY);
    expect(parseSettings(both).settings).toEqual({ board: 'skadis', tips: 'off' });
    expect(parseSettings(JSON.stringify({ tips: 'on', changed: DAY })).settings).toEqual({});
    expect(parseSettings(JSON.stringify({ tips: true, changed: DAY })).settings).toEqual({});
  });

  it('stores tips: off through the store while remembering, and not while remembering is off', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const store = createSettingsStore(storage, null);
    expect(store.update({ tips: 'off' })).toBe('saved');
    expect(loadSettings(storage).settings.tips).toBe('off');
    expect(setRemembering(false, storage)).toBe('off');
    const off = createSettingsStore(storage, null);
    expect(off.update({ tips: 'off' })).toBe('off');
    expect(mem.get(SETTINGS_KEY)).toBe(REMEMBER_OFF);
  });

  it('a hook width Adjust no longer offers (4.8, 4.9), and the two-decimal 4.65, parse whole (owner decision 80)', () => {
    for (const value of [4.8, 4.9, 4.65]) {
      const settings = { board: 'skadis', fit: { skadis: { value, testedOn: '2026-12-17', spacing: 0.5 } } } as const;
      const raw = serializeSettings(settings, DAY);
      expectOnlyAllowedKeys(raw);
      expect(parseSettings(raw)).toEqual({ settings, ok: true, changed: DAY });
    }
  });

  it('keeps Spacing with a board’s fit (owner decision 19), and drops a bad one without the fit', () => {
    const settings = { fit: { skadis: { value: 4.7, testedOn: null, spacing: 0.3 } } } as const;
    const raw = serializeSettings(settings, DAY);
    expectOnlyAllowedKeys(raw);
    expect(parseSettings(raw)).toEqual({ settings, ok: true, changed: DAY });
    for (const spacing of [0, 2, -0.6, Number.NaN, '0.3']) {
      const dirty = serializeSettings({ fit: { skadis: { value: 4.7, testedOn: null, spacing } } } as never, DAY);
      expect(JSON.parse(dirty)).toEqual({ fit: { skadis: { value: 4.7, testedOn: null } }, changed: DAY });
    }
  });

  it('round-trips the board thickness beside board, fit, use and tips, in the stored order (L4c2)', () => {
    const settings = { board: 'skadis', fit: { skadis: { value: 4.6, testedOn: '2026-12-16' } }, thickness: 4.83, use: 'pulled-often', tips: 'off' } as const;
    const raw = serializeSettings(settings, DAY);
    expectOnlyAllowedKeys(raw);
    expect(Object.keys(JSON.parse(raw) as object)).toEqual(['board', 'fit', 'thickness', 'use', 'tips', 'changed']);
    expect(parseSettings(raw)).toEqual({ settings, ok: true, changed: DAY });
    // Alone, it is a record.
    expect(parseSettings(serializeSettings({ thickness: 4 }, DAY))).toEqual({ settings: { thickness: 4 }, ok: true, changed: DAY });
    expect([...ALLOWED_KEYS.top]).toEqual(['board', 'fit', 'thickness', 'thicknessAsk', 'use', 'tips', 'changed']);
  });

  it('round-trips "don\'t ask" beside the thickness, after it in the stored order (L4c2b)', () => {
    const settings = { board: 'skadis', fit: { skadis: { value: 4.6, testedOn: '2026-12-16' } }, thickness: 4.83, thicknessAsk: 'off', use: 'pulled-often', tips: 'off' } as const;
    const raw = serializeSettings(settings, DAY);
    expectOnlyAllowedKeys(raw);
    expect(Object.keys(JSON.parse(raw) as object)).toEqual(['board', 'fit', 'thickness', 'thicknessAsk', 'use', 'tips', 'changed']);
    expect(parseSettings(raw)).toEqual({ settings, ok: true, changed: DAY });
    expect(parseSettings(serializeSettings({ thickness: 4, thicknessAsk: 'off' }, DAY))).toEqual({ settings: { thickness: 4, thicknessAsk: 'off' }, ok: true, changed: DAY });
  });

  it('drops "don\'t ask" on read and on write without a valid thickness, and for any value but off', () => {
    // Without a thickness, or beside one the codec drops: the rest of the record stands.
    for (const thickness of [undefined, 5, 2.9, 4.834, '4', null]) {
      const record = { board: 'skadis', thickness, thicknessAsk: 'off', changed: DAY };
      expect(parseSettings(JSON.stringify(record)).settings, String(thickness)).toEqual({ board: 'skadis' });
      expect(JSON.parse(serializeSettings(record as never, DAY)), String(thickness)).toEqual({ board: 'skadis', changed: DAY });
    }
    // Alone it is no record at all.
    expect(JSON.parse(serializeSettings({ thicknessAsk: 'off' }, DAY))).toEqual({ changed: DAY });
    expect(sanitizeSettings({ thicknessAsk: 'off' })).toEqual({});
    for (const thicknessAsk of ['on', 'OFF', true, false, 0, 1, null, ['off'], { off: true }, '']) {
      expect(parseSettings(JSON.stringify({ thickness: 4, thicknessAsk, changed: DAY })).settings, String(thicknessAsk)).toEqual({ thickness: 4 });
      expect(JSON.parse(serializeSettings({ thickness: 4, thicknessAsk } as never, DAY)), String(thicknessAsk)).toEqual({ thickness: 4, changed: DAY });
    }
  });

  it('keeps a thickness of 3 to 8 mm to 0.01 mm, never 5; anything else is dropped on read and on write, never moved into range', () => {
    for (const thickness of [3, 6, 4, 4.83, 5.01, 4.99, 8, 7.25]) {
      expect(parseSettings(JSON.stringify({ thickness, changed: DAY })).settings, String(thickness)).toEqual({ thickness });
      expect(JSON.parse(serializeSettings({ thickness }, DAY)), String(thickness)).toEqual({ thickness, changed: DAY });
    }
    for (const thickness of [5, 2.9, 8.1, 4.834, '4', Number.NaN, Infinity, -4, null, [4], { mm: 4 }, true]) {
      // The rest of the record stands, as with a bad Spacing.
      expect(parseSettings(JSON.stringify({ board: 'skadis', thickness, changed: DAY })).settings, String(thickness)).toEqual({ board: 'skadis' });
      expect(JSON.parse(serializeSettings({ board: 'skadis', thickness } as never, DAY)), String(thickness)).toEqual({ board: 'skadis', changed: DAY });
      // Alone it leaves nothing valid.
      expect(sanitizeSettings({ thickness }), String(thickness)).toEqual({});
    }
    // NaN and Infinity as a script would hand them over, not as JSON writes them (null).
    expect(sanitizeSettings({ thickness: Number.NaN })).toEqual({});
    expect(sanitizeSettings({ thickness: Infinity })).toEqual({});
  });

  it('the thickness range written here is the registry’s: 3, 8 and the standard 5 (this module imports nothing)', () => {
    expect([BOARD_T.min, BOARD_T.max, BOARD_T.default]).toEqual([3, 8, 5]);
    expect(sanitizeSettings({ thickness: BOARD_T.min })).toEqual({ thickness: BOARD_T.min });
    expect(sanitizeSettings({ thickness: BOARD_T.max })).toEqual({ thickness: BOARD_T.max });
    expect(sanitizeSettings({ thickness: BOARD_T.default })).toEqual({});
    expect(sanitizeSettings({ thickness: BOARD_T.min - 0.01 })).toEqual({});
    expect(sanitizeSettings({ thickness: BOARD_T.max + 0.01 })).toEqual({});
    // Every value the control can apply is one the codec keeps, but the standard.
    for (let i = 300; i <= 800; i++) expect(sanitizeSettings({ thickness: i / 100 }), String(i)).toEqual(i === 500 ? {} : { thickness: i / 100 });
  });

  it('drops unknown keys and bad values on write', () => {
    const dirty = {
      board: 'skadis',
      fileName: 'SENTINEL_cafe.stl',
      size: [123.456, 10, 0],
      fit: {
        skadis: { value: 4.6, testedOn: '2026-12-16', width: 123.456 },
        multiboard: { value: 99, testedOn: null },
        opengrid: { value: 2, testedOn: '2026-02-30' },
        pegboard: { value: 1, testedOn: null },
      },
      use: 'sometimes',
    };
    const raw = serializeSettings(dirty as never, DAY);
    expectOnlyAllowedKeys(raw);
    expect(JSON.parse(raw)).toEqual({ board: 'skadis', fit: { skadis: { value: 4.6, testedOn: '2026-12-16' } }, changed: DAY });
    expect(raw).not.toContain('SENTINEL');
    expect(raw).not.toContain('123.456');
  });

  it('checks days and formats today as a local day', () => {
    expect(isDay('2026-12-17')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-12-17T10:00')).toBe(false);
    expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('loadSettings', () => {
  it('reads nothing as a first visit, and never writes', () => {
    const s = new MemoryStorage();
    expect(loadSettings(s)).toEqual({ settings: {}, status: 'first-visit' });
    expect(s.writes).toBe(0);
  });

  it.each([['{not json'], ['null'], ['[1,2]'], ['"skadis"'], ['{"theme":"dark"}'], ['{"board":"ikea"}']])(
    'reads %s as corrupt: a first visit, and leaves it alone',
    (raw) => {
      const s = new MemoryStorage();
      s.data.set(SETTINGS_KEY, raw);
      expect(loadSettings(s)).toEqual({ settings: {}, status: 'corrupt' });
      expect(s.writes).toBe(0);
      expect(s.getItem(SETTINGS_KEY)).toBe(raw);
    },
  );

  it('keeps the valid part of a partly valid value', () => {
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, JSON.stringify({ board: 'opengrid', use: 'nope', extra: 1, changed: DAY }));
    expect(loadSettings(s, at(DAY))).toEqual({ settings: { board: 'opengrid' }, status: 'remembered' });
    expect(s.writes).toBe(0);
  });

  it('reads no storage, or a throwing one, as unavailable', () => {
    expect(loadSettings(null)).toEqual({ settings: {}, status: 'unavailable' });
    const blocked: StorageLike = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(loadSettings(blocked)).toEqual({ settings: {}, status: 'unavailable' });
    expect(storedState(blocked)).toBe('unavailable');
  });
});

describe('saveSettings and forgetSettings', () => {
  it('reports a full storage as quota and removes the stale value', () => {
    const s = new FullStorage();
    s.data.set(SETTINGS_KEY, JSON.stringify({ board: 'skadis' }));
    expect(saveSettings({ board: 'multiboard' }, s)).toBe('quota');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    expect(loadSettings(s).status).toBe('first-visit');
  });

  it('reports any other write error as unavailable', () => {
    const s = new MemoryStorage();
    s.setItem = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    expect(saveSettings({ board: 'skadis' }, s)).toBe('unavailable');
    expect(saveSettings({ board: 'skadis' }, null)).toBe('unavailable');
  });

  it('removes the key rather than writing an empty object', () => {
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, JSON.stringify({ board: 'skadis' }));
    expect(saveSettings({}, s)).toBe('saved');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
  });

  it('forget empties the key, corrupt or not', () => {
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, '{corrupt');
    expect(storedState(s)).toBe('some');
    expect(forgetSettings(s)).toBe('forgotten');
    expect(storedState(s)).toBe('none');
    expect(forgetSettings(null)).toBe('unavailable');
  });
});

describe('createSettingsStore', () => {
  it('writes nothing until the user changes a setting', () => {
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    expect(store.loadStatus).toBe('first-visit');
    expect(store.settings).toEqual({});
    expect(s.writes).toBe(0);
    expect(store.lastSave).toBeNull();
    expect(store.update({ board: 'skadis' })).toBe('saved');
    expect(stored(s)).toEqual({ board: 'skadis' });
  });

  it('remembers between visits and keeps fits per board', () => {
    const s = new MemoryStorage();
    const a = createSettingsStore(s, null);
    a.update({ board: 'skadis', use: 'stays-put' });
    a.setFit('skadis', { value: 4.6, testedOn: '2026-12-16' });
    a.setFit('multiboard', { value: 1, testedOn: null });
    const b = createSettingsStore(s, null);
    expect(b.loadStatus).toBe('remembered');
    expect(b.settings).toEqual({
      board: 'skadis',
      fit: { skadis: { value: 4.6, testedOn: '2026-12-16' }, multiboard: { value: 1, testedOn: null } },
      use: 'stays-put',
    });
    b.update({ use: undefined });
    b.setFit('multiboard', undefined);
    expect(stored(s)).toEqual({ board: 'skadis', fit: { skadis: { value: 4.6, testedOn: '2026-12-16' } } });
    expectOnlyAllowedKeys(s.getItem(SETTINGS_KEY) ?? '');
  });

  it('merges a change into what is stored, so another tab’s fit survives', () => {
    const s = new MemoryStorage();
    const tabA = createSettingsStore(s, null);
    const tabB = createSettingsStore(s, null);
    tabB.setFit('skadis', { value: 4.8, testedOn: '2026-12-17' });
    tabA.update({ use: 'light-moved' });
    expect(stored(s)).toEqual({ fit: { skadis: { value: 4.8, testedOn: '2026-12-17' } }, use: 'light-moved' });
  });

  it('stores the thickness as its own item: named in order, kept by a fit change, read afresh, removed by undefined (L4c2)', () => {
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    expect(store.storedThickness()).toBeUndefined();
    expect(store.update({ tips: 'off', use: 'stays-put', thickness: 4, board: 'skadis' })).toBe('saved');
    store.setFit('skadis', { value: 4.6, testedOn: null });
    expect(store.storedKeys()).toEqual(['board', 'fit', 'thickness', 'use', 'tips']);
    expect(stored(s)).toEqual({ board: 'skadis', fit: { skadis: { value: 4.6, testedOn: null } }, thickness: 4, use: 'stays-put', tips: 'off' });
    expectOnlyAllowedKeys(s.getItem(SETTINGS_KEY) ?? '');
    expect(store.storedThickness()).toBe(4);
    // Read afresh: another tab's change is what is stored now, whatever this tab's copy holds.
    const other = createSettingsStore(s, null);
    other.update({ thickness: 4.83 });
    expect(store.settings.thickness).toBe(4);
    expect(store.storedThickness()).toBe(4.83);
    // A fit saved from this tab keeps the thickness the other stored.
    store.setFit('skadis', { value: 4.7, testedOn: null });
    expect(store.storedThickness()).toBe(4.83);
    // A value the codec drops is not stored, and what was stored goes: the caller never sends one (applyBoardThickness).
    expect(store.update({ thickness: undefined })).toBe('saved');
    expect(store.storedThickness()).toBeUndefined();
    expect(store.storedKeys()).toEqual(['board', 'fit', 'use', 'tips']);
  });

  it('stores "don\'t ask" beside the thickness: named after it, kept by a fit change, gone with the thickness (L4c2b)', () => {
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    // Without a thickness it is not stored.
    expect(store.update({ board: 'skadis', thicknessAsk: 'off' })).toBe('saved');
    expect(stored(s)).toEqual({ board: 'skadis' });
    store.update({ thickness: 4, thicknessAsk: 'off', use: 'stays-put', tips: 'off' });
    store.setFit('skadis', { value: 4.6, testedOn: null });
    expect(store.storedKeys()).toEqual(['board', 'fit', 'thickness', 'thicknessAsk', 'use', 'tips']);
    expect(stored(s)).toEqual({ board: 'skadis', fit: { skadis: { value: 4.6, testedOn: null } }, thickness: 4, thicknessAsk: 'off', use: 'stays-put', tips: 'off' });
    expectOnlyAllowedKeys(s.getItem(SETTINGS_KEY) ?? '');
    // Another item's change keeps it.
    store.update({ use: 'light-moved' });
    expect(stored(s)).toMatchObject({ thickness: 4, thicknessAsk: 'off' });
    // The thickness removed: the flag goes with it, though the patch did not name it.
    expect(store.update({ thickness: undefined })).toBe('saved');
    expect(store.storedKeys()).toEqual(['board', 'fit', 'use', 'tips']);
    expect(stored(s)).toEqual({ board: 'skadis', fit: { skadis: { value: 4.6, testedOn: null } }, use: 'light-moved', tips: 'off' });
  });

  it('"don\'t ask" goes with the rest: Forget, the switch, and the 12-month limit', () => {
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    store.update({ thickness: 4, thicknessAsk: 'off' });
    expect(store.settings).toEqual({ thickness: 4, thicknessAsk: 'off' });
    expect(store.forget()).toBe('forgotten');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    expect(store.settings).toEqual({});
    store.update({ thickness: 4, thicknessAsk: 'off' });
    expect(setRemembering(false, s)).toBe('off');
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    expect(store.storedKeys()).toEqual([]);
    expect(store.update({ thicknessAsk: 'off' })).toBe('off');
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    const old = new MemoryStorage();
    old.data.set(SETTINGS_KEY, serializeSettings({ thickness: 4, thicknessAsk: 'off' }, '2025-12-17'));
    const late = createSettingsStore(old, null, () => at(DAY));
    expect(late.loadStatus).toBe('expired');
    expect(late.settings).toEqual({});
    expect(old.getItem(SETTINGS_KEY)).toBeNull();
  });

  it('the thickness goes with the rest: Forget, the switch, and the 12-month limit', () => {
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    store.update({ thickness: 4 });
    expect(store.forget()).toBe('forgotten');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    expect(store.storedThickness()).toBeUndefined();
    expect(store.settings).toEqual({});
    store.update({ thickness: 4 });
    expect(setRemembering(false, s)).toBe('off');
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    expect(store.storedThickness()).toBeUndefined();
    expect(store.storedKeys()).toEqual([]);
    // While remembering is off it is not saved.
    expect(store.update({ thickness: 4.5 })).toBe('off');
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    // A record 12 months old is deleted on its first read.
    const old = new MemoryStorage();
    old.data.set(SETTINGS_KEY, serializeSettings({ thickness: 4 }, '2025-12-17'));
    const late = createSettingsStore(old, null, () => at(DAY));
    expect(late.loadStatus).toBe('expired');
    expect(late.storedThickness()).toBeUndefined();
    expect(old.getItem(SETTINGS_KEY)).toBeNull();
    const kept = new MemoryStorage();
    kept.data.set(SETTINGS_KEY, serializeSettings({ thickness: 4 }, '2025-12-18'));
    expect(createSettingsStore(kept, null, () => at(DAY)).storedThickness()).toBe(4);
  });

  it('forget empties the key and the memory; a later change saves only itself', () => {
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    store.update({ board: 'skadis', use: 'pulled-often' });
    expect(store.forget()).toBe('forgotten');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    expect(store.settings).toEqual({});
    store.update({ board: 'opengrid' });
    expect(stored(s)).toEqual({ board: 'opengrid' });
  });

  it('a Forget in another tab empties this tab’s copy, and is not undone by its next change', () => {
    const s = new MemoryStorage();
    const events = new Events();
    const store = createSettingsStore(s, events);
    store.update({ board: 'skadis', use: 'pulled-often' });
    forgetSettings(s);
    events.fire(SETTINGS_KEY);
    expect(store.settings).toEqual({});
    store.update({ board: 'multiboard' });
    expect(stored(s)).toEqual({ board: 'multiboard' });

    s.data.set('other', 'x');
    events.fire('other');
    expect(store.settings).toEqual({ board: 'multiboard' });
    s.data.clear();
    events.fire(null);
    expect(store.settings).toEqual({});

    store.dispose();
    expect(events.listeners.size).toBe(0);
  });

  it('works on with no storage or a full one, in memory, and says so', () => {
    const none = createSettingsStore(null, null);
    expect(none.loadStatus).toBe('unavailable');
    expect(none.update({ board: 'skadis' })).toBe('unavailable');
    expect(none.settings).toEqual({ board: 'skadis' });

    const full = createSettingsStore(new FullStorage(), null);
    expect(full.update({ board: 'skadis' })).toBe('quota');
    expect(full.lastSave).toBe('quota');
    expect(full.settings).toEqual({ board: 'skadis' });
  });

  it('runs where there is no event target (Node’s globalThis)', () => {
    const store = createSettingsStore(new MemoryStorage());
    expect(store.update({ board: 'skadis' })).toBe('saved');
    store.dispose();
  });
});

describe('storageProblems (Flow A’s oracle)', () => {
  const forbidden = { fileNames: ['SENTINEL_cafe.stl'], dimensions: [123.456] };

  it('passes an empty storage and a clean settings value', () => {
    expect(storageProblems({}, forbidden)).toEqual([]);
    const s = new MemoryStorage();
    const store = createSettingsStore(s, null);
    store.update({ board: 'skadis', use: 'stays-put' });
    store.setFit('skadis', { value: 4.6, testedOn: '2026-12-16', spacing: 0.3 });
    expect(storageProblems(Object.fromEntries(s.data), forbidden)).toEqual([]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"fit":{"skadis":{"value":4.6,"testedOn":null,"spacing":"wide"}}}' }, forbidden)).toEqual([
      'fit.skadis.spacing is not a number',
    ]);
    // L4c2: the board thickness is a number at the top level.
    store.update({ thickness: 4.83 });
    expect(JSON.parse(s.getItem(SETTINGS_KEY) ?? '{}')).toMatchObject({ thickness: 4.83 });
    expect(storageProblems(Object.fromEntries(s.data), forbidden)).toEqual([]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"thickness":"4"}' }, forbidden)).toEqual(['thickness is not a number']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"thickness":{"mm":4}}' }, forbidden)).toEqual(['thickness is not a number']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"boardT":4}' }, forbidden)).toEqual(['the settings has the key "boardT"']);
    // L4c2b: "don't ask" is 'off' beside a numeric thickness, or absent.
    store.update({ thicknessAsk: 'off' });
    expect(JSON.parse(s.getItem(SETTINGS_KEY) ?? '{}')).toMatchObject({ thickness: 4.83, thicknessAsk: 'off' });
    expect(storageProblems(Object.fromEntries(s.data), forbidden)).toEqual([]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"thickness":4,"thicknessAsk":"on"}' }, forbidden)).toEqual(['thicknessAsk is not "off"']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"thickness":4,"thicknessAsk":true}' }, forbidden)).toEqual(['thicknessAsk is not "off"']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"thicknessAsk":"off"}' }, forbidden)).toEqual(['thicknessAsk has no thickness']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"thickness":"4","thicknessAsk":"off"}' }, forbidden)).toEqual(['thickness is not a number', 'thicknessAsk has no thickness']);
  });

  it('passes the tips’ tips: off (Don’t show tips again, owner decision 72), and flags any other value', () => {
    expect(storageProblems({ [SETTINGS_KEY]: serializeSettings({ board: 'skadis', tips: 'off' }, DAY) }, forbidden)).toEqual([]);
    expect(storageProblems({ [SETTINGS_KEY]: JSON.stringify({ tips: 'on', changed: DAY }) }, forbidden)).toEqual(['tips is not "off"']);
  });

  it('flags another key, a key outside the schema, a file name and a dimension', () => {
    expect(storageProblems({ 'skadify.model': '{}' }, forbidden)).toEqual(['the key "skadify.model" is not skadify.settings.v1']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"board":"skadis","layout":"balanced"}' }, forbidden)).toEqual([
      'the settings has the key "layout"',
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"fit":{"skadis":{"value":4.6,"testedOn":null,"w":1}}}' }, forbidden)).toEqual([
      'fit.skadis has the key "w"',
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"board":"sentinel_CAFE"}' }, forbidden)).toEqual([
      `${SETTINGS_KEY} holds the file name "sentinel_cafe"`,
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"fit":{"skadis":{"value":123.456,"testedOn":null}}}' }, forbidden)).toEqual(
      expect.arrayContaining([`${SETTINGS_KEY} holds the dimension 123.456`]),
    );
    expect(storageProblems({ [SETTINGS_KEY]: '{"board":"123.46"}' }, forbidden)).toEqual([
      `${SETTINGS_KEY} holds the dimension text "123.46"`,
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"board":{"layout":"balanced"},"use":["x"]}' }, forbidden)).toEqual([
      'board is not a string',
      'use is not a string',
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"fit":{"skadis":{"value":{"up":"z"},"testedOn":[1]}}}' }, forbidden)).toEqual([
      'fit.skadis.value is not a number',
      'fit.skadis.testedOn is not a string or null',
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: 'nope' }, forbidden)).toEqual([`${SETTINGS_KEY} is not JSON`]);
  });
});

describe('the 12-month limit (owner decision 28)', () => {
  it('stamps every save with the day of the change', () => {
    const s = new MemoryStorage();
    expect(saveSettings({ board: 'skadis' }, s, at('2026-03-04'))).toBe('saved');
    expect(JSON.parse(s.getItem(SETTINGS_KEY) ?? '')).toEqual({ board: 'skadis', changed: '2026-03-04' });
    expectOnlyAllowedKeys(s.getItem(SETTINGS_KEY) ?? '');
    let clock = at('2026-05-01');
    const store = createSettingsStore(s, null, () => clock);
    clock = at('2026-06-02');
    store.update({ use: 'stays-put' });
    expect(JSON.parse(s.getItem(SETTINGS_KEY) ?? '')).toEqual({ board: 'skadis', use: 'stays-put', changed: '2026-06-02' });
  });

  it('keeps a record for 12 calendar months, and deletes it on the first read after', () => {
    expect(keptUntil('2026-12-17')).toBe('2027-12-17');
    expect(keptUntil('2028-02-29')).toBe('2029-03-01');
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, serializeSettings({ board: 'skadis' }, '2026-12-17'));
    expect(loadSettings(s, at('2027-12-16'))).toEqual({ settings: { board: 'skadis' }, status: 'remembered' });
    expect(s.writes).toBe(0);
    expect(loadSettings(s, at('2027-12-17'))).toEqual({ settings: {}, status: 'expired' });
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    expect(loadSettings(s, at('2027-12-17')).status).toBe('first-visit');
  });

  it('deletes a record with no day, a bad day or a day after today; leaves a corrupt value', () => {
    for (const changed of [undefined, '2026-02-30', 7, '2026-12-19']) {
      const s = new MemoryStorage();
      s.data.set(SETTINGS_KEY, JSON.stringify({ board: 'skadis', changed }));
      expect(loadSettings(s, at(DAY)).status).toBe('expired');
      expect(s.getItem(SETTINGS_KEY)).toBeNull();
    }
    expect(isExpired(DAY, at(DAY))).toBe(false);
    expect(isExpired('2026-12-18', at(DAY))).toBe(false);
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, '{corrupt');
    expect(loadSettings(s, at(DAY)).status).toBe('corrupt');
    expect(s.getItem(SETTINGS_KEY)).toBe('{corrupt');
  });

  it('the store starts empty on an expired record, and its next change starts a new one', () => {
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, serializeSettings({ board: 'skadis', use: 'stays-put' }, '2025-01-01'));
    const store = createSettingsStore(s, null, () => at(DAY));
    expect(store.loadStatus).toBe('expired');
    expect(store.settings).toEqual({});
    store.update({ board: 'opengrid' });
    expect(JSON.parse(s.getItem(SETTINGS_KEY) ?? '')).toEqual({ board: 'opengrid', changed: DAY });
  });
});

describe('the Remember switch (owner decision 28)', () => {
  it('off deletes the settings and keeps only the marker; on removes the marker and saves nothing', () => {
    const s = new MemoryStorage();
    saveSettings({ board: 'skadis', use: 'stays-put' }, s);
    expect(rememberState(s)).toBe('on');
    expect(setRemembering(false, s)).toBe('off');
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    expect(rememberState(s)).toBe('off');
    expect(storedState(s)).toBe('off');
    expect(loadSettings(s)).toEqual({ settings: {}, status: 'off' });
    expect(setRemembering(true, s)).toBe('on');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    // On with no marker changes nothing stored.
    saveSettings({ board: 'opengrid' }, s);
    const raw = s.getItem(SETTINGS_KEY);
    const writes = s.writes;
    expect(setRemembering(true, s)).toBe('on');
    expect([s.getItem(SETTINGS_KEY), s.writes]).toEqual([raw, writes]);
  });

  it('while the marker is there, every write path writes nothing', () => {
    const s = new MemoryStorage();
    setRemembering(false, s);
    const events = new Events();
    const store = createSettingsStore(s, events);
    expect(store.loadStatus).toBe('off');
    const writes = s.writes;
    expect(saveSettings({ board: 'skadis' }, s)).toBe('off');
    expect(saveSettings({}, s)).toBe('off');
    expect(forgetSettings(s)).toBe('forgotten');
    expect(store.update({ board: 'skadis' })).toBe('off');
    expect(store.setFit('skadis', { value: 4.6, testedOn: null })).toBe('off');
    expect(store.update({ use: undefined })).toBe('off');
    expect(store.forget()).toBe('forgotten');
    expect(store.lastSave).toBe('off');
    expect(s.writes).toBe(writes);
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    // The change is kept for this visit only.
    store.update({ board: 'multiboard' });
    expect(store.settings).toEqual({ board: 'multiboard' });
    expect(s.writes).toBe(writes);
  });

  it('another tab switching off empties this tab’s copy, and its next change is not saved', () => {
    const s = new MemoryStorage();
    const events = new Events();
    const store = createSettingsStore(s, events);
    store.update({ board: 'skadis' });
    setRemembering(false, s);
    events.fire(SETTINGS_KEY);
    expect(store.settings).toEqual({});
    expect(store.update({ board: 'opengrid' })).toBe('off');
    expect(s.getItem(SETTINGS_KEY)).toBe(REMEMBER_OFF);
  });

  it('another tab switching remembering back on keeps this visit’s choices', () => {
    const s = new MemoryStorage();
    s.data.set(SETTINGS_KEY, REMEMBER_OFF);
    const events = new Events();
    const store = createSettingsStore(s, events);
    expect(store.update({ board: 'multiboard' })).toBe('off');
    setRemembering(true, s);
    events.fire(SETTINGS_KEY);
    expect(store.settings).toEqual({ board: 'multiboard' });
    expect(store.update({ use: 'stays-put' })).toBe('saved');
    expect(stored(s)).toEqual({ use: 'stays-put' });
    // Then a Forget in the other tab still empties it.
    forgetSettings(s);
    events.fire(SETTINGS_KEY);
    expect(store.settings).toEqual({});
  });

  it('a failed switch-off still deletes the settings and reads back as on', () => {
    const s = new FullStorage();
    s.data.set(SETTINGS_KEY, serializeSettings({ board: 'skadis' }, DAY));
    expect(setRemembering(false, s)).toBe('on');
    expect(s.getItem(SETTINGS_KEY)).toBeNull();
    expect(setRemembering(false, null)).toBe('unavailable');
    expect(rememberState(null)).toBe('unavailable');
  });

  it('the audit accepts exactly the marker', () => {
    const forbidden = { fileNames: [], dimensions: [] };
    expect(storageProblems({ [SETTINGS_KEY]: REMEMBER_OFF }, forbidden)).toEqual([]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"remember":true}' }, forbidden)).toEqual(['the marker is not false']);
    expect(storageProblems({ [SETTINGS_KEY]: '{"remember":false,"board":"skadis"}' }, forbidden)).toEqual([
      'the marker has the key "board"',
    ]);
    expect(storageProblems({ [SETTINGS_KEY]: '{"board":"skadis","changed":5}' }, forbidden)).toEqual(['changed is not a string']);
  });
});
