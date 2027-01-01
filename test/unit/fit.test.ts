// The fit in words and numbers (B4; combined spec §8; fable-review change 1): word ↔ value per board, both ways, with
// Custom between; every number read from the engine's map, never a table of this module's own; the controller's
// fit, saved per board with its test day and nothing else.
import { describe, expect, it } from 'vitest';
import { Controller, type GeomClient } from '../../src/app/controller';
import { couponHint } from '../../src/app/copy/fittest';
import { fitStepValue, testedReason } from '../../src/app/copy/fit';
import { adjustMarks, fitAdjusted, fitNotOffered, HOOK_NONE_HELP } from '../../src/app/copy/fitAdjust';
import { hookLine, SLOT_ADJUST_HELP, slotLine } from '../../src/app/copy/fitPanel';
import { fitTestTip } from '../../src/app/copy/fitTestApp';
import { FIT_TEST_DETAILS, FIT_TEST_DOWNLOAD, FIT_TEST_GET, FIT_TEST_PIECES, fitResult, fitTestWhat, fitSaved, fitTestFile, fitTestPick, fitTestTry, pct } from '../../src/app/copy/fitTestPieces';
import {
  ADJUST_MAX,
  adjustSteps,
  clampFit,
  dayText,
  FIT_WORDS,
  fitFromStored,
  fitLetters,
  fitOfValue,
  fitParams,
  fitSteps,
  fitXyOfWidth,
  hookWidthAt,
  normalValue,
  valueOfWord,
  wordOfValue,
} from '../../src/app/fit';
import { holeWidth } from '../../src/app/fitHole';
import { flowView } from '../../src/app/flow';
import { BOARD_IDS, createSettingsStore, FIT_RANGE, REMEMBER_OFF, SETTINGS_KEY, today, type StorageLike } from '../../src/app/settings';
import { createStore, initialState, type AppState, type PlaceState } from '../../src/app/store';
import { reconcile } from '../../src/app/flow';
import { COUPON_LETTERS, USER_SKADIS_PIECES } from '../../src/build/coupon';
import { couponsFor } from '../../src/app/coupons';
import { SLOT_PCT } from '../../src/systems/multiconnect';
import { storageProblems } from '../storageAudit';

const SLOT_BOARDS = ['multiboard', 'opengrid'] as const;

