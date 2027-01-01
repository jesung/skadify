// Settings stored on this device (owner decision 2, 2026-12-16: remembering is "On, with Forget button"; the board,
// fit and use are kept in this browser's localStorage and nothing is sent; owner decision 28, 2026-12-17: the
// "Remember my choices on this device" switch, 12 months). DESIGN §2.2's storage bullet and §9.11.
//
// What is stored, under one key, `skadify.settings.v1`, and nothing else (review change 10):
//   { board?: 'skadis' | 'multiboard' | 'opengrid',
//     fit?:   { [board]: { value: number, testedOn: 'YYYY-MM-DD' | null, spacing?: number } },
//     thickness?: number,                   // the Skadis board's thickness, mm, when it is not the standard 5 (L4c2)
//     thicknessAsk?: 'off',                 // "Don't ask me again on this device", for that thickness (L4c2b)
//     use?:   'pulled-often' | 'stays-put' | 'light-moved',
//     tips?:  'off',                        // "Don't show tips again" (owner, 2026-12-17)
//     changed: 'YYYY-MM-DD' }                 // the local day of the last change, for the 12-month limit
// or, while remembering is switched off, exactly the marker `{"remember":false}` (REMEMBER_OFF) and nothing else.
//
// Remembering off (decision 28): `setRemembering(false)` deletes the settings and writes the marker; while the marker
// is there nothing is saved: `saveSettings` and the store's `update` / `setFit` return 'off' and write nothing, and
// `forgetSettings` leaves the marker. `setRemembering(true)` removes the marker only; the next change is saved.
// Expiry (decision 28): a record read 12 calendar months or more after its `changed` day, or with no valid
// `changed`, or with a `changed` more than a day after today, is deleted on that read and reads as 'expired' (a first visit). That
// delete is the one write a read makes. A read leaves a corrupt value as it was; Forget removes it, and the next change
// replaces it (owner decision 39: left in place, it would stop remembering unseen until Forget).
// Never a file name, a size, the side or top, a layout or anything worked out from a model. The codec is an allowlist:
// unknown keys and bad values are dropped on read and on write, so nothing outside the schema can be written.
//
// API for L1 and wave B (B1 board, B3a use, B4 fit):
//   const store = createSettingsStore();     // reads once; writes nothing
//   store.loadStatus                         // 'remembered' | 'first-visit' | 'corrupt' | 'unavailable' | 'off'
//                                            //   | 'expired' (all but 'remembered' mean: behave as a first visit;
//                                            //  the others say why, for a one-line notice)
//   store.settings                           // the current settings (in memory; a copy)
//   store.update({ board: 'skadis' })        // a user's change: kept in memory, then saved; returns a SaveStatus
//   store.update({ use: undefined })         // an undefined value removes that setting
//   store.setFit('skadis', { value: 4.6, testedOn: today() })   // or testedOn: null for an untested fit
//   store.setFit('skadis', undefined)        // removes that board's fit
//                                            // (a value outside FIT_RANGE also removes it: clamp first)
//   store.lastSave                           // 'saved' | 'quota' | 'unavailable' | 'off' | null (nothing saved yet)
//   store.storedKeys()                       // ['board', 'use']: what is in storage now (B1's saved line); [] while
//                                            //  remembering is off
//   store.forget()                           // "Forget my settings": empties the key and the in-memory copy
//   store.dispose()                          // detaches the cross-tab listener
// Nothing is written until the user changes a setting: creating the store, or loading, writes nothing but the
// deletion of an expired record. A write
// re-reads what is stored and merges only the change into it, so two open tabs do not overwrite each other's
// fit, and a Forget in another tab is not undone by this tab's stale copy (a `storage` event that removes the
// stored settings, or switches remembering off, also empties this tab's copy; switching it back on does not).
// After `forget()` a later change is saved again: decision 2 is "on by
// default", and the Forget button removes what is stored.
// Two limits L1 should know: a write stores only its own change merged into what is stored, so after a failed save
// (which removes the key) a later successful save does not carry the earlier change; `lastSave === 'saved'` means
// that change is stored, not the whole in-memory copy. And the in-memory copy follows another tab's Forget, not
// another tab's changed value; the store has no change callback.
//
// Lower level, for the privacy page and tests: `deviceStorage()`, `loadSettings`, `saveSettings`,
// `forgetSettings`, `storedState`, `rememberState`, `setRemembering`, `parseSettings`, `serializeSettings`, `today`.
// Every function that reads the day takes the clock as an argument (`now`), so tests can move it.
//
// The fit value is the board's own user-facing number (review change 1): for Skadis the hook width in mm
// (4.4 to 4.9 may be stored; Adjust offers 4.4 to 4.7), for
// Multiboard and openGrid the Slot fit in percent (−1.0 to +7.5, `SLOT_PCT` in systems/multiconnect.ts;
// a unit test keeps the two equal). B4 converts between the value and the build's params.
//
// A board's fit may carry Fit's Spacing (owner decision 19): percent, SPACING_RANGE, never 0 (0 is stored as absent).
// The user sets it; nothing here or anywhere sets it for them.
//
// `thickness` is its own item beside `fit` (only Skadis has one): 3 to 6 mm, to 0.01 mm, never 5 (the standard board
// is stored as absent). A value that is anything else is dropped on read and on write, never moved into range.
// `thicknessAsk` stands only beside a `thickness`: without one it is dropped on read and on write.
//
// This module imports nothing, so the e2e tests can import it without the registry or a DOM.

