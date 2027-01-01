// B6: what a change of an earlier answer does to the later ones (`flow.reconcile`'s note, `AppState.kept`), one case
// per earlier answer a user can change, and what the flow's view says of it (`flowView`; GF26: nothing at `/` reads
// its per-step marks since GF1).
import { describe, expect, it } from 'vitest';
import { activeStepOf, answer, editsRemoved, flowView, reconcile, unanswer } from '../../src/app/flow';
import { initialState, type AppState, type BackState, type FitState, type PlaceState, type StepId, type UpState } from '../../src/app/store';
import type { BackCandidate, ModelData, MountContext } from '../../src/geom/types';
import type { Placement, Suggestion } from '../../src/systems/types';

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
const candidate = (n: [number, number, number], contactArea = 100): BackCandidate =>
  ({ source: 'hull', groupId: null, plane: { n, d: 0 }, score: 1, terms: {}, fit: 3, contactArea, twinOf: null, padSuggested: false }) as unknown as BackCandidate;
const candidates = [candidate([0, -1, 0]), candidate([1, 0, 0], 40), candidate([0, 0, -1], 30)];
const back = (over: Partial<BackState> = {}): BackState => ({ candidates, confidence: 1, chosen: 0, picked: null, confirmed: true, ...over });
const upOf = (u: [number, number, number], rollDeg = 0): UpState => ({ candidates: [{ u, score: 1, terms: {} as UpState['candidates'][number]['terms'] }], confidence: 1, chosen: 0, rollDeg });
const mount = {} as MountContext;
const suggestion = (key: string, placement: Partial<Placement> = {}): Suggestion => ({ id: key, key, label: `Layout ${key}`, stability: 2, warnings: [], placement }) as unknown as Suggestion;
const place = (keys: string[] = ['k0', 'k1'], selected = 0): PlaceState => ({
  result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: keys.map((k) => suggestion(k)), failure: null },
  selected,
  preview: { id: keys[selected] ?? '', mesh },
  build: null,
});
const with_ = (s: AppState, patch: Partial<AppState>): AppState => ({ ...s, ...patch });
const answered = (s: AppState, ...ids: StepId[]): AppState => ids.reduce((acc, id) => with_(acc, answer(acc, id)), s);
const loose: FitState = { word: 'loose', value: 4.5, testedOn: null, noBoard: false };

/** Every step answered on Skadis: at Review, with the layout `k0` picked, a Loose fit and the print on its side. */
const atReview = (): AppState =>
  answered(
    with_(initialState, { phase: 'ready', model: model(), back: back(), up: upOf([0, 0, 1]), mount, place: place(), use: 'often', layoutKind: 'k0', fit: loose, orientation: 'on-side' }),
    'board',
    'model',
    'side',
    'use',
    'hooks',
    'fit',
    'print',
  );
/** `patch` set on `s`, through the store's reconcile. */
const set = (s: AppState, patch: Partial<AppState>): AppState => reconcile(s, with_(s, patch));
const step = (s: AppState, id: StepId) => {
  const found = flowView(s).steps.find((st) => st.id === id);
  if (!found) throw new Error(`no step ${id}`);
  return found;
};
const multiboard = { ...initialState.choice, system: 'multiboard' };
const slotPlace = (): PlaceState => ({
  result: { connectorId: 'multiboard.plate', attach: 'backer', suggestions: [suggestion('s0', { attach: 'backer' })], failure: null },
  selected: 0,
  preview: { id: 's0', mesh },
  build: null,
});