describe('app/fit: word ↔ value', () => {
  it('Skadis: Snug, Normal and Loose are the hook widths of test pieces A, B and C, as the engine builds them', () => {
    const letters = fitLetters('skadis');
    expect(letters.map((l) => [l.letter, l.word, l.label])).toEqual([
      ['A', 'snug', 'A · 1 notch'],
      ['B', 'normal', 'B · 2 notches'],
      ['C', 'loose', 'C · 3 notches'],
    ]);
    // Each test piece's width is the engine's seat at the piece's own `fitXy`: no second table.
    COUPON_LETTERS.skadisFit.forEach((mark, i) => expect(letters[i]?.value).toBe(hookWidthAt(mark.value)));
    // 4.65 / 4.6 / 4.5 mm for a 5 mm hole (owner decision 79: "Only snug at 4.65"; Snug was 4.7 until then).
    expect(letters.map((l) => l.value)).toEqual([4.65, 4.6, 4.5]);
    expect(holeWidth()).toBe(5);
  });

  it.each(SLOT_BOARDS)('%s: the words are the Slot fit of test pieces A, B and C', (board) => {
    const letters = fitLetters(board);
    expect(letters.map((l) => [l.letter, l.word, l.label, l.value])).toEqual(
      COUPON_LETTERS.slotFit.map((mark, i) => [mark.letter, FIT_WORDS[i], `${mark.letter} · ${mark.notches} notch${mark.notches > 1 ? 'es' : ''}`, mark.value]),
    );
    expect(letters.map((l) => l.value)).toEqual([-1, 0, 1]);
  });

  it.each(BOARD_IDS)('%s: both ways, and Custom between', (board) => {
    for (const word of FIT_WORDS) expect(wordOfValue(board, valueOfWord(board, word))).toBe(word);
    for (const { word, value } of fitLetters(board)) expect(valueOfWord(board, word)).toBe(value);
    expect(normalValue(board)).toBe(valueOfWord(board, 'normal'));
    const named = fitLetters(board).map((l) => l.value);
    const between = fitSteps(board).filter((v) => !named.includes(v));
    expect(between.length).toBeGreaterThan(0);
    for (const v of between) expect(wordOfValue(board, v)).toBe('custom');
  });

  it('the engine takes Skadis 4.4 to 4.9 mm in 0.05 mm steps and Adjust offers 4.4 to 4.7; slot boards the slider’s −1.0 % to +7.5 %; tight → loose', () => {
    expect(fitSteps('skadis')).toEqual([4.9, 4.85, 4.8, 4.75, 4.7, 4.65, 4.6, 4.55, 4.5, 4.45, 4.4]);
    expect([fitSteps('skadis').at(-1), fitSteps('skadis')[0]]).toEqual([FIT_RANGE.skadis.min, FIT_RANGE.skadis.max]);
    // Owner decision 79: "change the slider scale to 4.4 - 4.7".
    expect(adjustSteps('skadis')).toEqual([4.7, 4.65, 4.6, 4.55, 4.5, 4.45, 4.4]);
    expect([adjustSteps('skadis')[0], adjustSteps('skadis').at(-1)]).toEqual([ADJUST_MAX, FIT_RANGE.skadis.min]);
    expect(ADJUST_MAX).toBe(4.7);
    for (const board of SLOT_BOARDS) expect(adjustSteps(board)).toEqual(fitSteps(board));
    for (const board of SLOT_BOARDS) {
      const steps = fitSteps(board);
      expect([steps[0], steps.at(-1), steps.length]).toEqual([SLOT_PCT.min, SLOT_PCT.max, (SLOT_PCT.max - SLOT_PCT.min) / SLOT_PCT.step + 1]);
      expect([steps[0], steps.at(-1)]).toEqual([FIT_RANGE[board].min, FIT_RANGE[board].max]);
    }
    expect(clampFit('skadis', 4.64)).toBe(4.65);
    expect(clampFit('skadis', 9)).toBe(4.9);
    expect(clampFit('multiboard', 0.3)).toBe(0.5);
  });

  it('the placement is asked with the fitXy that builds the width; slot boards and Normal send none', () => {
    for (const w of fitSteps('skadis')) expect(hookWidthAt(fitXyOfWidth(w))).toBe(w);
    expect(fitParams('skadis', null)).toEqual({});
    expect(fitParams('skadis', fitOfValue('skadis', 4.6))).toEqual({});
    expect(fitParams('skadis', fitOfValue('skadis', 4.5))).toEqual({ fitXy: 0.05 });
    expect(fitParams('skadis', fitOfValue('skadis', 4.65))).toEqual({ fitXy: -0.025 });
    expect(fitParams('skadis', fitOfValue('skadis', 4.7))).toEqual({ fitXy: -0.05 });
    expect(fitSteps('skadis').map(fitXyOfWidth)).toEqual([-0.15, -0.125, -0.1, -0.075, -0.05, -0.025, 0, 0.025, 0.05, 0.075, 0.1]);
    expect(fitParams('multiboard', fitOfValue('multiboard', 1))).toEqual({});
  });

  it('a width Adjust no longer offers (4.8, 4.9) is kept as stored and built; 4.7, which was Snug, is Custom', () => {
    for (const [value, fitXy] of [[4.8, -0.1], [4.9, -0.15]] as const) {
      const fit = fitFromStored('skadis', { value, testedOn: '2026-12-17', spacing: 0.5 });
      expect(fit).toEqual({ word: 'custom', value, testedOn: '2026-12-17', noBoard: false });
      expect(fitParams('skadis', fit)).toEqual({ fitXy });
      expect(adjustSteps('skadis')).not.toContain(value);
    }
    expect(wordOfValue('skadis', 4.7)).toBe('custom');
    expect(wordOfValue('skadis', 4.65)).toBe('snug');
  });

  it('the lines under the Hook width slider, letter for letter', () => {
    // The marks in the slider's order, left to right.
    const marks = [...FIT_WORDS].reverse().map((w) => [w, valueOfWord('skadis', w)] as const);
    expect(adjustMarks(marks)).toBe('Marks: Loose 4.5, Normal 4.6, Snug 4.65.');
    expect(fitNotOffered('4.8 mm')).toBe('4.8 mm is no longer offered. It stays until you move the slider.');
    expect(HOOK_NONE_HELP).toBe('All too tight? Move left, to a narrower hook. All rattle? Move right, to a wider one.');
  });

  it('a stored fit becomes the step’s state, and a day reads as "16 Dec"', () => {
    expect(fitFromStored('skadis', undefined)).toBeNull();
    expect(fitFromStored('skadis', { value: 4.5, testedOn: '2026-12-16' })).toEqual({ word: 'loose', value: 4.5, testedOn: '2026-12-16', noBoard: false });
    expect(fitFromStored('opengrid', { value: 2.5, testedOn: null })).toEqual({ word: 'custom', value: 2.5, testedOn: null, noBoard: false });
    expect(dayText('2026-12-16')).toBe('16 Dec');
    expect(dayText('2027-01-03')).toBe('3 Jan');
  });
});

