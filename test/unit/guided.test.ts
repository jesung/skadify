import { describe, expect, it } from 'vitest';
import { answer, flowView } from '../../src/app/flow';
import { autoLayout, autoPick, autoStep, guidedDrawer, guidedScreen } from '../../src/app/guided';
import { autoReason, narrowedWidth } from '../../src/app/guidedLater';
import { mm } from '../../src/app/copy/fitWords';
import { SIDEWAYS, sidewaysBuilt } from '../../src/app/copy/sideways';
import { initialState, type AppState, type BackState, type PlaceState, type UpState } from '../../src/app/store';
import type { BackCandidate, ModelData, MountContext } from '../../src/geom/types';
import type { Suggestion } from '../../src/systems/types';

const mesh = { positions: new Float32Array(), indices: new Uint32Array() };
const model = {
  format: 'stl',
  mesh,
  bbox: { min: [0, 0, 0], max: [100, 20, 60] },
  unit: { applied: 'mm', declared: null, suggestion: null },
  bodies: [{ name: 'a', triCount: 12, solid: true, included: true }],
  proxy: null,
  notes: [],
} as unknown as ModelData;
const candidate = { source: 'hull', groupId: null, plane: { n: [0, -1, 0], d: 0 }, score: 1, terms: {}, fit: 3, contactArea: 100, twinOf: null, padSuggested: false } as unknown as BackCandidate;
const back = (over: Partial<BackState> = {}): BackState => ({ candidates: [candidate], confidence: 1, chosen: 0, picked: null, confirmed: false, ...over });
const up: UpState = { candidates: [{ u: [0, 0, 1], score: 1, terms: {} as UpState['candidates'][number]['terms'] }], confidence: 1, chosen: 0, rollDeg: 0 };
const mount = {} as MountContext;
const suggestion = (style: string, lockFree?: number): Suggestion =>
  ({ id: style, key: style, label: style, style, stability: 2, warnings: [], placement: { attach: 'fused' }, ...(lockFree !== undefined ? { lockFree } : {}) }) as unknown as Suggestion;
const place = (...styles: string[]): PlaceState => ({
  result: { connectorId: 'skadis.hook', attach: 'fused', suggestions: styles.map(suggestion), failure: null },
  selected: 0,
  preview: null,
  build: null,
});
const with_ = (s: AppState, patch: Partial<AppState>): AppState => ({ ...s, ...patch });
const answered = (s: AppState, ...ids: Parameters<typeof answer>[1][]): AppState => ids.reduce((acc, id) => with_(acc, answer(acc, id)), s);
const flags = { fixing: false, manual: false };
const screen = (s: AppState): string => guidedScreen(s, flowView(s), flags);
const auto = (s: AppState) => autoStep(s, flowView(s), flags);

