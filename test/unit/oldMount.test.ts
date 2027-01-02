// The card that removes the connectors a part already has, the part that acts (DESIGN §8.2, §8.4): `OldMount` on a
// real Controller over a client that records each call and leaves it pending, and, for what must not abort, over the
// real RpcClient on a worker in this thread that holds a call. With it, what the first load's cards draw of it from
// those states: the button that opens the card, the line said afterwards, the wait for the scan (app/foundMount.ts,
// whose own rules are foundMount.test's), the card worked out behind that wait, which asks, and the seat card that
// waits for both (ui/steps/OldMount.tsx, ui/Guided.tsx).
import { h, options, type ComponentChild, type VNode } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { Controller, type GeomClient } from '../../src/app/controller';
import { BOARD_BETA } from '../../src/app/copy/board';
import * as COPY from '../../src/app/copy/oldMount';
import { oldMountHelp, statusText } from '../../src/app/copy/oldMount';
import { describeError, ERROR_TEXT } from '../../src/app/errors';
import { flowView, reconcile } from '../../src/app/flow';
import { CHECKING_AFTER_MS, foundMountOf, foundState, leadOf } from '../../src/app/foundMount';
import { asksFirst, guidedScreen, setGuidedFlags } from '../../src/app/guided';
import { oldMountOf } from '../../src/app/oldMount';
import { createStore, initialState, type AppState, type BackState, type RemovalState } from '../../src/app/store';
import { BEHIND_DIST, WALL_DIST } from '../../src/geom/tolerances';
import type { BackCandidate, MarkedSurface, ModelData, MountContext, Plane, Vec3 } from '../../src/geom/types';
import { HARD_CANCEL_MS, RpcClient, type CallOptions, type ReplayCall, type WorkerLike } from '../../src/rpc/client';
import { AppError, type AppErrorJSON, type ErrorCode, type FoundExisting, type FoundMount, type FoundRecess, type GeomOps, type OpArgs, type OpName, type OpResult, type RemovalBlock, type RemovalPreview, type Req, type Res } from '../../src/rpc/protocol';
import { serve, type Handlers, type ServerPort } from '../../src/rpc/server';
import { Guided } from '../../src/ui/Guided';
import { GuidedLater } from '../../src/ui/GuidedLater';
import type { Later } from '../../src/ui/LaterSteps';
import { DOUBLE_PRESS_MS } from '../../src/ui/GuidedParts';
import { OldMountCard, OldMountButton, RemovedNote, ScanShown, ScanWait } from '../../src/ui/steps/OldMount';
import type { Suggestion, SuggestResult } from '../../src/systems/types';

interface Call {
  op: string;
  args: unknown;
  options: CallOptions;
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

/** Records each call and leaves it pending until the test settles it. */
class FakeClient implements GeomClient {
  readonly calls: Call[] = [];
  call<K extends OpName<GeomOps>>(op: K, args: OpArgs<GeomOps, K>, options: CallOptions = {}): Promise<OpResult<GeomOps, K>> {
    return new Promise((resolve, reject) => {
      this.calls.push({ op, args, options, resolve: resolve as (r: unknown) => void, reject });
    });
  }
  setReplay(_provider: (() => ReplayCall<GeomOps>[]) | null): void {}
  last(op: string): Call {
    const call = [...this.calls].reverse().find((c) => c.op === op);
    if (!call) throw new Error(`no ${op} call`);
    return call;
  }
  count(op: string): number {
    return this.calls.filter((c) => c.op === op).length;
  }
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * The press of the element `testId` of `what` as it is drawn: the `onClick` of the element made with that test id while
 * `what` renders. (The cards' buttons hold state of their own, so they are read from a render, not called as functions.)
 */
function pressIn(what: ComponentChild, testId: string): (() => void) | null {
  let press: (() => void) | null = null;
  const before = options.vnode;
  options.vnode = (vnode: VNode) => {
    const props = vnode.props as { 'data-testid'?: string; onClick?: () => void };
    if (typeof vnode.type === 'string' && props['data-testid'] === testId && props.onClick) press = props.onClick;
    before?.(vnode);
  };
  try {
    renderToString(h('div', null, what));
  } finally {
    options.vnode = before;
  }
  return press;
}

/** The scan's answer with a hook find and, where given, a recess find. */
const both = (mount: FoundMount | null, recess: FoundRecess | null = null): FoundExisting => ({ mount, recess });

function model(name = 'Part'): ModelData {
  return {
    mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
    bodies: [{ name, triStart: 0, triCount: 1, solid: true, included: true }],
    format: 'stl',
    unit: { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null },
    // Larger than one hole of the board: Model's size question stays closed (app/sizeRule.ts).
    bbox: { min: [-60, 0, -40], max: [60, 30, 40] },
    volume: 1000,
    comM: [0, 15, 0],
    report: { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 },
    proxy: null,
  };
}
/** `m` as session.removeMount answers it: another mesh, and the bodies that were cut. */
const cut = (m: ModelData): ModelData => ({ ...m, mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) }, removed: { bodies: [0], plane: { n: [0, -1, 0], d: 10 } } });

function mount(): MountContext {
  const mask = { x0: -60, z0: -40, cell: 1, w: 1, h: 1, data: Uint8Array.of(1) };
  return {
    frame: frameOf({ n: [0, -1, 0], d: 0 }, [0, 0, 1], [0, 0, 0]),
    contact: mask,
    silhouette: mask,
    contactOutline: [],
    comW: [0, 0, 0],
    volume: null,
    size: { w: 120, h: 80, depth: 30 },
    contactRect: { x0: -60, z0: -40, x1: 60, z1: 40 },
    backIsBedFace: false,
    bed: { down: [0, 0, -1], level: 0 },
    padApplied: false,
  };
}

const SIDE = { plane: { n: [0, -1, 0], d: 0 } } as BackCandidate;
/** A part analysed, its side the user's own pick, Board and Model answered: the seat card's state. */
function analysed(over: Partial<AppState> = {}): AppState {
  return {
    ...initialState,
    phase: 'ready',
    model: model(),
    fileName: 'part.stl',
    back: { candidates: [SIDE], confidence: 1, chosen: 'picked', picked: SIDE, confirmed: false },
    up: { candidates: [{ u: [0, 0, 1], score: 1, terms: { gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 } }], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mount(),
    flow: { answered: { board: true, model: true }, open: null, returnTo: null },
    ...over,
  };
}

const surface = (d: number, n: Vec3 = [0, -1, 0]): MarkedSurface => ({ plane: { n, d }, area: 6000, depth: 10.6 });
const [A, B, C] = [surface(10), surface(18), surface(30, [0, 1, 0])] as const;
const SOLID = { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) };
const previewOf = (plane: Plane, pieces = 4, blocked: RemovalBlock | null = null): RemovalPreview => ({ plane, removed: blocked ? null : SOLID, pieces: blocked ? 0 : pieces, depth: 10.6, blocked });
const failure = (code: ErrorCode, reload = false): AppError => new AppError(code, code, reload ? { detail: { reload: 1 }, recoverable: false } : {});

function setup(initial: AppState = analysed()) {
  const store = createStore(initial, reconcile);
  const client = new FakeClient();
  const controller = new Controller(store, () => client, () => {});
  const removal = (): RemovalState => {
    const { removal } = store.get();
    if (!removal) throw new Error('no card');
    return removal;
  };
  return { store, client, controller, card: oldMountOf(controller), removal };
}

/** The card opened: the list answered with `surfaces`, Surface A previewed as `first`. */
async function opened(surfaces: readonly MarkedSurface[] = [A, B, C], first: RemovalPreview = previewOf(A.plane), initial?: AppState) {
  const s = setup(initial);
  s.card.start();
  await flush();
  s.client.last('analyze.surfaces').resolve(surfaces);
  await flush();
  s.client.last('build.removal').resolve(first);
  await flush();
  expect(s.removal()).toMatchObject({ selected: 0, preview: first, working: null, failed: null });
  return s;
}

/** `opened()`, "Remove them" pressed and session.removeMount with the worker. */
async function removing(initial?: AppState) {
  const s = await opened(undefined, undefined, initial);
  const before = s.store.get();
  const done = s.card.remove();
  await flush();
  return { ...s, before, done, call: s.client.last('session.removeMount') };
}

const [ORIGIN, DIR]: [Vec3, Vec3] = [[0, -100, 0], [0, 1, 0]];
const HIT = { tri: 7, pointM: [0, -10, 0] as Vec3, groupId: null };
type Opened = Awaited<ReturnType<typeof opened>>;

/** A click on the part that hits triangle 7, whose surface the worker answers as `found`. */
async function marked({ client, card }: Pick<Opened, 'client' | 'card'>, found: MarkedSurface | null): Promise<void> {
  card.markAt(ORIGIN, DIR);
  await flush();
  client.last('pick.ray').resolve(HIT);
  await flush();
  client.last('analyze.surfaceAt').resolve(found);
  await flush();
}

/** The analysis that follows a new model, answered: one side, its up and its frame. */
async function analysedAgain(client: FakeClient): Promise<void> {
  await flush();
  client.last('analyze.back').resolve({ candidates: [SIDE], confidence: 1 });
  await flush();
  client.last('analyze.up').resolve({ candidates: analysed().up?.candidates, confidence: 1 });
  await flush();
  client.last('session.setFrame').resolve(mount());
  await flush();
}

/** A removal made and analysed: the seat card's state afterwards. */
async function removedOnce(initial?: AppState) {
  const s = await removing(initial);
  const result = cut(s.before.model as ModelData);
  s.call.resolve(result);
  await s.done;
  await analysedAgain(s.client);
  expect(s.store.get()).toMatchObject({ phase: 'ready', busy: null, back: { candidates: [SIDE] }, removal: null });
  expect(s.store.get().model).toBe(result);
  return { ...s, result };
}

describe('app/oldMount: the list and the previews', () => {
  it('opening lists and previews Surface A', async () => {
    const { store, client, card, removal } = setup();
    const before = store.get();
    const working: RemovalState['working'][] = [];
    store.subscribe((s) => {
      if (s.removal && working.at(-1) !== s.removal.working) working.push(s.removal.working);
      // A preview changes no model, and takes no busy: picking stays on and the chips stay live.
      expect([s.model, s.back, s.up, s.mount, s.busy]).toEqual([before.model, before.back, before.up, before.mount, null]);
      expect(s.model).toBe(before.model);
    });
    card.start();
    expect(removal()).toEqual({ surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: 'list', failed: null });
    await flush();
    expect(client.calls.map((c) => [c.op, c.args])).toEqual([['analyze.surfaces', {}]]);
    client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    expect(client.calls.map((c) => [c.op, c.args])).toEqual([['analyze.surfaces', {}], ['build.removal', { plane: A.plane }]]);
    expect(removal()).toMatchObject({ surfaces: [A, B], selected: 0, plane: A.plane, preview: null, working: 'preview' });
    const preview = previewOf(A.plane);
    client.last('build.removal').resolve(preview);
    await flush();
    expect(removal().preview).toBe(preview);
    expect(removal()).toMatchObject({ selected: 0, marks: 0, working: null, failed: null });
    expect(working).toEqual(['list', 'preview', null]);
    for (const key of ['model', 'back', 'up', 'mount'] as const) expect(store.get()[key]).toBe(before[key]);
    // Nothing of the card is aborted: no call carries a signal.
    expect(client.calls.every((c) => c.options.signal === undefined)).toBe(true);
  });

  it('a part with no such surface: the list is empty, nothing is selected or previewed', async () => {
    const { client, card, removal } = setup();
    card.start();
    await flush();
    client.last('analyze.surfaces').resolve([]);
    await flush();
    expect(removal()).toMatchObject({ surfaces: [], selected: null, plane: null, preview: null, working: null });
    expect(client.calls).toHaveLength(1);
  });

  it('the link’s guard: nothing is written while busy, outside ready, without a side, or with a card open', async () => {
    const back = analysed().back as NonNullable<AppState['back']>;
    for (const over of [{ busy: { stage: 'candidates', frac: null } }, { phase: 'error' }, { phase: 'loading' }, { back: null }, { back: { ...back, candidates: [] } }, { model: null }] as Partial<AppState>[]) {
      const { store, client, card } = setup(analysed(over));
      card.start();
      await flush();
      expect(store.get().removal ?? null).toBeNull();
      expect(client.calls).toHaveLength(0);
    }
    const { store, client, card } = await opened();
    const open = store.get().removal;
    card.start();
    await flush();
    expect(store.get().removal).toBe(open);
    expect(client.count('analyze.surfaces')).toBe(1);
  });

  it('the latest choice wins: one call at a time, and of the choices waiting only the last is sent', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    card.select(2);
    await flush();
    // B's preview went at once; C's waits for its answer.
    expect(client.count('build.removal')).toBe(2);
    expect(client.last('build.removal').args).toEqual({ plane: B.plane });
    expect(removal()).toMatchObject({ selected: 2, plane: C.plane, preview: null, working: 'preview' });
    client.last('build.removal').resolve(previewOf(B.plane, 2));
    await flush();
    // B's answer is not shown, and the card still works: C's preview is with the worker now.
    expect(removal()).toMatchObject({ selected: 2, preview: null, working: 'preview' });
    expect(client.count('build.removal')).toBe(3);
    expect(client.last('build.removal').args).toEqual({ plane: C.plane });
    const ofC = previewOf(C.plane, 1);
    client.last('build.removal').resolve(ofC);
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: ofC, working: null });

    // Three quick choices send the one in flight and the last.
    card.select(0);
    card.select(1);
    card.select(2);
    await flush();
    expect(client.count('build.removal')).toBe(4);
    expect(client.last('build.removal').args).toEqual({ plane: A.plane });
    client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    expect(client.count('build.removal')).toBe(5);
    expect(client.last('build.removal').args).toEqual({ plane: C.plane });
    expect(removal()).toMatchObject({ selected: 2, preview: null, working: 'preview' });
    client.last('build.removal').resolve(ofC);
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: ofC, working: null });
  });

  it('interrupted: a list or a preview answered cancelled is sent once more; twice, the card says so', async () => {
    const { client, card, removal } = setup();
    card.start();
    await flush();
    client.last('analyze.surfaces').reject(failure('cancelled'));
    await flush();
    expect(client.count('analyze.surfaces')).toBe(2);
    client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    client.last('build.removal').reject(failure('cancelled'));
    await flush();
    expect(client.count('build.removal')).toBe(2);
    expect(removal()).toMatchObject({ surfaces: [A, B], working: 'preview', failed: null });
    client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    expect(removal()).toMatchObject({ selected: 0, preview: { pieces: 4 }, working: null, failed: null });

    // Twice: the action's failure, the selection and its plane kept; choosing a surface clears it.
    card.select(1);
    await flush();
    client.last('build.removal').reject(failure('cancelled'));
    await flush();
    client.last('build.removal').reject(failure('cancelled'));
    await flush();
    expect(removal()).toMatchObject({ selected: 1, plane: B.plane, preview: null, working: null, failed: { code: 'cancelled' } });
    expect(statusText(removal(), 'Click')).toBe('That was interrupted. Pick the surface again.');
    card.select(1);
    expect(removal()).toMatchObject({ failed: null, working: 'preview' });

    const listed = setup();
    listed.card.start();
    await flush();
    listed.client.last('analyze.surfaces').reject(failure('cancelled'));
    await flush();
    listed.client.last('analyze.surfaces').reject(failure('cancelled'));
    await flush();
    expect(listed.removal()).toMatchObject({ surfaces: null, working: null, failed: { code: 'cancelled' } });
  });

  it('interrupted after the card was left: nothing is sent again for nobody', async () => {
    // A preview in flight when the card is left by Back, answered `cancelled` by a respawn another call caused.
    const closed = await opened();
    closed.card.select(1);
    await flush();
    const sent = closed.client.calls.length;
    closed.card.end();
    closed.client.last('build.removal').reject(failure('cancelled'));
    await flush();
    expect(closed.client.calls).toHaveLength(sent);
    expect(closed.store.get()).toMatchObject({ removal: null, phase: 'ready', error: null });

    // The same with the card opened again meanwhile: the old card's call is not sent again, and the new card lists.
    const again = await opened();
    again.card.select(1);
    await flush();
    again.card.end();
    again.card.start();
    again.client.last('build.removal').reject(failure('cancelled'));
    await flush();
    expect(again.client.count('build.removal')).toBe(2);
    expect(again.client.count('analyze.surfaces')).toBe(2);
    expect(again.removal()).toMatchObject({ surfaces: null, working: 'list', failed: null });

    // A list left in flight, and a click's ray.
    const listing = setup();
    listing.card.start();
    await flush();
    listing.card.end();
    listing.client.last('analyze.surfaces').reject(failure('cancelled'));
    await flush();
    expect(listing.client.calls).toHaveLength(1);
    const clicked = await opened();
    clicked.card.markAt(ORIGIN, DIR);
    await flush();
    clicked.card.end();
    clicked.client.last('pick.ray').reject(failure('cancelled'));
    await flush();
    expect(clicked.client.count('pick.ray')).toBe(1);
  });

  it('stopped for good: an error only a reload helps, from the list or a preview, is the error phase', async () => {
    const listed = setup();
    listed.card.start();
    await flush();
    listed.client.last('analyze.surfaces').reject(failure('out-of-memory', true));
    await flush();
    expect(listed.store.get()).toMatchObject({ phase: 'error', error: { code: 'out-of-memory', detail: { reload: 1 } } });
    // The card's component unmounts with the phase, which ends it.
    listed.card.end();
    expect(listed.store.get().removal).toBeNull();

    const previewed = await opened();
    previewed.card.select(1);
    await flush();
    previewed.client.last('build.removal').reject(failure('internal', true));
    await flush();
    expect(previewed.store.get()).toMatchObject({ phase: 'error', error: { code: 'internal', detail: { reload: 1 } } });

    const clicked = await opened();
    clicked.card.markAt(ORIGIN, DIR);
    await flush();
    clicked.client.last('pick.ray').reject(failure('out-of-memory', true));
    await flush();
    expect(clicked.store.get()).toMatchObject({ phase: 'error', error: { code: 'out-of-memory', detail: { reload: 1 } } });
  });
});

