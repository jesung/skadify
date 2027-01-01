// B2: Side and Hangs. `app/side.ts`'s rules, the controller's side and hangs regions, the flow's two cases, and the
// view's outline and dashed-example layers.
import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { Controller, FRAME_CHANGED, type GeomClient } from '../../src/app/controller';
import { AppError } from '../../src/rpc/protocol';
import { activeStepOf, flowView, reconcile } from '../../src/app/flow';
import { returnsToReview } from '../../src/app/review';
import { exampleKey, exampleOf, hangsConfirmable, keptUp, noHookFits, seatIsOwn, sideChoice, sideOutlines, sideReason, suggestedSide, upAsInFile, upIsOpening, withoutCut, type HangsExample } from '../../src/app/side';
import { createStore, initialState, upOf, type AppState, type BackState, type UpState } from '../../src/app/store';
import { backFaces, preferCut } from '../../src/analysis/backFace';
import { NO_PACE } from '../../src/geom/pace';
import type { BackCandidate, ModelData, MountContext, Plane, TriMesh, UpCandidate, Vec3 } from '../../src/geom/types';
import { cross, dot } from '../../src/geom/vec';
import type { CallOptions } from '../../src/rpc/client';
import type { Suggestion, SuggestResult } from '../../src/systems/types';
import { CONNECTOR_COLOR, EXAMPLE_FILL, EXAMPLE_FRAME, ExampleLayer } from '../../src/viewer/connectorLayer';
import { BACK_COLOR, boundaryEdges, OutlineLayer } from '../../src/viewer/mountLayer';
import { arrowOn, boardOn, CLEAR_MARGIN, clearOf, exampleOn, frontOf, HANGS_ZOOM, headingOn, MAX_BACK, MIN_ROOM, outlinesOn, type ViewStep, zoomOf } from '../../src/viewer/Viewer';
import { frameOf } from '../../src/analysis/mountFrame';
import { sampleBinMesh } from '../fixtures/sampleBin';
import { binOnPlate, box, cubby, holder, roundDish, slab, tray, traySquare } from '../fixtures/gen';
import { opened, tidy } from './openingFixtures';
import { G_SEAT_CUT, seatHelp } from '../../src/app/copy/guided';
import type { BackResult } from '../../src/rpc/protocol';

const candidate = (n: Vec3, contactArea: number, d = 0): BackCandidate =>
  ({ source: 'hull', groupId: null, plane: { n, d }, score: 1, terms: {}, fit: 3, contactArea, twinOf: null, padSuggested: false, reasons: [] }) as unknown as BackCandidate;
const upCandidate = (u: Vec3): UpCandidate => ({ u, score: 1, terms: {} as UpCandidate['terms'] });
/** The four ups of a side with normal `n`, the first given: p, n × p, −p, −n × p (analysis/up.ts). */
const fourUps = (n: Vec3, p: Vec3): UpCandidate[] => {
  const q = cross(n, p);
  return [p, q, [-p[0], -p[1], -p[2]] as Vec3, [-q[0], -q[1], -q[2]] as Vec3].map((u) => upCandidate(u.map((x) => x + 0) as Vec3));
};
const backOf = (candidates: BackCandidate[], over: Partial<BackState> = {}): BackState => ({ candidates, confidence: 1, chosen: 0, picked: null, confirmed: false, ...over });
const mountOf = (n: Vec3, upM: Vec3): MountContext => ({ frame: { planeM: { n, d: 0 }, upM } }) as unknown as MountContext;

const analysed = async (mesh: TriMesh): Promise<BackState> => {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  return backOf((await backFaces(mesh, tris, [0, 0, 0], NO_PACE)).candidates);
};

