import { describe, expect, it } from 'vitest';
import type { BuildSummary } from '../../src/build/apply';
import { Controller, type GeomClient } from '../../src/app/controller';
import { answer, flowView, reconcile } from '../../src/app/flow';
import { returnsToReview } from '../../src/app/review';
import { createStore, initialState, type AppState, type BackState, type PlaceState, type StepId, type UpState } from '../../src/app/store';
import type { BackCandidate, ModelData, MountContext } from '../../src/geom/types';
import type { Placement, Suggestion } from '../../src/systems/types';
import { primaryOf, type Primary } from '../../src/ui/Panel';

const mesh = { positions: new Float32Array(), indices: new Uint32Array() };
const model = (over: Partial<ModelData> = {}): ModelData =>
  ({
    format: 'stl',
    mesh,
    bbox: { min: [0, 0, 0], max: [100, 20, 60] },
    unit: { applied: 'mm', declared: null, suggestion: null },
    bodies: [{ name: 'a', triCount: 12, solid: true, included: true }],
    proxy: null,
    notes: [],
    ...over,
  }) as unknown as ModelData;
const candidate = { source: 'hull', groupId: null, plane: { n: [0, -1, 0], d: 0 }, score: 1, terms: {}, fit: 3, contactArea: 100, twinOf: null, padSuggested: false } as unknown as BackCandidate;
const back: BackState = { candidates: [candidate], confidence: 1, chosen: 0, picked: null, confirmed: true };
const up: UpState = { candidates: [{ u: [0, 0, 1], score: 1, terms: {} as UpState['candidates'][number]['terms'] }], confidence: 1, chosen: 0, rollDeg: 0 };
const SUMMARY: BuildSummary = {
  mode: 'merged',
  bodies: 1,
  looseParts: [],
  volumeBefore: 120_000,
  volumeAfter: 120_900,
  triangles: 200,
  warnings: [],
  orientation: { auto: 'original', autoReason: null, autoWhy: null, printability: 0, recommend: 'on-side', recommendReason: 'Print it on its side.', supports: { original: 'hung-plate', 'on-side': 'flat', 'as-hung': 'hung-plate' }, tabs: true, widens: { original: false, 'on-side': true, 'as-hung': false }, width: 4.6, widthAt: { original: 4.6, 'on-side': 4.2, 'as-hung': 4.6 }, plate: null },
  widthMargin: 0,
};
/** Skadis hooks at lattice sites (40 mm apart in a row). */
const hooks = (sites: [number, number][], params: Placement['params'] = {}): Placement => ({
  kind: 'points',
  systemId: 'skadis',
  connectorId: 'skadis.hook',
  attach: 'fused',
  params,
  standoff: 0,
  t: [0, 0],
  items: sites.map((site) => ({ site, role: 'primary' as const })),
});
const suggestion = (over: Partial<Suggestion> = {}): Suggestion => ({ id: 'k0', key: 'k0', label: 'Two hooks, one tab', stability: 2, warnings: [], placement: hooks([[0, 0], [1, 0]]), ...over }) as unknown as Suggestion;
const place = (over: Partial<PlaceState> = {}, sg: Suggestion = suggestion()): PlaceState => ({
  result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: [sg], failure: null },
  selected: 0,
  preview: { id: 'k0', mesh },
  build: { ok: true, summary: SUMMARY },
  ...over,
});
const with_ = (s: AppState, patch: Partial<AppState>): AppState => ({ ...s, ...patch });
const answered = (s: AppState, ...ids: StepId[]): AppState => ids.reduce((acc, id) => with_(acc, answer(acc, id)), s);
/** Skadis, every step answered by its own primary (owner decision 17): Review is the active step. */
const atReview = (over: Partial<AppState> = {}): AppState =>
  answered(with_(initialState, { phase: 'ready', fileName: 'bin.stl', model: model(), back, up, mount: {} as MountContext, place: place(), use: 'often', ...over }), 'board', 'model', 'side', 'use', 'hooks', 'fit', 'print');

/** A client whose calls never answer: the methods under test only change the store. */
const idle: GeomClient = { call: () => new Promise(() => {}), setReplay: () => {} } as unknown as GeomClient;
const controllerAt = (state: AppState) => {
  const store = createStore(state, reconcile);
  return { store, controller: new Controller(store, () => idle, () => {}) };
};