describe('app/oldMount: a click on the part', () => {
  it('a click marks a surface', async () => {
    const s = await opened();
    const { store, client, card, removal } = s;
    // A miss changes nothing, and a preview in flight for the selection is still written when it answers.
    card.select(1);
    card.markAt(ORIGIN, DIR);
    await flush();
    expect(client.count('pick.ray')).toBe(0);
    const ofB = previewOf(B.plane, 2);
    client.last('build.removal').resolve(ofB);
    await flush();
    expect(client.last('pick.ray').args).toEqual({ originM: ORIGIN, dirM: DIR });
    expect(client.last('pick.ray').options.signal).toBeUndefined();
    expect(removal()).toMatchObject({ selected: 1, preview: ofB, working: 'preview', marks: 0 });
    client.last('pick.ray').resolve(null);
    await flush();
    expect(removal()).toMatchObject({ selected: 1, preview: ofB, working: null, marks: 0 });
    // With nothing in flight a miss writes nothing at all, and neither does a click before pick.ray has answered.
    const untouched = store.get().removal;
    card.markAt(ORIGIN, DIR);
    await flush();
    client.last('pick.ray').resolve(null);
    await flush();
    card.markAt(ORIGIN, DIR);
    await flush();
    expect(store.get().removal).toBe(untouched);

    // A hit: counted, and the card works. A spot that is not flat clears the selection and the red, and says so.
    client.last('pick.ray').resolve(HIT);
    await flush();
    expect(removal()).toMatchObject({ marks: 1, working: 'preview', selected: 1 });
    expect(client.last('analyze.surfaceAt').args).toEqual({ tri: 7 });
    client.last('analyze.surfaceAt').resolve(null);
    await flush();
    expect(removal()).toMatchObject({ selected: null, plane: null, preview: null, notFlat: true, working: null, marks: 1, picked: null });
    expect(statusText(removal(), 'Click')).toBe('That spot is not on a flat surface.');

    // A surface on a listed chip's plane (the list's own rule for repeats) selects that chip and adds none.
    const previews = client.count('build.removal');
    await marked(s, { plane: { n: [0, -1, 0], d: 18.04 }, area: 1, depth: 2.6 });
    expect(removal()).toMatchObject({ selected: 1, plane: B.plane, picked: null, notFlat: false, working: 'preview', marks: 2 });
    expect(client.count('build.removal')).toBe(previews + 1);
    expect(client.last('build.removal').args).toEqual({ plane: B.plane });
    client.last('build.removal').resolve(ofB);
    await flush();

    // Any other surface becomes the picked one, selected and previewed; it stays when another chip is chosen.
    const top: MarkedSurface = { plane: { n: [0, 0, 1], d: 30 }, area: 2000, depth: 0 };
    await marked(s, top);
    expect(removal()).toMatchObject({ selected: 'picked', picked: top, plane: top.plane, preview: null, working: 'preview', marks: 3 });
    expect(client.last('build.removal').args).toEqual({ plane: top.plane });
    client.last('build.removal').resolve(previewOf(top.plane, 0, 'nothing'));
    await flush();
    expect(statusText(removal(), 'Click')).toBe('Nothing sticks out of this surface.');
    card.select(0);
    await flush();
    client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    expect(removal()).toMatchObject({ selected: 0, picked: top, preview: { pieces: 4 } });
    card.select('picked');
    expect(removal()).toMatchObject({ selected: 'picked', plane: top.plane, working: 'preview' });
    await flush();
    client.last('build.removal').resolve(previewOf(top.plane, 0, 'nothing'));
    await flush();
    // The next surface marked in the view that is not listed takes its place.
    const side: MarkedSurface = { plane: { n: [1, 0, 0], d: 50 }, area: 1200, depth: 0 };
    await marked(s, side);
    expect(removal()).toMatchObject({ selected: 'picked', picked: side, plane: side.plane });
  });

  it('a chip chosen after a click is never overwritten by it; of quick clicks only the latest is followed', async () => {
    const { client, card, removal } = await opened();
    card.markAt(ORIGIN, DIR);
    card.select(2);
    await flush();
    client.last('pick.ray').resolve(HIT);
    await flush();
    // The click is no longer the latest action: no surface is asked for, and chip 2's preview goes next.
    expect(client.count('analyze.surfaceAt')).toBe(0);
    expect(client.last('build.removal').args).toEqual({ plane: C.plane });
    client.last('build.removal').resolve(previewOf(C.plane, 1));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, plane: C.plane, preview: { pieces: 1 }, working: null, marks: 0 });

    // Three quick clicks: the first's ray is with the worker, the second gives way to the third.
    const rays = client.count('pick.ray');
    card.markAt(ORIGIN, DIR);
    card.markAt(ORIGIN, DIR);
    card.markAt(ORIGIN, DIR);
    await flush();
    expect(client.count('pick.ray')).toBe(rays + 1);
    client.last('pick.ray').resolve(HIT);
    await flush();
    expect(client.count('pick.ray')).toBe(rays + 2);
    client.last('pick.ray').resolve(HIT);
    await flush();
    expect(client.count('analyze.surfaceAt')).toBe(1);
    expect(removal()).toMatchObject({ marks: 1, working: 'preview' });
    // Two more while the surface is asked for: its answer is dropped, and one more surface is asked for at most.
    card.markAt(ORIGIN, DIR);
    card.markAt(ORIGIN, DIR);
    client.last('analyze.surfaceAt').resolve(A);
    await flush();
    expect(removal()).toMatchObject({ selected: 2, marks: 1 });
    client.last('pick.ray').resolve(HIT);
    await flush();
    expect(client.count('pick.ray')).toBe(rays + 3);
    expect(client.count('analyze.surfaceAt')).toBe(2);
    client.last('analyze.surfaceAt').resolve(A);
    await flush();
    expect(removal()).toMatchObject({ selected: 0, plane: A.plane, marks: 2, working: 'preview' });
  });
});

describe('app/oldMount: a click on the red', () => {
  // What is shown to come off stands past the card's plane (A: n·p = 10, outward -y): a point with y below -10.
  const past = (mm: number): typeof HIT => ({ tri: 7, pointM: [3, -10 - mm, 5], groupId: null });
  /** A click whose ray answers `hit`: the surface is then asked for, and nothing else has happened yet. */
  async function pressed({ client, card }: Pick<Opened, 'client' | 'card'>, hit: typeof HIT): Promise<void> {
    card.markAt(ORIGIN, DIR);
    await flush();
    client.last('pick.ray').resolve(hit);
    await flush();
  }

  it('the margin is the cut’s own: what stands more than BEHIND_DIST past the plane comes off', () => {
    expect(BEHIND_DIST).toBe(0.2);
    expect(BEHIND_DIST).toBeGreaterThan(WALL_DIST);
  });

  for (const [what, answer] of [
    ['a spot that is not flat', null],
    ['a surface the list does not have (a connector’s own face)', { plane: { n: [0, -1, 0], d: 20.6 }, area: 40, depth: 0 }],
    ['the listed surface already chosen', { plane: { n: [0, -1, 0], d: 10.04 }, area: 6000, depth: 10.6 }],
  ] as const) {
    it(`${what}: nothing is written at any moment; the same press behind a chip chosen meanwhile is dropped, and the chip’s preview is sent`, async () => {
      const s = await opened();
      const { store, client, card } = s;
      const before = store.get().removal;
      const previews = client.count('build.removal');
      await pressed(s, past(1));
      // The ray has hit: the surface is asked for, and the card is the same object, not counted and not working.
      expect(client.last('analyze.surfaceAt').args).toEqual({ tri: 7 });
      expect(store.get().removal).toBe(before);
      client.last('analyze.surfaceAt').resolve(answer);
      await flush();
      expect(store.get().removal).toBe(before);
      expect(before).toMatchObject({ selected: 0, plane: A.plane, preview: { pieces: 4 }, marks: 0, working: null, notFlat: false, picked: null });
      expect(client.count('build.removal')).toBe(previews);

      // The same press behind a ray still out, a chip chosen meanwhile: the click is no longer the latest action and
      // its ray's answer is dropped; chip B's preview, which waited, is sent.
      card.markAt(ORIGIN, DIR);
      await flush();
      card.select(1);
      client.last('pick.ray').resolve(past(1));
      await flush();
      expect(client.last('build.removal').args).toEqual({ plane: B.plane });
      client.last('build.removal').resolve(previewOf(B.plane, 2));
      await flush();
      expect(s.removal()).toMatchObject({ selected: 1, preview: { pieces: 2 }, working: null, marks: 0 });
    });
  }

  it('after a click on the red that changed nothing the card takes the next action as ever', async () => {
    const s = await opened();
    const { client, card, removal } = s;
    await pressed(s, past(1));
    const untouched = s.store.get().removal;
    client.last('analyze.surfaceAt').resolve(null);
    await flush();
    expect(s.store.get().removal).toBe(untouched);
    // The card takes the next action as ever: chip C.
    card.select(2);
    await flush();
    expect(client.last('build.removal').args).toEqual({ plane: C.plane });
    client.last('build.removal').resolve(previewOf(C.plane, 1));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: { pieces: 1 }, working: null, marks: 0 });
  });

  it('another listed surface under the red (a raised pad the connectors stand on): nothing until its surface is known, then it is chosen, counted and previewed', async () => {
    const s = await opened();
    const { store, client, removal } = s;
    const before = store.get().removal;
    const previews = client.count('build.removal');
    await pressed(s, past(8));
    expect(store.get().removal).toBe(before);
    expect(client.count('build.removal')).toBe(previews);
    // The pad's top, on Surface B's plane by the list's own rule for repeats.
    client.last('analyze.surfaceAt').resolve({ plane: { n: [0, -1, 0], d: 18.03 }, area: 900, depth: 2.6 });
    await flush();
    expect(removal()).toMatchObject({ selected: 1, plane: B.plane, picked: null, preview: null, notFlat: false, failed: null, working: 'preview', marks: 1 });
    expect(client.count('build.removal')).toBe(previews + 1);
    expect(client.last('build.removal').args).toEqual({ plane: B.plane });
    client.last('build.removal').resolve(previewOf(B.plane, 2));
    await flush();
    expect(removal()).toMatchObject({ selected: 1, preview: { pieces: 2 }, working: null, marks: 1 });
  });

  it('not on the red: a hit within the cut’s margin of the plane, and any hit while nothing is shown to come off, is counted and works before its surface is known', async () => {
    // Half the margin past the plane: the wall itself, or something too low to come off.
    const near = await opened();
    await pressed(near, past(BEHIND_DIST / 2));
    expect(near.removal()).toMatchObject({ marks: 1, working: 'preview', selected: 0 });
    near.client.last('analyze.surfaceAt').resolve(null);
    await flush();
    expect(near.removal()).toMatchObject({ selected: null, plane: null, notFlat: true, marks: 1, working: null });

    // Just past the margin it is the red.
    const just = await opened();
    const same = just.store.get().removal;
    await pressed(just, past(BEHIND_DIST * 1.5));
    expect(just.store.get().removal).toBe(same);

    // A refused preview shows no red: the same point 1 mm past the plane is a click as any other.
    const refused = await opened(undefined, previewOf(A.plane, 0, 'too-much'));
    await pressed(refused, past(1));
    expect(refused.removal()).toMatchObject({ marks: 1, working: 'preview' });
    refused.client.last('analyze.surfaceAt').resolve({ plane: { n: [0, -1, 0], d: 20.6 }, area: 40, depth: 0 });
    await flush();
    expect(refused.removal()).toMatchObject({ selected: 'picked', plane: { d: 20.6 }, marks: 1, working: 'preview' });

    // No preview at all (the selection cleared by a spot that was not flat): the same.
    const none = await opened();
    await marked(none, null);
    expect(none.removal()).toMatchObject({ preview: null, plane: null, marks: 1 });
    await pressed(none, past(1));
    expect(none.removal()).toMatchObject({ marks: 2, working: 'preview' });
  });
});

describe('app/oldMount: Remove them', () => {
  it('removing replaces the model, and the analysis runs again', async () => {
    const { store, client, done, call, before } = await removing();
    expect(call.args).toEqual({ plane: A.plane });
    expect(store.get()).toMatchObject({ busy: { stage: 'update' }, removal: { working: 'remove' } });
    const result = cut(before.model as ModelData);
    call.resolve(result);
    await done;
    expect(store.get().model).toBe(result);
    expect(store.get()).toMatchObject({ phase: 'ready', removal: null, back: null, busy: { stage: 'candidates' } });
    // The part before is kept, by reference, before the analysis answers: the seat card, which waits for the side,
    // never shows its line without "Put them back".
    expect(store.get().restore).toBe(before.model);
    await flush();
    client.last('analyze.back').resolve({ candidates: [], confidence: 0 });
    await flush();
    expect(store.get()).toMatchObject({ back: { candidates: [] }, busy: null, model: { removed: { bodies: [0] } } });
    expect(store.get().restore).toBe(before.model);
  });

  it('a second removal keeps the first part to put back; a part cut before a unit change has none', async () => {
    const first = await removedOnce();
    const original = first.before.model;
    expect(first.store.get().restore).toBe(original);
    first.card.start();
    await flush();
    first.client.last('analyze.surfaces').resolve([B]);
    await flush();
    first.client.last('build.removal').resolve(previewOf(B.plane, 2));
    await flush();
    const done = first.card.remove();
    await flush();
    const twice = cut(first.result);
    first.client.last('session.removeMount').resolve(twice);
    await done;
    expect(first.store.get().model).toBe(twice);
    expect(first.store.get().restore).toBe(original);

    // Its first connectors went before a unit or body change, which ended what could be put back: nothing is kept.
    const later = await removedOnce(analysed({ model: cut(model()) }));
    expect(later.store.get().restore ?? null).toBeNull();
  });

  it('Remove them sends the found lips with a cut at the found wall, and nothing with any other cut', async () => {
    const part = model();
    const find = (down: Vec3 | null, at: MarkedSurface = A): FoundMount => ({ surface: at, tier: 'sure', confidence: 0.9, matched: 4, others: 0, down });
    /** What "Remove them" sends with `found` in the store, the card on Surface A or on the chip `chip`. */
    const sent = async (found: AppState['found'], chip?: number): Promise<unknown> => {
      const s = await opened(undefined, undefined, analysed({ model: part, ...(found === undefined ? {} : { found }) }));
      if (chip !== undefined) {
        s.card.select(chip);
        await flush();
        s.client.last('build.removal').resolve(previewOf(([A, B, C][chip] as MarkedSurface).plane));
        await flush();
      }
      void s.card.remove();
      await flush();
      return s.client.last('session.removeMount').args;
    };
    // The card on the found wall: the plane is the card's own, the lips the find's.
    expect(await sent(foundState(part, both(find([0, 0, -1]))))).toStrictEqual({ plane: A.plane, down: [0, 0, -1] });
    // The found wall as the scan fitted it, within the list's tolerance of the row.
    expect(await sent(foundState(part, both(find([0, 0, -1], { ...A, plane: { n: A.plane.n, d: A.plane.d + 0.04 } }))))).toStrictEqual({ plane: A.plane, down: [0, 0, -1] });
    // On another chip the found lips did not stand on the cut: nothing of them is sent, not even a key.
    expect(await sent(foundState(part, both(find([0, 0, -1]))), 1)).toStrictEqual({ plane: B.plane });
    expect(await sent(foundState(part, both(find([0, 0, -1]))), 2)).toStrictEqual({ plane: C.plane });
    // A hedged find that has a way down (hooks by themselves, §8.1 step 7b): the same at its wall, the same on another.
    const hedged: FoundMount = { ...find([0, 0, -1]), tier: 'maybe', confidence: 0.7, matched: 1 };
    expect(foundState(part, both(hedged)).lead).toMatchObject({ kind: 'mount', tier: 'maybe', down: [0, 0, -1] });
    expect(await sent(foundState(part, both(hedged)))).toStrictEqual({ plane: A.plane, down: [0, 0, -1] });
    expect(await sent(foundState(part, both(hedged)), 1)).toStrictEqual({ plane: B.plane });
    // Lips that say no way, a find of another part, nothing found, and a scan that has not ended.
    expect(await sent(foundState(part, both(find(null))))).toStrictEqual({ plane: A.plane });
    expect(await sent(foundState(model(), both(find([0, 0, -1]))))).toStrictEqual({ plane: A.plane });
    expect(await sent(foundState(part, both(null)))).toStrictEqual({ plane: A.plane });
    expect(await sent(null)).toStrictEqual({ plane: A.plane });
    expect(await sent(undefined)).toStrictEqual({ plane: A.plane });
  });

  it('remove sends nothing it should not', async () => {
    // No card.
    const none = setup();
    await none.card.remove();
    // While it works.
    const working = await opened();
    working.card.select(1);
    await working.card.remove();
    // A refused preview.
    const refused = await opened(undefined, previewOf(A.plane, 0, 'nothing'));
    await refused.card.remove();
    // After a failure.
    const failed = await opened();
    failed.card.select(1);
    await flush();
    failed.client.last('build.removal').reject(failure('internal'));
    await flush();
    expect(failed.removal().failed).toMatchObject({ code: 'internal' });
    await failed.card.remove();
    // The store's model replaced by another object since the preview.
    const replaced = await opened();
    replaced.store.set({ model: { ...(replaced.store.get().model as ModelData) } });
    await replaced.card.remove();
    for (const s of [none, working, refused, failed, replaced]) {
      await flush();
      expect(s.client.count('session.removeMount')).toBe(0);
      expect(s.store.get().busy).toBeNull();
    }

    // During a removal the chips take no press: nothing is sent, nothing written.
    const { store, client, card } = await removing();
    const pressed = store.get().removal;
    const sent = client.calls.length;
    card.select(1);
    card.markAt(ORIGIN, DIR);
    await flush();
    expect(client.calls).toHaveLength(sent);
    expect(store.get().removal).toBe(pressed);
  });

  it('a failed removal keeps the card: the part is unchanged, and the card says why', async () => {
    for (const code of ['removal-failed', 'not-solid', 'out-of-memory'] as const) {
      const { store, client, card, removal, done, call, before } = await removing();
      call.reject(failure(code));
      await done;
      expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: null });
      expect(store.get().model).toBe(before.model);
      expect(store.get().back).toBe(before.back);
      expect(removal()).toMatchObject({ preview: null, selected: 0, plane: A.plane, working: null, failed: { code } });
      // Choosing a surface, the same one too, clears the failure and previews again.
      const previews = client.count('build.removal');
      card.select(0);
      await flush();
      expect(removal()).toMatchObject({ failed: null, working: 'preview' });
      expect(client.count('build.removal')).toBe(previews + 1);
    }
  });

  it('a removal cancelled by the card’s own Cancel leaves the card as before the press; one interrupted says so', async () => {
    const own = await removing();
    own.card.cancel();
    expect(own.call.options.signal?.aborted).toBe(true);
    own.call.reject(failure('cancelled'));
    await own.done;
    expect(own.store.get().removal).toEqual(own.before.removal);
    expect(own.store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });
    expect(own.store.get().model).toBe(own.before.model);

    // The status strip's Cancel is the user's too (the controller's own cancel, not the card's): nothing was interrupted.
    const strip = await removing();
    strip.controller.cancel();
    expect(strip.call.options.signal?.aborted).toBe(true);
    strip.call.reject(failure('cancelled'));
    await strip.done;
    expect(strip.store.get().removal).toEqual(strip.before.removal);
    expect(statusText(strip.removal(), 'Click')).toBe('This removes 4 pieces that stick out up to 10.6 mm.');
    expect(strip.store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });

    // Cancelled before it was sent (only the user's Cancel does that): the same, and nothing went to the worker.
    const early = await opened();
    const before = early.store.get().removal;
    const pressed = early.card.remove();
    early.controller.cancel();
    await pressed;
    expect(early.client.count('session.removeMount')).toBe(0);
    expect(early.store.get().removal).toEqual(before);
    expect(early.store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });

    // A cancelled nobody asked for (a respawn another call caused): a press never looks as if it did nothing.
    const other = await removing();
    other.call.reject(failure('cancelled'));
    await other.done;
    expect(other.removal()).toMatchObject({ ...other.before.removal, failed: { code: 'cancelled' } });
    expect(statusText(other.removal(), 'Click')).toBe('That was interrupted. Pick the surface again.');
    expect(other.store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });
  });

  it('an error only a reload helps, from the removal: the error phase', async () => {
    const { store, done, call } = await removing();
    call.reject(failure('out-of-memory', true));
    await done;
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, error: { code: 'out-of-memory', detail: { reload: 1 } } });
  });
});