describe('app/side: which side is suggested and which is selected (B2)', () => {
  it('suggests the first candidate of a bin, a slab, the sample and a cube (owner decision 40: a tie is a suggestion too)', async () => {
    expect(sideChoice(await analysed(await binOnPlate()))).toEqual({ suggested: 0, selected: 0 });
    // A slab hangs the same by either of its two large faces: the opposite face does not make it unsure.
    expect(sideChoice(await analysed(await slab()))).toEqual({ suggested: 0, selected: 0 });
    expect(sideChoice(await analysed(sampleBinMesh()))).toEqual({ suggested: 0, selected: 0 });
    // A cube: several equal sides. The first is suggested all the same; another is one click away.
    expect(sideChoice(await analysed(await box(40, 40, 40)))).toEqual({ suggested: 0, selected: 0 });
  });

  it('suggests the first candidate whatever the others are; only an empty list or a first side with no contact gives none', () => {
    const [y, z, x]: [Vec3, Vec3, Vec3] = [[0, -1, 0], [0, 0, -1], [-1, 0, 0]];
    expect(suggestedSide([])).toBe(-1);
    expect(suggestedSide([candidate(y, 100)])).toBe(0);
    expect(suggestedSide([candidate(y, 100), candidate(z, 89)])).toBe(0);
    expect(suggestedSide([candidate(y, 100), candidate(z, 90)])).toBe(0);
    expect(suggestedSide([candidate(y, 100), candidate([0, 1, 0], 100), candidate(x, 50)])).toBe(0);
    expect(suggestedSide([candidate(y, 100), candidate([0, 1, 0], 101)])).toBe(0);
    expect(suggestedSide([candidate(y, 0)])).toBe(-1);
  });

  it('an opening (§6.6): the wall is suggested despite a larger floor in the list, and also when `seat.sure` is false', async () => {
    const [y, z]: [Vec3, Vec3] = [[0, -1, 0], [0, 0, -1]];
    const seated = (n: Vec3, area: number, sure: boolean, wall: boolean): BackCandidate => ({ ...candidate(n, area), seat: { opening: [0, 0, 1], sure, wall } });
    // A tray: its long walls are equal and its floor has five times their area.
    const walls = (sure: boolean) => [seated(y, 6000, sure, true), seated([0, 1, 0], 6000, sure, true), seated([-1, 0, 0], 6000, sure, true), seated(z, 30000, sure, false)];
    expect(suggestedSide(walls(true))).toBe(0);
    expect(suggestedSide(walls(false))).toBe(0);
    expect(sideReason(walls(true))).toBe('it keeps the opening facing up.');
    // The guided seat card says the same reason after its own words.
    expect(seatHelp(sideReason(walls(true)))).toBe('skadify picked this side and this way up: it keeps the opening facing up.');
    // The real analyses: a tray's long wall and a square tray's (four equal walls of one opening) are suggested;
    const long = (await opened(await tray())).back.candidates;
    expect(long.map((c) => c.contactArea)).toEqual([6000, 6000, 4500, 30000]);
    expect([suggestedSide(long), sideReason(long)]).toEqual([0, 'it keeps the opening facing up.']);
    expect(suggestedSide((await opened(await traySquare())).back.candidates)).toBe(0);
    // so are an open-front cubby as modelled and a round dish (its walls take no connector), which the analysis is
    // not sure of: their first rows are suggestions too (owner decision 40).
    expect(suggestedSide((await opened(await cubby())).back.candidates)).toBe(0);
    const dish = (await opened(await roundDish())).back.candidates;
    expect(dish.every((c) => c.seat?.sure === false)).toBe(true);
    expect(suggestedSide(dish)).toBe(0);
  });

  it('without an opening: a larger face elsewhere in the list and a marked-down first face do not withhold the suggestion', async () => {
    const [y, z, x]: [Vec3, Vec3, Vec3] = [[0, -1, 0], [0, 0, -1], [-1, 0, 0]];
    expect(suggestedSide([candidate(y, 100), candidate([0, 1, 0], 100 * (1 + 1e-6)), candidate(x, 50)])).toBe(0);
    expect(suggestedSide([candidate(y, 100), candidate([0, 1, 0], 100.1)])).toBe(0);
    expect(suggestedSide([candidate(y, 100), candidate(z, 100 * (1 + 1e-6))])).toBe(0);
    // `bedMul` under 1 (§6.6, a frame's bed face): ranked down by the analysis; first all the same, it is suggested.
    const bed = (n: Vec3, area: number): BackCandidate => ({ ...candidate(n, area), terms: { bedMul: 0.46 } as BackCandidate['terms'] });
    expect(suggestedSide([candidate(y, 100), bed(z, 110)])).toBe(0);
    expect(suggestedSide([bed(z, 110), candidate(y, 50)])).toBe(0);
    expect(sideReason([candidate(y, 100), bed(z, 110)])).toBe('it holds hooks best.');
    // A slot board says slots (owner, OS5).
    expect(sideReason([candidate(y, 100), bed(z, 110)], true)).toBe('it holds slots best.');
    expect(sideReason([candidate(y, 100), candidate(x, 40)])).toBe('it is the largest flat side.');
    // The print-in-place holder: its plate is suggested although the bed face touches more (2810 against 2568 mm²).
    const { candidates } = await analysed(await holder());
    const bedFace = candidates.find((c) => c.terms.bedMul < 1);
    expect(tidy(candidates[0]?.plane.n)).toEqual([0, 1, 0]);
    expect(bedFace && bedFace.contactArea > (candidates[0]?.contactArea ?? Infinity)).toBe(true);
    expect([suggestedSide(candidates), sideReason(candidates)]).toEqual([0, 'it holds hooks best.']);
    expect(candidates.every((c) => c.seat === undefined)).toBe(true);
  });

  it('a picked side is selected: a listed one by its row, another as "other"; the view outlines it last', () => {
    const list = [candidate([0, -1, 0], 100), candidate([0, 0, -1], 100), candidate([-1, 0, 0], 100)];
    expect(sideChoice(backOf(list))).toEqual({ suggested: 0, selected: 0 });
    expect(sideChoice(backOf(list, { chosen: 'picked', picked: list[2] ?? null }))).toEqual({ suggested: 0, selected: 2 });
    // analyze.planeAt's own object for a listed plane is that row.
    expect(sideChoice(backOf(list, { chosen: 'picked', picked: candidate([0, 0, -1], 100) })).selected).toBe(1);
    const slanted = candidate([0.6, 0.8, 0], 10, 4);
    const other = backOf(list, { chosen: 'picked', picked: slanted });
    expect(sideChoice(other).selected).toBe('other');
    expect(sideOutlines(other, 1)).toEqual({ planes: [...list.map((c) => c.plane), slanted.plane], selected: 3, focused: 1 });
    expect(sideOutlines(backOf(list), null)).toMatchObject({ selected: 0, focused: -1 });
    expect(sideOutlines(backOf([candidate([0, -1, 0], 0)]), null)).toMatchObject({ selected: -1, focused: -1 });
    expect(sideOutlines(null, 0)).toEqual({ planes: [], selected: -1, focused: -1 });
  });

  it('keptUp keeps the old up on the new side, by candidate and leftover turn; without one, the analysis decides', () => {
    const n: Vec3 = [-1, 0, 0];
    const found = { candidates: fourUps(n, [0, 0, 1]), confidence: 1 };
    const state = (prev: Vec3 | null): UpState => keptUp(found, prev, n);
    for (const prev of [[0, 0, 1], [0, 1, 0], [0, 0, -1], [0, -1, 0]] as Vec3[]) {
      const kept = state(prev);
      expect(kept.rollDeg).toBe(0);
      expect(upOf(kept, n)).toEqual(prev);
    }
    // Not one of the four: the nearest candidate and the turn left over.
    const tilted: Vec3 = [0, Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)];
    const kept = state(tilted);
    upOf(kept, n)?.forEach((x, k) => expect(x).toBeCloseTo(tilted[k] ?? NaN, 12));
    expect(Math.abs(kept.rollDeg)).toBeCloseTo(30, 9);
    // The old up points out of the new side, or there is none: the analysis's first up.
    expect(state([-1, 0, 0])).toMatchObject({ chosen: 0, rollDeg: 0 });
    expect(state(null)).toMatchObject({ chosen: 0, rollDeg: 0 });
    // The user's turn is kept with the up: a flipped pose is still the user's flip on the new side (the candidate the
    // turn started from, and the turn), so Hangs reads You chose and Flipped, and flipping back reads untouched.
    for (const [prev, turned] of [[[0, 0, -1], 180], [[0, 1, 0], 90], [[0, 1, 0], -90], [[0, 0, 1], 0]] as [Vec3, number][]) {
      const turnedUp = keptUp(found, prev, n, turned);
      expect(turnedUp.rollDeg).toBe(turned);
      upOf(turnedUp, n)?.forEach((x, k) => expect(x).toBeCloseTo(prev[k] ?? NaN, 12));
    }
    const flipped = keptUp(found, [0, 0, -1], n, 180);
    expect(found.candidates[flipped.chosen]?.u).toEqual([0, 0, 1]);
    // A turn no candidate matches: the nearest candidate to where it started, and the turn from there.
    const odd = keptUp(found, tilted, n, 20);
    upOf(odd, n)?.forEach((x, k) => expect(x).toBeCloseTo(tilted[k] ?? NaN, 12));
    expect(Math.abs(odd.rollDeg)).toBeCloseTo(30, 9);
    expect(upAsInFile([0, 0, 1])).toBe(true);
    expect(upAsInFile([0, 1, 0])).toBe(false);
  });
});

interface Recorded {
  op: string;
  args: unknown;
  options: CallOptions;
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

/** Records each call and leaves it pending until the test settles it. */
class FakeClient implements GeomClient {
  readonly calls: Recorded[] = [];
  call(op: string, args: unknown, options: CallOptions = {}): Promise<never> {
    return new Promise((resolve, reject) => this.calls.push({ op, args, options, resolve: resolve as (r: unknown) => void, reject }));
  }
  setReplay(): void {}
  nth(n: number): Recorded {
    const call = this.calls[n];
    if (!call) throw new Error(`no call #${n}; ${this.calls.length} made`);
    return call;
  }
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const model = {
  mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
  bodies: [{ name: 'a', triStart: 0, triCount: 1, solid: true, included: true }],
  // Larger than a hole of any board: B1's size question (app/sizeRule.ts) does not hold Model.
  bbox: { min: [0, 0, 0], max: [100, 20, 60] },
  unit: { applied: 'mm', declared: null, suggestion: null },
  proxy: null,
} as unknown as ModelData;
const Y: Vec3 = [0, -1, 0];
const X: Vec3 = [-1, 0, 0];
const Z: Vec3 = [0, 0, -1];

function setup(back: BackState, up: UpState | null = { candidates: fourUps(Y, [0, 0, 1]), confidence: 1, chosen: 0, rollDeg: 0 }) {
  const mount = mountOf(Y, [0, 0, 1]);
  const store = createStore({ ...initialState, phase: 'ready', model, fileName: 'a.stl', back, up, mount });
  const client = new FakeClient();
  const controller = new Controller(store, () => client as unknown as GeomClient);
  return { store, client, controller, mount };
}

const suggestion = (id: string, style?: string): Suggestion => ({ id, key: id, label: id, placement: { t: [0, 0], items: [] }, ...(style ? { style } : {}) }) as unknown as Suggestion;
const result = (suggestions: Suggestion[], failure: SuggestResult['failure'] = null): SuggestResult => ({ connectorId: 'skadis.hook', attach: 'fused', suggestions, failure });
const tooSmall: SuggestResult['failure'] = { reason: 'too-small', detail: { contactW: 4, contactH: 4, needW: 20, needH: 30 }, try: null };
const mesh: TriMesh = { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) };

describe('app/controller: the side region (B2)', () => {
  const confident = (): BackState => backOf([candidate(Y, 100), candidate(X, 40), candidate(Z, 30)]);

  it('selectSide: analyze.up and setFrame of that side, stored as the user’s pick, with the up kept', async () => {
    const { store, client, controller } = setup(confident(), { candidates: fourUps(Y, [0, 0, 1]), confidence: 1, chosen: 0, rollDeg: 180 });
    const done = controller.selectSide(1);
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'analyze.up', args: { plane: { n: X, d: 0 } } });
    // The analysis would choose +Z; the old up was −Z (flipped), and it is kept.
    client.nth(0).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'session.setFrame', args: { plane: { n: X, d: 0 }, upM: [0, 0, -1], pad: null } });
    const mount = mountOf(X, [0, 0, -1]);
    client.nth(1).resolve(mount);
    await done;
    const { back, up } = store.get();
    expect(back).toMatchObject({ chosen: 'picked', confirmed: false });
    expect(back?.picked).toBe(back?.candidates[1]);
    expect(up && upOf(up, X)).toEqual([0, 0, -1]);
    // The flip is still the user's: Hangs reads You chose and Flipped on the new side.
    expect(up?.rollDeg).toBe(180);
    expect(flowView(store.get()).steps.find((x) => x.id === 'hangs')).toMatchObject({ value: 'Flipped', mark: 'you-chose' });
    expect(store.get().mount).toBe(mount);
    expect(sideChoice(back as BackState)).toEqual({ suggested: 0, selected: 1 });