describe('app/copy/fit: the lines', () => {
  it('reads as the brief has them', () => {
    expect(hookLine(valueOfWord('skadis', 'normal'), holeWidth())).toBe('Hook 4.6 mm wide for a 5 mm hole.');
    expect(slotLine(0)).toBe('Slot fit 0 %.');
    expect([pct(-1), pct(7.5)]).toEqual(['−1.0 %', '+7.5 %']);
    expect(testedReason(dayText('2026-12-16'), 'skadis')).toBe('tested 16 Dec on your SKADIS board');
    expect(fitStepValue('normal', false, true)).toBe('Normal · untested, no board to test on');
    expect(fitTestTry(['A', 'B', 'C'], false)).toBe('On your real board, push A, B and C into a hole, one at a time.');
    expect(fitTestPick('Click', false)).toBe('Click the letter that slides in with a little resistance and does not wobble.');
    expect(fitTestPick('Tap', false)).toMatch(/^Tap the letter/);
    expect(fitTestTip(4, false)).toBe('Between two letters? Take the looser one: your part has 4 hooks.');
    expect(`${fitResult('C', 'loose', false)} ${fitSaved('skadis')}`).toBe('C fits: hooks set to Loose. Saved for your SKADIS board on this device.');
    expect(fitStepValue('loose', true, false, [null, 'Spacing +0.3%'])).toBe('Loose · Spacing +0.3%');
    // What a fit test is, in one sentence (owner, 2026-12-17 evening), for hooks and for slots.
    expect(fitTestWhat(false)).toBe('A fit test is a few small test pieces. Print them once to find how tight hooks should be for your board and printer.');
    expect(fitTestWhat(true)).toBe('A fit test is a few small test pieces. Print them once to find how tight slots should be for your board and printer.');
    // Slot boards never say hook (change 8).
    for (const line of [fitTestWhat(true), fitTestTry(['A', 'B', 'C'], true), fitTestPick('Click', true), fitTestTip(2, true), fitResult('A', 'snug', true)]) expect(line).not.toMatch(/hook/i);
  });
});