describe('app/oldMount: a card closed during a removal stays closed', () => {
  /** A removal under way, then a step opened from the strip: the card's component unmounts, which ends the card. */
  async function left() {
    const s = await removing();
    s.controller.openStep('board');
    s.card.end();
    expect(s.store.get()).toMatchObject({ removal: null, flow: { open: 'board' } });
    return s;
  }

  it('cancelled: nothing is shown', async () => {
    const { store, controller, done, call } = await left();
    controller.cancel();
    call.reject(failure('cancelled'));
    await done;
    expect(store.get()).toMatchObject({ removal: null, phase: 'ready', error: null, busy: null });
  });

  it('failed: no card is left to say it, so it is the error phase, as a failed unit change', async () => {
    const { store, done, call, before } = await left();
    call.reject(failure('removal-failed'));
    await done;
    expect(store.get()).toMatchObject({ removal: null, phase: 'error', error: { code: 'removal-failed' }, busy: null });
    expect(store.get().model).toBe(before.model);
  });

  it('answered: the store follows the session', async () => {
    const { store, done, call, before } = await left();
    const result = cut(before.model as ModelData);
    call.resolve(result);
    await done;
    expect(store.get().model).toBe(result);
    expect(store.get()).toMatchObject({ removal: null, phase: 'ready', error: null });
    expect(store.get().restore).toBe(before.model);
  });

  it('a file dropped during a removal: the load owns the phase, and no error of the removal is shown', async () => {
    const { store, client, controller, done, call } = await removing();
    const seen: unknown[] = [];
    store.subscribe((s) => seen.push(s.removal));
    const loading = controller.loadFile({ name: 'next.stl', size: 684, arrayBuffer: async () => new ArrayBuffer(8) });
    expect(call.options.signal?.aborted).toBe(true);
    call.reject(failure('cancelled'));
    await done;
    await flush();
    const next = model('Next');
    client.last('session.load').resolve(next);
    await loading;
    expect(seen.every((removal) => removal === null)).toBe(true);
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, removal: null });
    expect(store.get().model).toBe(next);
  });

  it('a unit click queued behind a removal that then fails: the error phase shows, as a failed unit change does', async () => {
    const { store, client, controller, done, call, before } = await removing();
    const unit = controller.setUnit('inch');
    // The unit's click closes the card: its planes are in the old scale.
    expect(store.get().removal).toBeNull();
    call.reject(failure('removal-failed'));
    await Promise.all([done, unit]);
    expect(store.get()).toMatchObject({ phase: 'error', error: { code: 'removal-failed' }, busy: null, removal: null });
    expect(store.get().model).toBe(before.model);
    expect(client.count('session.setUnit')).toBe(0);
  });
});

describe('app/oldMount: Put them back', () => {
  it('restores the part as it was before any removal, the object main kept, and analyses it again', async () => {
    const { store, client, card, before } = await removedOnce();
    const original = before.model as ModelData;
    const analyses = client.count('analyze.back');
    const done = card.putBack();
    expect(card.puttingBack()).toBe(true);
    expect(store.get().busy).toEqual({ stage: 'update', frac: null });
    await flush();
    const call = client.last('session.load');
    expect((call.args as { model: ModelData }).model).toBe(original);
    // The worker answers its own copy; the store takes the object main kept.
    call.resolve(structuredClone(original));
    await done;
    expect(card.puttingBack()).toBe(false);
    expect(store.get().model).toBe(original);
    expect(store.get()).toMatchObject({ phase: 'ready', restore: null, removal: null, back: null, busy: { stage: 'candidates' } });
    await flush();
    expect(client.count('analyze.back')).toBe(analyses + 1);
  });

  it('no effect with nothing to put back, while something is in flight, or with the card open', async () => {
    const none = setup();
    await none.card.putBack();
    expect(none.client.calls).toHaveLength(0);

    const { store, client, card } = await removedOnce();
    const sent = client.calls.length;
    store.set({ busy: { stage: 'frame', frac: null } });
    await card.putBack();
    store.set({ busy: null });
    card.start();
    await card.putBack();
    await flush();
    expect(client.calls.map((c) => c.op).slice(sent)).toEqual(['analyze.surfaces']);
    expect(card.puttingBack()).toBe(false);
  });

  it('a failure is the error phase, with the part to put back kept; a cancelled one changes nothing', async () => {
    const failed = await removedOnce();
    const restore = failed.store.get().restore;
    const first = failed.card.putBack();
    await flush();
    failed.client.last('session.load').reject(failure('internal'));
    await first;
    expect(failed.store.get()).toMatchObject({ phase: 'error', error: { code: 'internal' }, busy: null });
    expect(failed.store.get().restore).toBe(restore);
    expect(failed.store.get().model).toBe(failed.result);

    const stopped = await removedOnce();
    const second = stopped.card.putBack();
    await flush();
    stopped.controller.cancel();
    stopped.client.last('session.load').reject(failure('cancelled'));
    await second;
    expect(stopped.store.get()).toMatchObject({ phase: 'ready', error: null, busy: null });
    expect(stopped.store.get().restore).toBe(stopped.before.model);
    expect(stopped.store.get().model).toBe(stopped.result);
  });
});

/**
 * The button that opens the card, as drawn: a bordered `.button` whose label is followed by the Beta mark, inside it
 * and one space after the label (the button's name reads "… already has Beta", not "… hasBeta").
 * Null when the page has none.
 */
const entry = (html: string): { cls: string; text: string; beta: string; disabled: boolean } | null => {
  const found = /<button([^>]*data-testid="g-old-mount-link"[^>]*)>([^<]*) <span class="g-beta">([^<]*)<\/span><\/button>/.exec(html);
  return found ? { cls: /class="([^"]*)"/.exec(found[1] ?? '')?.[1] ?? '', text: found[2] ?? '', beta: found[3] ?? '', disabled: /\sdisabled(\s|=|$)/.test(found[1] ?? '') } : null;
};
const ENTRY = { cls: 'button', text: 'Remove connectors the part already has', beta: 'Beta', disabled: false };

describe('ui/steps/OldMount: the link and the line said afterwards, drawn from those states', () => {
  /** A button of the drawn markup by its test id: its text, and whether it is disabled. */
  const button = (html: string, testId: string): { text: string; disabled: boolean } | null => {
    const found = new RegExp(`<button([^>]*data-testid="${testId}"[^>]*)>([^<]*)</button>`).exec(html);
    return found ? { text: found[2] ?? '', disabled: /\sdisabled(\s|=|$)/.test(found[1] ?? '') } : null;
  };

  it('“Put them back” reads “Putting them back…” and is disabled while it works, and only then', async () => {
    const { store, client, controller, card } = await removedOnce();
    const line = (): string => renderToString(h(RemovedNote, { state: store.get(), controller }));
    expect(line()).toContain('skadify removed the old connectors.');
    expect(button(line(), 'g-put-back')).toEqual({ text: 'Put them back', disabled: false });
    // Each change of the store is drawn a microtask later, as the page draws it.
    const drawn: (ReturnType<typeof button> & { busy: boolean })[] = [];
    store.subscribe(() => void Promise.resolve().then(() => drawn.push({ ...(button(line(), 'g-put-back') ?? { text: '', disabled: false }), busy: store.get().busy !== null })));
    const done = card.putBack();
    await flush();
    expect(drawn).toEqual([{ text: 'Putting them back…', disabled: true, busy: true }]);
    // Cancelled: the store's last change is drawn with the link as it was, though `putBack` has not returned yet.
    controller.cancel();
    client.last('session.load').reject(failure('cancelled'));
    await done;
    await flush();
    expect(drawn.at(-1)).toEqual({ text: 'Put them back', disabled: false, busy: false });
    expect(card.puttingBack()).toBe(false);
    expect(store.get().restore).not.toBeNull();

    // Cancelled before it was sent: the same.
    drawn.length = 0;
    const early = card.putBack();
    controller.cancel();
    await early;
    await flush();
    expect(client.count('session.load')).toBe(1);
    expect(drawn.at(-1)).toEqual({ text: 'Put them back', disabled: false, busy: false });

    // Another update under way is not the put-back: the link waits, and says what it does.
    void controller.setUnit('inch');
    expect(button(line(), 'g-put-back')).toEqual({ text: 'Put them back', disabled: true });
    // Once the part before cannot be put back (the unit changed), the line stays without the link.
    expect(renderToString(h(RemovedNote, { state: { ...store.get(), restore: null }, controller }))).toMatch(/skadify removed the old connectors\.\s*<\/p>$/);
  });

  it('the link that opens the card: there once a side was found, and disabled while something is in flight', () => {
    const { store, controller } = setup();
    const link = (over: Partial<AppState> = {}): string => renderToString(h(OldMountButton, { state: { ...store.get(), ...over }, controller }));
    // A bordered button, not a link, with the Beta mark inside it and nothing else: the whole of what is drawn.
    expect(entry(link())).toEqual(ENTRY);
    expect(link()).toBe('<button type="button" class="button" data-testid="g-old-mount-link">Remove connectors the part already has <span class="g-beta">Beta</span></button>');
    // Its name, as the text reads: the label and the mark a space apart.
    expect(link().replace(/<[^>]*>/g, '')).toBe('Remove connectors the part already has Beta');
    expect(entry(link({ busy: { stage: 'candidates', frac: null } }))).toEqual({ ...ENTRY, disabled: true });
    // Under an error banner too: its press would do nothing there (`OldMount.start` wants the ready phase).
    expect(entry(link({ phase: 'error' }))).toEqual({ ...ENTRY, disabled: true });
    const back = store.get().back as NonNullable<AppState['back']>;
    expect(link({ back: { ...back, candidates: [] } })).toBe('');
    expect(link({ back: null })).toBe('');
  });

  it('the pick-side card carries the link: it opens the card, and Back returns to the pick-side card', async () => {
    // No side selected: the card that asks for one (no fixture reaches it in a browser).
    const back = analysed().back as NonNullable<AppState['back']>;
    const { store, client, controller, card, removal } = setup(analysed({ back: { ...back, picked: null }, up: null, mount: null }));
    const later = { OldMountButton } as unknown as Later;
    const page = (chunk: Later | null): string => renderToString(h(Guided, { state: store.get(), view: flowView(store.get()), controller, later: chunk, laterFailed: false, onFile: () => {} }));
    const screen = (): string => guidedScreen(store.get(), flowView(store.get()), { fixing: false, manual: false });
    expect(screen()).toBe('pick-side');
    expect(page(later)).toContain('data-testid="g-pick-side"');
    expect(entry(page(later))).toEqual(ENTRY);
    // In the bar's middle, right after the list's link, as its sibling.
    expect(page(later)).toMatch(/data-testid="g-side-list"[^>]*>[^<]*<\/button><button[^>]*data-testid="g-old-mount-link"/);
    // Before the later steps' chunk has loaded the card is there without it.
    expect(page(null)).toContain('data-testid="g-pick-side"');
    expect(page(null)).not.toContain('g-old-mount-link');

    // The link's press: the card opens over the pick-side card and lists.
    pressIn(h(OldMountButton, { state: store.get(), controller }), 'g-old-mount-link')?.();
    expect(screen()).toBe('old-mount');
    await flush();
    client.last('analyze.surfaces').resolve([A]);
    await flush();
    client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    expect(removal()).toMatchObject({ selected: 0, preview: { pieces: 4 }, working: null });
    // Back: nothing was changed, and the card it was opened from returns.
    card.end();
    expect(screen()).toBe('pick-side');
    expect(entry(page(later))).toEqual(ENTRY);
  });
});

describe('app/oldMount: the card opened on the surface skadify found', () => {
  /** The link pressed with `found`, the list answered `surfaces`. */
  async function openedOn(found: MarkedSurface | undefined, surfaces: readonly MarkedSurface[], initial?: AppState) {
    const s = setup(initial);
    s.card.start(found);
    await flush();
    s.client.last('analyze.surfaces').resolve(surfaces);
    await flush();
    return s;
  }
  /** The found wall as the scan answers it: the plane of row C, as another object. */
  const FOUND: MarkedSurface = { plane: { n: [0, 1, 0], d: 30 }, area: 6000, depth: 10.6 };

  it('the found surface in the list: its chip is selected, and the plane previewed is the row’s own', async () => {
    const { client, removal } = await openedOn(FOUND, [A, B, C]);
    expect(removal()).toMatchObject({ surfaces: [A, B, C], selected: 2, picked: null, working: 'preview' });
    expect(removal().plane).toBe(C.plane);
    expect(removal().plane).not.toBe(FOUND.plane);
    expect((client.last('build.removal').args as { plane: Plane }).plane).toBe(C.plane);
    expect(client.last('build.removal').options.signal).toBeUndefined();
    client.last('build.removal').resolve(previewOf(C.plane, 2));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: { pieces: 2 }, working: null, failed: null });
  });

  it('not in the list, or the list empty: the extra chip, previewed at the found plane', async () => {
    const off: MarkedSurface = { plane: { n: [1, 0, 0], d: 50 }, area: 1800, depth: 10 };
    for (const surfaces of [[A, B, C], []]) {
      const { client, removal } = await openedOn(off, surfaces);
      expect(removal()).toMatchObject({ surfaces, selected: 'picked', working: 'preview' });
      expect(removal().picked).toBe(off);
      expect(removal().plane).toBe(off.plane);
      expect((client.last('build.removal').args as { plane: Plane }).plane).toBe(off.plane);
      client.last('build.removal').resolve(previewOf(off.plane, 3));
      await flush();
      expect(removal()).toMatchObject({ selected: 'picked', preview: { pieces: 3 }, working: null });
    }
  });

  it('a surface within the list’s own tolerance of a row is that row; just past it, the extra chip', async () => {
    const near: MarkedSurface = { ...A, plane: { n: A.plane.n, d: A.plane.d + 0.04 } };
    expect((await openedOn(near, [B, A])).removal()).toMatchObject({ selected: 1, plane: A.plane });
    const far: MarkedSurface = { ...A, plane: { n: A.plane.n, d: A.plane.d + 0.5 } };
    expect((await openedOn(far, [B, A])).removal()).toMatchObject({ selected: 'picked', picked: far });
  });

  it('without a found surface the card opens as it always did; without a listed side it does not open at all', async () => {
    expect((await openedOn(undefined, [A, B, C])).removal()).toMatchObject({ selected: 0, plane: A.plane, picked: null });
    expect((await openedOn(undefined, [])).removal()).toMatchObject({ surfaces: [], selected: null, plane: null, working: null });
    // A part that picked its side in Side's drawer has no listed side: neither link opens the card there.
    const back = analysed().back as NonNullable<AppState['back']>;
    const { store, client, card } = setup(analysed({ back: { ...back, candidates: [] } }));
    card.start(FOUND);
    await flush();
    expect(store.get().removal ?? null).toBeNull();
    expect(client.calls).toHaveLength(0);
  });

  it('the extra chip is named for who chose it: skadify’s find, then the user’s own click', async () => {
    const off: MarkedSurface = { plane: { n: [1, 0, 0], d: 50 }, area: 1800, depth: 10 };
    const found = leadOf({ surface: off, tier: 'sure', confidence: 0.9, matched: 4, others: 0, down: null }, null);
    const s = await openedOn(off, [A]);
    s.client.last('build.removal').resolve(previewOf(off.plane));
    await flush();
    const chips = (): string[] => {
      const html = renderToString(h(OldMountCard, { removal: s.removal(), found, controller: s.controller }));
      return [...html.matchAll(/<button[^>]*role="radio"[^>]*>(?:<span[^>]*>[^<]*<\/span>)?\s*([^<]*)<\/button>/g)].map((m) => (m[1] ?? '').trim());
    };
    expect(chips()).toEqual(['Surface A', 'The surface skadify found']);
    // A click on the part, even on the very wall skadify found, is the user's own surface from then on.
    const clicked: MarkedSurface = { ...off, plane: { ...off.plane } };
    await marked(s, clicked);
    expect(s.removal()).toMatchObject({ selected: 'picked', plane: clicked.plane });
    expect(s.removal().picked).toBe(clicked);
    expect(chips()).toEqual(['Surface A', 'The surface you picked']);
    s.client.last('build.removal').resolve(previewOf(clicked.plane));
    await flush();
    // A click on a listed surface selects its chip, and the picked one stays as the user left it.
    await marked(s, { ...A, plane: { ...A.plane } });
    expect(s.removal()).toMatchObject({ selected: 0, plane: A.plane });
    // With no find on the part, the extra chip is always the user's.
    expect(renderToString(h(OldMountCard, { removal: s.removal(), found: null, controller: s.controller }))).toContain('The surface you picked');
  });
});