    // The suggested side again: stored as the analysis left it, so it reads Suggested, not You chose.
    const again = controller.selectSide(0);
    await flush();
    client.nth(2).resolve({ candidates: fourUps(Y, [0, 0, 1]), confidence: 1 });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'session.setFrame', args: { plane: { n: Y, d: 0 }, upM: [0, 0, -1] } });
    client.nth(3).resolve(mountOf(Y, [0, 0, -1]));
    await again;
    expect(store.get().back).toMatchObject({ chosen: 0, picked: null });
    // The side already selected, and a row that does not exist: nothing is sent.
    await controller.selectSide(0);
    await controller.selectSide(7);
    expect(client.calls).toHaveLength(4);
  });

  it('answerSide (owner, 2026-12-17 evening: a clicked answer moves on): the row is selected, and Side is answered once it stands', async () => {
    const { store, client, controller } = setup(confident());
    // The suggested row, which stands selected: the click answers at once and sends nothing.
    await controller.answerSide(0);
    expect(client.calls).toHaveLength(0);
    expect(store.get().flow.answered.side).toBe(true);
    // Another row: the new side takes the old answer with it (reconcile), and the click answers once the frame is in.
    const done = controller.answerSide(1);
    await flush();
    client.nth(0).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(1).resolve(mountOf(X, [0, 0, 1]));
    await done;
    expect(sideChoice(store.get().back as BackState).selected).toBe(1);
    expect(store.get().back?.confirmed).toBe(false);
    expect(store.get().flow.answered.side).toBe(true);
    // Side alone is answered by the click: Hangs, the next step, still asks.
    expect(store.get().flow.answered).toEqual({ side: true });
    // A row that does not exist answers nothing.
    const none = setup(confident());
    await none.controller.answerSide(7);
    expect(none.store.get().flow.answered.side).toBeUndefined();
  });

  it('answerSide, two quick clicks: only the last row clicked answers, once it is the one selected', async () => {
    const { store, client, controller } = setup(confident());
    const first = controller.answerSide(1);
    const second = controller.answerSide(2);
    await flush();
    client.nth(0).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(1).resolve(mountOf(X, [0, 0, 1]));
    await first;
    // The first click's side is in, and another click is still on its way: nothing is answered yet.
    expect(store.get().flow.answered.side).toBeUndefined();
    await flush();
    client.nth(2).resolve({ candidates: fourUps(Z, [0, 1, 0]), confidence: 1 });
    await flush();
    client.nth(3).resolve(mountOf(Z, [0, 1, 0]));
    await second;
    expect(sideChoice(store.get().back as BackState).selected).toBe(2);
    expect(store.get().flow.answered.side).toBe(true);
  });

  it('two quick picks: the second is decided when it is sent, so the last pick stands even when it is the side shown now', async () => {
    const { store, client, controller } = setup(confident());
    const first = controller.selectSide(1);
    // Side 0 is still the store's when this is pressed; it is the user's last word all the same.
    const second = controller.selectSide(0);
    await flush();
    client.nth(0).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(1).resolve(mountOf(X, [0, 0, 1]));
    await first;
    await flush();
    expect(sideChoice(store.get().back as BackState).selected).toBe(1);
    expect(client.nth(2)).toMatchObject({ op: 'analyze.up', args: { plane: { n: Y, d: 0 } } });
    client.nth(2).resolve({ candidates: fourUps(Y, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(3).resolve(mountOf(Y, [0, 0, 1]));
    await second;
    expect(sideChoice(store.get().back as BackState).selected).toBe(0);
    expect(store.get().back).toMatchObject({ chosen: 0, picked: null });
    expect(store.get().busy).toBeNull();
    // A queued pick of the side that is selected once it is sent sends nothing.
    const again = controller.selectSide(1);
    const same = controller.selectSide(1);
    await flush();
    client.nth(4).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(5).resolve(mountOf(X, [0, 0, 1]));
    await again;
    await same;
    expect(client.calls).toHaveLength(6);
    expect(store.get().busy).toBeNull();
  });

  it('a first side with no contact: nothing is selected and Use this side does nothing', () => {
    const { store, controller } = setup(backOf([candidate(Z, 0), candidate(Y, 0)]), { candidates: fourUps(Z, [0, 1, 0]), confidence: 1, chosen: 0, rollDeg: 0 });
    controller.confirmSide();
    expect(store.get().flow.answered.side).toBeUndefined();
    expect(flowView(store.get()).steps.find((s) => s.id === 'side')).toMatchObject({ value: null, mark: null });
    expect(flowView(store.get()).steps.find((s) => s.id === 'hangs')).toMatchObject({ value: null, mark: null });
  });

  it('a cube: its first side is suggested (owner decision 40); a pick of another keeps its up, as for any suggested side', async () => {
    const cube = backOf([candidate(Z, 100), candidate(Y, 100), candidate(X, 100)]);
    // The first side is the bottom, with +Y as its up: suggested, so selected, and a new side keeps that edge up.
    const { store, client, controller } = setup(cube, { candidates: fourUps(Z, [0, 1, 0]), confidence: 1, chosen: 0, rollDeg: 0 });
    expect(sideChoice(store.get().back as BackState)).toEqual({ suggested: 0, selected: 0 });
    expect(flowView(store.get()).steps.find((s) => s.id === 'side')).toMatchObject({ mark: 'suggested' });
    const done = controller.selectSide(2);
    await flush();
    client.nth(0).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'session.setFrame', args: { plane: { n: X, d: 0 }, upM: [0, 1, 0] } });
    client.nth(1).resolve(mountOf(X, [0, 1, 0]));
    await done;
    expect(sideChoice(store.get().back as BackState)).toEqual({ suggested: 0, selected: 2 });
    controller.confirmSide();
    expect(store.get().flow.answered.side).toBe(true);
  });

  it('pickSideAt: a listed side is picked as its row; a miss and a part with no flat side change nothing', async () => {
    const { store, client, controller } = setup(confident());
    const done = controller.pickSideAt([5, 0, 0], [-1, 0, 0]);
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'pick.ray' });
    client.nth(0).resolve({ tri: 3, pointM: [1, 0, 0], groupId: null });
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'analyze.planeAt', args: { tri: 3 } });
    client.nth(1).resolve({ ...candidate(X, 40), source: 'picked' });
    await flush();
    client.nth(2).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(3).resolve(mountOf(X, [0, 0, 1]));
    await done;
    const back = store.get().back as BackState;
    expect(back.picked).toBe(back.candidates[1]);
    const before = store.get();
    const miss = controller.pickSideAt([5, 0, 0], [1, 0, 0]);
    await flush();
    client.nth(4).resolve(null);
    await miss;
    expect(store.get()).toEqual(before);

    const none = setup(backOf([]), null);
    await none.controller.pickSideAt([5, 0, 0], [-1, 0, 0]);
    expect(none.client.calls).toHaveLength(0);
  });

  it('focusSide tells the view’s listeners, once per change', () => {
    const { controller } = setup(confident());
    let told = 0;
    const stop = controller.watchView(() => told++);
    controller.focusSide(1);
    controller.focusSide(1);
    expect([told, controller.sideFocus()]).toEqual([1, 1]);
    controller.focusSide(null);
    stop();
    controller.focusSide(2);
    expect(told).toBe(2);
  });
});