describe('app/guided', () => {
  it('picks the layout the Use answer suggests, else the engine’s first', () => {
    const { result } = place('top', 'hook-tab', 'balanced');
    expect(autoLayout(result, 'rarely')).toBe(2);
    expect(autoLayout(result, 'light')).toBe(0);
    expect(autoLayout(result, 'unsure')).toBe(0);
    expect(autoLayout(result, null)).toBe(0);
    expect(autoLayout(place('top').result, 'often')).toBe(0);
    expect(autoReason(suggestion('balanced'), 'rarely')).not.toBeNull();
    expect(autoReason(suggestion('top'), 'rarely')).toBeNull();
  });

  it('often → Balanced (GF14): its reason names a lock plug, so it shows only while the top hooks leave room for one', () => {
    // No Lock-plug ready card any more (owner decision 57): 'often' picks Balanced, room or not.
    const { result } = place('top', 'hook-tab', 'balanced');
    expect(autoLayout(result, 'often')).toBe(2);
    expect(autoReason(suggestion('balanced', 5), 'often')).toBe('only a lock plug stops it lifting off when you pull things out');
    expect(autoReason(suggestion('balanced'), 'often')).toBeNull();
    expect(autoReason(suggestion('top', 5), 'often')).toBeNull();
    // The other answers' reasons name no plug: room does not matter to them.
    expect(autoReason(suggestion('balanced'), 'rarely')).toBe('steady, but it lifts off if pulled straight up');
  });

  it('skadify’s pick is autoLayout’s, whether or not its reason applies (GF14)', () => {
    // Top hooks only, then Balanced without room: 'often' picks Balanced, which has no reason to show; the old rule
    // (the first suggestion with a reason, else the first) named Top hooks only.
    const top = suggestion('top', 5);
    const balanced = suggestion('balanced');
    const result = { connectorId: 'skadis.hook', attach: 'fused' as const, suggestions: [top, balanced], failure: null };
    expect(autoPick(result, 'often')).toBe(balanced);
    expect(autoReason(balanced, 'often')).toBeNull();
    expect(autoPick(result, 'light')).toBe(top);
    expect(autoPick(result, 'unsure')).toBe(top);
    expect(autoPick({ ...result, suggestions: [] }, 'often')).toBeUndefined();
  });

  it('asks the board first, then for a file, and answers Model and Side by itself', () => {
    expect(screen(initialState)).toBe('board');
    expect(auto(initialState)).toBeNull();
    const picked = answered(initialState, 'board');
    expect(screen(picked)).toBe('drop');
    expect(screen(with_(picked, { phase: 'loading' }))).toBe('reading');
    const read = with_(picked, { phase: 'ready', model });
    expect(auto(read)).toEqual({ do: 'model' });
    // A notice about the file (gaps in a body) is Model's to say: its panel opens, and nothing answers it for the user.
    const gaps = with_(read, { model: { ...model, bodies: [{ name: 'a', triCount: 12, solid: false, included: true }] } as unknown as ModelData });
    expect(auto(gaps)).toBeNull();
    expect(guidedDrawer(gaps, flowView(gaps), flags)).toBe('model');
    // So is what the reader left out or did not apply (io/notes): the list is in that panel.
    const noted = with_(read, { model: { ...model, notes: ['x'] } });
    expect(auto(noted)).toBeNull();
    expect(guidedDrawer(noted, flowView(noted), flags)).toBe('model');
    expect(screen(noted)).toBe('drawer');
    // Not while a file is read, and not on a Model opened again, which is the drop card.
    const reading = with_(noted, { phase: 'loading' });
    expect(guidedDrawer(reading, flowView(reading), flags)).toBeNull();
    expect(screen(reading)).toBe('reading');
    const reopened = with_(answered(noted, 'model'), { flow: { ...answered(noted, 'model').flow, open: 'model' } });
    expect(guidedDrawer(reopened, flowView(reopened), flags)).toBeNull();
    expect(screen(reopened)).toBe('drop');
    const analysed = answered(with_(read, { back: back(), up, mount }), 'model');
    expect(screen(analysed)).toBe('seat');
    expect(auto(analysed)).toEqual({ do: 'side' });
    // The seat card is the one press for side and way up: nothing answers Hangs but the user.
    const seated = answered(analysed, 'side');
    expect(screen(seated)).toBe('seat');
    expect(auto(seated)).toBeNull();
  });

  it('a sentence in notes holds Model, whatever wrote it; triangles only turned do not (as before owner decision 83, whose sentences session.test.ts holds)', () => {
    const read = with_(answered(initialState, 'board'), { phase: 'ready', model });
    // The worker's sentence for a hole filled or a triangle left out is in `notes` (io/notes sayRepairs).
    const repaired = with_(read, { model: { ...model, notes: ['A hole in the model’s surface was filled.'], report: { flipped: 0, holesFilled: 1 } } as unknown as ModelData });
    expect(guidedDrawer(repaired, flowView(repaired), flags)).toBe('model');
    expect(auto(repaired)).toBeNull();
    const turned = with_(read, { model: { ...model, report: { flipped: 12, holesFilled: 0 } } as unknown as ModelData });
    expect(guidedDrawer(turned, flowView(turned), flags)).toBeNull();
    expect(auto(turned)).toEqual({ do: 'model' });
  });

  it('Model opened again: the drop card without a step to go on to, its panel with one (owner decision 84)', () => {
    const done = answered(with_(initialState, { phase: 'ready', model: { ...model, notes: ['x'] }, back: back({ confirmed: true }), up, mount }), 'board', 'model', 'side');
    const reopened = (returnTo: AppState['flow']['returnTo'], s: AppState = done): AppState => with_(s, { flow: { ...s.flow, open: 'model', returnTo } });
    // Back, "Choose another file", "Hang another part".
    expect(guidedDrawer(reopened(null), flowView(reopened(null)), flags)).toBeNull();
    expect(screen(reopened(null))).toBe('drop');
    // "Your part" in the step names.
    expect(guidedDrawer(reopened('hangs'), flowView(reopened('hangs')), flags)).toBe('model');
    expect(screen(reopened('hangs'))).toBe('drawer');
    expect(auto(reopened('hangs'))).toBeNull();
    // The same for a file no banner holds (triangles only turned, a unit the user chose).
    const plain = with_(done, { model });
    expect(guidedDrawer(reopened('hangs', plain), flowView(reopened('hangs', plain)), flags)).toBe('model');
    expect(guidedDrawer(reopened(null, plain), flowView(reopened(null, plain)), flags)).toBeNull();
    // Not while a file is read.
    const reading = with_(reopened('hangs'), { phase: 'loading' });
    expect(guidedDrawer(reading, flowView(reading), flags)).toBeNull();
    expect(screen(reading)).toBe('reading');
  });

  it('a unit change in the panel opened again makes Model the step to answer: nothing answers it while the panel is open', () => {
    // No banner, Model unanswered (its answer went with the mesh), the step still open.
    const changed = with_(answered(with_(initialState, { phase: 'ready', model }), 'board'), {});
    const open = with_(changed, { flow: { ...changed.flow, open: 'model', returnTo: 'hangs' } });
    expect(flowView(open)).toMatchObject({ active: 'model', shown: 'model' });
    expect(guidedDrawer(open, flowView(open), flags)).toBe('model');
    expect(auto(open)).toBeNull();
    // The drop card's Model (no step to go on to) is the user's too: nothing answers it from under "Keep the part I have".
    const drop = with_(changed, { flow: { ...changed.flow, open: 'model', returnTo: null } });
    expect(screen(drop)).toBe('drop');
    expect(auto(drop)).toBeNull();
    // With no step open, skadify answers Model as for any file.
    expect(auto(changed)).toEqual({ do: 'model' });
  });

  it('an analysis that stopped, with nothing under way, offers to try again; one under way waits', () => {
    const base = answered(with_(initialState, { phase: 'ready', model }), 'board', 'model');
    expect(screen(base)).toBe('stopped');
    expect(screen(with_(base, { busy: { stage: 'candidates' } as AppState['busy'] }))).toBe('wait');
  });

  it('a part with no flat side opens Side’s drawer, which says so', () => {
    const base = answered(with_(initialState, { phase: 'ready', model }), 'board', 'model');
    const none = with_(base, { back: back({ candidates: [] }) });
    expect(guidedDrawer(none, flowView(none), flags)).toBe('side');
    expect(screen(none)).toBe('drawer');
  });

  it('picks the hooks for the Use answer, then answers Fit and Print itself', () => {
    const atUse = answered(with_(initialState, { phase: 'ready', model, back: back({ confirmed: true }), up, mount, place: place('top', 'balanced') }), 'board', 'model', 'side');
    expect(screen(atUse)).toBe('use');
    expect(auto(atUse)).toBeNull();
    const used = answered(with_(atUse, { use: 'rarely' }), 'use');
    expect(screen(used)).toBe('hooks');
    expect(auto(used)).toEqual({ do: 'pick', index: 1 });
    // Placing by hand: nothing is picked over the user.
    expect(autoStep(used, flowView(used), { fixing: false, manual: true })).toBeNull();
    const pickedState = with_(used, { layoutKind: 'balanced', place: { ...place('top', 'balanced'), selected: 1 } });
    expect(auto(pickedState)).toBeNull();
    const hooked = answered(pickedState, 'hooks');
    expect(auto(hooked)).toEqual({ do: 'fit' });
    // Fit and Print pass by themselves: a plain wait, never the stopped card.
    expect(screen(hooked)).toBe('wait');
    const fitted = answered(hooked, 'fit');
    expect(auto(fitted)).toEqual({ do: 'print' });
    expect(screen(fitted)).toBe('wait');
    const done = answered(fitted, 'print');
    expect(auto(done)).toBeNull();
    expect(screen(done)).toBe('download');
    expect(screen(with_(done, { downloaded: true }))).toBe('after');
    // Fit opened from the download card is the user's: shown in the drawer, not answered for them.
    const reopened = with_(done, { flow: { ...done.flow, open: 'fit', returnTo: 'review' } });
    expect(auto(reopened)).toBeNull();
    expect(guidedDrawer(reopened, flowView(reopened), flags)).toBe('fit');
    // Print has no drawer: skadify answers it, and nothing at `/` opens it again.
    const print = with_(done, { flow: { ...done.flow, open: 'print', returnTo: 'review' } });
    expect(guidedDrawer(print, flowView(print), flags)).toBeNull();
  });
});