describe('the fit test says what its file holds (owner decisions 20 and 22)', () => {
  it('Skadis: the download is the fit question’s own three pieces (owner decision 33), and the pop-up says so', () => {
    const letters = fitLetters('skadis').map((l) => l.letter);
    expect(letters).toEqual([...USER_SKADIS_PIECES]);
    expect(couponsFor('skadis').pieces).toEqual(letters);
    expect(fitTestFile(letters, false)).toBe('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, without supports.');
    // The reading instructions name those three and no piece the file does not hold.
    const hint = couponHint('skadis');
    expect(hint).toMatch(/^Each test piece has a raised letter/);
    // That they need no supports is said once, by the file's line above.
    expect(hint).toMatch(/A, B and C \(1, 2 and 3 notches\) go from tighter to looser/);
    expect(hint).not.toMatch(/supports/);
    expect(hint).not.toMatch(/\b[D-H]\b|[Ee]ight|on supports|Spacing/);
  });

  it.each(SLOT_BOARDS)('%s: the file holds the question’s three pieces and nothing else', (board) => {
    const letters = fitLetters(board).map((l) => l.letter);
    expect(letters).toEqual(['A', 'B', 'C']);
    expect(couponsFor(board).pieces).toBeUndefined();
    expect(COUPON_LETTERS.slotFit.map((k) => k.letter)).toEqual(letters);
    expect(fitTestFile(letters, true)).toBe('The file holds 3 test pieces: A, B and C. Print them as they lie in the file, slot face down.');
  });

  it('B4’s copy says "test piece", never "plate" or "coupon"', () => {
    const lines = [fitTestFile(['A', 'B'], false), fitTestFile(['A'], true), SLOT_ADJUST_HELP, fitTestWhat(false), fitTestWhat(true), FIT_TEST_GET, FIT_TEST_DETAILS, FIT_TEST_PIECES, FIT_TEST_DOWNLOAD, fitAdjusted('4.6 mm', 'skadis'), fitTestTry(['A', 'B', 'C'], true), couponHint('skadis'), couponHint('multiboard')];
    for (const line of lines) expect(line).not.toMatch(/\bplates?\b|coupon/i);
  });
});

/** A storage for the controller's settings: the browser's, in Node. */
function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