describe('app/controller: the hangs region (B2)', () => {
  const ready = (): BackState => backOf([candidate(Y, 100), candidate(X, 40)]);

  it('exampleFor: the top-row layout of place.suggest, previewed, without busy; the pose is confirmed only once it is drawn', async () => {
    const { store, client, controller, mount } = setup(ready());
    expect(controller.canConfirmHangs()).toBe(false);
    void controller.confirmHangs();
    expect(store.get().back?.confirmed).toBe(false);
    const done = controller.exampleFor();
    expect(store.get().busy).toBeNull();
    expect(controller.example()).toMatchObject({ mount, status: 'pending', place: null });
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'place.suggest', args: { systemId: 'skadis', frame: { plane: { n: Y, d: 0 }, upM: [0, 0, 1] } } });
    // Asked again for the same pose: nothing more is sent.
    void controller.exampleFor();
    await flush();
    expect(client.calls).toHaveLength(1);
    const found = result([suggestion('balanced', 'balanced'), suggestion('top', 'top')]);
    client.nth(0).resolve(found);
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'build.preview', args: { placement: found.suggestions[1]?.placement } });
    expect(controller.canConfirmHangs()).toBe(false);
    client.nth(1).resolve({ connectors: mesh, removed: null });
    await done;
    expect(controller.example()).toMatchObject({ status: 'ready', place: { result: found, selected: 1, preview: { id: 'top', mesh }, build: null } });
    expect(exampleOf(store.get(), controller.example())).toBe(controller.example());
    expect(store.get().place).toBeNull();
    expect(controller.canConfirmHangs()).toBe(true);
    void controller.confirmHangs();
    expect(store.get().back?.confirmed).toBe(true);
    // A confirmed pose draws its real layouts: no example is asked for.
    await flush();
    const sent = client.calls.length;
    void controller.exampleFor();
    await flush();
    expect(client.calls).toHaveLength(sent);
  });

  it('a pose too small to hold on: no preview, the failure kept, and no way forward', async () => {
    const { store, client, controller } = setup(ready());
    const done = controller.exampleFor();
    await flush();
    client.nth(0).resolve(result([], tooSmall));
    await done;
    expect(client.calls).toHaveLength(1);
    expect(controller.example()).toMatchObject({ status: 'ready', place: { preview: null, result: { failure: { reason: 'too-small' } } } });
    expect(controller.canConfirmHangs()).toBe(false);
    void controller.confirmHangs();
    expect(store.get().back?.confirmed).toBe(false);
  });

  it('a turn drops the example in flight (its preview is not sent) and the new pose asks again', async () => {
    const { store, client, controller } = setup(ready());
    const first = controller.exampleFor();
    await flush();
    const turn = controller.turnHangs(180);
    expect(controller.example()).toBeNull();
    client.nth(0).resolve(result([suggestion('top', 'top')]));
    await first;
    await flush();
    // The turn's setFrame follows; no build.preview was sent for the dropped example.
    expect(client.calls.map((c) => c.op)).toEqual(['place.suggest', 'session.setFrame']);
    const turned = mountOf(Y, [0, 0, -1]);
    client.nth(1).resolve(turned);
    await turn;
    expect(store.get().mount).toBe(turned);
    expect(controller.canConfirmHangs()).toBe(false);
    const second = controller.exampleFor();
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'place.suggest', args: { frame: { upM: [0, 0, -1] } } });
    client.nth(2).resolve(result([suggestion('top', 'top')]));
    await flush();
    client.nth(3).resolve({ connectors: mesh, removed: null });
    await second;
    expect(controller.canConfirmHangs()).toBe(true);
  });

  it('a turn cancels the example’s held search, so the turn does not wait behind it', async () => {
    const { store, client, controller } = setup(ready());
    const first = controller.exampleFor();
    await flush();
    expect(client.nth(0).options.signal?.aborted).toBe(false);
    const turn = controller.turnHangs(180);
    // The search is cancelled at the press; the worker answers `cancelled` and the turn goes on.
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    client.nth(0).reject(new AppError('cancelled', 'Cancelled.'));
    await first;
    await flush();
    expect(client.calls.map((c) => c.op)).toEqual(['place.suggest', 'session.setFrame']);
    expect(controller.example()).toBeNull();
    const turned = mountOf(Y, [0, 0, -1]);
    client.nth(1).resolve(turned);
    await turn;
    expect(store.get().mount).toBe(turned);
  });

  it('a turn cancels the example’s held preview, and the cancelled example is no failure', async () => {
    const { store, client, controller } = setup(ready());
    const first = controller.exampleFor();
    await flush();
    client.nth(0).resolve(result([suggestion('top', 'top')]));
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'build.preview' });
    expect(client.nth(1).options.signal?.aborted).toBe(false);
    const turn = controller.turnHangs(90);
    expect(client.nth(1).options.signal?.aborted).toBe(true);
    client.nth(1).reject(new AppError('cancelled', 'Cancelled.'));
    await first;
    await flush();
    expect(client.calls.map((c) => c.op)).toEqual(['place.suggest', 'build.preview', 'session.setFrame']);
    expect(controller.example()).toBeNull();
    const turned = mountOf(Y, [1, 0, 0]);
    client.nth(2).resolve(turned);
    await turn;
    expect(store.get().mount).toBe(turned);
    // The new pose asks for its own example, on a signal of its own.
    void controller.exampleFor();
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'place.suggest' });
    expect(client.nth(3).options.signal?.aborted).toBe(false);
  });

  it('a newer example (another board) cancels the one in flight', async () => {
    const { store, client, controller } = setup(ready());
    void controller.exampleFor();
    await flush();
    store.set({ choice: { ...store.get().choice, system: 'multiboard' } });
    const second = controller.exampleFor();
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    client.nth(0).reject(new AppError('cancelled', 'Cancelled.'));
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'place.suggest', args: { systemId: 'multiboard' } });
    expect(client.nth(1).options.signal?.aborted).toBe(false);
    client.nth(1).resolve(result([suggestion('a')]));
    await flush();
    client.nth(2).resolve({ connectors: mesh, removed: null });
    await second;
    expect(controller.example()).toMatchObject({ status: 'ready' });
  });

  it('an example dropped while the store was elsewhere is forgotten, so the pose asks again when the store comes back', async () => {
    const { store, client, controller } = setup(ready());
    const first = controller.exampleFor();
    await flush();
    // A load starts and fails: the store leaves `ready` and comes back to the same mount.
    store.set({ phase: 'loading' });
    client.nth(0).resolve(result([suggestion('top', 'top')]));
    await first;
    expect(controller.example()).toBeNull();
    expect(client.calls).toHaveLength(1);
    store.set({ phase: 'ready' });
    expect(controller.canConfirmHangs()).toBe(false);
    const second = controller.exampleFor();
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'place.suggest' });
    client.nth(1).resolve(result([suggestion('top', 'top')]));
    await flush();
    client.nth(2).resolve({ connectors: mesh, removed: null });
    await second;
    expect(controller.canConfirmHangs()).toBe(true);
  });

  it('the worker’s refusal of the frame resyncs and asks once more', async () => {
    const { client, controller } = setup(ready());
    const done = controller.exampleFor();
    await flush();
    client.nth(0).reject(new AppError('internal', FRAME_CHANGED));
    await flush();
    // The resync puts the store's model and frame back, then the search again.
    expect(client.calls.slice(1).map((c) => c.op)).toEqual(['session.load', 'session.setFrame', 'place.suggest']);
    client.nth(1).resolve(null);
    client.nth(2).resolve(null);
    client.nth(3).reject(new AppError('internal', FRAME_CHANGED));
    await done;
    // A second refusal is a failure: said, and no third try.
    expect(controller.example()).toMatchObject({ status: 'failed' });
    expect(client.calls).toHaveLength(4);
  });

  it('an example made for another board is not this pose’s; a failed call still lets the pose be confirmed', async () => {
    const { store, client, controller, mount } = setup(ready());
    const done = controller.exampleFor();
    await flush();
    client.nth(0).reject(new Error('worker replaced'));
    await done;
    expect(controller.example()).toMatchObject({ status: 'failed' });
    expect(controller.canConfirmHangs()).toBe(true);
    const state = store.get();
    const made: HangsExample = { mount, key: exampleKey(state.choice), status: 'ready', place: { result: result([suggestion('top')]), selected: 0, preview: { id: 'top', mesh }, build: null } };
    expect(hangsConfirmable(state, made)).toBe(true);
    const other: AppState = { ...state, choice: { ...state.choice, system: 'multiboard' } };
    expect(exampleOf(other, made)).toBeNull();
    expect(hangsConfirmable(other, made)).toBe(false);
    expect(hangsConfirmable({ ...state, busy: { stage: 'frame', frac: null } }, made)).toBe(false);
    expect(hangsConfirmable({ ...state, mount: mountOf(Y, [1, 0, 0]) }, made)).toBe(false);
  });
});