describe('app/review: Change and back', () => {
  it('Change opens the step with returnTo; its primary comes back to the review and drops returnTo', () => {
    for (const id of ['board', 'model', 'side', 'hangs', 'use', 'hooks', 'fit', 'print'] as const) {
      // Hooks is answered for a picked layout (B3a): the pick is the chosen layout's kind, here its key.
      const { store, controller } = controllerAt(atReview({ layoutKind: 'k0' }));
      controller.changeFromReview(id);
      expect(store.get().flow).toMatchObject({ open: id, returnTo: 'review' });
      expect(flowView(store.get()).shown).toBe(id);
      expect(returnsToReview(store.get())).toBe(id);
      // Each step's own answer: a card clicked (Board, Use), a press, or skadify's (Print).
      const confirm = {
        board: () => controller.answerBoard('skadis'),
        model: () => controller.confirmModel(),
        side: () => controller.confirmSide(),
        hangs: () => controller.confirmHangs(),
        use: () => controller.answerUse('often'),
        hooks: () => controller.confirmHooks(),
        fit: () => controller.confirmFit(),
        print: () => controller.confirmPrint(),
      } as const;
      void confirm[id]();
      expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
      expect(flowView(store.get()).shown).toBe('review');
      expect(returnsToReview(store.get())).toBeNull();
    }
  });

  it('Change does nothing for Review itself or a step not reached', () => {
    const { store, controller } = controllerAt(atReview());
    controller.changeFromReview('review');
    expect(store.get().flow.returnTo).toBeNull();
    const early = controllerAt(with_(initialState, { phase: 'ready', model: model() }));
    early.controller.changeFromReview('fit');
    expect(early.store.get().flow).toMatchObject({ open: null, returnTo: null });
  });

  it('a step opened from the list afterwards is not a return to the review', () => {
    const { store, controller } = controllerAt(atReview());
    controller.changeFromReview('fit');
    controller.openStep('use');
    expect(store.get().flow).toMatchObject({ open: 'use', returnTo: null });
    expect(returnsToReview(store.get())).toBeNull();
    controller.changeFromReview('fit');
    controller.closeStep();
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
  });

  it('once the change un-answers a step, the step’s own primary is back: the flow goes on from there', () => {
    const { store, controller } = controllerAt(atReview({ layoutKind: 'k0' }));
    controller.changeFromReview('use');
    // The layouts are found again and Hooks is asked again (another board would do this).
    store.set({ flow: { ...store.get().flow, answered: { ...store.get().flow.answered, hooks: undefined } as AppState['flow']['answered'] } });
    expect(flowView(store.get()).active).toBe('hooks');
    expect(returnsToReview(store.get())).toBeNull();
    // Hooks' answer took Fit's and Print's with it (owner decision 17): each asks again, one step at a time, under its
    // own primary, and nothing leads back to the review until Review is the active step again.
    expect(store.get().flow.answered).toMatchObject({ board: true, model: true, side: true, use: true });
    expect(store.get().flow.answered.fit).toBeUndefined();
    expect(store.get().flow.answered.print).toBeUndefined();
    controller.answerUse('often');
    expect(flowView(store.get()).shown).toBe('hooks');
    controller.confirmHooks();
    expect(flowView(store.get()).shown).toBe('fit');
    expect(returnsToReview(store.get())).toBeNull();
    controller.confirmFit();
    expect(flowView(store.get()).shown).toBe('print');
    controller.confirmPrint();
    expect(flowView(store.get()).shown).toBe('review');
  });

  it('Change and the way back answer nothing by themselves', () => {
    const { store, controller } = controllerAt(atReview());
    const before = store.get().flow.answered;
    controller.changeFromReview('print');
    expect(store.get().flow.answered).toBe(before);
    // The way back of a step whose own primary cannot answer (Panel's ReviewReturn): the step closes, no more.
    controller.closeStep();
    expect(store.get().flow).toEqual({ answered: before, open: null, returnTo: null });
  });

  it('the button that leads back is always enabled and always goes back; it answers only through the step’s own primary', () => {
    const log: string[] = [];
    const returning = { step: 'fit' as const, label: 'Back to the review', back: () => log.push('back') };
    const own = (over: Partial<Primary> = {}): Primary => ({ label: 'Use this fit', testId: 'fit-primary', onClick: () => log.push('answer'), ...over });
    // Not reopened from the review: the step's own primary, untouched.
    const plain = own({ disabled: true });
    expect(primaryOf('fit', plain, null)).toBe(plain);
    expect(primaryOf('fit', null, null)).toBeNull();
    // The answering primary: its press, then back; the label is the review's and the test id the step's.
    const answering = primaryOf('fit', own(), returning);
    expect(answering).toMatchObject({ label: 'Back to the review', testId: 'fit-primary', disabled: false });
    answering?.onClick();
    expect(log).toEqual(['answer', 'back']);
    // Disabled with the answer standing (Use on "Not sure"): enabled here, and it only goes back.
    log.length = 0;
    const standing = primaryOf('fit', own({ disabled: true }), returning);
    expect(standing?.disabled).toBe(false);
    standing?.onClick();
    expect(log).toEqual(['back']);
    // A primary that opens something else (Fit's "Print the fit test first"): not pressed, back all the same.
    log.length = 0;
    primaryOf('fit', own({ label: 'Print the fit test first', testId: 'fit-test-open', answers: false, onClick: () => log.push('open') }), returning)?.onClick();
    expect(log).toEqual(['back']);
    // No primary at all: the way back is still a button.
    log.length = 0;
    const bare = primaryOf('fit', null, returning);
    expect(bare).toMatchObject({ label: 'Back to the review', testId: 'fit-back', disabled: false });
    bare?.onClick();
    expect(log).toEqual(['back']);
  });

  it('a reopened step closed by an update takes the review’s mark with it', () => {
    const { store, controller } = controllerAt(atReview());
    controller.changeFromReview('fit');
    // Another board: Hooks asks again, so Fit is no longer reached.
    store.set({ choice: { ...store.get().choice, system: 'multiboard' } });
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
  });
});

describe('app/review: the after card', () => {
  it('a saved file shows After under the name it was saved with; a format changed since cannot rename it', () => {
    const { store, controller } = controllerAt(atReview());
    expect(controller.downloadedName()).toBeNull();
    controller.markDownloaded('bin-skadis-hook.3mf');
    controller.setExportFormat('stl');
    expect(store.get().downloaded).toBe(true);
    expect(controller.downloadedName()).toBe('bin-skadis-hook.3mf');
    controller.backToReview();
    expect(store.get().downloaded).toBe(false);
    expect(flowView(store.get()).shown).toBe('review');
  });

  it('Hang another part ends After and opens Model for the next file', () => {
    const { store, controller } = controllerAt(atReview());
    controller.markDownloaded('bin-skadis-hook.3mf');
    controller.hangAnother();
    expect(store.get().downloaded).toBe(false);
    expect(flowView(store.get()).shown).toBe('model');
    expect(store.get().flow.returnTo).toBeNull();
  });
});