describe('ui/steps/OldMount: the seat card’s button and what the scan found (§8.4)', () => {
  const WALL: MarkedSurface = surface(10);
  const find = (tier: FoundMount['tier']): FoundMount => ({ surface: WALL, tier, confidence: tier === 'sure' ? 0.9 : 0.6, matched: tier === 'sure' ? 4 : 2, others: 0, down: null });
  /** Hangs, the side answered: the seat card as "Here’s how it will hang". */
  const hangs = (over: Partial<AppState> = {}): AppState => analysed({ flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null }, ...over });

  it('the button opens the card on the found surface once an answer stands, and on the first row before; the card it opens asks nothing', async () => {
    const off: MarkedSurface = { plane: { n: [1, 0, 0], d: 50 }, area: 1800, depth: 10 };
    for (const answered of [true, false]) {
      const s = setup(hangs());
      // The find was kept ("Keep them"): the seat card is on screen, with its button.
      if (answered) s.store.set({ found: foundState(s.store.get().model as ModelData, both({ ...find('sure'), surface: off }), true) });
      pressIn(h(OldMountButton, { state: s.store.get(), controller: s.controller }), 'g-old-mount-link')?.();
      // Written at once, as the button's card always was, and without `asked`: its own title, no "Keep them".
      expect(s.removal()).toMatchObject({ working: 'list', surfaces: null });
      expect('asked' in s.removal()).toBe(false);
      await flush();
      s.client.last('analyze.surfaces').resolve([A, B]);
      await flush();
      if (answered) {
        expect(s.removal()).toMatchObject({ selected: 'picked', plane: off.plane });
        expect(s.removal().picked).toBe(off);
      } else expect(s.removal()).toMatchObject({ selected: 0, plane: A.plane, picked: null });
      expect('asked' in s.removal()).toBe(false);
      const html = renderToString(h(OldMountCard, { removal: s.removal(), found: s.store.get().found?.lead, controller: s.controller }));
      expect(/<h2[^>]*id="g-title"[^>]*>([^<]*)<\/h2>/.exec(html)?.[1]).toBe(COPY.OLD_MOUNT_TITLE);
      expect(html).not.toContain('g-found-keep');
    }
  });
});

describe('ui/steps/OldMount: the wait for the scan, and the card that asks (§8.4)', () => {
  afterEach(() => void vi.useRealTimers());

  const WALL: MarkedSurface = surface(10);
  const find = (tier: FoundMount['tier']): FoundMount => ({ surface: WALL, tier, confidence: tier === 'sure' ? 0.9 : 0.6, matched: tier === 'sure' ? 4 : 2, others: 0, down: null });
  const hangs = (over: Partial<AppState> = {}): AppState => analysed({ flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null }, ...over });
  const NO_LAYOUT: SuggestResult = { connectorId: 'skadis.hook', attach: 'fused', suggestions: [], failure: null };
  /** The seat card's example answered, with no layout: nothing to preview, and the scan may be asked. */
  async function exampled({ client, controller }: Pick<ReturnType<typeof setup>, 'client' | 'controller'>): Promise<void> {
    void controller.exampleFor();
    await flush();
    client.last('place.suggest').resolve(NO_LAYOUT);
    await flush();
  }
  const button = (html: string, testId: string): { text: string; disabled: boolean } | null => {
    const found = new RegExp(`<button([^>]*data-testid="${testId}"[^>]*)>(?:<svg.*?</svg>)?([^<]*)</button>`).exec(html);
    return found ? { text: found[2] ?? '', disabled: /\sdisabled(\s|=|$)/.test(found[1] ?? '') } : null;
  };
  const CHECKING = 'Checking for connectors the part already has…';
  const SPINNER = '<span class="g-spinner" aria-hidden="true"></span>';

  it('the wait for the scan: a live line that is empty and the spinner until 300 ms, then the sentence and the bar; the bar has no value before the first fraction', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const s = setup(hangs());
    await exampled(s);
    const scans = foundMountOf(s.controller);
    const wait = (): string => renderToString(h(ScanWait, { state: s.store.get(), controller: s.controller }));
    const EMPTY = `<p class="g-status g-scan" role="status" data-testid="g-scan"></p>${SPINNER}`;
    // Before the scan is asked, and for its first 300 ms: the live line is on the card, empty, with the spinner.
    expect(wait()).toBe(EMPTY);
    scans.want();
    expect(s.client.count('analyze.existing')).toBe(1);
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    expect(wait()).toBe(EMPTY);
    // A fraction that arrives within the 300 ms shows nothing either.
    const say = (frac: number | null): void => s.client.last('analyze.existing').options.onProgress?.({ stage: 'detect', frac });
    say(null);
    expect(wait()).toBe(EMPTY);

    // Out for 300 ms: the sentence in the same line, and the bar in the spinner's place, named by the sentence. No
    // value before the worker's first fraction: the browser draws that as a bar that says only "under way".
    vi.advanceTimersByTime(1);
    const checking = renderToString(h(ScanShown, { checking: true, said: true, value: scans.progress() }));
    expect(checking).toMatch(new RegExp(`^<p class="g-status g-scan" role="status" data-testid="g-scan">${CHECKING}</p><progress[^>]*></progress>$`));
    const bar = (html: string): string => /<progress([^>]*)>/.exec(html)?.[1] ?? '';
    expect(bar(checking)).toContain('class="g-scan-bar"');
    expect(bar(checking)).toContain('data-testid="g-scan-bar"');
    expect(bar(checking)).toContain('max="1"');
    expect(bar(checking)).toContain(`aria-label="${CHECKING}"`);
    expect(bar(checking)).not.toMatch(/\svalue=/);
    expect(checking).not.toContain('g-spinner');
    // A mount that finds the sentence already due (the card come back to) leaves the line empty in its first commit,
    // with the same bar: the line is on the card before its text.
    expect(wait()).toBe(checking.replace(`>${CHECKING}</p>`, '></p>'));

    // The fractions: the bar's value, which only rises.
    say(0);
    expect(bar(wait())).toMatch(/\svalue="0"/);
    say(0.25);
    expect(bar(wait())).toMatch(/\svalue="0.25"/);
    say(0.1);
    expect(bar(wait())).toMatch(/\svalue="0.25"/);
    say(0.75);
    expect(bar(wait())).toMatch(/\svalue="0.75"/);
    // The scan sets no `busy`, so the card it is on has no Cancel.
    expect(s.store.get().busy).toBeNull();

    // The answer, with a find: the wait goes on for the card that shows it in red. The sentence and the bar stay, and
    // the bar has no value again: the list and the cut report no fraction.
    s.client.last('analyze.existing').resolve(both(find('sure')));
    await flush();
    expect(s.store.get().found).toEqual(foundState(s.store.get().model as ModelData, both(find('sure'))));
    expect(guidedScreen(s.store.get(), flowView(s.store.get()), { fixing: false, manual: false })).toBe('wait');
    expect(scans.checking()).toBe(true);
    expect(wait()).toBe(checking.replace(`>${CHECKING}</p>`, '></p>'));
    expect(bar(wait())).not.toMatch(/\svalue=/);
    // The card in the store: the sentence and the bar go (the card takes the wait card's place).
    s.store.set({ removal: { surfaces: [A], picked: null, selected: 0, plane: A.plane, preview: previewOf(A.plane), notFlat: false, marks: 0, working: null, failed: null, asked: true } });
    expect(scans.checking()).toBe(false);
    s.store.set({ removal: null });
    expect(wait()).toBe(EMPTY);

    // With nothing found the answer ends the wait by itself.
    const none = setup(hangs());
    await exampled(none);
    const plain = foundMountOf(none.controller);
    plain.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    expect(plain.checking()).toBe(true);
    none.client.last('analyze.existing').resolve(both(null));
    await flush();
    expect(plain.checking()).toBe(false);
    expect(renderToString(h(ScanWait, { state: none.store.get(), controller: none.controller }))).toBe(EMPTY);
  });

  it('the card that asks: its words, the Beta mark, Keep them keeps and closes', async () => {
    const off: MarkedSurface = { plane: { n: [1, 0, 0], d: 50 }, area: 1800, depth: 10 };
    const sure: FoundMount = { ...find('sure'), surface: off };
    const s = setup(hangs());
    await exampled(s);
    const part = s.store.get().model as ModelData;
    s.store.set({ found: foundState(part, both(sure)) });
    const lead = s.store.get().found?.lead;
    const screen = (): string => guidedScreen(s.store.get(), flowView(s.store.get()), { fixing: false, manual: false });
    // Held behind the wait until the card is whole.
    expect(screen()).toBe('wait');
    s.card.start(lead?.surface, true);
    await flush();
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    expect(screen()).toBe('wait');
    expect((s.client.last('build.removal').args as { plane: Plane }).plane).toBe(off.plane);
    s.client.last('build.removal').resolve(previewOf(off.plane));
    await flush();
    expect(screen()).toBe('old-mount');
    expect(s.removal()).toMatchObject({ asked: true, selected: 'picked', plane: off.plane, working: null, failed: null });
    expect(s.removal().picked).toBe(off);

    const card = (over: Partial<RemovalState> = {}): string => renderToString(h(OldMountCard, { removal: { ...s.removal(), ...over }, found: lead, controller: s.controller }));
    const html = card();
    // The marking card itself, with the question as its title and why as the first sentence of its help.
    expect(html).toMatch(/^<section class="g-card" data-testid="g-old-mount"/);
    expect(html).not.toMatch(/data-found|g-found-card|g-found-go|g-found-show/);
    expect(/<h2[^>]*id="g-title"[^>]*>([^<]*)<\/h2>/.exec(html)?.[1]).toBe('Remove the old connectors first?');
    expect(/<p class="g-help">([^<]*)<\/p>/.exec(html)?.[1]).toBe(`The side that goes on the board is easier to find without them. ${oldMountHelp('Click')}`);
    expect(/<p class="g-help">([^<]*)<\/p>/.exec(html)?.[1]).toBe('The side that goes on the board is easier to find without them. Click the flat surface they stand on.');
    // The Beta mark, once: in the heading's part that minimizing folds away, after the help.
    expect(BOARD_BETA).toBe('Beta');
    expect(html.match(/<span class="g-beta">Beta<\/span>/g)).toHaveLength(1);
    const more = html.slice(html.indexOf('id="g-head-more"'), html.indexOf('class="g-bar"'));
    expect(more.indexOf('class="g-help"')).toBeGreaterThan(0);
    expect(more.indexOf('class="g-beta"')).toBeGreaterThan(more.indexOf('class="g-help"'));
    expect(html).toContain('data-testid="g-min"');
    // What it found is the chip that is checked, by skadify's name for it; the sentence says what would come off.
    expect([...html.matchAll(/<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*>(?:<span[^>]*>[^<]*<\/span>)?\s*([^<]*)<\/button>/g)].map((m) => [(m[2] ?? '').trim(), m[1]])).toEqual([
      ['Surface A', 'false'],
      ['Surface B', 'false'],
      ['The surface skadify found', 'true'],
    ]);
    expect(html).toContain('>This removes 4 pieces that stick out up to 10.6 mm.</p>');
    // The two answers, as one pair in the bar's right-hand slot: "Keep them" first, a plain button; "Remove them" the
    // primary, without the check mark (it cuts).
    expect(html).toMatch(/<div class="g-bar-right"><div class="g-pair"><button type="button" class="button" data-testid="g-found-keep">Keep them<\/button><button type="button" class="g-go" data-testid="g-old-mount-go">Remove them<\/button><\/div><\/div>/);
    expect(button(html, 'g-found-keep')).toEqual({ text: 'Keep them', disabled: false });
    expect(html).toContain('data-testid="g-back"');
    // "Keep them" is an answer while a preview is asked for, and whatever the preview says; not while it removes.
    expect(button(card({ working: 'preview', preview: null }), 'g-found-keep')?.disabled).toBe(false);
    expect(button(card({ preview: previewOf(off.plane, 0, 'nothing') }), 'g-found-keep')?.disabled).toBe(false);
    expect(button(card({ working: 'remove' }), 'g-found-keep')?.disabled).toBe(true);
    // Without `asked` (the button's card) the same state draws no "Keep them" and the card's own title.
    const plain = renderToString(h(OldMountCard, { removal: { ...s.removal(), asked: undefined } as RemovalState, found: lead, controller: s.controller }));
    expect(plain).not.toContain('g-found-keep');
    expect(/<h2[^>]*id="g-title"[^>]*>([^<]*)<\/h2>/.exec(plain)?.[1]).toBe(COPY.OLD_MOUNT_TITLE);
    expect(/<p class="g-help">([^<]*)<\/p>/.exec(plain)?.[1]).toBe(oldMountHelp('Click'));

    // Through the chunk's cards, as the first load hands the screen over.
    const later = { GuidedLater, OldMountButton, ScanWait, RemovedNote } as unknown as Later;
    const page = (): string => renderToString(h(Guided, { state: s.store.get(), view: flowView(s.store.get()), controller: s.controller, later, laterFailed: false, onFile: () => {} }));
    expect(page()).toMatch(/^<div class="guided" data-screen="old-mount" data-testid="guided"><section class="g-card" data-testid="g-old-mount"/);
    expect(page()).toContain('data-testid="g-found-keep"');
    expect(page()).not.toContain('data-testid="g-seat"');

    // Back from the card is the file, as the seat card's.
    const asked = (): ComponentChild => h(OldMountCard, { removal: s.removal(), found: lead, controller: s.controller });
    const before = s.store.get().flow;
    pressIn(asked(), 'g-back')?.();
    expect(flowView(s.store.get()).shown).toBe('model');
    s.store.set({ flow: before });
    expect(screen()).toBe('old-mount');

    // "Keep them": the flag, for this part, and the card closed; the seat card, with the button. Nothing was removed.
    pressIn(asked(), 'g-found-keep')?.();
    expect(s.store.get().found).toEqual(foundState(part, both(sure), true));
    expect(s.store.get().removal).toBeNull();
    expect(screen()).toBe('seat');
    const seat = page();
    expect(seat).toContain('data-testid="g-seat"');
    expect(seat).not.toMatch(/g-found|data-found/);
    // The seat card's buttons stand where the answers stood: held for the time a double click takes.
    expect(entry(seat)).toEqual({ ...ENTRY, disabled: true });
    await new Promise((resolve) => setTimeout(resolve, DOUBLE_PRESS_MS + 20));
    expect(entry(page())).toEqual(ENTRY);
    expect(s.client.count('session.removeMount')).toBe(0);
    expect(s.store.get().model).toBe(part);
    // No scan was asked by any of it, and the kept part is not asked again.
    expect(s.client.count('analyze.existing')).toBe(0);
    expect(asksFirst(s.store.get(), { fixing: false, manual: false })).toBe(false);
    // The seat card's button opens the card on the same surface, without the question.
    pressIn(h(OldMountButton, { state: s.store.get(), controller: s.controller }), 'g-old-mount-link')?.();
    await flush();
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    expect(s.removal()).toMatchObject({ selected: 'picked', plane: off.plane });
    expect('asked' in s.removal()).toBe(false);
  });

  it('Put them back keeps them: the part that comes back is not asked again', async () => {
    const s = await removedOnce(hangs());
    const { store, client, controller, card } = s;
    const original = s.before.model as ModelData;
    const scans = foundMountOf(controller);
    const screen = (): string => guidedScreen(store.get(), flowView(store.get()), { fixing: false, manual: false });
    // The cleaned part's own scan, as its wait asks it: something is still found, and a cut part is not asked again.
    /** The new part's Model answered and its side picked, as `analysed()` has it: Hangs is shown. */
    const toHangs = (): void => {
      controller.autoAnswerModel();
      store.set({ back: { ...(store.get().back as BackState), chosen: 'picked', picked: SIDE } });
      controller.confirmSide();
      expect(flowView(store.get()).shown).toBe('hangs');
    };
    toHangs();
    await exampled(s);
    scans.want();
    expect(client.count('analyze.existing')).toBe(1);
    client.last('analyze.existing').resolve(both(find('sure')));
    await flush();
    expect(store.get().found).toEqual(foundState(s.result, both(find('sure'))));
    expect(screen()).toBe('seat');

    // "Put them back": the very object from before the removal.
    const back = card.putBack();
    await flush();
    client.last('session.load').resolve(structuredClone(original));
    await back;
    expect(store.get().model).toBe(original);
    expect(store.get().found).toBeNull();
    await analysedAgain(client);
    toHangs();
    // It is scanned again, as any part; until its answer the wait card stays.
    expect(screen()).toBe('wait');
    await exampled(s);
    scans.want();
    expect(client.count('analyze.existing')).toBe(2);
    // The same sure find that brought the card that asks before the removal: now written kept, so the seat card comes,
    // with its button. The user asked for these connectors a moment ago.
    client.last('analyze.existing').resolve(both(find('sure')));
    await flush();
    expect(store.get().found).toEqual(foundState(original, both(find('sure')), true));
    expect(asksFirst(store.get(), { fixing: false, manual: false })).toBe(false);
    expect(foundMountOf(controller).checking()).toBe(false);
    expect(screen()).toBe('seat');
    const later = { GuidedLater, OldMountButton, ScanWait, RemovedNote } as unknown as Later;
    const page = renderToString(h(Guided, { state: store.get(), view: flowView(store.get()), controller, later, laterFailed: false, onFile: () => {} }));
    expect(page).toContain('data-testid="g-seat"');
    expect(page).toContain('data-testid="g-old-mount-link"');
    expect(page).not.toMatch(/g-found|g-old-mount"/);

    // A put-back that is cancelled marks a part that is not on screen: the cleaned part's answer is as it was.
    const stopped = await removedOnce(hangs());
    stopped.store.set({ found: foundState(stopped.result, both(find('maybe'))) });
    const second = stopped.card.putBack();
    await flush();
    stopped.controller.cancel();
    stopped.client.last('session.load').reject(failure('cancelled'));
    await second;
    expect(stopped.store.get().model).toBe(stopped.result);
    expect(stopped.store.get().found).toEqual(foundState(stopped.result, both(find('maybe'))));
  });
});