describe('app/side: the side old connectors were cut off, and the pose no hook fits (R1b3)', () => {
  // Four sides as the analysis ranks them: a twin pair, the wall the old connectors stood on, its opposite.
  const sides = (): BackResult => ({
    candidates: [{ ...candidate([0, 0, -1], 8000, 20), twinOf: 1 }, { ...candidate([0, 0, 1], 8000, 20), twinOf: 0 }, candidate(Y, 4000, 10), candidate([0, 1, 0], 4000, 70)],
    confidence: 0.4,
  });
  const cutAt: Plane = { n: Y, d: 10 };

  it('withoutCut undoes preferCut', () => {
    const result = sides();
    const with2 = (over: Partial<BackCandidate>): BackResult => ({ ...result, candidates: result.candidates.map((c, k) => (k === 2 ? { ...c, ...over } : c)) });
    // Each case of preferCut's own test: moved from the third place, from the last, first anyway, and left alone.
    const cases: [name: string, result: BackResult, plane: Plane | undefined, cut: number | undefined][] = [
      ['the third moved first', result, cutAt, 2],
      ['the last moved first', result, { n: [0, 1, 0], d: 70 }, 3],
      ['the second, a twin, moved first', result, { n: [0, 0, 1], d: 20 }, 1],
      ['first anyway', result, { n: [0, 0, -1], d: 20 }, 0],
      ['no removal', result, undefined, undefined],
      ['no candidate on the plane', result, { n: X, d: 50 }, undefined],
      ['a candidate no connector fits', with2({ fit: 0 }), cutAt, undefined],
      ['a candidate with no contact', with2({ contactArea: 0 }), cutAt, undefined],
    ];
    for (const [name, given, plane, cut] of cases) {
      const preferred = preferCut(given, plane);
      expect(preferred.candidates[0]?.cut, name).toBe(cut);
      expect(withoutCut(preferred), name).toEqual(given);
      // No mark, nothing to undo: the same object.
      if (cut === undefined) expect(withoutCut(preferred), name).toBe(preferred);
      // The twins are one pair before, between and after.
      const pairs = (r: BackResult): string[] => r.candidates.flatMap((c) => (c.twinOf === null ? [] : [[c.plane.n, r.candidates[c.twinOf]?.plane.n].map(String).sort().join(' ~ ')]));
      expect(pairs(preferred), name).toEqual(expect.arrayContaining(pairs(given)));
      expect(pairs(preferred), name).toHaveLength(2);
    }
    // What else a store's `back` holds is kept: withoutCut is asked on the state the analysis is about to write.
    const back = backOf(preferCut(result, cutAt).candidates, { confidence: 0.4 });
    expect(withoutCut(back)).toEqual(backOf(result.candidates, { confidence: 0.4 }));
  });

  it('the reason of a side that was cut', () => {
    const cut = preferCut(sides(), cutAt).candidates;
    expect(cut[0]?.cut).toBe(2);
    // Before the largest side's reasons: two larger sides rank under it, which would say "it holds hooks best."
    expect(sideReason(sides().candidates)).toBe('it is the largest flat side.');
    expect(sideReason([sides().candidates[2] as BackCandidate, ...sides().candidates.slice(0, 2)])).toBe('it holds hooks best.');
    expect(sideReason(cut)).toBe('it is where the old connectors were.');
    expect(sideReason(cut, true)).toBe('it is where the old connectors were.');
    // Before the opening's: a wall of the opening that is also the cut side.
    const wall = cut.map((c, k) => ({ ...c, seat: { opening: [0, 0, 1] as Vec3, sure: true, wall: k === 0 } }));
    expect(sideReason(wall.map(({ cut: _cut, ...c }) => c))).toBe('it keeps the opening facing up.');
    expect(sideReason(wall)).toBe('it is where the old connectors were.');
    expect(sideReason(wall, true)).toBe('it is where the old connectors were.');
    // A side that was first anyway (`cut: 0`) says it too; once the mark is taken back, the analysis's own reason.
    const first = preferCut(sides(), { n: [0, 0, -1], d: 20 });
    expect(sideReason(first.candidates)).toBe('it is where the old connectors were.');
    expect(sideReason(withoutCut(first).candidates)).toBe('it is the largest flat side.');
    // The step strip's reason and the seat card's sentence (which names the side only).
    const state: AppState = { ...initialState, phase: 'ready', model, back: backOf(cut), up: { candidates: fourUps(Y, [0, 0, 1]), confidence: 1, chosen: 0, rollDeg: 0 } };
    expect(flowView(state).steps.find((x) => x.id === 'side')).toMatchObject({ mark: 'suggested', reason: 'it is where the old connectors were.' });
    expect(G_SEAT_CUT).toBe('skadify picked this side: it is where the old connectors were.');
  });

  it('no hook fits: the example of the mount and board shown is ready and empty', () => {
    const mount = mountOf(Y, [0, 0, 1]);
    const state: AppState = { ...initialState, phase: 'ready', model, back: backOf([candidate(Y, 100)]), mount };
    const made = (over: Partial<HangsExample>): HangsExample => ({ mount, key: exampleKey(state.choice), status: 'ready', place: { result: result([], tooSmall), selected: 0, preview: null, build: null }, ...over });
    expect(noHookFits(state, made({}))).toBe(true);
    // Not while it is asked for, not when the call failed, not with a suggestion, not without an example.
    expect(noHookFits(state, made({ status: 'pending', place: null }))).toBe(false);
    expect(noHookFits(state, made({ status: 'failed', place: null }))).toBe(false);
    expect(noHookFits(state, made({ place: { result: result([suggestion('top')]), selected: 0, preview: { id: 'top', mesh }, build: null } }))).toBe(false);
    expect(noHookFits(state, null)).toBe(false);
    // Not another pose's, nor another board's.
    expect(noHookFits({ ...state, mount: mountOf(Y, [1, 0, 0]) }, made({}))).toBe(false);
    expect(noHookFits({ ...state, mount: null }, made({}))).toBe(false);
    expect(noHookFits({ ...state, choice: { ...state.choice, system: 'multiboard' } }, made({}))).toBe(false);
  });
});