describe('the quiet example (owner, 2026-12-18)', () => {
  it('draws a small hook as its own body: no frame round it and no dashed line', async () => {
    const { Group, Mesh } = await import('three');
    const { ExampleLayer, EXAMPLE_QUIET } = await import('../../src/viewer/connectorLayer');
    // A hook-sized box (10 mm), well under the size that gets a frame.
    const positions = new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10]);
    const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7]);
    const preview = { id: 'p', mesh: { positions, indices } };
    const facing = { n: [0, 1, 0] as [number, number, number], u: [0, 0, 1] as [number, number, number] };
    const loud = new Group();
    const framed = new ExampleLayer(loud);
    framed.set(preview, facing);
    expect(framed.frames).toBe(1);
    const group = new Group();
    const quiet = new ExampleLayer(group, true);
    quiet.set(preview, facing);
    expect(quiet.frames).toBe(0);
    expect(group.children).toHaveLength(1);
    const body = group.children[0] as InstanceType<typeof Mesh>;
    expect(body).toBeInstanceOf(Mesh);
    expect((body.material as { opacity: number }).opacity).toBe(EXAMPLE_QUIET.fill);
  });
});

// "Printed sideways with supports" (owner decision 85): the button's words are the owner's, and the line under it is
// the shown build's own numbers.
describe('the download card’s “printed sideways with supports” button', () => {
  it('the words, letter for letter', () => {
    expect(SIDEWAYS).toBe('My model will be printed sideways with supports');
    expect(sidewaysBuilt('4.2 mm', '0.4 mm')).toBe('Hooks built 4.2 mm wide, 0.4 mm narrower.');
    // One row at 320 px with the widest number (Snug, 4.25 mm).
    expect(sidewaysBuilt('4.25 mm', '0.4 mm').length).toBeLessThanOrEqual(42);
  });

  it('narrowedWidth: the build’s own width and narrowing; null where the hooks are built as set or have no width', () => {
    expect(narrowedWidth({ widthMargin: 0, orientation: { width: 4.6 } })).toBeNull();
    expect(narrowedWidth({ widthMargin: 0.4, orientation: { width: null } })).toBeNull();
    const n = narrowedWidth({ widthMargin: 0.4, orientation: { width: 4.6 } });
    expect(n?.built).toBeCloseTo(4.2, 9);
    expect(n?.set).toBe(4.6);
    // As the card words them, at each of the three fits.
    for (const [set, built] of [[4.6, '4.2 mm'], [4.5, '4.1 mm'], [4.65, '4.25 mm']] as const) {
      const w = narrowedWidth({ widthMargin: 0.4, orientation: { width: set } });
      expect(w && sidewaysBuilt(mm(w.built), mm(w.set - w.built))).toBe(`Hooks built ${built} wide, 0.4 mm narrower.`);
    }
  });
});