export const SETTINGS_KEY = 'skadify.settings.v1';

/** The boards, as the systems registry's ids (a unit test keeps them equal to `SYSTEMS`). */
export const BOARD_IDS = ['skadis', 'multiboard', 'opengrid'] as const;
export type BoardId = (typeof BOARD_IDS)[number];

/** The answers to "How will you use it?" (spec §6). A skipped question stores nothing. */
export const USES = ['pulled-often', 'stays-put', 'light-moved'] as const;
export type Use = (typeof USES)[number];

/** A board's fit: the value (see the header) and the local day it was tested, or null when untested. */
export interface BoardFit {
  value: number;
  testedOn: string | null;
  /** Fit's Spacing, percent (owner decision 19); absent for 0. */
  spacing?: number;
}

export interface Settings {
  board?: BoardId;
  fit?: Partial<Record<BoardId, BoardFit>>;
  /** The Skadis board's thickness as the user set it, mm (L4c2; see the header); absent for the standard 5. */
  thickness?: number;
  /** "Don't ask me again on this device" for the stored thickness (L4c2b); absent while the return visit asks. */
  thicknessAsk?: 'off';
  use?: Use;
  /** "Don't show tips again" in the after card's Did you know? (owner, 2026-12-17; decision 72); absent while tips show. */
  tips?: 'off';
}

/** The value stored while remembering is switched off (decision 28): nothing else is kept under the key. */
export const REMEMBER_OFF = '{"remember":false}';

/** How long settings are kept after their last change, in calendar months (decision 28). */
export const KEEP_MONTHS = 12;

/** The keys allowed at each level of the stored JSON. `marker` is the whole of REMEMBER_OFF's keys. */
export const ALLOWED_KEYS = {
  top: ['board', 'fit', 'thickness', 'thicknessAsk', 'use', 'tips', 'changed'],
  marker: ['remember'],
  fit: BOARD_IDS,
  boardFit: ['value', 'testedOn', 'spacing'],
} as const;

/** The settings themselves, in the stored order: ALLOWED_KEYS.top without the record's `changed` day. */
const SETTING_KEYS = ['board', 'fit', 'thickness', 'thicknessAsk', 'use', 'tips'] as const satisfies ReadonlyArray<keyof Settings>;

