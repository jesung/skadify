import { describe, expect, it } from 'vitest';
import { activeStepOf, answer, flowView, reachable, reconcile, stepsFor, STEP_IDS, unanswer } from '../../src/app/flow';
import { initialState, type AppState, type BackState, type PlaceState, type UpState } from '../../src/app/store';
import type { BackCandidate, ModelData, MountContext } from '../../src/geom/types';
import type { Suggestion } from '../../src/systems/types';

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
const candidate = (n: [number, number, number]): BackCandidate =>
  ({ source: 'hull', groupId: null, plane: { n, d: 0 }, score: 1, terms: {}, fit: 3, contactArea: 100, twinOf: null, padSuggested: false }) as unknown as BackCandidate;
const back = (over: Partial<BackState> = {}): BackState => ({ candidates: [candidate([0, -1, 0])], confidence: 1, chosen: 0, picked: null, confirmed: false, ...over });
const up: UpState = { candidates: [{ u: [0, 0, 1], score: 1, terms: {} as UpState['candidates'][number]['terms'] }], confidence: 1, chosen: 0, rollDeg: 0 };
const mount = {} as MountContext;
const suggestion = (label: string, key: string): Suggestion => ({ id: key, key, label, stability: 2, warnings: [], placement: {} }) as unknown as Suggestion;
const place = (n = 2): PlaceState => ({
  result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: Array.from({ length: n }, (_, i) => suggestion(`Card ${i + 1}`, `k${i}`)), failure: null },
  selected: 0,
  preview: { id: 'k0', mesh },
  build: null,
});
const with_ = (s: AppState, patch: Partial<AppState>): AppState => ({ ...s, ...patch });
const answered = (s: AppState, ...ids: Parameters<typeof answer>[1][]): AppState => ids.reduce((acc, id) => with_(acc, answer(acc, id)), s);

/** A state at Hangs confirmed, with layouts, on Skadis: Board, Model and Side answered by their primaries. */
const atUse = (): AppState => answered(with_(initialState, { phase: 'ready', model: model(), back: back({ confirmed: true }), up, mount, place: place() }), 'board', 'model', 'side');