describe('a slotted plate leads: the cards read the find that is said (§8.4)', () => {
  afterEach(() => void setGuidedFlags({ fixing: false }));

  /** The hook wall (row B of the lists below) and the surface the plate stands on, each as the scan answers it. */
  const WALL: MarkedSurface = { ...B, plane: { ...B.plane } };
  const BACK: MarkedSurface = { plane: { n: [0, 1, 0], d: 30 }, area: 4042.9, depth: 6.5 };
  const hooks = (down: Vec3 | null = null): FoundMount => ({ surface: WALL, tier: 'sure', confidence: 0.9, matched: 4, others: 0, down });
  const SLOTS: FoundRecess = { kind: 'slot', surface: { plane: { n: [0, 1, 0], d: 36.5 }, area: 1900, depth: 0 }, tier: 'sure', confidence: 0.9, slots: [], pitch: null, others: 0, standsOn: null };
  const PLATE: FoundRecess = { ...SLOTS, standsOn: BACK };
  const hangs = (over: Partial<AppState> = {}): AppState => analysed({ flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null }, ...over });
  const screen = (s: AppState): string => guidedScreen(s, flowView(s), { fixing: false, manual: false });
  /** The seat card's example answered with no layout: the scan may be asked. */
  async function exampled({ client, controller }: Pick<ReturnType<typeof setup>, 'client' | 'controller'>): Promise<void> {
    void controller.exampleFor();
    await flush();
    client.last('place.suggest').resolve({ connectorId: 'skadis.hook', attach: 'fused', suggestions: [], failure: null });
    await flush();
  }
  /** The surface the marking card was opened on by `press`, with the list answered as `[A, B]`. */
  const opensOn = async (s: ReturnType<typeof setup>, press: (() => void) | null): Promise<RemovalState> => {
    if (!press) throw new Error('no such button');
    press();
    await flush();
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    const removal = s.removal();
    // The card's calls go one behind another: the preview is answered before the card is left.
    s.client.last('build.removal').resolve(previewOf(removal.plane as Plane, 1));
    await flush();
    s.card.end();
    return removal;
  };
  /** The scan's card worked out behind the wait, as the wait asks for it: the list `[A, B]`, one piece previewed. */
  const askedOn = async (s: ReturnType<typeof setup>): Promise<RemovalState> => {
    const lead = s.store.get().found?.lead;
    s.card.start(lead?.surface, true);
    await flush();
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    s.client.last('build.removal').resolve(previewOf((s.client.last('build.removal').args as { plane: Plane }).plane, 1));
    await flush();
    return s.removal();
  };
  const chipsOf = (html: string): string[] => [...html.matchAll(/<button[^>]*role="radio"[^>]*>(?:<span[^>]*>[^<]*<\/span>)?\s*([^<]*)<\/button>/g)].map((m) => (m[1] ?? '').trim());
  const button = (s: ReturnType<typeof setup>): (() => void) | null => pressIn(h(OldMountButton, { state: s.store.get(), controller: s.controller }), 'g-old-mount-link');

  it('a slotted plate leads: the card that asks and the chip in their existing words', async () => {
    const s = setup(hangs());
    await exampled(s);
    const part = s.store.get().model as ModelData;
    s.store.set({ found: foundState(part, both(null, PLATE)) });
    // Asked, as any find that leads: the wait, then the card on the plate's back, in the words of every such card.
    expect(asksFirst(s.store.get(), { fixing: false, manual: false })).toBe(true);
    expect(screen(s.store.get())).toBe('wait');
    const first = await askedOn(s);
    expect(screen(s.store.get())).toBe('old-mount');
    expect(first).toMatchObject({ asked: true, selected: 'picked', plane: BACK.plane, working: null });
    expect(first.picked).toBe(PLATE.standsOn);
    const card = renderToString(h(OldMountCard, { removal: first, found: s.store.get().found?.lead, controller: s.controller }));
    expect(/<h2[^>]*id="g-title"[^>]*>([^<]*)<\/h2>/.exec(card)?.[1]).toBe(COPY.FOUND_TITLE);
    expect(/<p class="g-help">([^<]*)<\/p>/.exec(card)?.[1]).toBe(`${COPY.FOUND_WHY} ${oldMountHelp('Click')}`);
    expect(card.match(/<span class="g-beta">Beta<\/span>/g)).toHaveLength(1);
    expect(chipsOf(card)).toEqual(['Surface A', 'Surface B', COPY.OLD_MOUNT_FOUND]);
    expect(card).toContain(`>${COPY.FOUND_KEEP}</button>`);

    // "Keep them": the seat card; its button opens the card on the same surface, without the question.
    s.card.keep();
    expect(s.store.get().found).toEqual(foundState(part, both(null, PLATE), true));
    expect(screen(s.store.get())).toBe('seat');
    const again = await opensOn(s, button(s));
    expect(again.picked).toBe(PLATE.standsOn);
    expect('asked' in again).toBe(false);

    // After a removal that left a plate (the hooks came off first): the seat card, and nothing asked.
    const cutPart = cut(part);
    const after = { ...s.store.get(), model: cutPart, found: foundState(cutPart, both(null, PLATE)) };
    expect(asksFirst(after, { fixing: false, manual: false })).toBe(false);
    expect(screen(after)).toBe('seat');

    // Slots with nothing the cut can take off: nothing leads, nothing is asked, and the button opens on the first row.
    const slots = setup(hangs());
    slots.store.set({ found: foundState(slots.store.get().model as ModelData, both(null, SLOTS)) });
    expect(asksFirst(slots.store.get(), { fixing: false, manual: false })).toBe(false);
    expect(screen(slots.store.get())).toBe('seat');
    expect(await opensOn(slots, button(slots))).toMatchObject({ selected: 0, picked: null });
  });

  it('sure hooks and a plate on one part: every way in opens on the hook wall, none on the plate’s back', async () => {
    const s = setup(hangs());
    await exampled(s);
    const part = s.store.get().model as ModelData;
    const mount = hooks();
    s.store.set({ found: foundState(part, both(mount, PLATE)) });
    expect(s.store.get().found?.lead).toMatchObject({ kind: 'mount', tier: 'sure' });
    // The card the scan opens: the hook wall is the list's second row, its chip at the row's own plane.
    const asked = await askedOn(s);
    expect(asked).toMatchObject({ asked: true, selected: 1, picked: null });
    expect(asked.plane).toBe(B.plane);
    // And the seat card's button, once they are kept.
    s.card.keep();
    const removal = await opensOn(s, button(s));
    expect(removal).toMatchObject({ selected: 1, picked: null });
    expect(removal.plane).toBe(B.plane);
    // The chip: an extra one is the find's only while it is the lead's surface, here the hook wall's, not the plate's.
    const chips = (found: AppState['found'], picked: MarkedSurface): string[] => {
      const removal: RemovalState = { surfaces: [A], picked, selected: 'picked', plane: picked.plane, preview: null, notFlat: false, marks: 0, working: null, failed: null };
      return chipsOf(renderToString(h(OldMountCard, { removal, found: found?.lead, controller: s.controller })));
    };
    expect(chips(s.store.get().found, BACK)).toEqual(['Surface A', COPY.OLD_MOUNT_PICKED]);
    expect(chips(s.store.get().found, WALL)).toEqual(['Surface A', COPY.OLD_MOUNT_FOUND]);
  });

  it('the card opened on a plate’s back the list does not have names the extra chip skadify’s, and the user’s after a click elsewhere', async () => {
    const s = setup(hangs({ found: null }));
    const part = s.store.get().model as ModelData;
    s.store.set({ found: foundState(part, both(null, PLATE)) });
    const lead = s.store.get().found?.lead;
    s.card.start(lead?.surface);
    await flush();
    s.client.last('analyze.surfaces').resolve([A]);
    await flush();
    s.client.last('build.removal').resolve(previewOf(BACK.plane, 1));
    await flush();
    expect(s.removal().picked).toBe(PLATE.standsOn);
    const chips = (): string[] => {
      const html = renderToString(h(OldMountCard, { removal: s.removal(), found: lead, controller: s.controller }));
      return [...html.matchAll(/<button[^>]*role="radio"[^>]*>(?:<span[^>]*>[^<]*<\/span>)?\s*([^<]*)<\/button>/g)].map((m) => (m[1] ?? '').trim());
    };
    expect(chips()).toEqual(['Surface A', COPY.OLD_MOUNT_FOUND]);
    // A click on the part, even on that very back, is the user's own surface from then on.
    await marked(s, { ...BACK, plane: { ...BACK.plane } });
    expect(s.removal()).toMatchObject({ selected: 'picked' });
    expect(chips()).toEqual(['Surface A', COPY.OLD_MOUNT_PICKED]);
  });

  it('Remove them on a plate sends the plane, and the way its slots hung where they say one', async () => {
    const part = model();
    /** What "Remove them" sends with `found` in the store and the card opened on `on`; the list is `[A, B]`. */
    const sent = async (found: AppState['found'], on: MarkedSurface | undefined): Promise<unknown> => {
      const s = setup(analysed({ model: part, found }));
      s.card.start(on);
      await flush();
      s.client.last('analyze.surfaces').resolve([A, B]);
      await flush();
      s.client.last('build.removal').resolve(previewOf(s.removal().plane as Plane, 1));
      await flush();
      void s.card.remove();
      await flush();
      return s.client.last('session.removeMount').args;
    };
    // A plate whose slots say no way leads: the card on its back, and the cut carries no key.
    const plate = foundState(part, both(null, PLATE));
    expect(await sent(plate, plate.lead?.surface)).toStrictEqual({ plane: BACK.plane });
    // A plate whose slots say a way: a cut at its back carries it, a cut elsewhere does not.
    const slot = { at: [0, 30, 0], axis: [0, 0, 1], up: true, scale: 1, length: 30, open: true } satisfies FoundRecess['slots'][number];
    const hung = foundState(part, both(null, { ...PLATE, slots: [slot, { ...slot, at: [25, 30, 0] }] }));
    expect(hung.lead).toMatchObject({ kind: 'recess', down: [0, 0, -1] });
    expect(await sent(hung, hung.lead?.surface)).toStrictEqual({ plane: BACK.plane, down: [0, 0, -1] });
    expect(await sent(hung, B)).toStrictEqual({ plane: B.plane });
    // Hedged hooks under a plate: a set on the lattice has no way down to lose, and hooks by themselves (§8.1 step 7b)
    // have one, which a cut at the plate's back does not carry: their lips did not stand there.
    const hedged = foundState(part, both({ ...hooks(), tier: 'maybe', confidence: 0.6 }, PLATE));
    expect(hedged.lead?.kind).toBe('recess');
    expect(await sent(hedged, hedged.lead?.surface)).toStrictEqual({ plane: BACK.plane });
    const alone = foundState(part, both({ ...hooks([0, 0, -1]), tier: 'maybe', confidence: 0.7, matched: 1 }, PLATE));
    expect(alone.lead).toMatchObject({ kind: 'recess', down: null });
    expect(await sent(alone, alone.lead?.surface)).toStrictEqual({ plane: BACK.plane });
    // Sure hooks with lips lead: a cut at their wall carries the lips, a cut at the plate's back on another plane none.
    const both_ = foundState(part, both(hooks([0, 0, -1]), PLATE));
    expect(both_.lead).toMatchObject({ kind: 'mount', down: [0, 0, -1] });
    expect(await sent(both_, both_.lead?.surface)).toStrictEqual({ plane: B.plane, down: [0, 0, -1] });
    expect(await sent(both_, BACK)).toStrictEqual({ plane: BACK.plane });
  });

  it('Put them back after a plate was removed: the part that comes back is kept, with the plate’s lead', async () => {
    const s = await removedOnce(hangs());
    const { store, client, controller, card } = s;
    const original = s.before.model as ModelData;
    const scans = foundMountOf(controller);
    const toHangs = (): void => {
      controller.autoAnswerModel();
      store.set({ back: { ...(store.get().back as BackState), chosen: 'picked', picked: SIDE } });
      controller.confirmSide();
      expect(flowView(store.get()).shown).toBe('hangs');
    };
    const back = card.putBack();
    await flush();
    client.last('session.load').resolve(structuredClone(original));
    await back;
    expect(store.get().model).toBe(original);
    await analysedAgain(client);
    toHangs();
    expect(screen(store.get())).toBe('wait');
    await exampled(s);
    scans.want();
    client.last('analyze.existing').resolve(both(null, PLATE));
    await flush();
    expect(store.get().found).toEqual({ model: original, mount: null, recess: PLATE, lead: { kind: 'recess', surface: BACK, tier: 'sure', down: null }, kept: true });
    expect(store.get().found?.lead?.surface).toBe(PLATE.standsOn);
    // Kept: the seat card, with nothing asked, and the button on the plate's back.
    expect(asksFirst(store.get(), { fixing: false, manual: false })).toBe(false);
    expect(screen(store.get())).toBe('seat');
    expect((await opensOn(s, button(s))).picked).toBe(PLATE.standsOn);
  });
});

