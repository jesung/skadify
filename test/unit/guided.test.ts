import { describe, expect, it } from 'vitest';
import { answer, flowView } from '../../src/app/flow';
import { foundState } from '../../src/app/foundMount';
import { asksFirst, autoLayout, autoPick, autoStep, guidedDrawer, guidedFlags, guidedScreen, scanHeld, setGuidedFlags, takesSideClick, watchGuided } from '../../src/app/guided';
import { autoReason } from '../../src/app/guidedLater';
import { exampleKey, type HangsExample } from '../../src/app/side';
import { initialState, type AppState, type BackState, type PlaceState, type RemovalState, type UpState } from '../../src/app/store';
import type { BackCandidate, ModelData, MountContext } from '../../src/geom/types';
import type { FoundExisting, FoundMount, FoundRecess } from '../../src/rpc/protocol';
import type { Suggestion } from '../../src/systems/types';

const mesh = { positions: new Float32Array(), indices: new Uint32Array() };
const model = {
  format: 'stl',
  mesh,
  bbox: { min: [0, 0, 0], max: [100, 20, 60] },
  unit: { applied: 'mm', declared: null, suggestion: null },
  bodies: [{ name: 'a', triCount: 12, solid: true, included: true }],
  proxy: null,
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
/** A find of the scan for old connectors, as the chunk writes it. */
const find = (tier: FoundMount['tier']): FoundMount => ({ tier, surface: { plane: { n: [0, -1, 0], d: 0 } } }) as unknown as FoundMount;
/** The scan's answer with a hook find and, where given, a recess find. */
const said = (mount: FoundMount | null, recess: FoundRecess | null = null): FoundExisting => ({ mount, recess });
/** A recess find with nothing the cut can take off, and one with the surface its plate stands on. */
const SLOTS = { kind: 'slot', surface: { plane: { n: [0, -1, 0], d: 6.5 } }, tier: 'sure', slots: [], standsOn: null } as unknown as FoundRecess;
const PLATE = { ...SLOTS, standsOn: { plane: { n: [0, -1, 0], d: 0 }, area: 4000, depth: 6.5 } } as FoundRecess;
/** The state with the scan of its model ended (nothing found, unless a find is given): the seat card waits for that. */
const scanned = (s: AppState, mount: FoundMount | null = null): AppState => with_(s, { found: foundState(s.model as ModelData, said(mount)) });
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
    const analysed = scanned(answered(with_(read, { back: back(), up, mount }), 'model'));
    expect(screen(analysed)).toBe('seat');
    expect(auto(analysed)).toEqual({ do: 'side' });
    // The seat card is the one press for side and way up: nothing answers Hangs but the user.
    const seated = answered(analysed, 'side');
    expect(screen(seated)).toBe('seat');
    expect(auto(seated)).toBeNull();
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

  it('the seat waits for the scan: the wait card in the ready phase until found is the model’s; not in the error phase, not when the chunk failed', () => {
    const atSide = answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model');
    const atHangs = answered(atSide, 'side');
    const other = { ...model } as ModelData;
    const failed = { fixing: false, manual: false, unscanned: true };
    for (const base of [atSide, atHangs]) {
      // No answer yet, and an answer of another part: the wait card stays.
      for (const s of [base, with_(base, { found: null }), with_(base, { found: foundState(other, said(null)) }), with_(base, { found: foundState(other, said(find('sure'))) })]) {
        expect(scanHeld(s, flags)).toBe(true);
        expect(screen(s)).toBe('wait');
        // Only in the ready phase: a seat card under the error banner is not held.
        expect(screen(with_(s, { phase: 'error' }))).toBe('seat');
        // The later steps could not be loaded: no scan will come, and nothing is waited for.
        expect(scanHeld(s, failed)).toBe(false);
        expect(guidedScreen(s, flowView(s), failed)).toBe('seat');
      }
      // The answer of the part on screen with nothing found ends the wait. (One with a find holds it until its card is
      // open: the next test.)
      expect(scanHeld(scanned(base), flags)).toBe(false);
      expect(screen(scanned(base))).toBe('seat');
      // The detour does not skip it: the part is still to be scanned.
      expect(guidedScreen(base, flowView(base), { fixing: true, manual: false })).toBe('wait');
    }
    // A confirmed pose opened again whose scan is out (the part was left before its answer) waits as well.
    const again = with_(atHangs, { back: back({ confirmed: true }), flow: { ...atHangs.flow, open: 'hangs' } });
    expect(flowView(again).shown).toBe('hangs');
    expect(screen(again)).toBe('wait');
    expect(screen(scanned(again))).toBe('seat');
    // The flow goes on under the wait: Side is answered, so Hangs shows and its example can be asked.
    expect(auto(atSide)).toEqual({ do: 'side' });

    // The other cards are as before, with no answer of the scan. The pick-side card asks for no scan and waits for none.
    const removal: RemovalState = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: 'list', failed: null };
    const unpicked = with_(atSide, { back: back({ chosen: 'picked', picked: null }) });
    expect(screen(unpicked)).toBe('pick-side');
    expect(screen(with_(atSide, { removal }))).toBe('old-mount');
    expect(screen(with_(atHangs, { removal }))).toBe('old-mount');
    const unanalysed = answered(with_(initialState, { phase: 'ready', model }), 'board', 'model');
    expect(screen(unanalysed)).toBe('stopped');
    expect(screen(with_(unanalysed, { busy: { stage: 'candidates' } as AppState['busy'] }))).toBe('wait');
    const noSide = with_(atSide, { back: back({ candidates: [] }) });
    expect(screen(noSide)).toBe('drawer');
    expect(guidedScreen(atSide, flowView(atSide), { fixing: false, manual: false, list: true })).toBe('drawer');
    expect(screen(with_(atHangs, { phase: 'loading' }))).toBe('reading');
  });

  it('the flag that says no scan will come is one of the view flags: a change of it is told, the same value is not', () => {
    let told = 0;
    const stop = watchGuided(() => told++);
    try {
      expect(guidedFlags().unscanned ?? false).toBe(false);
      setGuidedFlags({ unscanned: false });
      expect(told).toBe(0);
      setGuidedFlags({ unscanned: true });
      expect([guidedFlags().unscanned, told]).toEqual([true, 1]);
      setGuidedFlags({ unscanned: true });
      expect(told).toBe(1);
      // The default argument of the screen's rules reads it.
      const atHangs = answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model', 'side');
      expect(scanHeld(atHangs)).toBe(false);
      expect(guidedScreen(atHangs, flowView(atHangs))).toBe('seat');
      setGuidedFlags({ unscanned: false });
      expect([guidedFlags().unscanned, told]).toEqual([false, 2]);
      expect(guidedScreen(atHangs, flowView(atHangs))).toBe('wait');
    } finally {
      setGuidedFlags({ unscanned: false });
      stop();
    }
  });

  it('a find asks first: the wait holds Side and Hangs until its card is open, and the seat card comes once it is kept, removed, confirmed or on the detour', () => {
    const removal: RemovalState = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true };
    const atSide = answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model');
    const atHangs = answered(atSide, 'side');
    const cut = { ...model, removed: { bodies: [0], plane: { n: [0, -1, 0], d: 0 } } } as unknown as ModelData;
    for (const base of [atSide, atHangs]) {
      // Whatever the tier: a find the scan is sure of and one it is not are held alike (owner, 2027-01-01).
      for (const tier of ['sure', 'maybe'] as const) {
        const asks = scanned(base, find(tier));
        expect(asksFirst(asks, flags), tier).toBe(true);
        expect(scanHeld(asks, flags), tier).toBe(true);
        expect(screen(asks), tier).toBe('wait');
        // The card, once the chunk has written it whole, ends the wait by being there: its screen comes ahead of the
        // wait. Closed without an answer (nothing in the app does that), the wait is back.
        const open = with_(asks, { removal });
        expect(screen(open), tier).toBe('old-mount');
        expect(screen(with_(open, { removal: null })), tier).toBe('wait');
        // "Keep them" (or a part that cannot be asked): the seat card, for this part.
        const kept = with_(asks, { found: foundState(model, said(find(tier)), true) });
        expect([asksFirst(kept, flags), scanHeld(kept, flags), screen(kept)], tier).toEqual([false, false, 'seat']);
        // A cut part is not asked, whatever is still found on it: the seat card follows a removal.
        const after = with_(asks, { model: cut, found: foundState(cut, said(find(tier))) });
        expect([asksFirst(after, flags), scanHeld(after, flags), screen(after)], tier).toEqual([false, false, 'seat']);
        // On the detour nothing asks: the seat card, with its button.
        expect(guidedScreen(asks, flowView(asks), { fixing: true, manual: false }), tier).toBe('seat');
        // Not in the error phase.
        expect(screen(with_(asks, { phase: 'error' })), tier).toBe('seat');
        // An answer of another part is no answer: the wait, and nothing asked of this one.
        const other = with_(asks, { found: foundState({ ...model } as ModelData, said(find(tier))) });
        expect([asksFirst(other, flags), screen(other)], tier).toEqual([false, 'wait']);
        // When the chunk failed no scan comes, so nothing can be found; a flag left from it holds nothing.
        expect(scanHeld(asks, { fixing: false, manual: false, unscanned: true }), tier).toBe(false);
      }
      // Nothing found: the seat card.
      expect(screen(scanned(base))).toBe('seat');

      // A slotted plate the cut can take off leads (§8.4): asked by the same rule.
      const plate = with_(base, { found: foundState(model, said(null, PLATE)) });
      expect(plate.found?.lead).toMatchObject({ kind: 'recess', tier: 'sure' });
      expect(screen(plate)).toBe('wait');
      expect(screen(with_(plate, { removal }))).toBe('old-mount');
      expect(screen(with_(plate, { found: foundState(model, said(null, PLATE), true) }))).toBe('seat');
      expect(screen(with_(plate, { model: cut, found: foundState(cut, said(null, PLATE)) }))).toBe('seat');
      expect(screen(with_(plate, { back: back({ confirmed: true }), flow: { ...plate.flow, open: 'hangs' } }))).toBe('seat');
      expect(guidedScreen(plate, flowView(plate), { fixing: true, manual: false })).toBe('seat');
      // Slots with nothing the cut can take off say nothing: the plain seat card.
      const slots = with_(base, { found: foundState(model, said(null, SLOTS)) });
      expect(slots.found).toMatchObject({ mount: null, recess: SLOTS, lead: null });
      expect([asksFirst(slots, flags), screen(slots)]).toEqual([false, 'seat']);
      // Hooks the scan is not sure of are asked with or without such slots; with a plate, the plate leads.
      expect(screen(with_(base, { found: foundState(model, said(find('maybe'), PLATE)) }))).toBe('wait');
      expect(screen(with_(base, { found: foundState(model, said(find('maybe'), SLOTS)) }))).toBe('wait');
    }
    // A side that was confirmed and is opened again: the seat card, nothing asked.
    const again = scanned(with_(atHangs, { back: back({ confirmed: true }), flow: { ...atHangs.flow, open: 'hangs' } }), find('sure'));
    expect(flowView(again).shown).toBe('hangs');
    expect([asksFirst(again, flags), screen(again)]).toEqual([false, 'seat']);
    // The flow still answers Side under the wait and under the card, which is then on Hangs.
    expect(auto(scanned(atSide, find('sure')))).toEqual({ do: 'side' });
    // Nothing answers Hangs for the user: the card is passed by one of its buttons only.
    expect(auto(scanned(atHangs, find('sure')))).toBeNull();
  });

  it('asksFirst, row by row: the ready phase, no detour, this model’s answer, a find that leads, not kept, not removed, a listed side, not confirmed', () => {
    const atHangs = answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model', 'side');
    const asks = scanned(atHangs, find('maybe'));
    expect(asksFirst(asks, flags)).toBe(true);
    const cut = { ...model, removed: { bodies: [0], plane: { n: [0, -1, 0], d: 0 } } } as unknown as ModelData;
    const rows: [string, AppState, typeof flags?][] = [
      ['the loading phase', with_(asks, { phase: 'loading' })],
      ['the error phase', with_(asks, { phase: 'error' })],
      ['the detour', asks, { fixing: true, manual: false }],
      ['no answer', with_(asks, { found: null })],
      ['an answer of another model', with_(asks, { found: foundState({ ...model } as ModelData, said(find('sure'))) })],
      ['nothing found', scanned(atHangs)],
      ['slots that do not lead', with_(asks, { found: foundState(model, said(null, SLOTS)) })],
      ['kept', with_(asks, { found: foundState(model, said(find('sure')), true) })],
      ['a removed part', with_(asks, { model: cut, found: foundState(cut, said(find('sure'))) })],
      ['no listed side', with_(asks, { back: back({ candidates: [] }) })],
      ['no analysis', with_(asks, { back: null })],
      ['a confirmed side', with_(asks, { back: back({ confirmed: true }) })],
    ];
    for (const [name, s, f] of rows) expect(asksFirst(s, f ?? flags), name).toBe(false);
    // The open card does not change the rule: what it changes is the screen, which comes ahead of the wait.
    const removal: RemovalState = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true };
    expect(asksFirst(with_(asks, { removal }), flags)).toBe(true);
    // The default flags are the view's own.
    expect(asksFirst(asks)).toBe(true);
  });

  it('a part on the pick-side card is not held and not asked until a side is selected; then the wait, then `old-mount`', () => {
    const removal: RemovalState = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true };
    const atSide = answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model');
    // No side selected: the pick-side card, whether or not an answer is in hand (no scan is asked there).
    const unpicked = with_(atSide, { back: back({ chosen: 'picked', picked: null }) });
    expect(screen(unpicked)).toBe('pick-side');
    expect(screen(scanned(unpicked, find('sure')))).toBe('pick-side');
    expect(screen(scanned(unpicked, find('maybe')))).toBe('pick-side');
    // A side picked: the wait for the scan, then, with a find, the wait for its card, then the card.
    const picked = with_(atSide, { back: back({ chosen: 0 }) });
    expect(screen(picked)).toBe('wait');
    const asks = scanned(picked, find('sure'));
    expect(screen(asks)).toBe('wait');
    expect(screen(with_(asks, { removal }))).toBe('old-mount');
    // With nothing found the seat card comes straight after the scan.
    expect(screen(scanned(picked))).toBe('seat');
  });

  it('the card that removes old connectors covers Side and Hangs while `removal` is set, and no other screen (§8.2)', () => {
    const removal: RemovalState = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: 'list', failed: null };
    const atSide = scanned(answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model'));
    const atHangs = answered(atSide, 'side');
    for (const base of [atSide, atHangs]) {
      const open = with_(base, { removal });
      // Whatever the detour and the list say: the card is neither's.
      for (const f of [flags, { fixing: true, manual: false }, { fixing: true, manual: false, list: true }, { fixing: false, manual: false, list: true }]) {
        expect(guidedScreen(open, flowView(open), f)).toBe('old-mount');
        expect(guidedDrawer(open, flowView(open), f)).toBeNull();
      }
      // Not while a file loads or in the error phase; cleared, the card underneath returns.
      expect(screen(with_(open, { phase: 'loading' }))).toBe('reading');
      expect(screen(with_(open, { phase: 'error' }))).toBe('seat');
      expect(screen(with_(open, { removal: null }))).toBe('seat');
    }
    // The pick-side card (no side selected) is covered and returns the same way; Side's list is its drawer again.
    const unpicked = with_(atSide, { back: back({ chosen: 'picked', picked: null }), removal });
    expect(screen(unpicked)).toBe('old-mount');
    expect(screen(with_(unpicked, { removal: null }))).toBe('pick-side');
    expect(guidedDrawer(with_(unpicked, { removal: null }), flowView(unpicked), { fixing: false, manual: false, list: true })).toBe('side');
    // Not on Model: a model replaced under the card passes its drawer or its wait.
    const atModel = with_(scanned(answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board')), { removal });
    expect(screen(atModel)).toBe('wait');
    // The flow still answers a Side with a selected side under the open card; the card is then on Hangs.
    const open = with_(atSide, { removal });
    expect(auto(open)).toEqual({ do: 'side' });
    expect(screen(answered(open, 'side'))).toBe('old-mount');
  });

  it('the view takes a side’s click on Side, on the detour, and on the seat card when no hook fits it; not under another card', () => {
    const removal: RemovalState = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: 'list', failed: null };
    const atSide = scanned(answered(with_(initialState, { phase: 'ready', model, back: back(), up, mount }), 'board', 'model'));
    const atHangs = answered(atSide, 'side');
    expect([flowView(atSide).shown, flowView(atHangs).shown]).toEqual(['side', 'hangs']);
    const example = (over: Partial<HangsExample> = {}): HangsExample => ({ mount, key: exampleKey(atHangs.choice), status: 'ready', place: { ...place(), result: { ...place().result, failure: { reason: 'too-small', detail: { contactW: 4, contactH: 4, needW: 20, needH: 30 }, try: null } } }, ...over });
    const none = example();
    const fits = example({ place: place('top') });
    const fixing = { fixing: true, manual: false };
    const takes = (s: AppState, f = flags, e: HangsExample | null = none): boolean => takesSideClick(s, flowView(s), f, e);

    // As before: Side, whatever the example says, and Hangs on the detour.
    for (const e of [none, fits, null]) expect(takes(atSide, flags, e)).toBe(true);
    for (const e of [none, fits, null]) expect(takes(atHangs, fixing, e)).toBe(true);
    // Side's list is no drawer over Hangs: it is the Side step, which takes the click as it did.
    const listed = { fixing: true, manual: false, list: true };
    expect(guidedDrawer(atSide, flowView(atSide), listed)).toBe('side');
    expect(takes(atSide, listed)).toBe(true);

    // New: the seat card when no hook fits the pose shown, whose title asks for the click.
    expect(screen(atHangs)).toBe('seat');
    expect(takes(atHangs)).toBe(true);
    // Not when a hook fits, nor while the example is asked for, failed, absent, or another pose's or board's.
    expect(takes(atHangs, flags, fits)).toBe(false);
    expect(takes(atHangs, flags, example({ status: 'pending', place: null }))).toBe(false);
    expect(takes(atHangs, flags, example({ status: 'failed', place: null }))).toBe(false);
    expect(takes(atHangs, flags, null)).toBe(false);
    expect(takes(atHangs, flags, example({ mount: {} as MountContext }))).toBe(false);
    expect(takes(atHangs, flags, example({ key: 'another|board' }))).toBe(false);
    // Not under the card that removes old connectors: a click there marks a surface.
    const marking = with_(atHangs, { removal });
    expect(screen(marking)).toBe('old-mount');
    expect(takes(marking)).toBe(false);
    // Not in the error phase, though the card under the banner is still the seat card.
    const failed = with_(atHangs, { phase: 'error' });
    expect(screen(failed)).toBe('seat');
    expect(takes(failed)).toBe(false);
    // Not under the wait card that holds the seat card for the scan, though no hook fits the pose behind it.
    const held = with_(atHangs, { found: null });
    expect(screen(held)).toBe('wait');
    expect(takes(held)).toBe(false);
    // Nor on the detour: said under an error banner, where the seat card shows unheld and takes the click, it can
    // outlast the banner with the scan still out.
    expect(guidedScreen(held, flowView(held), fixing)).toBe('wait');
    expect(takes(held, fixing)).toBe(false);
    expect(takes(with_(held, { phase: 'error' }), fixing)).toBe(true);
    // Not under the wait that holds the seat card for a find's card; once the connectors are kept the seat card asks
    // for the click again.
    const sure = scanned(atHangs, find('sure'));
    expect(screen(sure)).toBe('wait');
    expect(takes(sure)).toBe(false);
    expect(takes(with_(sure, { removal: { ...removal, asked: true } }))).toBe(false);
    const kept = with_(sure, { found: foundState(model, said(find('sure')), true) });
    expect(screen(kept)).toBe('seat');
    expect(takes(kept)).toBe(true);
    // And on no other step.
    const later = with_(atHangs, { back: back({ confirmed: true }) });
    expect(flowView(later).shown).toBe('use');
    expect(takes(later)).toBe(false);
    expect(takes(later, fixing)).toBe(false);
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