describe('app/flow', () => {
  it('nine steps on Skadis; Use is skipped on slot boards, which have eight', () => {
    expect(stepsFor('skadis')).toEqual(STEP_IDS);
    expect(stepsFor('multiboard')).toEqual(['board', 'model', 'side', 'hangs', 'hooks', 'fit', 'print', 'review']);
    expect(stepsFor('opengrid')).not.toContain('use');
    const view = flowView(with_(initialState, { choice: { ...initialState.choice, system: 'multiboard' } }));
    expect(view.steps.map((s) => s.id)).not.toContain('use');
    expect(view.slots).toBe(true);
  });

  it('the active step is the first not done: Board, then Model, Side, Hangs, Use, Hooks, Fit, Print, Review', () => {
    expect(activeStepOf(initialState)).toBe('board');
    expect(activeStepOf(answered(initialState, 'board'))).toBe('model');
    // A drop answers nothing (owner decision 17): Board, then Model, wait for their primaries.
    expect(activeStepOf(with_(initialState, { phase: 'loading' }))).toBe('board');
    expect(activeStepOf(with_(initialState, { phase: 'ready', model: model() }))).toBe('board');
    expect(activeStepOf(answered(with_(initialState, { phase: 'ready', model: model() }), 'board'))).toBe('model');
    const ready = answered(with_(initialState, { phase: 'ready', model: model() }), 'board', 'model');
    expect(activeStepOf(ready)).toBe('side');
    expect(activeStepOf(with_(ready, { back: back() }))).toBe('side');
    expect(activeStepOf(answered(with_(ready, { back: back(), up }), 'side'))).toBe('hangs');
    let s = atUse();
    expect(activeStepOf(s)).toBe('use');
    // An answer picked waits for Continue.
    s = with_(s, { use: 'often' });
    expect(activeStepOf(s)).toBe('use');
    // So does a remembered one: it pre-fills the step and does not answer it (decision 17).
    expect(activeStepOf(with_(s, { remembered: { ...s.remembered, use: true } }))).toBe('use');
    expect(reachable('hooks', with_(s, { remembered: { ...s.remembered, use: true } }))).toBe(false);
    s = answered(s, 'use');
    expect(activeStepOf(s)).toBe('hooks');
    s = answered(s, 'hooks');
    expect(activeStepOf(s)).toBe('fit');
    s = answered(s, 'fit');
    expect(activeStepOf(s)).toBe('print');
    s = answered(s, 'print');
    expect(activeStepOf(s)).toBe('review');
    // Slot boards go from Hangs to Hooks.
    expect(activeStepOf(with_(atUse(), { choice: { ...initialState.choice, system: 'multiboard' } }))).toBe('hooks');
  });

  it('Model waits for Continue, which does not pass the size question; a load in flight is Model again', () => {
    const asked = model({ bbox: { min: [0, 0, 0], max: [3.9, 0.8, 2.4] }, unit: { applied: 'mm', declared: null, suggestion: { unit: 'inch', resultingMaxExtent: 100 } } as unknown as ModelData['unit'] });
    const s = answered(with_(initialState, { phase: 'ready', model: asked }), 'board');
    expect(activeStepOf(s)).toBe('model');
    // Continue does not pass the unit question.
    expect(activeStepOf(answered(s, 'model'))).toBe('model');
    expect(flowView(s).steps.find((x) => x.id === 'model')?.attention).toMatch(/real size/);
    // A model with no notice waits for Continue too (decision 17 supersedes "waits only with a notice").
    const plain = answered(with_(initialState, { phase: 'ready', model: model() }), 'board');
    expect(activeStepOf(plain)).toBe('model');
    expect(activeStepOf(answered(plain, 'model'))).toBe('side');
    const gaps = answered(with_(initialState, { phase: 'ready', model: model({ bodies: [{ name: 'a', triCount: 1, solid: false, included: true }] as ModelData['bodies'] }) }), 'board');
    expect(activeStepOf(gaps)).toBe('model');
    expect(activeStepOf(answered(gaps, 'model'))).toBe('side');
    expect(flowView(answered(gaps, 'model')).steps.find((x) => x.id === 'model')?.attention).toMatch(/gaps/);
    expect(activeStepOf(with_(atUse(), { phase: 'loading' }))).toBe('model');
  });

  it('Board has no value before a pick; a remembered board is Remembered and still asked (B1, owner decision 17)', () => {
    const board = (s: AppState) => flowView(s).steps.find((x) => x.id === 'board');
    expect(board(initialState)).toMatchObject({ status: 'active', value: null, mark: null });
    const back = with_(initialState, { choice: { ...initialState.choice, system: 'multiboard' }, remembered: { ...initialState.remembered, board: true } });
    expect(board(back)).toMatchObject({ status: 'active', value: 'Multiboard', mark: 'remembered' });
    expect(activeStepOf(back)).toBe('board');
    expect(board(answered(initialState, 'board'))).toMatchObject({ status: 'done', value: 'SKADIS', mark: 'you-chose' });
  });

  it('Model: the size rule measured against the board blocks the flow over its whole range, with the red dot (B1)', () => {
    const small = model({ bbox: { min: [0, 0, 0], max: [17, 5, 5] } });
    const attention = (s: AppState) => flowView(s).steps.find((x) => x.id === 'model')?.attention;
    // 17 mm: no question on Skadis (15 mm holes); on Multiboard (20 mm) Continue's answer does not pass it, though the
    // engine's own unit question (under 12 mm) is not asked.
    const on = (system: string, dismissed: AppState['dismissed'] = []) =>
      answered(with_(initialState, { phase: 'ready', model: small, dismissed, choice: { ...initialState.choice, system } }), 'board', 'model');
    expect(activeStepOf(on('skadis'))).toBe('side');
    expect(activeStepOf(on('multiboard'))).toBe('model');
    expect(activeStepOf(on('opengrid'))).toBe('model');
    expect(reachable('side', on('multiboard'))).toBe(false);
    expect(activeStepOf(on('multiboard', ['unit']))).toBe('side');
    expect(attention(with_(initialState, { phase: 'ready', model: small }))).toBeNull();
    expect(attention(with_(initialState, { phase: 'ready', model: small, choice: { ...initialState.choice, system: 'multiboard' } }))).toMatch(/real size/);
    expect(attention(with_(initialState, { phase: 'ready', model: small, dismissed: ['unit'], choice: { ...initialState.choice, system: 'multiboard' } }))).toBeNull();
  });

  it('Hooks with no layout that fits is not done, and has a red dot', () => {
    const s = answered(with_(atUse(), { use: 'light', place: place(0) }), 'use', 'hooks');
    expect(activeStepOf(s)).toBe('hooks');
    expect(flowView(s).steps.find((x) => x.id === 'hooks')?.attention).toBe('No layout fits this side.');
  });

  it('values and marks: chosen for you until the user acts, you chose or you confirmed after', () => {
    let s = atUse();
    let v = flowView(s);
    const step = (id: string) => v.steps.find((x) => x.id === id);
    // Nothing is picked for the user: Board has no value before its own button (B1; owner decision 17).
    expect(flowView(initialState).steps[0]).toMatchObject({ status: 'active', value: null, mark: null });
    expect(step('board')).toMatchObject({ status: 'done', value: 'SKADIS', mark: 'you-chose' });
    expect(step('model')).toMatchObject({ status: 'done', value: '100 mm wide', mark: null, attention: null });
    expect(step('side')).toMatchObject({ status: 'done', value: 'Suggested side', mark: 'you-confirmed' });
    expect(step('hangs')).toMatchObject({ status: 'done', value: 'As in your file', mark: 'you-confirmed' });
    expect(step('use')).toMatchObject({ status: 'active', value: null, mark: null });
    // Nothing is chosen before the user's pick (B3a).
    expect(step('hooks')).toMatchObject({ status: 'todo', value: null, mark: null });
    // Fit says untested in words until a test result is in (B4).
    expect(step('fit')).toMatchObject({ value: 'Normal · untested', mark: 'chosen-for-you', reason: 'the usual fit; not tested on your board' });
    expect(step('print')).toMatchObject({ value: null, mark: 'chosen-for-you' });
    expect(step('review')).toMatchObject({ value: '3MF', attention: null });
    s = answered(with_(s, { use: 'often', up: { ...up, rollDeg: 90 }, back: back({ confirmed: true, chosen: 'picked', picked: candidate([1, 0, 0]) }), orientation: 'on-side', layoutKind: 'k0' }), 'board', 'use', 'hooks');
    v = flowView(s);
    expect(step('board')).toMatchObject({ mark: 'you-chose' });
    expect(step('side')).toMatchObject({ value: 'The side you picked in the view', mark: 'you-chose' });
    expect(step('hangs')).toMatchObject({ value: 'Turned left', mark: 'you-chose' });
    expect(step('use')).toMatchObject({ value: 'Pulled often', mark: 'you-chose' });
    expect(step('hooks')).toMatchObject({ value: 'Card 1', mark: 'you-chose' });
    // Comparing again, or a drawn layout of another kind, is no pick.
    expect(flowView(with_(s, { comparePreview: 0 })).steps.find((x) => x.id === 'hooks')).toMatchObject({ value: null, mark: null });
    expect(flowView(with_(s, { layoutKind: 'k1' })).steps.find((x) => x.id === 'hooks')).toMatchObject({ value: null, mark: null });
    expect(step('print')).toMatchObject({ value: 'On its side', mark: 'you-chose' });
    // Side and Hangs say what the user sees and did, never an axis name: a listed side by its row's name, a turn by its button.
    const two = back({ confirmed: true, candidates: [candidate([0, -1, 0]), candidate([1, 0, 0])], chosen: 'picked', picked: candidate([1, 0, 0]) });
    const hangsOf = (rollDeg: number) => flowView(with_(s, { back: two, up: { ...up, rollDeg } })).steps.filter((x) => x.id === 'side' || x.id === 'hangs').map((x) => x.value);
    expect(hangsOf(0)).toEqual(['Side B', 'As in your file']);
    expect(hangsOf(-90)).toEqual(['Side B', 'Turned right']);
    expect(hangsOf(180)).toEqual(['Side B', 'Flipped']);
    expect(hangsOf(-180)).toEqual(['Side B', 'Flipped']);
    expect(hangsOf(37)).toEqual(['Side B', 'Turned']);
    for (const deg of [0, 90, -90, 180, 37]) for (const value of hangsOf(deg)) expect(value).not.toMatch(/[XYZ]\b|[+−-][XYZ]/);
    // Remembered values say so (A1, B1).
    v = flowView(with_(s, { remembered: { board: true, use: true, fit: false } }));
    expect(step('board')).toMatchObject({ mark: 'remembered' });
    expect(step('use')).toMatchObject({ mark: 'remembered' });
    // Slot fit on slot boards.
    v = flowView(with_(s, { choice: { ...s.choice, system: 'multiboard', slotPct: -1 } }));
    // A slot fit is named by its word (B4): −1.0 % is Snug.
    expect(step('fit')).toMatchObject({ value: 'Snug · untested', mark: 'you-chose' });
    // Spacing is named once set (owner decision 20), on Skadis and on slot boards, as the user's choice.
    v = flowView(with_(s, { spacing: 0.3 }));
    expect(step('fit')).toMatchObject({ value: 'Normal · untested · Spacing +0.3%', mark: 'you-chose', reason: null });
    v = flowView(with_(s, { spacing: -0.2, choice: { ...s.choice, system: 'multiboard', slotPct: 0 } }));
    expect(step('fit')).toMatchObject({ value: 'Normal · untested · Spacing −0.2%', mark: 'you-chose' });
    v = flowView(with_(s, { spacing: 0.3, choice: { ...s.choice, system: 'multiboard', slotPct: -1 } }));
    expect(step('fit')).toMatchObject({ value: 'Snug · untested · Spacing +0.3%', mark: 'you-chose' });
    // A tested fit with the narrower hooks and a Spacing: each named, in that order.
    const side = { ...place(), build: { ok: true, summary: { widthMargin: 0.4, spread: null, warnings: [], orientation: { auto: 'original', width: 4.5, widthAt: { original: 4.5, 'on-side': 4.5 - 0.4, 'as-hung': 4.5 }, plate: null } } } } as unknown as PlaceState;
    v = flowView(with_(s, { spacing: 0.3, orientation: 'on-side', place: side, fit: { word: 'loose', value: 4.5, testedOn: '2026-12-16', noBoard: false } }));
    expect(step('fit')).toMatchObject({ value: 'Loose · hooks 0.4 mm narrower · Spacing +0.3%', mark: 'you-chose', reason: 'tested 16 Dec on your SKADIS board' });
    // A failed build is a red dot on Review.
    v = flowView(with_(s, { place: { ...place(), build: { ok: false, error: { code: 'internal', message: 'x', recoverable: true } } } }));
    expect(step('review')?.attention).not.toBeNull();
  });

  it('reopen: a done step is shown while it can be reached; a todo step cannot be reached', () => {
    const s = atUse();
    expect(reachable('side', s)).toBe(true);
    expect(reachable('use', s)).toBe(true);
    expect(reachable('hooks', s)).toBe(false);
    expect(reachable('use', with_(s, { choice: { ...s.choice, system: 'multiboard' } }))).toBe(false);
    expect(flowView(with_(s, { flow: { ...s.flow, open: 'side' } })).shown).toBe('side');
    expect(flowView(with_(s, { flow: { ...s.flow, open: 'fit' } })).shown).toBe('use');
  });

  it('reconcile drops the side on a new side, not on a turn', () => {
    const s = atUse();
    const turned = reconcile(s, with_(s, { back: { ...s.back!, confirmed: false }, up: { ...up, rollDeg: 90 } }));
    expect(turned.flow.answered.side).toBe(true);
    const picked = reconcile(s, with_(s, { back: { ...s.back!, chosen: 'picked', picked: candidate([1, 0, 0]) } }));
    expect(picked.flow.answered.side).toBeUndefined();
    const analysed = reconcile(s, with_(s, { back: null }));
    expect(analysed.flow.answered.side).toBeUndefined();
  });

  it('reconcile drops an answer whose ground changed with every answer after it; the values stay as pre-fills', () => {
    const s = answered(with_(atUse(), { use: 'often' }), 'use', 'hooks', 'fit', 'print');
    // An unconfirmed pose: Hangs asks again, and every step after it.
    const unconfirmed = reconcile(s, with_(s, { back: { ...s.back!, confirmed: false } }));
    expect(unconfirmed.flow.answered).toEqual({ board: true, model: true, side: true });
    expect(unconfirmed.use).toBe('often');
    const board = reconcile(s, with_(s, { choice: { ...s.choice, system: 'multiboard' } }));
    expect(board.flow.answered).toEqual({ board: true, model: true, side: true, use: true });
    const fit = reconcile(s, with_(s, { choice: { ...s.choice, slotPct: 1 } }));
    expect(fit).toEqual(with_(s, { choice: { ...s.choice, slotPct: 1 } }));
    const newMesh = reconcile(s, with_(s, { model: model({ mesh: { positions: new Float32Array(), indices: new Uint32Array() } }) }));
    expect(newMesh.flow.answered).toEqual({ board: true });
    expect(newMesh.use).toBe('often');
    // An answer the update took away (the controller's Hooks when a re-run loses the chosen layout) takes the later
    // ones with it: the flow goes to Hooks, then Fit, never straight to Review.
    const lost = reconcile(s, with_(s, unanswer(s, 'hooks')));
    expect(lost.flow.answered).toEqual({ board: true, model: true, side: true, use: true });
    expect(activeStepOf(lost)).toBe('hooks');
    expect(activeStepOf(answered(lost, 'hooks'))).toBe('fit');
  });

  it('no automatic action answers a step; each primary moves the active step exactly one on (owner decision 17)', () => {
    // Everything the app does on its own: a file read, a side found, a pose, layouts found and drawn, a build, values
    // pre-filled (a remembered board, use and fit) — and no primary pressed.
    const auto = with_(initialState, {
      phase: 'ready',
      model: model(),
      back: back(),
      up,
      mount,
      place: { ...place(), build: { ok: true } as unknown as PlaceState['build'] },
      use: 'often',
      remembered: { board: true, use: true, fit: true },
    });
    expect(activeStepOf(auto)).toBe('board');
    expect(reconcile(initialState, auto).flow.answered).toEqual({});
    // Hangs is the confirmed pose, set by its primary ("Yes, this way"); the rest by answer().
    let s = auto;
    const order: string[] = [];
    for (const id of ['board', 'model', 'side', 'hangs', 'use', 'hooks', 'fit', 'print'] as const) {
      expect(activeStepOf(s)).toBe(id);
      s = id === 'hangs' ? with_(s, { back: { ...s.back!, confirmed: true } }) : answered(s, id);
      order.push(activeStepOf(s));
    }
    expect(order).toEqual(['model', 'side', 'hangs', 'use', 'hooks', 'fit', 'print', 'review']);
  });

  it('reconcile closes a reopened step that can no longer be reached, and returns the state itself when nothing changes', () => {
    const s = answered(with_(atUse(), { use: 'often' }), 'use');
    const open = with_(s, { flow: { ...s.flow, open: 'use' } });
    const next = with_(open, { phase: 'loading' });
    expect(reconcile(open, next).flow.open).toBeNull();
    const same = with_(open, { exportFormat: 'stl' });
    expect(reconcile(open, same)).toBe(same);
    expect(unanswer(s, 'use').flow.answered.use).toBeUndefined();
  });
});