/** The range of a board's fit value (see the header): Skadis hook width in mm, else Slot fit in percent. */
export const FIT_RANGE: Readonly<Record<BoardId, { min: number; max: number }>> = {
  skadis: { min: 4.4, max: 4.9 },
  multiboard: { min: -1, max: 7.5 },
  opengrid: { min: -1, max: 7.5 },
};

/** Spacing's range, percent (`SPACING_PCT` in systems/spacing.ts; a unit test keeps the two equal). */
export const SPACING_RANGE = { min: -0.5, max: 1.5 } as const;

/**
 * Why the settings read as they do. Everything but 'remembered' means: behave as a first visit. 'off': remembering is
 * switched off; 'expired': the record was past its limit and has been deleted.
 */
export type LoadStatus = 'remembered' | 'first-visit' | 'corrupt' | 'unavailable' | 'off' | 'expired';
/**
 * What a save did. 'quota': the browser's storage is full; 'unavailable': storage cannot be used here; 'off':
 * remembering is switched off, so nothing was written.
 */
export type SaveStatus = 'saved' | 'quota' | 'unavailable' | 'off';
export type ForgetStatus = 'forgotten' | 'unavailable';
/** Whether anything is under the key (raw, so a corrupt value still counts and can be forgotten); 'off': the marker. */
export type StoredState = 'none' | 'some' | 'off' | 'unavailable';
/** Whether remembering is on (no marker), off (the marker), or cannot be told (storage cannot be used). */
export type RememberState = 'on' | 'off' | 'unavailable';

/** The subset of the Web Storage API used here, so tests can pass a fake. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBoard = (v: unknown): v is BoardId => typeof v === 'string' && (BOARD_IDS as readonly string[]).includes(v);
const isUse = (v: unknown): v is Use => typeof v === 'string' && (USES as readonly string[]).includes(v);

/** A local calendar day as YYYY-MM-DD, valid (no 2026-02-30). */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Today (or `date`) as a local YYYY-MM-DD, for `BoardFit.testedOn`. A day, not a time. */
export function today(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function cleanFit(board: BoardId, v: unknown): BoardFit | undefined {
  if (!isObject(v)) return undefined;
  const { value, testedOn } = v;
  const range = FIT_RANGE[board];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < range.min || value > range.max) return undefined;
  if (testedOn !== null && !isDay(testedOn)) return undefined;
  // A bad Spacing is dropped on its own: the fit it rides with stands.
  const { spacing } = v;
  const spaced = typeof spacing === 'number' && Number.isFinite(spacing) && spacing !== 0 && spacing >= SPACING_RANGE.min && spacing <= SPACING_RANGE.max;
  return spaced ? { value, testedOn, spacing } : { value, testedOn };
}

/** The schema's part of `v`: unknown keys and bad values dropped. */
export function sanitizeSettings(v: unknown): Settings {
  if (!isObject(v)) return {};
  const out: Settings = {};
  if (isBoard(v.board)) out.board = v.board;
  if (isObject(v.fit)) {
    const fit: Partial<Record<BoardId, BoardFit>> = {};
    for (const board of BOARD_IDS) {
      const f = cleanFit(board, v.fit[board]);
      if (f) fit[board] = f;
    }
    if (Object.keys(fit).length > 0) out.fit = fit;
  }
  // 3, 6 and 5 are `BOARD_T`'s min, max and default (app/boardThickness.ts; a unit test keeps them equal).
  const t = v.thickness;
  if (typeof t === 'number' && t >= 3 && t <= 6 && t !== 5 && Math.round(t * 100) / 100 === t) out.thickness = t;
  if (out.thickness && v.thicknessAsk === 'off') out.thicknessAsk = 'off';
  if (isUse(v.use)) out.use = v.use;
  if (v.tips === 'off') out.tips = 'off';
  return out;
}

const isEmpty = (s: Settings): boolean => SETTING_KEYS.every((key) => s[key] === undefined);