describe('ui/Guided: the seat card waits for the scan of the part shown (§8.4)', () => {
  afterEach(() => void setGuidedFlags({ fixing: false, unscanned: false }));
  const later = { GuidedLater, OldMountButton, ScanWait, RemovedNote } as unknown as Later;
  const SUGGESTION = { id: 'top', key: 'top', label: 'top', style: 'top', placement: { t: [0, 0], items: [] } } as unknown as Suggestion;
  const button = (html: string, testId: string): { disabled: boolean } | null => {
    const found = new RegExp(`<button([^>]*data-testid="${testId}"[^>]*)>`).exec(html);
    return found ? { disabled: /\sdisabled(\s|=|$)/.test(found[1] ?? '') } : null;
  };
  /** The seat card on Hangs with its example answered: drawn (`fits`), or ready with no layout. */
  async function seat(fits = true) {
    const s = setup(analysed({ flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null } }));
    void s.controller.exampleFor();
    await flush();
    s.client.last('place.suggest').resolve({ connectorId: 'skadis.hook', attach: 'fused', suggestions: fits ? [SUGGESTION] : [], failure: null });
    await flush();
    if (fits) s.client.last('build.preview').resolve({ connectors: SOLID, removed: null });
    await flush();
    const page = (over: Partial<AppState> = {}, chunk: Later | null = later, laterFailed = false): string => {
      const state = { ...s.store.get(), ...over };
      return renderToString(h(Guided, { state, view: flowView(state), controller: s.controller, later: chunk, laterFailed, onFile: () => {} }));
    };
    return { ...s, page, part: s.store.get().model as ModelData };
  }
  const SURE: FoundMount = { surface: surface(10), tier: 'sure', confidence: 0.9, matched: 4, others: 0, down: null };

  const SPINNER = '<span class="g-spinner" aria-hidden="true"></span>';
  /** The wait card that holds the seat card: "Working…", the chunk's wait in its bar, no Cancel and no Back. */
  const held = (html: string): boolean =>
    html.startsWith('<div class="guided" data-screen="wait" data-testid="guided"><section class="g-card" data-testid="g-wait"') &&
    html.includes('>Working…</h2>') &&
    html.includes(`<div class="g-bar-mid"><p class="g-status g-scan" role="status" data-testid="g-scan"></p>${SPINNER}</div>`) &&
    !/g-seat|g-found|g-cancel|g-back|g-min/.test(html);

  it('the wait card stays while the scan of the part on screen has not ended; then the seat card with “Looks good!” enabled, whatever the scan’s end', async () => {
    const { controller, page, part } = await seat();
    expect(controller.canConfirmHangs()).toBe(true);
    expect(held(page())).toBe(true);
    // The answer of another part does not count.
    expect(held(page({ found: foundState(model('Other'), both(SURE)) }))).toBe(true);
    expect(held(page({ found: null }))).toBe(true);
    // While something is under way on the held card (the example), Cancel is there, as on any wait.
    const busy = page({ busy: { stage: 'frame', frac: null } });
    expect(busy).toContain('data-testid="g-cancel"');
    expect(busy).toContain('data-testid="g-scan"');
    // Nothing found, or a scan that failed twice (written as nothing to say): the seat card, and the button.
    const none = page({ found: foundState(part, both(null)) });
    expect(none).toContain('data-screen="seat"');
    expect(none).toContain('data-testid="g-seat"');
    expect(none).not.toContain('g-wait');
    expect(button(none, 'g-seat-good')).toEqual({ disabled: false });
    // A find, whatever its tier: the wait goes on, for the card that asks; with the card in the store, that card and
    // not the seat card. Kept, the seat card with the button.
    for (const tier of ['sure', 'maybe'] as const) {
      const found = foundState(part, both({ ...SURE, tier }));
      expect(held(page({ found })), tier).toBe(true);
      const asks = page({ found, removal: { surfaces: [A], picked: null, selected: 0, plane: A.plane, preview: previewOf(A.plane), notFlat: false, marks: 0, working: null, failed: null, asked: true } });
      expect(asks, tier).toMatch(/^<div class="guided" data-screen="old-mount" data-testid="guided"><section class="g-card" data-testid="g-old-mount"/);
      expect(asks, tier).toContain('data-testid="g-found-keep"');
      expect(asks, tier).not.toMatch(/data-testid="g-seat"|g-wait/);
      const kept = page({ found: foundState(part, both({ ...SURE, tier }), true) });
      expect(kept, tier).toContain('data-screen="seat"');
      expect(button(kept, 'g-seat-good'), tier).toEqual({ disabled: false });
      expect(kept, tier).not.toMatch(/g-found|data-found/);
    }
    // What else the button waited for still holds.
    expect(button(page({ found: foundState(part, both(null)), busy: { stage: 'frame', frac: null } }), 'g-seat-good')).toEqual({ disabled: true });
    // Only in the ready phase: under an error the seat card shows, unheld, with the button disabled.
    const failed = page({ phase: 'error' });
    expect(failed).toContain('data-testid="g-seat"');
    expect(button(failed, 'g-seat-good')).toEqual({ disabled: true });
  });

  it('a wait that is not the scan’s is plain: on Model, and while the analysis runs', async () => {
    const { page } = await seat();
    // The analysis under way (no side yet): the spinner and Cancel, and nothing of the chunk.
    const analysing = page({ back: null, up: null, mount: null, busy: { stage: 'candidates', frac: null }, flow: { answered: { board: true, model: true }, open: null, returnTo: null } });
    expect(analysing).toContain('data-screen="wait"');
    expect(analysing).toContain(`<div class="g-bar-mid">${SPINNER}</div>`);
    expect(analysing).toContain('data-testid="g-cancel"');
    expect(analysing).not.toContain('g-scan');
    const onModel = page({ flow: { answered: { board: true }, open: null, returnTo: null } });
    expect(onModel).toContain('data-screen="wait"');
    expect(onModel).not.toContain('g-scan');
  });

  it('a scan that fails twice ends the wait: the chunk writes it as nothing to say', async () => {
    const { store, client, controller, page } = await seat();
    const scans = foundMountOf(controller);
    scans.want();
    expect(held(page())).toBe(true);
    client.last('analyze.existing').reject(failure('cancelled'));
    await flush();
    expect(held(page())).toBe(true);
    client.last('analyze.existing').reject(failure('cancelled'));
    await flush();
    expect(store.get().found).toEqual(foundState(store.get().model as ModelData, both(null)));
    expect(button(page(), 'g-seat-good')).toEqual({ disabled: false });
    expect(page()).toContain('data-screen="seat"');
    expect(page()).not.toMatch(/g-found|data-found/);
  });

  it('before the chunk has arrived the wait is plain; a chunk that failed is not waited for', async () => {
    const { page, part } = await seat();
    // On its way: the wait card with the spinner alone (the scan's clock and words are the chunk's).
    const plain = page({}, null);
    expect(plain).toContain('data-screen="wait"');
    expect(plain).toContain(`<div class="g-bar-mid">${SPINNER}</div>`);
    expect(plain).not.toMatch(/g-seat|g-scan|g-found/);
    // An answer in the store without the chunk that writes it does not happen; the page would wait for the chunk.
    const early = page({ found: foundState(part, both(SURE)) }, null);
    expect(early).toContain('data-testid="g-wait"');
    expect(early).not.toContain('g-seat');
    // Failed: the flag is written with the chunk's status (ui/LaterSteps.tsx). No scan will come, so the seat card
    // is there at once, without a line, and its button waits for nothing more.
    setGuidedFlags({ unscanned: true });
    const without = page({}, null, true);
    expect(without).toContain('data-screen="seat"');
    expect(without).not.toContain('g-found');
    expect(without).not.toContain('g-old-mount-link');
    expect(button(without, 'g-seat-good')).toEqual({ disabled: false });
    // A chunk asked again that then arrives: the wait and the scan are back.
    setGuidedFlags({ unscanned: false });
    expect(held(page())).toBe(true);
  });

  it('the seat card has the button in its bar on every state', async () => {
    const { page, part } = await seat();
    /** The bar's middle, as drawn: the test ids of its children, in order. */
    const middle = (html: string): string[] => {
      const bar = html.slice(html.indexOf('class="g-bar-mid"'), html.indexOf('class="g-bar-right"'));
      return [...bar.matchAll(/data-testid="([^"]*)"/g)].map((m) => m[1] ?? '').filter((id) => !/^g-rotate-|^g-flip$/.test(id));
    };
    /** What the bar holds: one button to the card, last in its middle; one Beta mark; and "Looks good!" the one `.g-go`. */
    const barOf = (html: string, name: string): string => {
      const bar = html.slice(html.indexOf('class="g-bar"'));
      expect(html.match(/data-testid="g-old-mount-link"/g), name).toHaveLength(1);
      expect(entry(bar), name).toEqual(ENTRY);
      expect(bar.match(/g-beta/g), name).toHaveLength(1);
      expect(bar.match(/class="[^"]*\bg-go\b[^"]*"[^>]*data-testid="([^"]*)"/g)?.map((m) => /data-testid="([^"]*)"/.exec(m)?.[1]), name).toEqual(['g-seat-good']);
      return bar;
    };
    // The plain card, nothing found: "No, this isn't right", then the button.
    const plain = page({ found: foundState(part, both(null)) });
    expect(plain).toContain('data-screen="seat"');
    expect(middle(barOf(plain, 'plain'))).toEqual(['g-seat-no', 'g-old-mount-link']);
    // "No, this isn't right" carries no mark.
    expect(plain).toMatch(/data-testid="g-seat-no"[^>]*>[^<]*<\/button>/);
    expect(button(plain, 'g-seat-no')).toEqual({ disabled: false });
    // No removal was made: no removed line, whatever the chunk.
    expect(plain).not.toContain('g-removed');
    // The plain card with a find that was kept: the same card, to the letter. Nothing in its heading says the find
    // (no line, no link, no mark of a tier, no live region); the button is in the bar.
    const kept = page({ found: foundState(part, both(SURE), true) });
    expect(kept).toBe(page({ found: foundState(part, both(null), true) }));
    expect(kept).not.toMatch(/g-found|data-found|skadify found|may already have|g-removed|g-put-back/);
    expect(middle(barOf(kept, 'a kept find'))).toEqual(['g-seat-no', 'g-old-mount-link']);
    const head = kept.slice(kept.indexOf('id="g-head-more"'), kept.indexOf('class="g-bar"'));
    expect(head).toContain('data-testid="g-key"');
    expect(head).not.toMatch(/g-old-mount-link|role="status"|g-beta/);
    // After a removal: the removed line is in the heading, before the key, and the button in the bar as before. What
    // is still found on the cut part says nothing and asks nothing.
    const removed = { ...part, removed: { bodies: [0], plane: { n: [0, -1, 0], d: 10 } } } as ModelData;
    const after = page({ model: removed, found: foundState(removed, both(null)) });
    expect(after).toContain('skadify removed the old connectors.');
    expect(after.match(/data-testid="g-removed"/g)).toHaveLength(1);
    expect(middle(barOf(after, 'after a removal'))).toEqual(['g-seat-no', 'g-old-mount-link']);
    const afterHead = after.slice(after.indexOf('id="g-head-more"'), after.indexOf('class="g-bar"'));
    expect(afterHead.indexOf('data-testid="g-removed"')).toBeGreaterThan(0);
    expect(afterHead.indexOf('data-testid="g-removed"')).toBeLessThan(afterHead.indexOf('data-testid="g-key"'));
    const still = page({ model: removed, found: foundState(removed, both(SURE)) });
    expect(still).toBe(after);
    // While something is in flight the button is disabled, as the rest of the bar.
    expect(entry(page({ found: foundState(part, both(null)), busy: { stage: 'candidates', frac: null } }))).toEqual({ ...ENTRY, disabled: true });
    // Under an error banner (a put-back that failed, say) the card is there with "Looks good!" disabled, and the button
    // with it: a press that does nothing is not offered.
    const failed = page({ found: foundState(part, both(null)), phase: 'error' });
    expect(failed).toContain('data-screen="seat"');
    expect(button(failed, 'g-seat-good')).toEqual({ disabled: true });
    expect(entry(failed)).toEqual({ ...ENTRY, disabled: true });
    // And "No, this isn't right" with them: under the banner a find of this part has not been asked about yet (the
    // wait and its card come when the banner is dismissed), and the detour's "Looks good!" would lead past the question.
    expect(button(failed, 'g-seat-no')).toEqual({ disabled: true });
    expect(button(page({ found: foundState(part, both(SURE)), phase: 'error' }), 'g-seat-no')).toEqual({ disabled: true });
    // The detour: the turns, the list's link, then the button.
    setGuidedFlags({ fixing: true });
    try {
      const detour = page({ found: foundState(part, both(null)) });
      expect(detour).toContain('Click the side that goes on the board');
      expect(middle(barOf(detour, 'the detour'))).toEqual(['g-rotate', 'g-side-list', 'g-old-mount-link']);
      expect(detour).not.toContain('g-removed');
    } finally {
      setGuidedFlags({ fixing: false });
    }
    // No hook fits: the card that asks for another side has it too.
    const none = await seat(false);
    const asks = none.page({ found: foundState(none.part, both(null)) });
    expect(asks).toContain('No hooks fit on this side this way up. Click another side, or rotate it.');
    expect(middle(barOf(asks, 'no hook fits')).at(-1)).toBe('g-old-mount-link');
    // Not without a listed side, and not before the chunk is there (the button is the chunk's).
    const back = none.store.get().back as NonNullable<AppState['back']>;
    expect(page({ found: foundState(part, both(null)), back: { ...back, candidates: [] } })).not.toContain('g-old-mount-link');
    setGuidedFlags({ unscanned: true });
    expect(page({}, null, true)).toContain('data-screen="seat"');
    expect(page({}, null, true)).not.toContain('g-old-mount-link');
  });

  it('when no hook fits, a find is asked all the same, and kept the card has no line: the button', async () => {
    const { page, part } = await seat(false);
    // Until "Keep them" the wait holds the card for the one that asks, whatever fits.
    expect(held(page({ found: foundState(part, both(SURE)) }))).toBe(true);
    const html = page({ found: foundState(part, both(SURE), true) });
    expect(html).not.toMatch(/g-found|data-found|skadify found/);
    expect(html.match(/data-testid="g-old-mount-link"/g)).toHaveLength(1);
    // The button is in the bar, which stays when the heading is minimized.
    expect(html.indexOf('data-testid="g-old-mount-link"')).toBeGreaterThan(html.indexOf('class="g-bar"'));
    // The card asks for another side, by its title and its help.
    expect(html).toContain('Click the side that goes on the board');
    expect(html).toContain('No hooks fit on this side this way up. Click another side, or rotate it.');
    // "Looks good!" stays disabled there, as before: no hook fits.
    expect(button(html, 'g-seat-good')).toEqual({ disabled: true });
  });

  it('the help of a side old connectors were cut off: it claims the side while the seat is skadify’s own, and no way up (§6.6)', async () => {
    const drawn = await seat();
    const { store } = drawn;
    // The seat card as it comes: with the scan of its part ended, nothing found.
    const page = (over: Partial<AppState> = {}): string => drawn.page({ found: foundState(drawn.part, both(null)), ...over });
    const up = store.get().up as NonNullable<AppState['up']>;
    const CUT_HELP = 'skadify picked this side: it is where the old connectors were.';
    const CHOSEN = 'This is the side and the way up you chose.';
    const OWN = 'skadify picked this side and this way up: ';
    /** The help line of the seat card, as drawn. */
    const help = (html: string): string => /<p[^>]*class="g-help"[^>]*>([^<]*)</.exec(html)?.[1] ?? '';
    /** A side the analysis listed: it has an area a connector could stand on. */
    const LISTED: BackCandidate = { ...SIDE, source: 'region', groupId: 0, score: 0.7, fit: 2, contactArea: 4000, twinOf: null, padSuggested: false, reasons: [] };
    const cutFirst = (over: Partial<BackState> = {}): BackState => ({ candidates: [{ ...LISTED, cut: 2 }, LISTED], confidence: 1, chosen: 0, picked: null, confirmed: false, ...over });
    // skadify's own seat on the cut side: the side is claimed, the way up is not. A side first anyway (`cut: 0`) too.
    expect(help(page({ back: cutFirst() }))).toBe(CUT_HELP);
    expect(help(page({ back: cutFirst({ candidates: [{ ...LISTED, cut: 0 }] }) }))).toBe(CUT_HELP);
    // Without the mark the first side is the analysis's own, with its reason and its way up.
    const own = help(page({ back: cutFirst({ candidates: [LISTED, LISTED] }) }));
    expect(own.startsWith(OWN)).toBe(true);
    expect(own).not.toContain('old connectors');
    // Once the user picked a side (the cut one again, too) or turned the part, the seat is theirs.
    expect(help(page({ back: cutFirst({ chosen: 'picked', picked: LISTED }) }))).toBe(CHOSEN);
    expect(help(page({ back: cutFirst(), up: { ...up, rollDeg: 90 } }))).toBe(CHOSEN);
    // On the detour the card asks for another side, whatever the side was.
    setGuidedFlags({ fixing: true });
    try {
      expect(help(page({ back: cutFirst() }))).not.toContain('old connectors');
    } finally {
      setGuidedFlags({ fixing: false });
    }
    // And when no hook fits the cut side (a board changed afterwards), the card says that.
    const none = await seat(false);
    expect(help(none.page({ back: cutFirst(), found: foundState(none.part, both(null)) }))).toBe('No hooks fit on this side this way up. Click another side, or rotate it.');
  });

  it('on the detour nothing asks and there is no line: the seat card with the button, a find or none', async () => {
    const { page, part } = await seat();
    setGuidedFlags({ fixing: true });
    try {
      // A find not yet answered: on the detour the seat card shows, unheld, and says nothing of it.
      const html = page({ found: foundState(part, both(SURE)) });
      expect(html).toContain('data-screen="seat"');
      expect(html).not.toMatch(/g-found|data-found|skadify found/);
      expect(html.match(/data-testid="g-old-mount-link"/g)).toHaveLength(1);
      // Nothing found: the same card.
      const clean = page({ found: foundState(part, both(null)) });
      expect(clean).toBe(html);
    } finally {
      setGuidedFlags({ fixing: false });
    }
  });
});