describe('app/flow: the side and hangs cases (B2)', () => {
  const base = (over: Partial<AppState>): AppState => ({ ...initialState, phase: 'ready', model, ...over });
  const step = (s: AppState, id: string) => flowView(s).steps.find((x) => x.id === id);
  const up = (rollDeg = 0, first: Vec3 = [0, 0, 1]): UpState => ({ candidates: fourUps(Y, first), confidence: 1, chosen: 0, rollDeg });

  it('Side: Suggested with its reason, You chose after a pick, the no-flat-side sentence as its red dot', () => {
    const list = [candidate(Y, 100), candidate(X, 40)];
    expect(step(base({ back: backOf(list), up: up() }), 'side')).toMatchObject({ mark: 'suggested', reason: 'it is the largest flat side.' });
    expect(step(base({ back: backOf(list, { chosen: 'picked', picked: list[1] ?? null }), up: up() }), 'side')).toMatchObject({ mark: 'you-chose', reason: null });
    const wall = [{ ...candidate(Y, 60), seat: { opening: [0, 0, 1] as Vec3, sure: true, wall: true } }, { ...candidate([0, 0, -1], 300), seat: { opening: [0, 0, 1] as Vec3, sure: true, wall: false } }];
    expect(step(base({ back: backOf(wall), up: up() }), 'side')).toMatchObject({ value: 'Suggested side', mark: 'suggested', reason: 'it keeps the opening facing up.' });
    expect(step(base({ back: backOf([]) }), 'side')).toMatchObject({ attention: 'This part has no flat side, and skadify needs one to attach to.' });
    // Every board shows this sentence, so it names neither hooks nor slots.
    expect(step(base({ back: backOf([]) }), 'side')?.attention).not.toMatch(/hook|slot/i);
  });

  it('Hangs: Chosen for you only when the up is the file’s own; You chose after a turn; You confirmed once done', () => {
    const back = backOf([candidate(Y, 100), candidate(X, 40)]);
    const at = (s: Partial<AppState>): AppState => ({ ...base({ back, mount: mountOf(Y, [0, 0, 1]), ...s }), flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null } });
    expect(step(at({ up: up() }), 'hangs')).toMatchObject({ mark: 'chosen-for-you', reason: 'as it stands in your file.' });
    expect(step(at({ up: up(0, [1, 0, 0]) }), 'hangs')).toMatchObject({ mark: null, reason: null });
    // The opening's up (§6.7, `UpResult.opening`): said as such, in the file's pose or out of it, until it is turned
    // or another candidate is the one in use (an up kept from the side before).
    const opening = (over: Partial<UpState> = {}, first: Vec3 = [0, 0, 1]): UpState => ({ ...up(0, first), opening: true, ...over });
    expect(step(at({ up: opening() }), 'hangs')).toMatchObject({ value: 'As in your file', mark: 'chosen-for-you', reason: 'the opening faces up.' });
    expect(step(at({ up: opening({}, [1, 0, 0]) }), 'hangs')).toMatchObject({ value: 'As shown', mark: 'chosen-for-you', reason: 'the opening faces up.' });
    expect(step(at({ up: opening({ chosen: 2 }, [1, 0, 0]) }), 'hangs')).toMatchObject({ mark: null, reason: null });
    expect(step(at({ up: opening({ rollDeg: 90 }) }), 'hangs')).toMatchObject({ mark: 'you-chose' });
    expect([upIsOpening(opening()), upIsOpening(up()), upIsOpening(null), upIsOpening(opening({ rollDeg: 180 }))]).toEqual([true, false, false, false]);
    // keptUp carries the analysis's flag: the opening's candidate kept unturned is still the opening's.
    expect(keptUp({ candidates: fourUps(Y, [0, 0, 1]), confidence: 1, opening: true }, [0, 0, 1], Y)).toMatchObject({ chosen: 0, rollDeg: 0, opening: true });
    expect(upIsOpening(keptUp({ candidates: fourUps(Y, [0, 0, 1]), confidence: 1, opening: true }, [1, 0, 0], Y))).toBe(false);
    expect(step(at({ up: up(180) }), 'hangs')).toMatchObject({ mark: 'you-chose' });
    expect(step(at({ up: up(), back: { ...back, confirmed: true } }), 'hangs')).toMatchObject({ status: 'done', mark: 'you-confirmed' });
  });

  it('the seat is skadify’s own only with its side and its own up: a suggested side picked again keeps the other side’s up', () => {
    // A tray lying on its side in the file: the opening is the file's +X, the suggested wall −Y, the bottom −X.
    const NY: Vec3 = [0, -1, 0];
    const O: Vec3 = [1, 0, 0];
    const seat = { opening: O, sure: true };
    const rows = [{ ...candidate(NY, 60), seat: { ...seat, wall: true } }, { ...candidate([-1, 0, 0], 300), seat: { ...seat, wall: false } }];
    const found = { candidates: fourUps(NY, O), confidence: 1, opening: true as const };
    const own = keptUp(found, null, NY);
    expect([seatIsOwn(backOf(rows), own), seatIsOwn(backOf(rows), null), upIsOpening(own)]).toEqual([true, true, true]);
    // The bottom picked (its up the file's +Z), then the suggested row again: the +Z edge is kept, unturned, and the
    // opening faces sideways. The side is the suggestion; the way up is not skadify's.
    const kept = keptUp(found, [0, 0, 1], NY);
    expect(kept).toMatchObject({ rollDeg: 0, opening: true });
    expect(kept.chosen).not.toBe(0);
    expect(dot(upOf(kept, NY) ?? O, O)).toBeCloseTo(0, 9);
    expect(sideChoice(backOf(rows))).toEqual({ suggested: 0, selected: 0 });
    expect([seatIsOwn(backOf(rows), kept), upIsOpening(kept)]).toEqual([false, false]);
    // A turned up, and a side the user picked, are the user's.
    expect(seatIsOwn(backOf(rows), { ...own, rollDeg: 90 })).toBe(false);
    expect(seatIsOwn(backOf(rows, { chosen: 'picked', picked: rows[1] ?? null }), own)).toBe(false);
  });
});

describe('Side and Hangs reopened by the review’s Change (B5’s Back to the review; owner decision 17)', () => {
  const list = [candidate(Y, 100), candidate(X, 40)];
  /** Every step answered: Review is the active step. */
  function atReview() {
    const mount = mountOf(Y, [0, 0, 1]);
    const answered = { board: true, model: true, side: true, use: true, hooks: true, fit: true, print: true } as const;
    const state: AppState = {
      ...initialState,
      phase: 'ready',
      model,
      fileName: 'a.stl',
      back: backOf(list, { confirmed: true }),
      up: { candidates: fourUps(Y, [0, 0, 1]), confidence: 1, chosen: 0, rollDeg: 0 },
      mount,
      use: 'often',
      place: { result: result([suggestion('top', 'top')]), selected: 0, preview: { id: 'top', mesh }, build: null },
      flow: { answered, open: null, returnTo: null },
    };
    const store = createStore(state, reconcile);
    const client = new FakeClient();
    const controller = new Controller(store, () => client as unknown as GeomClient);
    return { store, client, controller };
  }

  it('Hangs: the primary leads back while the pose stands; a turn un-answers it and every step after, and Yes, this way moves one step', async () => {
    const { store, client, controller } = atReview();
    expect(activeStepOf(store.get())).toBe('review');
    controller.changeFromReview('hangs');
    expect(returnsToReview(store.get())).toBe('hangs');
    // Back to the review presses Hangs' own primary first: the confirmed pose is confirmable, and nothing changes.
    expect(controller.canConfirmHangs()).toBe(true);
    await controller.confirmHangs();
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    expect(activeStepOf(store.get())).toBe('review');
    expect(client.calls).toHaveLength(0);

    controller.changeFromReview('hangs');
    const turned = controller.turnHangs(180);
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'session.setFrame' });
    client.nth(0).resolve(mountOf(Y, [0, 0, -1]));
    await turned;
    // The pose is unconfirmed: Hangs is the active step under its own primary, and no later answer stands.
    expect(store.get().back?.confirmed).toBe(false);
    expect(activeStepOf(store.get())).toBe('hangs');
    expect(returnsToReview(store.get())).toBeNull();
    expect(store.get().flow.answered).toEqual({ board: true, model: true, side: true });
    // Its example drawn, Yes, this way confirms and the flow moves exactly one step: Use asks again, its value kept.
    const example = controller.exampleFor();
    await flush();
    client.nth(1).resolve(result([suggestion('top', 'top')]));
    await flush();
    client.nth(2).resolve({ connectors: mesh, removed: null });
    await example;
    void controller.confirmHangs();
    expect(store.get().back?.confirmed).toBe(true);
    expect(activeStepOf(store.get())).toBe('use');
    expect(store.get().use).toBe('often');
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
  });

  it('Side: the primary leads back while the side stands; another side un-answers it and every step after, and Use this side moves one step', async () => {
    const { store, client, controller } = atReview();
    controller.changeFromReview('side');
    expect(returnsToReview(store.get())).toBe('side');
    controller.confirmSide();
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    expect(activeStepOf(store.get())).toBe('review');

    controller.changeFromReview('side');
    // The side already selected changes nothing: the way back stands.
    await controller.selectSide(0);
    expect(returnsToReview(store.get())).toBe('side');
    const picked = controller.selectSide(1);
    await flush();
    client.nth(0).resolve({ candidates: fourUps(X, [0, 0, 1]), confidence: 1 });
    await flush();
    client.nth(1).resolve(mountOf(X, [0, 0, 1]));
    await picked;
    expect(activeStepOf(store.get())).toBe('side');
    expect(returnsToReview(store.get())).toBeNull();
    expect(store.get().flow.answered).toEqual({ board: true, model: true });
    controller.confirmSide();
    expect(activeStepOf(store.get())).toBe('hangs');
    expect(store.get().flow.answered).toEqual({ board: true, model: true, side: true });
  });
});