/** Whether a raw stored value is exactly the remembering-off marker (one key, `remember`, false). */
export function isRememberOff(raw: string | null): boolean {
  if (raw === null) return false;
  try {
    const v: unknown = JSON.parse(raw);
    return isObject(v) && Object.keys(v).length === 1 && v.remember === false;
  } catch {
    return false;
  }
}

/**
 * Parses a stored value. `ok` is false for bad JSON, a non-object, or an object with nothing valid in it. `changed`
 * is the record's last-change day, or null when it has none or a bad one.
 */
export function parseSettings(raw: string): { settings: Settings; ok: boolean; changed: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { settings: {}, ok: false, changed: null };
  }
  if (!isObject(parsed)) return { settings: {}, ok: false, changed: null };
  const settings = sanitizeSettings(parsed);
  const changed = isDay(parsed.changed) ? parsed.changed : null;
  const keys = Object.keys(parsed).filter((k) => k !== 'changed');
  return { settings, ok: !isEmpty(settings) || keys.length === 0, changed };
}

/** The JSON written under the key: the sanitised settings and the day of this change, in a fixed key order. */
export function serializeSettings(settings: Settings, changed: string): string {
  const s = sanitizeSettings(settings);
  const fit = s.fit
    ? Object.fromEntries(BOARD_IDS.flatMap((b) => (s.fit?.[b] ? [[b, { value: s.fit[b].value, testedOn: s.fit[b].testedOn, spacing: s.fit[b].spacing }]] : [])))
    : undefined;
  return JSON.stringify({ board: s.board, fit, thickness: s.thickness, thicknessAsk: s.thicknessAsk, use: s.use, tips: s.tips, changed: isDay(changed) ? changed : undefined });
}

/** The last day a record changed on `changed` is kept: KEEP_MONTHS calendar months on (29 Feb + 12 → 1 Mar). */
export function keptUntil(changed: string): string {
  const [y, m, d] = changed.split('-').map(Number) as [number, number, number];
  return today(new Date(y, m - 1 + KEEP_MONTHS, d));
}

/**
 * Whether a record last changed on `changed` (null: no valid day) has reached its limit (on the day KEEP_MONTHS on), or
 * is dated more than a day after today (a day's slack for a clock or time zone that steps back).
 */