describe('app/oldMount: the card the scan opens', () => {
  /** The wall the scan found: the plane of row A of the lists below, as the scan's own object. */
  const WALL: MarkedSurface = surface(10);
  const SURE: FoundMount = { surface: WALL, tier: 'sure', confidence: 0.9, matched: 4, others: 0, down: null };
  const hangs = (over: Partial<AppState> = {}): AppState => analysed({ flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null }, ...over });
  const FLAGS = { fixing: false, manual: false };
  /** A part on Hangs whose scan found `SURE`: the wait holds it. `writes`: the store's changes since, in order. */
  function asking(over: Partial<AppState> = {}) {
    const s = setup(hangs(over));
    const part = s.store.get().model as ModelData;
    s.store.set({ found: foundState(part, both(SURE)) });
    const writes: { removal: RemovalState | null; kept: boolean; phase: AppState['phase'] }[] = [];
    s.store.subscribe((now) => void writes.push({ removal: now.removal ?? null, kept: now.found?.kept === true, phase: now.phase }));
    const screen = (): string => guidedScreen(s.store.get(), flowView(s.store.get()), FLAGS);
    expect(screen()).toBe('wait');
    /** The run's two calls answered: the list `[A, B]`, then the preview of the plane asked for. */
    const answer = async (preview?: RemovalPreview): Promise<void> => {
      await flush();
      s.client.last('analyze.surfaces').resolve([A, B]);
      await flush();
      s.client.last('build.removal').resolve(preview ?? previewOf(A.plane));
      await flush();
    };
    return { ...s, part, writes, screen, answer };
  }

  it('(a) `start(found, true)` writes nothing until the preview answers, then one write: the card whole, with `asked`', async () => {
    const s = asking();
    s.card.start(WALL, true);
    expect(s.writes).toEqual([]);
    await flush();
    expect(s.client.calls.map((c) => [c.op, c.args])).toEqual([['analyze.surfaces', {}]]);
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    // The found wall is the list's first row: previewed at the row's own plane. Still nothing on screen but the wait.
    expect(s.client.calls.map((c) => [c.op, c.args])).toEqual([['analyze.surfaces', {}], ['build.removal', { plane: A.plane }]]);
    expect((s.client.last('build.removal').args as { plane: Plane }).plane).toBe(A.plane);
    expect([s.writes, s.screen()]).toEqual([[], 'wait']);
    const preview = previewOf(A.plane);
    s.client.last('build.removal').resolve(preview);
    // Across the whole of the answer's task, and what follows it: the store is written exactly once.
    await flush();
    await flush();
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toEqual({ surfaces: [A, B], picked: null, selected: 0, plane: A.plane, preview, notFlat: false, marks: 0, working: null, failed: null, asked: true });
    expect(s.removal().preview).toBe(preview);
    expect(s.writes[0]?.removal).toBe(s.removal());
    expect(s.screen()).toBe('old-mount');
    // The wait leaves the screen because the card came (`ScanWait`'s unmount calls `leave()`): the card stays, and
    // nothing more is written.
    const open = s.removal();
    s.card.leave();
    await flush();
    expect(s.writes).toHaveLength(1);
    expect(s.store.get().removal).toBe(open);
    // Nothing of it carries a signal, and nothing took `busy`.
    expect(s.client.calls.every((c) => c.options.signal === undefined)).toBe(true);
    expect(s.store.get().busy).toBeNull();
    // From here it is the card: a chip, a click and "Remove them" work as on the button's.
    s.card.select(1);
    expect(s.removal()).toMatchObject({ asked: true, selected: 1, working: 'preview' });
    await flush();
    s.client.last('build.removal').resolve(previewOf(B.plane, 2));
    await flush();
    expect(s.removal()).toMatchObject({ asked: true, selected: 1, preview: { pieces: 2 }, working: null });

    // A found surface the list does not have: the extra chip, in the same one write.
    const off: MarkedSurface = { plane: { n: [1, 0, 0], d: 50 }, area: 1800, depth: 10 };
    const other = asking();
    other.card.start(off, true);
    await other.answer(previewOf(off.plane, 3));
    expect(other.writes).toHaveLength(1);
    expect(other.removal()).toMatchObject({ asked: true, selected: 'picked', plane: off.plane, preview: { pieces: 3 }, working: null });
    expect(other.removal().picked).toBe(off);
  });

  it('(a) on Side with a side selected (the step not answered yet): the card is written there too; with a step open it is not', async () => {
    const side = { answered: { board: true, model: true }, open: null, returnTo: null } as const;
    const s = asking({ flow: side });
    expect(flowView(s.store.get()).shown).toBe('side');
    s.card.start(WALL, true);
    await s.answer();
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toMatchObject({ asked: true, selected: 0, working: null });
    expect(s.screen()).toBe('old-mount');
    // The same part with Board opened from the strip while the run was out: dropped.
    const away = asking({ flow: side });
    away.card.start(WALL, true);
    away.store.set({ flow: { ...side, open: 'board' } });
    away.writes.length = 0;
    await away.answer();
    expect(away.writes).toEqual([]);
    expect(away.store.get().removal ?? null).toBeNull();
  });

  it('(b) two calls while it is out send one `analyze.surfaces`', async () => {
    const s = asking();
    s.card.start(WALL, true);
    s.card.start(WALL, true);
    await flush();
    s.card.start(WALL, true);
    expect(s.client.count('analyze.surfaces')).toBe(1);
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    s.card.start(WALL, true);
    await flush();
    expect([s.client.count('analyze.surfaces'), s.client.count('build.removal')]).toEqual([1, 1]);
    s.client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toMatchObject({ asked: true, selected: 0 });
    // With the card open a further call does nothing either.
    s.card.start(WALL, true);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
  });

  it('(c) a list or a preview that fails: nothing is shown, the part is kept, and the button still works; an error only a reload helps is the error phase', async () => {
    for (const failing of ['analyze.surfaces', 'build.removal'] as const) {
      const s = asking();
      s.card.start(WALL, true);
      await flush();
      if (failing === 'build.removal') {
        s.client.last('analyze.surfaces').resolve([A, B]);
        await flush();
      }
      s.client.last(failing).reject(failure('internal'));
      await flush();
      // No card was ever in the store: the one write is the part kept, and the seat card follows the wait.
      expect(s.writes.map((w) => w.removal), failing).toEqual([null]);
      expect(s.store.get().found, failing).toEqual(foundState(s.part, both(SURE), true));
      expect([s.store.get().phase, s.screen()], failing).toEqual(['ready', 'seat']);
      // The object is idle: the seat card's button opens the card, which lists again.
      const before = s.client.count('analyze.surfaces');
      s.card.start(WALL);
      expect(s.removal(), failing).toMatchObject({ working: 'list' });
      expect('asked' in s.removal()).toBe(false);
      await flush();
      expect(s.client.count('analyze.surfaces'), failing).toBe(before + 1);
    }
    // After repeated crashes only a reload helps: the error phase, no card, and the part not marked kept.
    const gone = asking();
    gone.card.start(WALL, true);
    await flush();
    gone.client.last('analyze.surfaces').reject(failure('out-of-memory', true));
    await flush();
    expect(gone.store.get()).toMatchObject({ phase: 'error', error: { code: 'out-of-memory' } });
    expect(gone.store.get().removal ?? null).toBeNull();
    expect(gone.store.get().found?.kept).toBeUndefined();
    expect(gone.writes.every((w) => w.removal === null)).toBe(true);
  });

  it('(d) another part meanwhile: nothing is written for the first, and the next part’s call starts its own', async () => {
    const s = asking();
    s.card.start(WALL, true);
    await flush();
    const next = model('Next');
    s.store.set({ model: next, found: foundState(next, both(SURE)) });
    // The new part's Model and Side answered, as the page's own effects do: its wait is on screen.
    s.controller.autoAnswerModel();
    s.controller.confirmSide();
    expect([flowView(s.store.get()).shown, s.screen()]).toEqual(['hangs', 'wait']);
    s.writes.length = 0;
    // The next part's wait asks at once: its list goes behind the call in flight.
    s.card.start(WALL, true);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
    s.client.last('analyze.surfaces').resolve([B]);
    await flush();
    // The first part's answer is nobody's: no preview of it, nothing written; the next part's list is sent.
    expect(s.client.count('build.removal')).toBe(0);
    expect(s.client.count('analyze.surfaces')).toBe(2);
    expect(s.writes).toEqual([]);
    await s.answer();
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toMatchObject({ asked: true, surfaces: [A, B], selected: 0, working: null });
    expect(s.store.get().model).toBe(next);
  });

  it('(e) Model opened from the strip meanwhile: nothing is written, the late answers are dropped, and the wait drawn again starts afresh', async () => {
    for (const left of [true, false]) {
      const s = asking();
      const flow = s.store.get().flow;
      s.card.start(WALL, true);
      await flush();
      s.store.set({ flow: { ...flow, open: 'model' } });
      expect(flowView(s.store.get()).shown).toBe('model');
      // The wait's unmount, as its component calls it. (Without it, the second case: the run ends under Model's card
      // and must not write there either.)
      if (left) s.card.leave();
      s.writes.length = 0;
      s.client.last('analyze.surfaces').resolve([A, B]);
      await flush();
      if (left) expect(s.client.count('build.removal')).toBe(0);
      else {
        s.client.last('build.removal').resolve(previewOf(A.plane));
        await flush();
      }
      expect(s.writes, String(left)).toEqual([]);
      expect(s.store.get().removal ?? null).toBeNull();
      expect(s.store.get().found?.kept).toBeUndefined();
      // Model closed again: the wait is back, and its call sends a fresh list and writes the card.
      s.store.set({ flow });
      expect(s.screen()).toBe('wait');
      s.writes.length = 0;
      const before = s.client.count('analyze.surfaces');
      s.card.start(WALL, true);
      await flush();
      expect(s.client.count('analyze.surfaces'), String(left)).toBe(before + 1);
      await s.answer();
      expect(s.writes).toHaveLength(1);
      expect(s.removal()).toMatchObject({ asked: true, selected: 0, working: null });
      expect(s.screen()).toBe('old-mount');
    }
  });

  it('(f) something in flight when the run ends: nothing is written, and the wait asks again once it is over', async () => {
    const s = asking();
    s.card.start(WALL, true);
    await flush();
    s.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    s.store.set({ busy: { stage: 'frame', frac: null } });
    s.writes.length = 0;
    s.client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    expect(s.writes).toEqual([]);
    expect(s.store.get().removal ?? null).toBeNull();
    expect(s.store.get().found?.kept).toBeUndefined();
    // While it is in flight a call does nothing; after it, the run starts again.
    s.card.start(WALL, true);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
    s.store.set({ busy: null });
    s.writes.length = 0;
    s.card.start(WALL, true);
    await s.answer();
    expect(s.client.count('analyze.surfaces')).toBe(2);
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toMatchObject({ asked: true, working: null });
  });

  it('(g) the preview refused: a part with gaps is not asked and is kept; every other refusal is said on the card, with Keep them', async () => {
    // Not solid: no cut can be made on this part at all, so nothing is asked.
    const gaps = asking();
    gaps.card.start(WALL, true);
    await gaps.answer(previewOf(A.plane, 0, 'not-solid'));
    expect(gaps.writes.map((w) => w.removal)).toEqual([null]);
    expect(gaps.store.get().found).toEqual(foundState(gaps.part, both(SURE), true));
    expect(gaps.screen()).toBe('seat');
    // The seat card's button still opens the card, which says why nothing can be removed.
    gaps.card.start(WALL);
    await gaps.answer(previewOf(A.plane, 0, 'not-solid'));
    expect(gaps.removal()).toMatchObject({ preview: { blocked: 'not-solid' }, working: null });
    expect('asked' in gaps.removal()).toBe(false);

    const sentences = new Set<string>();
    for (const blocked of ['nothing', 'too-much', 'splits', 'removes-body'] as const) {
      const s = asking();
      s.card.start(WALL, true);
      await s.answer(previewOf(A.plane, 0, blocked));
      expect(s.writes, blocked).toHaveLength(1);
      expect(s.removal(), blocked).toMatchObject({ asked: true, selected: 0, preview: { blocked }, working: null, failed: null });
      expect(s.store.get().found?.kept, blocked).toBeUndefined();
      expect(s.screen(), blocked).toBe('old-mount');
      // The card says it in the refusal's own sentence; "Remove them" is disabled and "Keep them" is the answer.
      const html = renderToString(h(OldMountCard, { removal: s.removal(), found: s.store.get().found?.lead, controller: s.controller }));
      const said = statusText(s.removal(), 'Click');
      sentences.add(said);
      expect(/data-testid="g-old-mount-status"[^>]*>([^<]*)</.exec(html)?.[1], blocked).toBe(said);
      expect(/<button([^>]*data-testid="g-old-mount-go"[^>]*)>/.exec(html)?.[1], blocked).toMatch(/\sdisabled/);
      expect(/<button([^>]*data-testid="g-found-keep"[^>]*)>/.exec(html)?.[1], blocked).not.toMatch(/\sdisabled/);
    }
    expect(sentences.size).toBe(4);
    for (const said of sentences) expect(said).not.toMatch(/^This removes/);
  });

  it('(h) `keep()` writes `kept` before it closes the card: the store’s writes in order', async () => {
    const s = asking();
    s.card.start(WALL, true);
    await s.answer();
    expect(s.screen()).toBe('old-mount');
    s.writes.length = 0;
    const screens: string[] = [];
    s.store.subscribe(() => void screens.push(s.screen()));
    s.card.keep();
    expect(s.writes.map((w) => [w.kept, w.removal !== null])).toEqual([
      [true, true],
      [true, false],
    ]);
    // So no state in between is the wait again (a card closed on a find not yet kept would be asked once more).
    expect(screens).toEqual(['old-mount', 'seat']);
    expect(s.store.get().found).toEqual(foundState(s.part, both(SURE), true));
    expect(asksFirst(s.store.get(), FLAGS)).toBe(false);
    // Nothing was sent for it, and the part is as it was.
    expect(s.client.count('session.removeMount')).toBe(0);
    expect(s.store.get().model).toBe(s.part);
  });

  it('(i) the button’s `start()` during the quiet run of the same part does nothing', async () => {
    const s = asking();
    s.card.start(WALL, true);
    await flush();
    s.card.start(WALL);
    s.card.start();
    await flush();
    expect(s.writes).toEqual([]);
    expect(s.client.count('analyze.surfaces')).toBe(1);
    await s.answer();
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toMatchObject({ asked: true, working: null });
  });

  it('(j) a read started and cancelled during the quiet run: nothing is written by it, its `cancelled` answer is not sent again, and the next call starts afresh', async () => {
    const s = asking();
    s.card.start(WALL, true);
    await flush();
    // A file is being read: the drop card covers the wait, whose unmount leaves the run.
    s.store.set({ phase: 'loading' });
    s.card.leave();
    // Cancelled: the same model object is back, and the wait with it.
    s.store.set({ phase: 'ready' });
    expect(s.store.get().model).toBe(s.part);
    expect(s.screen()).toBe('wait');
    s.writes.length = 0;
    // The first run's call comes back `cancelled` (the read's respawn): for nobody, so it is not asked again.
    s.client.last('analyze.surfaces').reject(failure('cancelled'));
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
    expect(s.writes).toEqual([]);
    expect(s.store.get().found?.kept).toBeUndefined();
    // The wait, drawn again, asks: a fresh list, and the card.
    s.card.start(WALL, true);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(2);
    await s.answer();
    expect(s.writes).toHaveLength(1);
    expect(s.removal()).toMatchObject({ asked: true, selected: 0, working: null });

    // Asked again at once, with the first call still out: the new run waits behind it and is the one that writes.
    const quick = asking();
    quick.card.start(WALL, true);
    await flush();
    quick.store.set({ phase: 'loading' });
    quick.card.leave();
    quick.store.set({ phase: 'ready' });
    quick.writes.length = 0;
    quick.card.start(WALL, true);
    await flush();
    expect(quick.client.count('analyze.surfaces')).toBe(1);
    quick.client.last('analyze.surfaces').resolve([B]);
    await flush();
    expect([quick.client.count('analyze.surfaces'), quick.client.count('build.removal'), quick.writes.length]).toEqual([2, 0, 0]);
    await quick.answer();
    expect(quick.writes).toHaveLength(1);
    expect(quick.removal()).toMatchObject({ asked: true, surfaces: [A, B], selected: 0 });
  });

  it('(k) the find kept, the part removed or the detour taken while the run is out: nothing is written', async () => {
    // Kept (no button does that behind the wait; "Put them back" writes it for the part it brings back).
    const kept = asking();
    kept.card.start(WALL, true);
    await flush();
    foundMountOf(kept.controller).keep(kept.part);
    kept.writes.length = 0;
    await kept.answer();
    expect(kept.writes).toEqual([]);
    expect(kept.store.get().removal ?? null).toBeNull();
    expect(kept.screen()).toBe('seat');
    // The side confirmed meanwhile: the part is past the question.
    const confirmed = asking();
    confirmed.card.start(WALL, true);
    await flush();
    confirmed.store.set({ back: { ...(confirmed.store.get().back as BackState), confirmed: true } });
    confirmed.writes.length = 0;
    await confirmed.answer();
    expect(confirmed.writes).toEqual([]);
    expect(confirmed.store.get().removal ?? null).toBeNull();
    expect(confirmed.store.get().found?.kept).toBeUndefined();
    // A cut part in its place (another model object): the first part's run is nobody's.
    const removed = asking();
    removed.card.start(WALL, true);
    await flush();
    const after = cut(removed.part);
    removed.store.set({ model: after, found: foundState(after, both(SURE)) });
    removed.writes.length = 0;
    removed.client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    await flush();
    expect(removed.writes).toEqual([]);
    expect(removed.client.count('build.removal')).toBe(0);
    expect(removed.store.get().removal ?? null).toBeNull();
    // And on a cut part the wait asks for no card at all: `asksFirst` is false there.
    expect(asksFirst(removed.store.get(), FLAGS)).toBe(false);
  });
});