describe('viewer: Side’s outlines and Hangs’ dashed example (B2)', () => {
  // Two triangles of a unit square and a third beside it, sharing an edge.
  const quad = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 2, 0, 0), indices: Uint32Array.of(0, 1, 2, 0, 2, 3, 1, 4, 2) };

  it('boundaryEdges: the edges of exactly one of the triangles, lifted; the shared diagonal is not one', () => {
    const edges = boundaryEdges(quad, Uint32Array.of(0, 1), [0, 0, 0.5]);
    expect(edges.length).toBe(4 * 6);
    expect([...edges].filter((_, k) => k % 3 === 2).every((z) => z === 0.5)).toBe(true);
    const segments = Array.from({ length: 4 }, (_, k) => [...edges.slice(6 * k, 6 * k + 6)].map((v, j) => (j % 3 === 2 ? 0 : v)).join(','));
    expect(segments).not.toContain('0,0,0,1,1,0');
    expect(boundaryEdges(quad, new Uint32Array())).toHaveLength(0);
  });

  it('OutlineLayer: one line per side, never a fill, the selected and the pointed-at one thick, in the side’s teal', () => {
    const parent = new Group();
    const layer = new OutlineLayer(parent);
    layer.set(quad, [{ tris: Uint32Array.of(0, 1), n: [0, 0, 1] }, { tris: Uint32Array.of(2), n: [0, 0, 1] }]);
    expect([layer.sides, parent.children.length]).toEqual([2, 2]);
    expect(parent.children.every((c) => c.type === 'LineSegments2')).toBe(true);
    layer.mark(0, -1);
    const widths = (): number[] => parent.children.map((c) => (c as unknown as { material: { linewidth: number; color: { getHex(): number } } }).material.linewidth);
    expect(widths()).toEqual([5, 2]);
    expect([layer.thick, layer.selectedTris]).toEqual([[0], 2]);
    layer.mark(-1, 1);
    expect(widths()).toEqual([2, 5]);
    expect(layer.selectedTris).toBe(0);
    expect((parent.children[0] as unknown as { material: { color: { getHex(): number } } }).material.color.getHex()).toBe(BACK_COLOR);
    expect(BACK_COLOR).not.toBe(CONNECTOR_COLOR);
    layer.setHover(quad, { tris: Uint32Array.of(2), n: [0, 0, 1] });
    expect([layer.hoverTris, parent.children.length]).toEqual([1, 3]);
    layer.setHover(null, null);
    // A side with nothing to outline keeps its place: the sides after it are marked by their own index.
    layer.set(quad, [{ tris: Uint32Array.of(0, 1), n: [0, 0, 1] }, { tris: new Uint32Array(0), n: [0, 0, 1] }, { tris: Uint32Array.of(2), n: [0, 0, 1] }]);
    expect([layer.sides, parent.children.length]).toEqual([2, 2]);
    layer.mark(2, -1);
    expect(widths()).toEqual([2, 5]);
    expect([layer.thick, layer.selectedTris]).toEqual([[2], 1]);
    layer.mark(1, 0);
    expect(widths()).toEqual([5, 2]);
    expect([layer.thick, layer.selectedTris]).toEqual([[0], 0]);
    layer.set(null, []);
    expect([layer.sides, layer.hoverTris, parent.children.length]).toEqual([0, 0, 0]);
    layer.dispose();
  });

  it('ExampleLayer: a light orange body with its edges dashed in the connector orange, both drawn over the part', async () => {
    const parent = new Group();
    const layer = new ExampleLayer(parent);
    const preview = { id: 'top', mesh: await box(10, 4, 20) };
    layer.set(preview);
    expect([layer.triangles, parent.children.length, layer.shown]).toEqual([12, 2, preview]);
    type Drawn = { renderOrder: number; material: { dashed?: boolean; depthTest: boolean; transparent: boolean; opacity: number; linewidth?: number; color: { getHex(): number } } };
    const [fill, line] = parent.children as unknown as [Drawn, Drawn];
    // The body: translucent, so the part reads through it; never hidden by the part.
    expect([fill.material.depthTest, fill.material.transparent, fill.material.opacity, fill.material.color.getHex()]).toEqual([false, true, EXAMPLE_FILL, CONNECTOR_COLOR]);
    expect(EXAMPLE_FILL).toBeGreaterThan(0.2);
    expect(EXAMPLE_FILL).toBeLessThan(0.6);
    // The outline: dashed, bold, over the body.
    const material = line.material;
    expect([material.dashed, material.depthTest, material.color.getHex()]).toEqual([true, false, CONNECTOR_COLOR]);
    expect(material.linewidth).toBeGreaterThanOrEqual(3.5);
    expect(line.renderOrder).toBeGreaterThan(fill.renderOrder);
    expect(layer.corners()).toHaveLength(8);
    const centre = layer.centre();
    expect(centre).not.toBeNull();
    layer.set(null);
    expect([layer.triangles, parent.children.length, layer.centre()]).toEqual([0, 0, null]);
    // Seen from the front of the board, a small connector (a hook) gets a dashed frame around it with a light fill,
    // under its body; the box the camera and the tests read stays the connector's own.
    const hook = { id: 'hook', mesh: await box(10, 4, 20) };
    layer.set(hook, { n: [0, -1, 0], u: [0, 0, 1] });
    expect([layer.frames, parent.children.length]).toEqual([1, 3]);
    const [frame, body, dashes] = parent.children as unknown as [Drawn, Drawn, Drawn & { geometry: { getAttribute(name: string): { count: number } } }];
    expect([frame.material.opacity, frame.material.depthTest]).toEqual([EXAMPLE_FRAME.fill, false]);
    expect(frame.material.opacity).toBeLessThan(body.material.opacity);
    expect(dashes.material.dashed).toBe(true);
    expect(dashes.renderOrder).toBeGreaterThan(body.renderOrder);
    expect(layer.centre()).toEqual(centre);
    // A large one (a backing plate) keeps its own dashed edges and gets no frame.
    layer.set({ id: 'plate', mesh: await box(80, 4, 30) }, { n: [0, -1, 0], u: [0, 0, 1] });
    expect([layer.frames, parent.children.length]).toEqual([0, 2]);
    layer.set(null);
    expect(parent.children.length).toBe(0);
    layer.dispose();
  });

  it('frontOf: Hangs looks from in front of the board, the up as it hangs', async () => {
    const frame = frameOf({ n: [0, -1, 0], d: 0 }, [0, 0, 1], [0, 0, 0]);
    const { up, from } = frontOf(frame);
    expect(up).toEqual([0, 0, 1]);
    // In front of the board (against the back's normal), above, and more from the front than from the side.
    expect(from[1]).toBeGreaterThan(0);
    expect(from[2]).toBeGreaterThan(0);
    expect(Math.abs(from[1])).toBeGreaterThan(Math.abs(from[0]));
  });

  it('what a step’s view shows is decided in one place each: outlines in Side only, the board in every step but Side, the arrow once a side is the user’s, the example in Hangs', () => {
    expect((['side', 'hangs', 'other', 'size', 'start'] as const).map((step) => [outlinesOn(step), arrowOn(step), boardOn(step), exampleOn(step), zoomOf(step)])).toEqual([
      [true, false, false, false, 1],
      [false, true, true, true, HANGS_ZOOM],
      [false, true, true, false, 1],
      // B1: the size question, and Board and Model before Side is answered, show the part on the board and no more.
      [false, false, true, false, 1],
      [false, false, true, false, 1],
    ]);
  });

  it('headingOn: the heading is counted as a covered top on the marking card’s frame only', () => {
    const steps: ViewStep[] = ['side', 'hangs', 'other', 'edit', 'mark'];
    expect(steps.filter(headingOn)).toEqual(['mark']);
  });

  it('clearOf: nothing to do above the covered band; a move up when there is room; a step back when there is not', () => {
    // No band, and a span above a band covering the bottom quarter (its top edge at NDC −0.5, plus the margin).
    expect(clearOf(-0.9, 0.5, 0)).toBeNull();
    expect(clearOf(-0.5 + CLEAR_MARGIN, 0.5, 0.25)).toBeNull();
    // Under the band by 0.2, with room above: up by that and the margin, the distance kept.
    const up = clearOf(-0.7, 0.2, 0.25);
    expect(up?.back).toBe(1);
    expect(up?.up).toBeCloseTo(0.2 + CLEAR_MARGIN, 9);
    // Moved, it is clear and under the top margin.
    expect(clearOf(-0.7 + (up?.up ?? 0), 0.2 + (up?.up ?? 0), 0.25)).toBeNull();
    expect(0.2 + (up?.up ?? 0)).toBeLessThanOrEqual(1 - CLEAR_MARGIN);
    // Taller than the room between the band and the top: the camera steps back first, and moves nothing yet.
    const back = clearOf(-0.9, 0.9, 0.25);
    expect(back?.up).toBe(0);
    expect(back?.back).toBeGreaterThan(1.8 / (1.5 - 2 * CLEAR_MARGIN));
    expect(back?.back).toBeLessThanOrEqual(2.04);
  });

  it('clearOf with a covered top: nothing to do between the two; a move down from under the heading; a step back when the span is taller than the room; a top that leaves less than `MIN_ROOM` is not counted', () => {
    // A bar over the bottom quarter and a heading over the top 30 %: the floor at −0.5 + margin, the ceiling at 0.4 − margin.
    const [band, top] = [0.25, 0.3];
    const floor = -0.5 + CLEAR_MARGIN;
    const ceil = 1 - 2 * top - CLEAR_MARGIN;
    // Between the two: nothing to do, to the very edges.
    expect(clearOf(floor, ceil, band, top)).toBeNull();
    expect(clearOf(-0.2, 0.1, band, top)).toBeNull();
    // With no top every answer is as it was: the same span that reaches under a heading is clear without one.
    expect(clearOf(-0.2, 0.6, band)).toBeNull();
    expect(clearOf(-0.2, 0.6, band, 0)).toBeNull();
    // Under the heading by 0.2 and the margin, with room below: down by that, the distance kept.
    const down = clearOf(-0.2, 0.6, band, top);
    expect(down?.back).toBe(1);
    expect(down?.up).toBeCloseTo(ceil - 0.6, 9);
    expect(down?.up).toBeLessThan(0);
    expect(clearOf(-0.2 + (down?.up ?? 0), 0.6 + (down?.up ?? 0), band, top)).toBeNull();
    // Under the bar, with room above: up, as without a top, and under the heading afterwards.
    const up = clearOf(-0.7, -0.2, band, top);
    expect(up).toEqual({ back: 1, up: floor + 0.7 });
    expect(-0.2 + (up?.up ?? 0)).toBeLessThanOrEqual(ceil);
    // A heading alone (no bar): the floor is the view's bottom edge.
    expect(clearOf(-0.9, 0.2, 0, top)).toBeNull();
    expect(clearOf(-0.98, 0.2, 0, top)).toBeNull();
    expect(clearOf(-0.5, 0.8, 0, top)).toEqual({ back: 1, up: ceil - 0.8 });
    // Taller than the room between the two: the camera steps back first, by the span over that room, and moves nothing yet.
    const back = clearOf(-0.6, 0.6, band, top);
    expect(back?.up).toBe(0);
    expect(back?.back).toBeCloseTo((1.2 / (ceil - floor)) * 1.02, 9);
    // Without the top the same span only moved up: the heading is what makes it step back.
    expect(clearOf(-0.6, 0.6, band)).toEqual({ back: 1, up: floor + 0.6 });
    // Between a heading and a bar the room can be small, so one step back may be far: the span over the room, up to
    // `MAX_BACK` times the distance a pass. Without a top the cap is twice, as ever.
    expect(MAX_BACK).toBe(8);
    expect(clearOf(-0.9, 0.9, 0.4, 0.4)?.back).toBeCloseTo((1.8 / 0.3) * 1.02, 9);
    expect(clearOf(-0.9, 0.9, 0.6, 0.27)?.back).toBeCloseTo(MAX_BACK * 1.02, 9);
    expect(clearOf(-0.9, 0.9, 0.6)?.back).toBeCloseTo(2.04, 9);
    // The viewer runs four passes (`keepClear`): a span many times the room ends inside it within them. The room here
    // is the five chips' at 360 × 648 (the heading's foot at 311.5 px, the bar's top at 401.5), the step back about
    // the view's centre.
    const [bar5, head5] = [1 - 401.5 / 648, 311.5 / 648];
    for (const tall of [0.6, 1.2, 1.6, 1.8, 1.96]) {
      let [lo, hi] = [-tall / 2, tall / 2];
      let passes = 0;
      for (; passes < 4; passes++) {
        const move = clearOf(lo, hi, bar5, head5);
        if (!move) break;
        [lo, hi] = move.back !== 1 ? [lo / move.back, hi / move.back] : [lo + move.up, hi + move.up];
      }
      expect(clearOf(lo, hi, bar5, head5), `a span of ${tall}`).toBeNull();
      expect(passes, `a span of ${tall}`).toBeLessThan(4);
    }
    // A top that leaves less than `MIN_ROOM` above the floor is not counted: the view's top is the ceiling, as without one.
    const high = 0.6;
    const tight = (1 - CLEAR_MARGIN - (-1 + 2 * high + CLEAR_MARGIN) - MIN_ROOM) / 2;
    expect(MIN_ROOM).toBe(0.12);
    // Just enough room: counted (the span under the heading moves or the camera steps back).
    expect(clearOf(0.3, 0.9, high, tight - 0.001)).not.toBeNull();
    expect(clearOf(0.3, 0.9, high, tight - 0.001)).not.toEqual(clearOf(0.3, 0.9, high));
    // A little more heading: not counted, and every answer is the one without a top.
    for (const [lo, hi] of [[0.3, 0.9], [0.1, 0.5], [-0.9, 0.9]] as const) expect(clearOf(lo, hi, high, tight + 0.001)).toEqual(clearOf(lo, hi, high));
    expect(clearOf(0.3, 0.9, high, tight + 0.001)).toBeNull();
  });
});