describe('app/controller: the fit', () => {
  const idle = { call: () => new Promise<never>(() => {}), setReplay: () => {} } as unknown as GeomClient;
  /** A controller on the shared settings (`useSettings`), as App starts it: the stored board, then the stored fit. */
  const setup = (stored: Record<string, string> = {}, initial: AppState = initialState) => {
    const storage = fakeStorage(stored);
    const store = createStore(initial, reconcile);
    const controller = new Controller(store, () => idle);
    const settings = controller.useSettings(createSettingsStore(storage, null));
    controller.restoreBoard();
    controller.restoreFit();
    const kept = (): unknown => JSON.parse(storage.data.get(SETTINGS_KEY) ?? 'null');
    return { store, controller, settings, kept, data: storage.data };
  };
  const step = (s: AppState) => flowView(s).steps.find((x) => x.id === 'fit');
  /** Every step before Review answered, as a user at the review has them. */
  const allAnswered = (s: AppState): AppState => ({ ...s, flow: { ...s.flow, answered: { board: true, model: true, side: true, use: true, hooks: true, fit: true, print: true } } });

  it('first visit: Normal, untested, chosen for you; nothing is written', () => {
    const { store, controller, data } = setup();
    expect(store.get().fit).toBeNull();
    expect(step(store.get())).toMatchObject({ value: 'Normal · untested', mark: 'chosen-for-you' });
    controller.confirmFit();
    expect(store.get().flow.answered.fit).toBe(true);
    expect(data.size).toBe(0);
  });

  it('remembering switched off (owner decision 28): a fit holds for the visit, is not saved and is never called Remembered', async () => {
    const { store, controller, data } = setup({ [SETTINGS_KEY]: REMEMBER_OFF });
    expect(store.get().fit).toBeNull();
    // The letter's answer says it was not saved; only the marker stays in storage.
    expect(controller.answerFitTest('C')).toBe(false);
    expect(store.get().fit).toEqual({ word: 'loose', value: 4.5, testedOn: today(), noBoard: false });
    expect(controller.saveFitNow()).toBe(false);
    controller.confirmFit();
    expect(data.get(SETTINGS_KEY)).toBe(REMEMBER_OFF);
    expect(controller.savedKeys()).toEqual([]);
    // Another board and back: this visit's fit is filled in again, the user's own and not Remembered.
    await controller.setChoice({ system: 'multiboard', connector: 'auto', attach: 'auto', slotPct: 0 });
    expect(store.get().remembered.fit).toBe(false);
    await controller.setChoice({ system: 'skadis', connector: 'auto', attach: 'auto', slotPct: 0 });
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 4.5 });
    expect(store.get().remembered.fit).toBe(false);
    expect(step(store.get())).toMatchObject({ value: 'Loose', mark: 'you-chose' });
    expect(data.get(SETTINGS_KEY)).toBe(REMEMBER_OFF);
  });

  it('a fit never saved is not Remembered because another board has one in storage, and its confirm saves it', async () => {
    const { store, controller, kept, data, settings } = setup({ [SETTINGS_KEY]: REMEMBER_OFF });
    expect(controller.answerFitTest('C')).toBe(false);
    // Remembering is switched back on elsewhere (the marker goes); then Multiboard's fit is saved.
    data.delete(SETTINGS_KEY);
    await controller.setChoice({ system: 'multiboard', connector: 'auto', attach: 'auto', slotPct: 0 });
    const letter = fitLetters('multiboard')[0]!;
    expect(controller.answerFitTest(letter.letter)).toBe(true);
    expect(kept()).toEqual({ fit: { multiboard: { value: letter.value, testedOn: today() } }, changed: today() });
    expect(settings.storedFit('multiboard')).toEqual({ value: letter.value, testedOn: today() });
    expect(settings.storedFit('skadis')).toBeUndefined();
    // Back on Skadis: its fit is this visit's, not in storage, so not Remembered; the primary saves it.
    await controller.setChoice({ system: 'skadis', connector: 'auto', attach: 'auto', slotPct: 0 });
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 4.5, testedOn: today() });
    expect(store.get().remembered.fit).toBe(false);
    expect(controller.saveFitNow()).toBe(true);
    expect(kept()).toEqual({ fit: { skadis: { value: 4.5, testedOn: today() }, multiboard: { value: letter.value, testedOn: today() } }, changed: today() });
    // Now it is in storage: a return to the board calls it Remembered.
    await controller.setChoice({ system: 'multiboard', connector: 'auto', attach: 'auto', slotPct: letter.value });
    await controller.setChoice({ system: 'skadis', connector: 'auto', attach: 'auto', slotPct: 0 });
    expect(store.get().remembered.fit).toBe(true);
  });

  it('every save and read goes through the shared settings: the handle the other steps use holds the fit', () => {
    const { controller, settings } = setup();
    expect(controller.answerFitTest('C')).toBe(true);
    expect(controller.useSettings()).toBe(settings);
    expect(settings.settings.fit).toEqual({ skadis: { value: 4.5, testedOn: today() } });
    expect(controller.savedKeys()).toEqual(['fit']);
  });

  it('C on Skadis: 4.5 mm, Loose, tested today, saved per board with its day and nothing else; it does not answer the step', () => {
    const { store, controller, kept, data } = setup();
    expect(controller.answerFitTest('C')).toBe(true);
    expect(store.get().fit).toEqual({ word: 'loose', value: 4.5, testedOn: today(), noBoard: false });
    expect(store.get().flow.answered.fit).toBeUndefined();
    expect(store.get().remembered.fit).toBe(false);
    expect(kept()).toEqual({ fit: { skadis: { value: 4.5, testedOn: today() } }, changed: today() });
    expect(storageProblems(Object.fromEntries(data), { fileNames: [], dimensions: [] })).toEqual([]);
    expect(step(store.get())).toMatchObject({ value: 'Loose', mark: 'you-chose' });
    // Only A, B and C answer the fit question: the file's other test pieces (D to H) set nothing.
    for (const letter of ['D', 'G', 'H', 'Z']) expect(controller.answerFitTest(letter)).toBeNull();
    expect(store.get().fit).toMatchObject({ value: 4.5 });
  });

  it('a return visit pre-fills the stored fit as Remembered, and still waits for the primary (decision 17)', () => {
    const { store } = setup({ [SETTINGS_KEY]: JSON.stringify({ fit: { skadis: { value: 4.5, testedOn: '2026-12-16' } }, changed: today() }) });
    expect(store.get().fit).toEqual({ word: 'loose', value: 4.5, testedOn: '2026-12-16', noBoard: false });
    expect(store.get().remembered.fit).toBe(true);
    expect(store.get().flow.answered.fit).toBeUndefined();
    expect(step(store.get())).toMatchObject({ value: 'Loose', mark: 'remembered', reason: 'tested 16 Dec on your SKADIS board' });
  });

  it('a return visit to a stored slot board brings that board’s fit, and the Slot fit the build uses', () => {
    const { store } = setup({ [SETTINGS_KEY]: JSON.stringify({ board: 'opengrid', fit: { opengrid: { value: 1, testedOn: '2026-12-01' } }, changed: today() }) });
    expect(store.get().choice).toMatchObject({ system: 'opengrid', slotPct: 1 });
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 1, testedOn: '2026-12-01' });
    expect(step(store.get())).toMatchObject({ value: 'Loose', mark: 'remembered', reason: 'tested 1 Dec on your openGrid board' });
  });

  it('another board after Fit was answered: Fit asks again, pre-filled with that board’s remembered fit or Normal (decision 17)', async () => {
    const { store, controller } = setup({ [SETTINGS_KEY]: JSON.stringify({ fit: { skadis: { value: 4.5, testedOn: '2026-12-16' }, opengrid: { value: 1, testedOn: '2026-12-01' } }, changed: today() }) });
    store.set(allAnswered(store.get()));
    await controller.pickBoard('multiboard');
    // Nothing stored for Multiboard: Normal, untested; the frame dropped Hooks' answer and every one after it.
    expect(store.get().fit).toBeNull();
    expect(store.get().remembered.fit).toBe(false);
    expect(store.get().flow.answered).toEqual({ board: true, model: true, side: true, use: true });
    expect(step(store.get())).toMatchObject({ value: 'Normal · untested', mark: 'chosen-for-you' });
    // A remembered fit is applied as a pre-fill and answers nothing: Fit still waits for its own press.
    store.set(allAnswered(store.get()));
    await controller.pickBoard('opengrid');
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 1, testedOn: '2026-12-01' });
    expect(store.get().remembered.fit).toBe(true);
    expect(store.get().choice.slotPct).toBe(1);
    expect(store.get().flow.answered.fit).toBeUndefined();
    expect(step(store.get())).toMatchObject({ status: 'todo', value: 'Loose', mark: 'remembered' });
    store.set(allAnswered(store.get()));
    await controller.pickBoard('skadis');
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 4.5, testedOn: '2026-12-16' });
    expect(store.get().remembered.fit).toBe(true);
    expect(store.get().flow.answered.fit).toBeUndefined();
    controller.confirmFit();
    expect(store.get().flow.answered.fit).toBe(true);
  });

  it('a word or Adjust is untested; back on the tested value it is tested again; saved on the step’s answer', async () => {
    const { store, controller, kept } = setup({ [SETTINGS_KEY]: JSON.stringify({ board: 'skadis', fit: { skadis: { value: 4.5, testedOn: '2026-12-16' } }, changed: today() }) });
    await controller.setFitValue(4.4);
    expect(store.get().fit).toEqual({ word: 'custom', value: 4.4, testedOn: null, noBoard: false });
    expect(store.get().remembered.fit).toBe(false);
    expect(step(store.get())).toMatchObject({ value: 'Custom · untested', mark: 'you-chose' });
    await controller.setFitValue(4.5);
    expect(store.get().fit).toMatchObject({ word: 'loose', testedOn: '2026-12-16' });
    await controller.setFitValue(valueOfWord('skadis', 'snug'));
    // Not saved by the pick; saved, untested, when the step is answered. The board stays as stored.
    expect(kept()).toEqual({ board: 'skadis', fit: { skadis: { value: 4.5, testedOn: '2026-12-16' } }, changed: today() });
    controller.confirmFit();
    expect(kept()).toEqual({ board: 'skadis', fit: { skadis: { value: 4.65, testedOn: null } }, changed: today() });
    expect(store.get().flow.answered.fit).toBe(true);
  });

  it('slot boards: the fit is the Slot fit the build uses, set here or by setChoice', async () => {
    const { store, controller } = setup({}, { ...initialState, choice: { ...initialState.choice, system: 'multiboard' } });
    await controller.setFitValue(1);
    expect(store.get().choice.slotPct).toBe(1);
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 1, testedOn: null });
    await controller.setChoice({ slotPct: 4 });
    expect(store.get().fit).toMatchObject({ word: 'custom', value: 4 });
    expect(controller.answerFitTest('A')).toBe(true);
    expect(store.get().choice.slotPct).toBe(-1);
    expect(store.get().fit).toMatchObject({ word: 'snug', value: -1, testedOn: today() });
  });

  it('no board nearby: Normal, said so in the value, and the step answered by that press', () => {
    const { store, controller } = setup();
    controller.keepNormalNoBoard();
    expect(store.get().fit).toEqual({ word: 'normal', value: 4.6, testedOn: null, noBoard: true });
    expect(store.get().flow.answered.fit).toBe(true);
    expect(step(store.get())).toMatchObject({ value: 'Normal · untested, no board to test on', mark: 'you-chose' });
  });

  it('where the browser keeps no settings the fit still holds for the visit', () => {
    const store = createStore(initialState, reconcile);
    const controller = new Controller(store, () => idle);
    controller.useSettings(createSettingsStore(null, null));
    expect(controller.answerFitTest('A')).toBe(false);
    expect(store.get().fit).toMatchObject({ word: 'snug', value: 4.65 });
  });

  it('a letter clicked on the Fit step is the answer (owner, 2026-12-17: a clicked answer moves on): the fit is saved and Fit answered by the same press; an unknown letter answers nothing', () => {
    const { store, controller, kept } = setup();
    expect(controller.answerFitLetter('Z')).toBeNull();
    expect(store.get().fit).toBeNull();
    expect(store.get().flow.answered.fit).toBeUndefined();
    expect(controller.answerFitLetter('C')).toBe(true);
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 4.5, testedOn: today() });
    expect(store.get().flow.answered.fit).toBe(true);
    expect(kept()).toMatchObject({ fit: { skadis: { value: 4.5, testedOn: today() } } });
    // Reopened from the review: the letter answers and leads back, as the step's button does.
    store.set({ flow: { ...store.get().flow, open: 'fit', returnTo: 'review' } });
    expect(controller.answerFitLetter('A')).toBe(true);
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null, answered: { fit: true } });
    expect(store.get().fit).toMatchObject({ word: 'snug', value: 4.65 });
    // The fit test with no step around it (the dialog, the page) still answers no step.
    const alone = setup();
    expect(alone.controller.answerFitTest('B')).toBe(true);
    expect(alone.store.get().flow.answered.fit).toBeUndefined();
  });

  it('what the part is built with is in the Fit value: the hooks narrowed for the print position, from the build’s own widths, and Spacing (decisions 20 and 32)', async () => {
    const { store, controller } = setup();
    // A build narrowed for a print on its side, while that is the position.
    const narrowed = { result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: [], failure: null }, selected: 0, preview: null, build: { ok: true, summary: { widthMargin: 0.4, spread: null, orientation: { auto: 'original', width: 4.6, widthAt: { original: 4.6, 'on-side': 4.6 - 0.4, 'as-hung': 4.6 }, plate: null } } } } as unknown as PlaceState;
    const at = (patch: Partial<AppState>): AppState => ({ ...store.get(), ...patch });
    expect(step(at({ orientation: 'on-side', place: narrowed }))?.value).toBe('Normal · untested · hooks 0.4 mm narrower');
    // The same build while another position is the store's (it is being built again): nothing is claimed.
    expect(step(at({ orientation: 'as-hung', place: narrowed }))?.value).toBe('Normal · untested');
    expect(step(at({ orientation: 'on-side' }))?.value).toBe('Normal · untested');
    await controller.setSpacing(0.3);
    expect(step(at({ orientation: 'on-side', place: narrowed }))?.value).toBe('Normal · untested · hooks 0.4 mm narrower · Spacing +0.3%');
  });

  it('Forget with no model loaded: the fit shown is Normal, untested again, on Skadis and on a slot board', async () => {
    const skadis = setup({ [SETTINGS_KEY]: JSON.stringify({ board: 'skadis', fit: { skadis: { value: 4.5, testedOn: '2026-12-16' } }, changed: today() }) });
    expect(step(skadis.store.get())).toMatchObject({ value: 'Loose', mark: 'remembered' });
    skadis.controller.forgetSettings();
    expect(skadis.kept()).toBeNull();
    expect(skadis.store.get().fit).toBeNull();
    expect(skadis.store.get().remembered.fit).toBe(false);
    expect(step(skadis.store.get())).toMatchObject({ value: 'Normal · untested', mark: 'chosen-for-you' });
    expect(fitParams('skadis', skadis.store.get().fit)).toEqual({});
    // A fit set in this visit and never stored goes too.
    await skadis.controller.setFitValue(4.7);
    skadis.controller.forgetSettings();
    expect(skadis.store.get().fit).toBeNull();
    const slots = setup({ [SETTINGS_KEY]: JSON.stringify({ board: 'multiboard', fit: { multiboard: { value: 1, testedOn: '2026-12-16' } }, changed: today() }) });
    expect(slots.store.get().choice.slotPct).toBe(1);
    slots.controller.forgetSettings();
    expect(slots.store.get().fit).toBeNull();
    expect(slots.store.get().choice.slotPct).toBe(0);
    expect(step(slots.store.get())).toMatchObject({ value: 'Normal · untested', mark: 'chosen-for-you' });
  });

  it('Forget with a model loaded keeps the fit in use for this visit, no longer Remembered', () => {
    const { store, controller } = setup({ [SETTINGS_KEY]: JSON.stringify({ board: 'skadis', fit: { skadis: { value: 4.5, testedOn: '2026-12-16' } }, changed: today() }) });
    // A file being read counts as a model: the visit is no longer a first visit.
    store.set({ phase: 'loading' });
    controller.forgetSettings();
    expect(store.get().fit).toMatchObject({ word: 'loose', value: 4.5 });
    expect(step(store.get())).toMatchObject({ value: 'Loose', mark: 'you-chose' });
  });

  it('the fit test opened from Model or Board: a result that moves an answered Fit’s number makes Fit ask again', async () => {
    const { store, controller } = setup();
    store.set(allAnswered(store.get()));
    // The same number: the answer stands (B is Normal, which was answered).
    expect(controller.answerFitTest('B', true)).toBe(true);
    expect(store.get().flow.answered.fit).toBe(true);
    // Another number: Fit and every step after it ask again, pre-filled.
    expect(controller.answerFitTest('C', true)).toBe(true);
    expect(store.get().flow.answered).toEqual({ board: true, model: true, side: true, use: true, hooks: true });
    expect(step(store.get())).toMatchObject({ value: 'Loose', mark: 'you-chose' });
    store.set(allAnswered(store.get()));
    await controller.setFitValue(4.4, true);
    expect(store.get().flow.answered.fit).toBeUndefined();
    // Inside the Fit step a change keeps the answer: the step's own primary is on screen.
    store.set(allAnswered(store.get()));
    await controller.setFitValue(4.7);
    expect(store.get().flow.answered.fit).toBe(true);
  });
});
