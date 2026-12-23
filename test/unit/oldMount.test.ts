// The card that removes the connectors a part already has, the part that acts (DESIGN §8.2, §8.4): `OldMount` on a
// real Controller over a client that records each call and leaves it pending, and, for what must not abort, over the
// real RpcClient on a worker in this thread that holds a call. With it, what the first load's cards draw of it from
// those states: the link that opens the card and the line said afterwards (ui/steps/OldMount.tsx).
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { Controller, type GeomClient } from '../../src/app/controller';
import { oldMountHelp, statusText } from '../../src/app/copy/oldMount';
import { flowView, reconcile } from '../../src/app/flow';
import { guidedScreen } from '../../src/app/guided';
import { oldMountOf } from '../../src/app/oldMount';
import { createStore, initialState, type AppState, type RemovalState } from '../../src/app/store';
import type { BackCandidate, MarkedSurface, ModelData, MountContext, Plane, Vec3 } from '../../src/geom/types';
import { HARD_CANCEL_MS, RpcClient, type CallOptions, type ReplayCall, type WorkerLike } from '../../src/rpc/client';
import { AppError, type ErrorCode, type GeomOps, type OpArgs, type OpName, type OpResult, type RemovalBlock, type RemovalPreview, type Req, type Res } from '../../src/rpc/protocol';
import { serve, type Handlers, type ServerPort } from '../../src/rpc/server';
import { Guided } from '../../src/ui/Guided';
import type { Later } from '../../src/ui/LaterSteps';
import { OldMountLink, RemovedNote } from '../../src/ui/steps/OldMount';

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
const cut = (m: ModelData): ModelData => ({ ...m, mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) }, removed: { bodies: [0] } });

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
    const link = (over: Partial<AppState> = {}): string => renderToString(h(OldMountLink, { state: { ...store.get(), ...over }, controller }));
    expect(button(link(), 'g-old-mount-link')).toEqual({ text: 'Remove connectors the part already has', disabled: false });
    expect(button(link({ busy: { stage: 'candidates', frac: null } }), 'g-old-mount-link')).toEqual({ text: 'Remove connectors the part already has', disabled: true });
    const back = store.get().back as NonNullable<AppState['back']>;
    expect(link({ back: { ...back, candidates: [] } })).toBe('');
    expect(link({ back: null })).toBe('');
  });

  it('the pick-side card carries the link: it opens the card, and Back returns to the pick-side card', async () => {
    // No side selected: the card that asks for one (no fixture reaches it in a browser).
    const back = analysed().back as NonNullable<AppState['back']>;
    const { store, client, controller, card, removal } = setup(analysed({ back: { ...back, picked: null }, up: null, mount: null }));
    const later = { OldMountLink, RemovedNote } as unknown as Later;
    const page = (chunk: Later | null): string => renderToString(h(Guided, { state: store.get(), view: flowView(store.get()), controller, later: chunk, laterFailed: false, onFile: () => {} }));
    const screen = (): string => guidedScreen(store.get(), flowView(store.get()), { fixing: false, manual: false });
    expect(screen()).toBe('pick-side');
    expect(page(later)).toContain('data-testid="g-pick-side"');
    expect(button(page(later), 'g-old-mount-link')).toEqual({ text: 'Remove connectors the part already has', disabled: false });
    // Before the later steps' chunk has loaded the card is there without it.
    expect(page(null)).toContain('data-testid="g-pick-side"');
    expect(page(null)).not.toContain('g-old-mount-link');

    // The link's press: the card opens over the pick-side card and lists.
    const press = (OldMountLink({ state: store.get(), controller }) as { props: { onClick: () => void } }).props.onClick;
    press();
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
    expect(button(page(later), 'g-old-mount-link')).toEqual({ text: 'Remove connectors the part already has', disabled: false });
  });
});

describe('app/oldMount: the card’s words', () => {
  const state = (over: Partial<RemovalState>): RemovalState => ({ surfaces: [A], picked: null, selected: 0, plane: A.plane, preview: null, notFlat: false, marks: 0, working: null, failed: null, ...over });
  const text = (over: Partial<RemovalState>, verb: 'Click' | 'Tap' = 'Click'): string => statusText(state(over), verb);

  it('says each state to the letter (§8.2)', () => {
    expect(oldMountHelp('Click')).toBe('Click the flat surface they stand on, or pick one from the list.');
    expect(oldMountHelp('Tap')).toBe('Tap the flat surface they stand on, or pick one from the list.');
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

// ── Over the real client: what the card leaves in flight must not be aborted (§8.2). ──

/** The worker in this thread. build.removal answers only when the test releases it; every message it gets is kept. */
class HoldingWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<Res>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly received: Req[] = [];
  /** The build.removal held: its answer is the test's to give. */
  private held: ((preview: RemovalPreview) => void) | null = null;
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
      'build.removal': () => new Promise<RemovalPreview>((resolve) => (this.held = resolve)),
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
    held(preview);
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
});