describe('app/oldMount: the card’s words', () => {
  const state = (over: Partial<RemovalState>): RemovalState => ({ surfaces: [A], picked: null, selected: 0, plane: A.plane, preview: null, notFlat: false, marks: 0, working: null, failed: null, ...over });
  const text = (over: Partial<RemovalState>, verb: 'Click' | 'Tap' = 'Click'): string => statusText(state(over), verb);

  it('says each state to the letter (§8.2)', () => {
    expect(oldMountHelp('Click')).toBe('Click the flat surface they stand on.');
    expect(oldMountHelp('Tap')).toBe('Tap the flat surface they stand on.');
    // The help names no list: the red on the part says which surface is chosen (owner, 2027-01-01).
    for (const verb of ['Click', 'Tap'] as const) expect(oldMountHelp(verb)).not.toMatch(/list/);
    expect(text({ surfaces: null, selected: null, plane: null, working: 'list' })).toBe('Looking for surfaces…');
    expect(text({ working: 'preview' })).toBe('Working out what comes off…');
    expect(text({ preview: previewOf(A.plane), working: 'remove' })).toBe('Removing…');
    expect(text({ preview: previewOf(A.plane, 4) })).toBe('This removes 4 pieces that stick out up to 10.6 mm.');
    expect(text({ preview: previewOf(A.plane, 1) })).toBe('This removes 1 piece that sticks out 10.6 mm.');
    // The number is written as the model's size is: one decimal, no trailing zero.
    expect(text({ preview: { ...previewOf(A.plane, 2), depth: 2.6000001 } })).toBe('This removes 2 pieces that stick out up to 2.6 mm.');
    expect(text({ preview: { ...previewOf(A.plane, 3), depth: 12 } })).toBe('This removes 3 pieces that stick out up to 12 mm.');
    expect(text({ surfaces: [], selected: null, plane: null })).toBe('skadify found no surface with something sticking out. Click the surface yourself.');
    expect(text({ surfaces: [], selected: null, plane: null }, 'Tap')).toBe('skadify found no surface with something sticking out. Tap the surface yourself.');
    expect(text({ selected: null, plane: null, notFlat: true })).toBe('That spot is not on a flat surface.');
    const refusals: Record<RemovalBlock, string> = {
      nothing: 'Nothing sticks out of this surface.',
      'too-much': 'Cutting here would go through the part itself. Pick the flat surface the connectors stand on.',
      splits: 'Removing these would leave the part in separate pieces, so skadify has left it alone.',
      'removes-body': 'Cutting here would remove a whole body of this model. Leave that body out, or pick another surface.',
      'not-solid': 'This part has gaps in its surface, so nothing can be cut from it.',
    };
    for (const [blocked, sentence] of Object.entries(refusals)) expect(text({ preview: previewOf(A.plane, 0, blocked as RemovalBlock) })).toBe(sentence);
  });

  it('says a failure by its code, and never as a load’s', () => {
    const failed = (code: ErrorCode): string => text({ failed: { code, message: code, recoverable: true } });
    expect(failed('removal-failed')).toBe('The old connectors could not be removed. The part is unchanged. Pick another surface, or go on with the part as it is.');
    expect(failed('not-solid')).toBe('This part has gaps in its surface, so nothing can be cut from it.');
    expect(failed('cancelled')).toBe('That was interrupted. Pick the surface again.');
    expect(failed('out-of-memory')).toBe('This model is too heavy for that step. Close other tabs, or export the model with less detail.');
    for (const code of ['removal-failed', 'not-solid', 'cancelled', 'out-of-memory', 'internal'] as const) expect(failed(code)).not.toMatch(/Loading|Drop the file/);
  });
});

describe('app/oldMount: a click that waits displaces nothing until it hits', () => {
  it('a miss changes nothing: the chip preview that waited behind it is still sent', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    await flush();
    card.select(2);
    card.markAt(ORIGIN, DIR);
    await flush();
    // One at a time: B's preview is with the worker, C's and the click wait.
    expect(client.count('build.removal')).toBe(2);
    expect(client.count('pick.ray')).toBe(0);
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    client.last('pick.ray').resolve(null);
    await flush();
    expect(client.last('build.removal').args).toEqual({ plane: C.plane });
    expect(removal()).toMatchObject({ selected: 2, plane: C.plane, preview: null, working: 'preview' });
    client.last('build.removal').resolve(previewOf(C.plane, 2));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: { pieces: 2 }, working: null, failed: null, marks: 0 });
    expect(client.count('build.removal')).toBe(3);
  });

  it('a hit is the latest action: the chip preview that waited is never sent', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    await flush();
    card.select(2);
    card.markAt(ORIGIN, DIR);
    await flush();
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    client.last('pick.ray').resolve(HIT);
    await flush();
    client.last('analyze.surfaceAt').resolve(A);
    await flush();
    expect(client.calls.filter((c) => c.op === 'build.removal').map((c) => c.args)).toEqual([{ plane: A.plane }, { plane: B.plane }, { plane: A.plane }]);
    client.last('build.removal').resolve(previewOf(A.plane, 3));
    await flush();
    expect(removal()).toMatchObject({ selected: 0, plane: A.plane, preview: { pieces: 3 }, working: null, marks: 1 });
  });

  it('a chip chosen while the click waits drops the click: nothing is asked for it', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    await flush();
    card.markAt(ORIGIN, DIR);
    card.select(2);
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    expect(client.count('pick.ray')).toBe(0);
    client.last('build.removal').resolve(previewOf(C.plane));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: { plane: C.plane }, working: null });
  });

  it('a hit a second click replaced before its surface was known drops nothing: after that click misses, the preview is sent', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    await flush();
    card.select(2);
    card.markAt(ORIGIN, DIR);
    await flush();
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    client.last('pick.ray').resolve(HIT);
    await flush();
    expect(client.count('analyze.surfaceAt')).toBe(1);
    card.markAt(ORIGIN, DIR);
    client.last('analyze.surfaceAt').resolve(A);
    await flush();
    // The first click is no longer the latest: it selects nothing, and the second is followed.
    expect(client.count('pick.ray')).toBe(2);
    expect(removal()).toMatchObject({ selected: 2, plane: C.plane });
    client.last('pick.ray').resolve(null);
    await flush();
    expect(client.last('build.removal').args).toEqual({ plane: C.plane });
    expect(client.count('build.removal')).toBe(3);
    expect(removal()).toMatchObject({ selected: 2, plane: C.plane, preview: null, working: 'preview' });
    client.last('build.removal').resolve(previewOf(C.plane, 2));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, preview: { pieces: 2 }, working: null, failed: null, marks: 1 });
  });

  it('a hit on a spot that is not flat drops the chip preview that waited: the card says so and stops working', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    await flush();
    card.select(2);
    card.markAt(ORIGIN, DIR);
    await flush();
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    client.last('pick.ray').resolve(HIT);
    await flush();
    client.last('analyze.surfaceAt').resolve(null);
    await flush();
    expect(removal()).toMatchObject({ selected: null, plane: null, preview: null, notFlat: true, working: null });
    expect(client.count('build.removal')).toBe(2);
  });

  /** A card left with its list still with the worker, opened again and clicked before that call answered. */
  async function reopenedAndClicked(found?: MarkedSurface) {
    const s = setup();
    s.card.start();
    await flush();
    s.card.end();
    s.card.start(found);
    s.card.markAt(ORIGIN, DIR);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
    s.client.last('analyze.surfaces').resolve([A, B, C]);
    await flush();
    // The card's own list is asked before the click is followed, so the click finds its chips.
    expect(s.client.count('analyze.surfaces')).toBe(2);
    expect(s.client.count('pick.ray')).toBe(0);
    return s;
  }

  it('a card opened again gets its list when a click that misses waited with it', async () => {
    const { client, removal } = await reopenedAndClicked();
    client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    client.last('build.removal').resolve(previewOf(A.plane));
    await flush();
    client.last('pick.ray').resolve(null);
    await flush();
    expect(removal()).toMatchObject({ surfaces: [A, B], selected: 0, preview: { plane: A.plane }, working: null, failed: null });
    expect(statusText(removal(), 'Click')).toBe('This removes 4 pieces that stick out up to 10.6 mm.');
  });

  it('a card opened again gets its list when a click that hits waited with it, and the click selects its chip', async () => {
    const { client, removal } = await reopenedAndClicked(B);
    client.last('analyze.surfaces').resolve([A, B]);
    await flush();
    // The surface skadify found is selected first, as on any opening.
    expect(removal()).toMatchObject({ surfaces: [A, B], selected: 1, working: 'preview' });
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    client.last('pick.ray').resolve(HIT);
    await flush();
    client.last('analyze.surfaceAt').resolve(A);
    await flush();
    client.last('build.removal').resolve(previewOf(A.plane, 1));
    await flush();
    expect(removal()).toMatchObject({ surfaces: [A, B], selected: 0, picked: null, preview: { pieces: 1 }, working: null, marks: 1 });
  });

  it('a click that fails while a chip preview waits is the card’s last word: the preview is not sent over it', async () => {
    const { client, card, removal } = await opened();
    card.select(1);
    await flush();
    card.select(2);
    card.markAt(ORIGIN, DIR);
    await flush();
    client.last('build.removal').resolve(previewOf(B.plane));
    await flush();
    client.last('pick.ray').reject(failure('internal'));
    await flush();
    expect(removal()).toMatchObject({ selected: 2, plane: C.plane, preview: null, working: null, failed: { code: 'internal' } });
    expect(client.count('build.removal')).toBe(2);
  });
});

describe('app/oldMount: leaving the card lets go of the part', () => {
  const held = (card: unknown): unknown => (card as { model: unknown }).model;

  it('the model the card was opened on is not kept once the card is left', async () => {
    const { store, card } = await opened();
    expect(held(card)).toBe(store.get().model);
    card.end();
    expect(held(card)).toBeNull();
  });

  it('a removal under way when the card is left still ends as it did: the store follows the session', async () => {
    const { store, card, before, done, call } = await removing();
    card.end();
    expect(held(card)).toBeNull();
    const result = cut(before.model as ModelData);
    call.resolve(result);
    await done;
    expect(store.get().model).toBe(result);
    expect(store.get().restore).toBe(before.model);
    expect(held(card)).toBeNull();
  });
});

describe('app/oldMount: Put them back, interrupted', () => {
  it('a cancelled the user did not ask for is said: the error phase, never as a load’s, with the part to put back kept', async () => {
    const s = await removedOnce();
    const pressed = s.card.putBack();
    await flush();
    expect(s.client.last('session.load').options.signal?.aborted).toBe(false);
    s.client.last('session.load').reject(failure('cancelled'));
    await pressed;
    const { phase, error, busy, restore, model: now } = s.store.get();
    expect({ phase, busy }).toEqual({ phase: 'error', busy: null });
    expect(error).toMatchObject({ code: 'internal' });
    expect(describeError(error as AppErrorJSON).message).not.toMatch(/Loading/);
    expect(restore).toBe(s.before.model);
    expect(now).toBe(s.result);
    expect(s.card.puttingBack()).toBe(false);
  });

  it('interrupted by another call’s crash: the crash is what is said', async () => {
    const s = await removedOnce();
    const pressed = s.card.putBack();
    await flush();
    s.client.last('session.load').reject(new AppError('cancelled', 'Cancelled.', { detail: { cause: 'out-of-memory' } }));
    await pressed;
    expect(s.store.get()).toMatchObject({ phase: 'error', busy: null, error: { code: 'cancelled', detail: { cause: 'out-of-memory' } } });
    expect(describeError(s.store.get().error as AppErrorJSON)).toEqual(ERROR_TEXT['out-of-memory']);
    expect(s.store.get().restore).toBe(s.before.model);
  });
});

// ── Over the real client: what the card leaves in flight must not be aborted (§8.2). ──

/** The worker in this thread. build.removal answers only when the test releases it; every message it gets is kept. */
class HoldingWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<Res>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly received: Req[] = [];
  /** The build.removal held: its answer is the test's to give. */
  private held: { resolve: (preview: RemovalPreview) => void; reject: (error: unknown) => void } | null = null;
  private readonly port: ServerPort = {
    onmessage: null,
    postMessage: (message) => {
      const copy = structuredClone(message);
      setImmediate(() => {
        if (!this.terminated) this.onmessage?.({ data: copy } as MessageEvent<Res>);
      });
    },
  };

  constructor() {
    const handlers: Partial<Handlers<GeomOps>> = {
      'session.load': (args) => ('model' in args ? args.model : model('Next')),
      'analyze.back': () => ({ candidates: [SIDE], confidence: 1 }),
      'analyze.up': () => ({ candidates: [{ u: [0, 0, 1], score: 1, terms: { gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 } }], confidence: 1 }),
      'session.setFrame': ({ upM }) => ({ ...mount(), frame: frameOf({ n: [0, -1, 0], d: 0 }, upM, [0, 0, 0]) }),
      'analyze.surfaces': () => [B, C],
      'build.removal': () => new Promise<RemovalPreview>((resolve, reject) => (this.held = { resolve, reject })),
    };
    serve<GeomOps>(this.port, handlers as Handlers<GeomOps>);
  }

  postMessage(message: Req): void {
    this.received.push(message);
    const copy = structuredClone(message);
    setImmediate(() => {
      if (!this.terminated) this.port.onmessage?.({ data: copy } as MessageEvent<Req>);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  holding(): boolean {
    return this.held !== null;
  }

  /** Answers the build.removal held. */
  release(preview: RemovalPreview): void {
    const held = this.held;
    this.held = null;
    if (!held) throw new Error('no build.removal is held');
    held.resolve(preview);
  }

  /** The build.removal held dies as manifold does when it runs out of memory: a fatal error (§4.5). */
  crash(): void {
    const held = this.held;
    this.held = null;
    if (!held) throw new Error('no build.removal is held');
    held.reject(new WebAssembly.RuntimeError('Aborted()'));
  }
}

describe('app/oldMount on the real client: leaving ends it and aborts nothing', () => {
  afterEach(() => vi.useRealTimers());

  const until = async (condition: () => boolean): Promise<void> => {
    for (let i = 0; !condition(); i++) {
      if (i > 2000) throw new Error('condition never held');
      await flush();
    }
  };

  /** The card open on the real client, Surface B's preview held by the worker; then the card is left. */
  async function leftWithACallHeld() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const workers: HoldingWorker[] = [];
    const client = new RpcClient<GeomOps>(() => {
      const worker = new HoldingWorker();
      workers.push(worker);
      return worker;
    });
    const store = createStore(analysed(), reconcile);
    const controller = new Controller(store, () => client, () => {});
    const card = oldMountOf(controller);
    card.start();
    const worker = workers[0] as HoldingWorker;
    await until(() => worker.holding());
    expect(store.get().removal).toMatchObject({ surfaces: [B, C], selected: 0, working: 'preview' });
    card.end();
    expect(store.get().removal).toBeNull();
    const cancels = (): number => workers.flatMap((w) => w.received).filter((m) => 'cancel' in m).length;
    const ops = (): string[] => worker.received.flatMap((m) => ('op' in m ? [m.op] : []));
    return { store, controller, card, workers, worker, cancels, ops, until };
  }

  it('a file dropped after the card was left waits for the held call, and loads', async () => {
    const { store, controller, workers, worker, cancels } = await leftWithACallHeld();
    const loading = controller.loadFile({ name: 'next.stl', size: 684, arrayBuffer: async () => new ArrayBuffer(8) });
    await flush();
    vi.advanceTimersByTime(HARD_CANCEL_MS + 100);
    await flush();
    // No cancel was posted for the card's call, so no hard cancel: the worker is the one it was.
    expect(cancels()).toBe(0);
    expect(workers).toHaveLength(1);
    expect(worker.terminated).toBe(false);
    expect(store.get().phase).toBe('loading');
    worker.release(previewOf(B.plane));
    await loading;
    await until(() => store.get().busy === null);
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, removal: null, model: { bodies: [{ name: 'Next' }] } });
  });

  it('a turn after the card was left waits for the held call, and applies', async () => {
    const { store, controller, workers, worker, cancels } = await leftWithACallHeld();
    const turning = controller.turn(90);
    await flush();
    vi.advanceTimersByTime(HARD_CANCEL_MS + 100);
    await flush();
    expect(cancels()).toBe(0);
    expect(workers).toHaveLength(1);
    expect(store.get().up?.rollDeg).toBe(0);
    worker.release(previewOf(B.plane));
    await turning;
    await until(() => store.get().busy === null);
    // The held answer wrote nothing.
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, removal: null, up: { rollDeg: 90 } });
  });

  it('the card opened again straight away lists behind the held call, and shows its own list', async () => {
    const { store, card, worker, ops, cancels } = await leftWithACallHeld();
    card.start();
    await flush();
    await flush();
    // One at a time, a call left in flight by a closed card counted too.
    expect(ops()).toEqual(['analyze.surfaces', 'build.removal']);
    expect(store.get().removal).toMatchObject({ surfaces: null, working: 'list' });
    worker.release(previewOf(B.plane, 9));
    await until(() => worker.holding());
    expect(ops()).toEqual(['analyze.surfaces', 'build.removal', 'analyze.surfaces', 'build.removal']);
    // The old card's answer is not this card's preview.
    expect(store.get().removal).toMatchObject({ surfaces: [B, C], selected: 0, preview: null, working: 'preview' });
    worker.release(previewOf(B.plane, 2));
    await until(() => store.get().removal?.working === null);
    expect(store.get().removal).toMatchObject({ preview: { pieces: 2 }, failed: null });
    expect(cancels()).toBe(0);
  });

  it('a crash in the call the card left: what the controller had sent behind it fails with the crash’s words, not a load’s', async () => {
    const { store, controller, workers, worker } = await leftWithACallHeld();
    const turning = controller.turn(90);
    await flush();
    worker.crash();
    await turning;
    await until(() => store.get().phase === 'error');
    expect(workers).toHaveLength(2);
    // Still a `cancelled`, so everything that asks for that code behaves as before; it names what caused it.
    expect(store.get().error).toMatchObject({ code: 'cancelled', detail: { cause: 'out-of-memory' } });
    expect(describeError(store.get().error as AppErrorJSON)).toEqual(ERROR_TEXT['out-of-memory']);
    expect(store.get()).toMatchObject({ removal: null, up: { rollDeg: 0 } });
  });
});