export function isExpired(changed: string | null, now: Date): boolean {
  if (changed === null) return true;
  const tomorrow = today(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  return today(now) >= keptUntil(changed) || changed > tomorrow;
}

/** This browser's localStorage, or null where it cannot be used (reading the global itself can throw). */
export function deviceStorage(): StorageLike | null {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads the settings. Never throws. Its one write: a record past its limit (`isExpired`) is deleted, and reads as
 * 'expired'. The marker reads as 'off'.
 */
export function loadSettings(
  storage: StorageLike | null = deviceStorage(),
  now: Date = new Date(),
): { settings: Settings; status: LoadStatus } {
  if (!storage) return { settings: {}, status: 'unavailable' };
  let raw: string | null;
  try {
    raw = storage.getItem(SETTINGS_KEY);
  } catch {
    return { settings: {}, status: 'unavailable' };
  }
  if (raw === null) return { settings: {}, status: 'first-visit' };
  if (isRememberOff(raw)) return { settings: {}, status: 'off' };
  const { settings, ok, changed } = parseSettings(raw);
  if (!ok) return { settings: {}, status: 'corrupt' };
  if (isEmpty(settings)) return { settings: {}, status: 'first-visit' };
  if (isExpired(changed, now)) {
    try {
      storage.removeItem(SETTINGS_KEY);
    } catch {
      // read as expired all the same: it is not used
    }
    return { settings: {}, status: 'expired' };
  }
  return { settings, status: 'remembered' };
}

const isQuota = (e: unknown): boolean => {
  const { name, code } = (e ?? {}) as { name?: unknown; code?: unknown };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014;
};

/**
 * Saves the settings (sanitised), stamped with today's day (`now`). Empty settings remove the key rather than write
 * `{}`. While remembering is off (the marker) it writes nothing and returns 'off'. If the write fails the key is
 * removed, best effort, so the next visit is a first visit rather than one with stale values. Never throws.
 */
export function saveSettings(settings: Settings, storage: StorageLike | null = deviceStorage(), now: Date = new Date()): SaveStatus {
  if (!storage) return 'unavailable';
  try {
    if (isRememberOff(storage.getItem(SETTINGS_KEY))) return 'off';
  } catch {
    return 'unavailable';
  }
  try {
    if (isEmpty(sanitizeSettings(settings))) storage.removeItem(SETTINGS_KEY);
    else storage.setItem(SETTINGS_KEY, serializeSettings(settings, today(now)));
    return 'saved';
  } catch (e) {
    try {
      storage.removeItem(SETTINGS_KEY);
    } catch {
      // nothing more can be done
    }
    return isQuota(e) ? 'quota' : 'unavailable';
  }
}

/** Forget: empties the key. While remembering is off it leaves the marker (nothing else is stored). Never throws. */
export function forgetSettings(storage: StorageLike | null = deviceStorage()): ForgetStatus {
  if (!storage) return 'unavailable';
  try {
    if (!isRememberOff(storage.getItem(SETTINGS_KEY))) storage.removeItem(SETTINGS_KEY);
    return 'forgotten';
  } catch {
    return 'unavailable';
  }
}

/** Whether anything is stored under the key, read raw (for the privacy page's Forget button). Never throws. */
export function storedState(storage: StorageLike | null = deviceStorage()): StoredState {
  if (!storage) return 'unavailable';
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    return raw === null ? 'none' : isRememberOff(raw) ? 'off' : 'some';
  } catch {
    return 'unavailable';
  }
}

/** Whether remembering is on: off only while the marker is stored. Never throws. */
export function rememberState(storage: StorageLike | null = deviceStorage()): RememberState {
  const state = storedState(storage);
  return state === 'unavailable' ? 'unavailable' : state === 'off' ? 'off' : 'on';
}

/**
 * The switch (decision 28). Off: deletes the settings, then stores the marker. On: removes the marker only; nothing is
 * saved until the next change. Returns the state as read back afterwards, so a caller shows what is true: after a
 * failed off it is 'on' (the settings are gone, but the next change would be saved). Never throws.
 */
export function setRemembering(on: boolean, storage: StorageLike | null = deviceStorage()): RememberState {
  if (!storage) return 'unavailable';
  try {
    if (on) {
      if (isRememberOff(storage.getItem(SETTINGS_KEY))) storage.removeItem(SETTINGS_KEY);
    } else {
      storage.removeItem(SETTINGS_KEY);
      storage.setItem(SETTINGS_KEY, REMEMBER_OFF);
    }
  } catch {
    // read back below
  }
  return rememberState(storage);
}

/** A change: a value sets that setting, `undefined` removes it. */
export type SettingsPatch = { [K in keyof Omit<Settings, 'fit'>]?: Settings[K] | undefined };

function merged(base: Settings, patch: SettingsPatch, fit?: { board: BoardId; fit: BoardFit | undefined }): Settings {
  const next: Settings = { ...base, fit: base.fit ? { ...base.fit } : undefined };
  for (const key of ['board', 'thickness', 'thicknessAsk', 'use', 'tips'] as const) {
    if (key in patch) (next as Record<string, unknown>)[key] = patch[key];
  }
  if (fit) {
    const all = { ...(next.fit ?? {}) };
    if (fit.fit) all[fit.board] = fit.fit;
    else delete all[fit.board];
    next.fit = all;
  }
  return sanitizeSettings(next);
}

export interface SettingsStore {
  readonly loadStatus: LoadStatus;
  readonly settings: Readonly<Settings>;
  readonly lastSave: SaveStatus | null;
  /**
   * The settings in storage right now, by key, read afresh: what "Saved on this device" may name. Not the in-memory
   * copy, which keeps a change whose save failed or that was made while remembering is off. Empty while remembering is
   * off (only the marker is stored), where storage cannot be read, and for a record past its limit (which this read
   * deletes, as `loadSettings` does). `changed` is the record's date, not a setting, and is never named.
   */
  storedKeys(): Array<keyof Settings>;
  /**
   * A board's fit in storage right now, read afresh as `storedKeys` is: what may be called Remembered or already
   * saved. The in-memory copy can hold a fit for one board that was never saved beside a stored fit for another.
   */
  storedFit(board: BoardId): BoardFit | undefined;
  /** The board thickness in storage right now, read afresh as `storedFit` is. */
  storedThickness(): number | undefined;
  update(patch: SettingsPatch): SaveStatus;
  setFit(board: BoardId, fit: BoardFit | undefined): SaveStatus;
  forget(): ForgetStatus;
  dispose(): void;
}

/** Something that delivers `storage` events: `window` in a page, absent in Node. */
export interface StorageEvents {
  addEventListener?: (type: 'storage', listener: (e: { key: string | null }) => void) => void;
  removeEventListener?: (type: 'storage', listener: (e: { key: string | null }) => void) => void;
}

/** The handle the app keeps for the visit (see the header). Reads once; writes only on `update` / `setFit`. */
export function createSettingsStore(
  storage: StorageLike | null = deviceStorage(),
  events: StorageEvents | null = globalThis as StorageEvents,
  now: () => Date = () => new Date(),
): SettingsStore {
  const loaded = loadSettings(storage, now());
  let settings: Settings = loaded.settings;
  let lastSave: SaveStatus | null = null;

  const write = (patch: SettingsPatch, fit?: { board: BoardId; fit: BoardFit | undefined }): SaveStatus => {
    settings = merged(settings, patch, fit);
    // Merge into what is stored now, not the in-memory copy: another tab's change or Forget stands. While remembering
    // is off, saveSettings writes nothing and says 'off'; the change stays in memory for this visit.
    const at = now();
    const stored = loadSettings(storage, at);
    const base = stored.status === 'remembered' ? stored.settings : {};
    lastSave = saveSettings(merged(base, patch, fit), storage, at);
    seen = storedState(storage);
    return lastSave;
  };

  // What this tab last saw stored, so a `storage` event can tell another tab's switch-on (the marker removed: the
  // key goes from 'off' to 'none') from a Forget (from 'some' to 'none'). Switching on keeps this visit's choices;
  // Forget and switching off empty them.
  let seen = storedState(storage);
  const onStorage = (e: { key: string | null }): void => {
    if (e.key !== null && e.key !== SETTINGS_KEY) return;
    const next = storedState(storage);
    const switchedOn = seen === 'off' && next === 'none';
    if (next !== 'some' && !switchedOn) settings = {};
    seen = next;
  };
  const listening = typeof events?.addEventListener === 'function';
  if (listening) events?.addEventListener?.('storage', onStorage);

  return {
    loadStatus: loaded.status,
    get settings() {
      return structuredClone(settings);
    },
    get lastSave() {
      return lastSave;
    },
    storedKeys() {
      const stored = loadSettings(storage, now()).settings;
      return SETTING_KEYS.filter((key) => stored[key] !== undefined);
    },
    storedFit: (board) => loadSettings(storage, now()).settings.fit?.[board],
    storedThickness: () => loadSettings(storage, now()).settings.thickness,
    update: (patch) => write(patch),
    setFit: (board, fit) => write({}, { board, fit }),
    forget() {
      settings = {};
      const status = forgetSettings(storage);
      seen = storedState(storage);
      return status;
    },
    dispose() {
      if (listening) events?.removeEventListener?.('storage', onStorage);
    },
  };
}