describe('kept answers (B6)', () => {
  it('nothing changed: no note, and the state itself comes back (Review, Change, Back to the review)', () => {
    const s = atReview();
    expect(s.kept).toBeNull();
    const open = with_(s, { flow: { ...s.flow, open: 'side', returnTo: 'review' } });
    expect(reconcile(s, open)).toBe(open);
    const closed = with_(open, { flow: { ...open.flow, open: null, returnTo: null } });
    expect(reconcile(open, closed)).toBe(closed);
    expect(flowView(closed).steps.every((st) => !st.kept && st.asked === null && st.changed.length === 0)).toBe(true);
  });

  it('board: the model, side, pose and print position are kept; Hooks, Fit and Print ask again; the fit is the new board’s own', () => {
    const s = atReview();
    let next = set(s, { choice: multiboard, place: null });
    expect(next.flow.answered).toEqual({ board: true, model: true, side: true, use: true });
    expect(next.kept).toEqual({ after: 'board', kept: ['side', 'hangs', 'hooks', 'print'], checked: ['fit'], removedHooks: 0 });
    expect(activeStepOf(next)).toBe('hooks');
    // Nothing the user chose changed value in the store: the position, the Spacing, the layout kind and the use stay.
    expect([next.orientation, next.spacing, next.layoutKind, next.use]).toEqual(['on-side', 0, 'k0', 'often']);
    // The step list: the kept steps say so with their mark while a step still waits.
    expect(step(next, 'side')).toMatchObject({ status: 'done', mark: 'you-confirmed', kept: true, asked: null });
    expect(step(next, 'hangs')).toMatchObject({ status: 'done', kept: true });
    expect(step(next, 'print')).toMatchObject({ status: 'todo', value: 'On its side', mark: 'you-chose', kept: true });
    expect(step(next, 'board').kept).toBe(false);
    // The layouts are being found: Hooks says why it asks; the kind is not known to be gone yet.
    expect(step(next, 'hooks').asked).toBe('You changed the board, so check this again.');
    // The controller brings the new board's fit (here none stored: Normal, untested) and the new layouts.
    next = set(next, { fit: null });
    expect(next.kept?.checked).toEqual(['fit']);
    next = set(next, { place: slotPlace() });
    expect(next.kept).toEqual({ after: 'board', kept: ['side', 'hangs', 'print'], checked: ['fit', 'hooks'], removedHooks: 0 });
    expect(step(next, 'hooks')).toMatchObject({ kept: false, asked: 'You changed the board, so check this again. Your pick could not be kept.' });
    expect(step(next, 'fit').asked).toBe('You changed the board, so check this again. Each board keeps its own fit: this is the one for Multiboard.');
    expect(step(next, 'print').asked).toBe('You changed the board, so check this again. Your answer is kept: On its side.');
    // Each asks until its own primary: answered, the line goes; with nothing waiting, so do the Kept marks.
    next = answered(set(next, { layoutKind: 'slots' }), 'hooks');
    expect(step(next, 'hooks').asked).toBeNull();
    expect(activeStepOf(next)).toBe('fit');
    next = answered(next, 'fit', 'print');
    expect(activeStepOf(next)).toBe('review');
    expect(flowView(next).steps.every((st) => !st.kept && st.asked === null)).toBe(true);
  });

  it('board, slot board to slot board: the picked kind stands on the new board and Slots asks again with it', () => {
    let s = with_(atReview(), { choice: multiboard, place: slotPlace(), layoutKind: 'slots', fit: null });
    s = with_(s, { flow: { ...s.flow, answered: { board: true, model: true, side: true, hooks: true, fit: true, print: true } } });
    let next = set(s, { choice: { ...multiboard, system: 'opengrid' }, place: null });
    next = set(next, { place: slotPlace() });
    expect(next.kept).toEqual({ after: 'board', kept: ['side', 'hangs', 'hooks', 'print'], checked: ['fit'], removedHooks: 0 });
    expect(step(next, 'hooks')).toMatchObject({ kept: true, asked: 'You changed the board, so check this again. Your answer is kept: Slots on a backing plate.' });
  });

  it('model, another file: its side, pose and layout are new; the use, fit and print position are kept and ask again', () => {
    const s = atReview();
    const loading = set(s, { phase: 'loading' });
    expect(loading.kept).toBeNull();
    const next = set(loading, { phase: 'ready', model: model({ mesh: { positions: new Float32Array(), indices: new Uint32Array() } }), back: null, up: null, mount: null, place: null });
    expect(next.flow.answered).toEqual({ board: true });
    expect(next.kept).toEqual({ after: 'model', kept: ['use', 'fit', 'print'], checked: [], removedHooks: 0 });
    expect(step(next, 'use')).toMatchObject({ value: 'Pulled often', kept: true, asked: 'You changed the model, so check this again. Your answer is kept: Pulled often.' });
    expect(step(next, 'fit').asked).toBe('You changed the model, so check this again. Your answer is kept: Loose · untested.');
    expect(step(next, 'side').asked).toBeNull();
    expect(flowView(next).steps.flatMap((st) => st.changed)).toEqual([]);
  });

  it('model, its unit or size: Side, Hangs and Hooks ask again and say why; the use, fit and print position are kept', () => {
    const s = with_(atReview(), { hookEdit: { placement: { items: [{ site: [0, 0], role: 'primary', user: true }] } as unknown as Placement, selected: null, moving: false } });
    const next = set(s, { model: model({ mesh: { positions: new Float32Array(), indices: new Uint32Array() } }), back: null, up: null, mount: null, place: null });
    expect(next.kept).toEqual({ after: 'model', kept: ['use', 'fit', 'print'], checked: ['side', 'hangs', 'hooks'], removedHooks: 0 });
    const analysed = set(next, { back: back({ confirmed: false }), up: upOf([0, 0, 1]), mount });
    expect(analysed.kept).toBe(next.kept);
    expect(step(analysed, 'side').asked).toBe('You changed the model, so check this again.');
    expect(step(analysed, 'hooks').asked).toBe('You changed the model, so check this again. Your pick could not be kept.');
  });

  it('model, a body left out: the same mesh, so the layout kind is kept with the use, fit and print position', () => {
    const s = atReview();
    const next = set(s, { back: null, up: null, mount: null, place: null });
    expect(next.flow.answered).toEqual({ board: true, model: true });
    expect(next.kept).toEqual({ after: 'model', kept: ['use', 'hooks', 'fit', 'print'], checked: ['side', 'hangs'], removedHooks: 0 });
  });

  it('side: the top that still lies in the new side is kept; the later steps ask again with their values', () => {
    const s = atReview();
    const picked = candidates[1] as BackCandidate;
    // The old top, +Z, lies in the new side (normal +X): kept.
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    expect(next.flow.answered).toEqual({ board: true, model: true });
    expect(next.kept).toEqual({ after: 'side', kept: ['hangs', 'use', 'hooks', 'fit', 'print'], checked: [], removedHooks: 0 });
    expect(activeStepOf(next)).toBe('side');
    expect(step(next, 'side')).toMatchObject({ kept: false, asked: null });
    expect(step(next, 'hangs')).toMatchObject({ value: 'As in your file', kept: true, asked: 'You changed the side, so check this again. Your answer is kept: As in your file.' });
    expect(step(next, 'fit')).toMatchObject({ value: 'Loose · untested', mark: 'you-chose', kept: true });
    // Side, then Hangs, by their own primaries; the layouts come back with the picked kind chosen.
    next = set(answered(next, 'side'), { back: { ...(next.back as BackState), confirmed: true } });
    expect(step(next, 'hangs').asked).toBeNull();
    expect(activeStepOf(next)).toBe('use');
    next = set(next, { place: place(['k1', 'k0'], 1) });
    expect(next.kept?.kept).toContain('hooks');
    next = answered(next, 'use');
    expect(step(next, 'hooks')).toMatchObject({ value: 'Layout k0', kept: true, asked: 'You changed the side, so check this again. Your answer is kept: Layout k0.' });
    expect(flowView(next).steps.flatMap((st) => st.changed)).toEqual([]);
  });

  it('side: a top that points out of the new side is chosen again, said at Hangs and on Review; the layout kind that is gone, at Hooks', () => {
    const s = with_(atReview(), {
      up: upOf([1, 0, 0]),
      hookEdit: { placement: { items: [{ site: [0, 0], role: 'primary', user: true }, { site: [1, 0], role: 'primary' }, { site: [2, 0], role: 'primary', user: true }] } as unknown as Placement, selected: null, moving: false },
    });
    const picked = candidates[1] as BackCandidate;
    // The old top, +X, is the new side's own normal: the analysis's top (+Z) takes its place.
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    expect(next.kept).toEqual({ after: 'side', kept: ['use', 'hooks', 'fit', 'print'], checked: ['hangs'], removedHooks: 2 });
    expect(step(next, 'hangs')).toMatchObject({ kept: false, mark: 'chosen-for-you', asked: 'You changed the side, so check this again. The old top cannot be the top on this side, so skadify chose a new one.' });
    // The hook editor takes the edit away (its own line says so on screen); the kind is not among the new layouts.
    next = set(next, { hookEdit: null });
    next = set(answered(next, 'side'), { back: { ...(next.back as BackState), confirmed: true } });
    next = set(next, { place: place(['k7', 'k8']) });
    expect(next.kept).toEqual({ after: 'side', kept: ['use', 'fit', 'print'], checked: ['hangs', 'hooks'], removedHooks: 2 });
    next = answered(next, 'use');
    expect(step(next, 'hooks').asked).toBe('You changed the side, so check this again. Your pick could not be kept.');
    next = answered(set(next, { layoutKind: 'k7' }), 'hooks', 'fit', 'print');
    expect(flowView(next).steps.every((st) => st.asked === null)).toBe(true);
  });

  it('hangs, a turn: Use, Hooks, Fit and Print ask again with their values; a hand edit goes with the pose', () => {
    const s = with_(atReview(), { hookEdit: { placement: { items: [{ site: [0, 0], role: 'primary', user: true }] } as unknown as Placement, selected: null, moving: false } });
    const next = set(s, { back: back({ confirmed: false }), up: upOf([0, 0, 1], 90), mount: {} as MountContext, place: null });
    expect(next.flow.answered).toEqual({ board: true, model: true, side: true });
    expect(next.kept).toEqual({ after: 'hangs', kept: ['use', 'hooks', 'fit', 'print'], checked: [], removedHooks: 1 });
    expect(step(next, 'hangs')).toMatchObject({ value: 'Turned left', mark: 'you-chose', kept: false, asked: null });
    expect(step(next, 'use').asked).toBe('You changed how it hangs, so check this again. Your answer is kept: Pulled often.');
    expect(step(next, 'hooks').changed).toEqual(['You changed how it hangs, so your own changes to the hooks were removed.']);
  });

  it('use, Spacing, the print position, the narrower hooks: nothing later is dropped, so there is no note', () => {
    const s = atReview();
    for (const patch of [{ use: 'rarely' }, { spacing: 0.3 }, { orientation: 'as-hung' }, { narrower: true }] as Partial<AppState>[]) {
      const next = set(s, patch);
      expect(next.flow.answered).toEqual(s.flow.answered);
      expect(next.kept).toBeNull();
    }
  });

  it('hooks, compared again or edited by hand: Fit and Print ask again with their values', () => {
    const s = atReview();
    let next = set(s, { comparePreview: 0, ...unanswer(s, 'hooks') });
    expect(next.flow.answered).toEqual({ board: true, model: true, side: true, use: true });
    expect(next.kept).toEqual({ after: 'hooks', kept: ['fit', 'print'], checked: [], removedHooks: 0 });
    expect(step(next, 'hooks').asked).toBeNull();
    next = answered(set(next, { comparePreview: null, layoutKind: 'k1', place: place(['k0', 'k1'], 1) }), 'hooks');
    expect(step(next, 'fit').asked).toBe('The hooks changed, so check this again. Your answer is kept: Loose · untested.');
    // A hand edit of an answered Hooks takes its answer back the same way.
    const edited = set(s, { hookEdit: { placement: {} as Placement, selected: null, moving: false }, ...unanswer(s, 'hooks') });
    expect(edited.kept).toEqual({ after: 'hooks', kept: ['fit', 'print'], checked: [], removedHooks: 0 });
  });

  it('fit: the layouts found again keep the confirmed layout; where it is gone Hooks asks again and says why', () => {
    const s = atReview();
    // A fit picked on a reopened Fit: the layouts are found again, and nothing is asked while that runs.
    const refit = set(s, { fit: { ...loose, word: 'snug', value: 4.65 }, place: null });
    expect(refit.flow.answered).toEqual(s.flow.answered);
    expect(refit.kept).toBeNull();
    // The same layout is among the new ones: every answer stands.
    expect(set(refit, { place: place() }).kept).toBeNull();
    // It is gone, and the kind with it (the controller un-answers Hooks with the new layouts).
    const gone = set(refit, { place: place(['k5']), ...unanswer(refit, 'hooks') });
    expect(gone.kept).toEqual({ after: 'hooks', kept: ['fit', 'print'], checked: ['hooks'], removedHooks: 0 });
    expect(step(gone, 'hooks').asked).toBe('skadify placed the hooks again, so check this again. Your pick could not be kept.');
    // The kind is still there (the controller chooses it): Hooks asks again with it.
    const same = set(refit, { place: place(['k9', 'k0'], 1), ...unanswer(refit, 'hooks') });
    expect(same.kept).toEqual({ after: 'hooks', kept: ['hooks', 'fit', 'print'], checked: [], removedHooks: 0 });
    expect(step(same, 'hooks').asked).toBe('skadify placed the hooks again, so check this again. Your answer is kept: Layout k0.');
  });

  it('fit, set by a fit test opened from Model or Board: Print asks again with its position', () => {
    const s = atReview();
    const next = set(s, { fit: { ...loose, word: 'snug', value: 4.65, testedOn: '2026-12-17' }, place: null, ...unanswer(s, 'fit') });
    expect(next.kept).toEqual({ after: 'fit', kept: ['print'], checked: [], removedHooks: 0 });
    expect(step(next, 'fit').asked).toBeNull();
    expect(step(next, 'print').asked).toBe('The fit changed, so check this again. Your answer is kept: On its side.');
  });

  it('a kept value the user changes while it waits is theirs: no longer said to be kept', () => {
    const s = atReview();
    const picked = candidates[1] as BackCandidate;
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    next = set(next, { orientation: 'as-hung' });
    expect(next.kept?.kept).toEqual(['hangs', 'use', 'hooks', 'fit']);
    expect(step(next, 'print')).toMatchObject({ value: 'As it hangs', kept: false, asked: null });
    next = set(next, { up: upOf([0, 0, 1], 180) });
    next = set(next, { use: 'light' });
    next = set(next, { fit: null });
    expect(next.kept?.kept).toEqual(['hooks']);
    // Nothing of the note moves on an update that touches none of it.
    const same = with_(next, { busy: null });
    expect(reconcile(next, same)).toBe(same);
  });

  it('another side picked while Side still waits: the top is checked again, and a top lost before is not said to be kept', () => {
    const s = atReview();
    let next = set(s, { back: back({ chosen: 'picked', picked: candidates[1] as BackCandidate, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    expect(next.kept?.kept).toContain('hangs');
    // The third side's normal is the old top: the top is chosen again.
    next = set(next, { back: back({ chosen: 'picked', picked: candidates[2] as BackCandidate, confirmed: false }), up: upOf([1, 0, 0]), mount: {} as MountContext });
    expect(next.kept).toEqual({ after: 'side', kept: ['use', 'hooks', 'fit', 'print'], checked: ['hangs'], removedHooks: 0 });
    // Back on a side the first top lies in: it is still not the user's own.
    next = set(next, { back: back({ chosen: 'picked', picked: candidates[1] as BackCandidate, confirmed: false }), up: upOf([1, 0, 0]), mount: {} as MountContext });
    expect(next.kept?.checked).toEqual(['hangs']);
  });

  it('a later change starts a new note: a step answered again since is the user’s, and kept', () => {
    const s = atReview();
    let next = set(s, { choice: multiboard, place: null });
    next = set(set(next, { fit: null }), { place: slotPlace() });
    next = answered(set(next, { layoutKind: 'slots' }), 'hooks', 'fit', 'print');
    expect(step(next, 'fit').changed).toHaveLength(1);
    next = set(next, { comparePreview: 0, ...unanswer(next, 'hooks') });
    expect(next.kept).toEqual({ after: 'hooks', kept: ['fit', 'print'], checked: [], removedHooks: 0 });
  });

  it('a second change while steps still wait carries them: what the first change asked is still said', () => {
    const s = atReview();
    let next = set(s, { choice: multiboard, place: null });
    next = set(next, { fit: null });
    const picked = candidates[1] as BackCandidate;
    next = set(next, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    expect(next.kept).toEqual({ after: 'side', kept: ['hangs', 'hooks', 'print'], checked: ['fit'], removedHooks: 0 });
    expect(step(next, 'fit').asked).toBe('You changed the side, so check this again. Each board keeps its own fit: this is the one for Multiboard.');
  });

  it('a board changed while the side’s change still waits: the note is the board’s, and Fit says whose fit it is', () => {
    const s = atReview();
    const picked = candidates[1] as BackCandidate;
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    expect(next.kept?.after).toBe('side');
    // Every later answer already waits, so this update drops none: it is a change all the same.
    next = set(next, { choice: multiboard, fit: null });
    expect(next.kept).toEqual({ after: 'board', kept: ['hangs', 'hooks', 'print'], checked: ['fit'], removedHooks: 0 });
    expect(step(next, 'fit').asked).toBe('You changed the board, so check this again. Each board keeps its own fit: this is the one for Multiboard.');
    expect(step(next, 'fit').changed).toEqual(['You changed the board. Each board keeps its own fit: this is the one for Multiboard.']);
    // The layout kind that the new board does not have is the board's doing, not the side's.
    next = set(answered(next, 'side'), { back: { ...(next.back as BackState), confirmed: true }, mount: {} as MountContext });
    next = set(next, { place: slotPlace() });
    expect(step(next, 'hooks').asked).toBe('You changed the board, so check this again. Your pick could not be kept.');
  });

  it('another file read while an older change still waits: its notes go with the old model', () => {
    const s = atReview();
    const picked = candidates[1] as BackCandidate;
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    // Model reopened and un-answered by the file being read; then the new mesh arrives with nothing left to drop.
    next = set(next, { phase: 'loading', ...unanswer(next, 'model') });
    next = set(next, { phase: 'ready', model: model({ mesh: { positions: new Float32Array(), indices: new Uint32Array() } }), back: null, up: null, mount: null, place: null });
    expect(next.kept).toBeNull();
    expect(flowView(next).steps.every((st) => st.asked === null && st.changed.length === 0)).toBe(true);
  });

  it('a hand edit that only took hooks away is an edit: a side, a turn or a board that removes it says so', () => {
    const removalOnly = { placement: { items: [{ site: [0, 0], role: 'primary' }] } as unknown as Placement, selected: null, moving: false };
    const s = with_(atReview(), { hookEdit: removalOnly });
    const turned = set(s, { back: back({ confirmed: false }), up: upOf([0, 0, 1], 90), mount: {} as MountContext, place: null });
    expect(turned.kept?.removedHooks).toBe(1);
    expect(step(turned, 'hooks').changed).toEqual(['You changed how it hangs, so your own changes to the hooks were removed.']);
    expect(set(s, { choice: multiboard, place: null }).kept?.removedHooks).toBe(1);
    // A hook merely selected is no edit: the placement is the picked layout's own.
    const base = atReview();
    const own = (base.place?.result.suggestions[0] as Suggestion).placement;
    (own as { items: unknown[] }).items = [{ site: [0, 0], role: 'primary' }];
    const selected = with_(base, { hookEdit: { placement: own, selected: [0, 0], moving: false } });
    expect(set(selected, { back: back({ confirmed: false }), up: upOf([0, 0, 1], 90), mount: {} as MountContext, place: null }).kept?.removedHooks).toBe(0);
  });

  it('an edit the hook editor takes away on the same mount (the layouts found again) is carried onto Review', () => {
    const edit = { placement: { items: [{ site: [0, 0], role: 'primary', user: true }] } as unknown as Placement, selected: null, moving: false };
    const s = with_(atReview(), { hookEdit: edit });
    // A fit set on a reopened Fit: the layouts are found again on the same mount, and the edit fits none of them.
    let next = set(s, { fit: { ...loose, word: 'snug', value: 4.65 }, place: null });
    next = set(next, { place: place(['k0', 'k1']) });
    expect(next.kept).toBeNull();
    // The editor's update: the edit goes, Hooks is asked again, and the note says what was removed.
    next = set(next, { hookEdit: null, ...unanswer(next, 'hooks'), ...editsRemoved(next) });
    expect(next.kept).toEqual({ after: 'hooks', kept: ['fit', 'print'], checked: [], removedHooks: 1 });
    next = answered(next, 'hooks', 'fit', 'print');
    expect(flowView(next).active).toBe('review');
    // With Hooks already waiting under a live note, the removal joins that note; an answered-through note is left be.
    const waiting = set(s, { back: back({ confirmed: false }), up: upOf([0, 0, 1], 90), mount: {} as MountContext, place: null });
    expect(editsRemoved(with_(waiting, { hookEdit: edit })).kept).toMatchObject({ after: 'hangs', removedHooks: 1 });
    const through = with_(atReview(), { kept: { after: 'side', kept: ['use'], checked: [], removedHooks: 0 }, hookEdit: edit });
    expect(editsRemoved(through).kept).toEqual({ after: 'hooks', kept: [], checked: [], removedHooks: 1 });
  });

  it('the hooks narrowed for the print position are skadify’s, not an answer: the step’s value names them, the line that says the answer is kept does not', () => {
    const s = atReview();
    const picked = candidates[1] as BackCandidate;
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    next = set(answered(next, 'side'), { back: { ...(next.back as BackState), confirmed: true } });
    const summary = { widthMargin: 0.4, spread: null, warnings: [], orientation: { auto: 'original', width: 4.5, widthAt: { original: 4.5, 'on-side': 4.5 - 0.4, 'as-hung': 4.5 }, plate: null, supports: { original: null, 'on-side': null, 'as-hung': null } } };
    next = set(next, { place: { ...place(['k0', 'k1']), build: { ok: true, summary } } as unknown as PlaceState });
    const fit = step(answered(next, 'use', 'hooks'), 'fit');
    expect(fit.value).toBe('Loose · untested · hooks 0.4 mm narrower');
    expect(fit.asked).toBe('You changed the side, so check this again. Your answer is kept: Loose · untested.');
    expect(fit).not.toHaveProperty('answer');
  });

  it('while a kept value waits, an edit of the hooks or a Spacing makes it the user’s own', () => {
    const s = atReview();
    const picked = candidates[1] as BackCandidate;
    let next = set(s, { back: back({ chosen: 'picked', picked, confirmed: false }), up: upOf([0, 0, 1]), mount: {} as MountContext, place: null });
    next = set(answered(next, 'side'), { back: { ...(next.back as BackState), confirmed: true } });
    next = set(next, { place: place(['k0', 'k1']) });
    expect(next.kept?.kept).toEqual(['hangs', 'use', 'hooks', 'fit', 'print']);
    expect(step(answered(next, 'use', 'hooks', 'fit'), 'print').asked).toBe('You changed the side, so check this again. Your answer is kept: On its side.');
    expect(set(next, { spacing: 0.3 }).kept?.kept).toEqual(['hangs', 'use', 'hooks', 'print']);
    const edited = set(next, { hookEdit: { placement: { items: [] } as unknown as Placement, selected: null, moving: false } });
    expect(edited.kept?.kept).toEqual(['hangs', 'use', 'fit', 'print']);
    expect(step(answered(edited, 'use'), 'hooks')).toMatchObject({ kept: false, asked: null });
  });
});
