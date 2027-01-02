// The scan for the connectors a part already has, as the wait before the seat card asks for it (DESIGN §8.1, §8.4):
// `FoundMounts` over a client that records each call and leaves it pending, on a store alone and, for what the
// controller's own calls must come before, on a real Controller. The wait and the card worked out behind it from the
// scan's answer are tested with the marking card's (oldMount.test).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { Controller, type GeomClient } from '../../src/app/controller';
import { FOUND_CHECKING, FOUND_KEEP, FOUND_TITLE, FOUND_WHY, OLD_MOUNT_FOUND } from '../../src/app/copy/oldMount';
import * as COPY from '../../src/app/copy/oldMount';
import * as NAMES from '../../src/app/copy/oldMountNames';
import { reconcile } from '../../src/app/flow';
import { CHECKING_AFTER_MS, foundMountOf, FoundMounts, foundOf, foundState, leadOf, slotsDown } from '../../src/app/foundMount';
import { oldMountOf } from '../../src/app/oldMount';
import { exampleKey, type HangsExample } from '../../src/app/side';
import { createStore, initialState, type AppState } from '../../src/app/store';
import type { BackCandidate, MarkedSurface, ModelData, MountContext, Vec3 } from '../../src/geom/types';
import type { CallOptions, ReplayCall } from '../../src/rpc/client';
import { AppError, type FoundExisting, type FoundMount, type FoundRecess, type GeomOps, type OpArgs, type OpName, type OpResult, type RecessSlot } from '../../src/rpc/protocol';
import type { SuggestResult } from '../../src/systems/types';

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
  ops(): string[] {
    return this.calls.map((c) => c.op);
  }
  scans(): Call[] {
    return this.calls.filter((c) => c.op === 'analyze.existing');
  }
  last(op: string): Call {
    const call = [...this.calls].reverse().find((c) => c.op === op);
    if (!call) throw new Error(`no ${op} call`);
    return call;
  }
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const cancelled = (): AppError => new AppError('cancelled', 'Cancelled.');

function model(name = 'Part'): ModelData {
  return {
    mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
    bodies: [
      { name, triStart: 0, triCount: 1, solid: true, included: true },
      { name: 'Lid', triStart: 0, triCount: 1, solid: true, included: true },
    ],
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

const SIDE = { plane: { n: [0, -1, 0], d: 0 }, contactArea: 9600 } as BackCandidate;
/** A part analysed and its side answered: the seat card on Hangs, its pose not yet confirmed. */
function seated(over: Partial<AppState> = {}): AppState {
  return {
    ...initialState,
    phase: 'ready',
    model: model(),
    fileName: 'part.stl',
    back: { candidates: [SIDE], confidence: 1, chosen: 0, picked: null, confirmed: false },
    up: { candidates: [{ u: [0, 0, 1], score: 1, terms: { gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 } }], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mount(),
    flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null },
    ...over,
  };
}

const WALL: MarkedSurface = { plane: { n: [0, -1, 0], d: 10 }, area: 6000, depth: 10.6 };
/** The scan's answer with a hook find and, where given, a recess find. */
const said = (mount: FoundMount | null, recess: FoundRecess | null = null): FoundExisting => ({ mount, recess });
const SURE: FoundMount = { surface: WALL, tier: 'sure', confidence: 0.9, matched: 4, others: 0, down: null };
const MAYBE: FoundMount = { surface: WALL, tier: 'maybe', confidence: 0.6, matched: 2, others: 1, down: null };
/** One hook by itself: a maybe that has a way down. */
const ALONE_HOOK: FoundMount = { surface: WALL, tier: 'maybe', confidence: 0.7, matched: 1, others: 0, down: [0, 0, -1] };
/** The surface a slotted plate stands on, and the recess finds with and without it. */
const BACK: MarkedSurface = { plane: { n: [0, -1, 0], d: 10 }, area: 4042.9, depth: 6.5 };
const SLOTS: FoundRecess = { kind: 'slot', surface: { plane: { n: [0, -1, 0], d: 16.5 }, area: 1900, depth: 0 }, tier: 'sure', confidence: 0.9, slots: [], pitch: null, others: 0, standsOn: null };
const PLATE: FoundRecess = { ...SLOTS, standsOn: BACK };
/** A made-up slot along `axis`: with a way up unless told, closed unless told. */
const slot = (axis: Vec3, up = true, open = false): RecessSlot => ({ at: [0, 0, 0], axis, up, scale: 1, length: 30, open });
/** A unit axis in the XZ plane, `deg` off +Z towards +X. */
const off = (deg: number): Vec3 => [Math.sin((deg * Math.PI) / 180), 0, Math.cos((deg * Math.PI) / 180)];
const NO_LAYOUT = { connectorId: 'skadis.hook', attach: 'fused', suggestions: [], failure: null } as unknown as SuggestResult;

/** `FoundMounts` on a store alone. `example`: what the controller would hold as the seat card's example. */
function alone(initial: AppState = seated()) {
  const store = createStore(initial, reconcile);
  const client = new FakeClient();
  const at = { example: null as HangsExample | null };
  /** The example of the store's pose, in `status`. */
  const exampleIs = (status: HangsExample['status'] | null): void => {
    const s = store.get();
    at.example = status && s.mount ? { mount: s.mount, key: exampleKey(s.choice), status, place: null } : null;
  };
  exampleIs('ready');
  const scans = new FoundMounts(store, () => client, () => at.example);
  return { store, client, scans, exampleIs };
}

/** `foundMountOf` on a real Controller, the seat card's example answered (no hook fits: nothing to preview). */
async function onController(initial: AppState = seated()) {
  const store = createStore(initial, reconcile);
  const client = new FakeClient();
  const controller = new Controller(store, () => client, () => {});
  const scans = foundMountOf(controller);
  const example = async (): Promise<void> => {
    void controller.exampleFor();
    await flush();
    client.last('place.suggest').resolve(NO_LAYOUT);
    await flush();
  };
  /** The analysis that follows a new model, answered: one side, its up and its frame; then the side answered. */
  const analysedAgain = async (): Promise<void> => {
    await flush();
    client.last('analyze.back').resolve({ candidates: [SIDE], confidence: 1 });
    await flush();
    client.last('analyze.up').resolve({ candidates: seated().up?.candidates, confidence: 1 });
    await flush();
    client.last('session.setFrame').resolve(mount());
    await flush();
    controller.confirmSide();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, back: { confirmed: false } });
  };
  return { store, client, controller, scans, example, analysedAgain };
}

describe('app/foundMount: one scan per part, written at every end', () => {
  it('asks once per model object, with no signal and no busy, and writes what it found', async () => {
    const { store, client, scans } = alone();
    const part = store.get().model as ModelData;
    expect(foundOf(store.get())).toBeUndefined();
    scans.want();
    expect(client.ops()).toEqual(['analyze.existing']);
    expect(client.calls[0]).toMatchObject({ args: {}, options: {} });
    expect(client.calls[0]?.options.signal).toBeUndefined();
    expect(store.get().busy).toBeNull();
    // Drawn again while the scan is out, and after it: nothing more is asked.
    scans.want();
    client.calls[0]?.resolve(said(SURE));
    await flush();
    expect(store.get().found).toEqual(foundState(part, said(SURE)));
    expect(store.get().found?.model).toBe(part);
    expect(foundOf(store.get())).toEqual(leadOf(SURE, null));
    expect(store.get().busy).toBeNull();
    scans.want();
    expect(client.scans()).toHaveLength(1);
  });

  it('nothing found is written too: the scan has ended, with nothing to say', async () => {
    const { store, client, scans } = alone();
    scans.want();
    client.calls[0]?.resolve(said(null));
    await flush();
    expect(store.get().found).toEqual(foundState(store.get().model as ModelData, said(null)));
    expect(foundOf(store.get())).toBeNull();
  });

  it('not asked again after a turn, a board change or a step opened again: the model is the same object', async () => {
    const { store, client, scans, exampleIs } = alone();
    scans.want();
    client.calls[0]?.resolve(said(MAYBE));
    await flush();
    const { back, choice, flow } = store.get();
    // A turn: another mount on the same model.
    store.set({ mount: mount(), back: back && { ...back, confirmed: false } });
    exampleIs('ready');
    scans.want();
    // Another board.
    store.set({ choice: { ...choice, system: 'multiboard' } });
    exampleIs('ready');
    scans.want();
    // Use, and Back to the seat card.
    store.set({ back: back && { ...back, confirmed: true } });
    store.set({ flow: { ...flow, open: 'hangs' } });
    scans.want();
    expect(client.scans()).toHaveLength(1);
    expect(foundOf(store.get())).toEqual(leadOf(MAYBE, null));
  });

  it('does not ask outside ready, without a model, or while something is in flight', () => {
    for (const over of [{ phase: 'loading' }, { phase: 'error' }, { model: null }, { busy: { stage: 'update', frac: null } }] as Partial<AppState>[]) {
      const { client, scans } = alone(seated(over));
      scans.want();
      expect(client.calls, JSON.stringify(Object.keys(over))).toHaveLength(0);
    }
  });

  it('the answer of a part the store has left is dropped, and its place cleared in the notification that changes the model', async () => {
    const { store, client, scans } = alone();
    const first = store.get().model as ModelData;
    scans.want();
    client.calls[0]?.resolve(said(SURE));
    await flush();
    // The store's own listeners see the answer gone as they see the new model.
    const seen: (AppState['found'] | undefined)[] = [];
    store.subscribe((s) => void (s.model !== first && seen.push(s.found)));
    const next = model('Next');
    store.set({ model: next });
    expect(store.get().found).toBeNull();
    expect(seen.at(-1)).toBeNull();
    // The new part asks; the store leaves it before its answer, which is then dropped.
    scans.want();
    expect(client.scans()).toHaveLength(2);
    store.set({ model: model('Third') });
    client.calls[1]?.resolve(said(SURE));
    await flush();
    expect(store.get().found ?? null).toBeNull();
    expect(foundOf(store.get())).toBeUndefined();
  });

  it('no dead "Looks good!": a part left and shown again before its answer is asked again, and written', async () => {
    const { store, client, scans } = alone();
    const a = store.get().model as ModelData;
    const b = model('B');
    scans.want();
    store.set({ model: b });
    store.set({ model: a });
    // A's first answer arrives now: it is of a scan the store's part left, so it is not written.
    client.calls[0]?.resolve(said(SURE));
    await flush();
    expect(foundOf(store.get())).toBeUndefined();
    // Asked and not written means still out: the seat card's next render asks again.
    scans.want();
    expect(client.scans()).toHaveLength(2);
    client.calls[1]?.resolve(said(MAYBE));
    await flush();
    expect(store.get().found).toEqual(foundState(a, said(MAYBE)));
    expect(store.get().found?.model).toBe(a);
  });

  it('an answer that arrives after the seat card was left, for the same part, is stored and changes nothing else', async () => {
    const { store, client, scans } = alone();
    scans.want();
    // "Looks good!" cannot be pressed yet; the strip opens another step, or the marking card is opened by the bar's link.
    const removal = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: 'list', failed: null } as const;
    store.set({ removal });
    const before = store.get();
    client.calls[0]?.resolve(said(SURE));
    await flush();
    expect(store.get()).toEqual({ ...before, found: foundState(before.model as ModelData, said(SURE)) });
    expect(store.get().removal).toBe(removal);
  });
});

describe('app/foundMount: interrupted and failed scans', () => {
  it('a scan answered cancelled (another call’s respawn) is asked once more; its answer is written', async () => {
    const { store, client, scans } = alone();
    scans.want();
    client.calls[0]?.reject(cancelled());
    await flush();
    expect(client.scans()).toHaveLength(2);
    expect(client.calls[1]?.options.signal).toBeUndefined();
    expect(foundOf(store.get())).toBeUndefined();
    client.calls[1]?.resolve(said(SURE));
    await flush();
    expect(foundOf(store.get())).toEqual(leadOf(SURE, null));
  });

  it('a second cancelled, or any other error, ends the scan as nothing to say, and it is not asked again', async () => {
    const twice = alone();
    twice.scans.want();
    twice.client.calls[0]?.reject(cancelled());
    await flush();
    twice.client.calls[1]?.reject(cancelled());
    await flush();
    expect(twice.store.get().found).toEqual(foundState(twice.store.get().model as ModelData, said(null)));
    twice.scans.want();
    expect(twice.client.scans()).toHaveLength(2);

    for (const error of [new AppError('internal', 'boom'), new AppError('out-of-memory', 'no'), new AppError('internal', 'stopped', { detail: { reload: 1 }, recoverable: false })]) {
      const failed = alone();
      failed.scans.want();
      failed.client.calls[0]?.reject(error);
      await flush();
      expect(foundOf(failed.store.get())).toBeNull();
      expect(failed.store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });
      failed.scans.want();
      expect(failed.client.scans()).toHaveLength(1);
    }
  });

  it('a cancelled scan whose part the store has left is not asked again for nobody', async () => {
    const { store, client, scans } = alone();
    scans.want();
    store.set({ model: model('Next') });
    client.calls[0]?.reject(cancelled());
    await flush();
    expect(client.scans()).toHaveLength(1);
    expect(store.get().found ?? null).toBeNull();
  });
});

describe('app/foundMount: both finds in one answer', () => {
  it('slotsDown: against the slots’ way up, every slot or none', () => {
    const Z: Vec3 = [0, 0, 1];
    expect(slotsDown([])).toBeNull();
    // One slot with a way up: against it, with no minus zero.
    const one = slotsDown([slot(Z)]);
    expect(one).toEqual([0, 0, -1]);
    expect(Object.is(one?.[0], 0)).toBe(true);
    expect(Object.is(one?.[1], 0)).toBe(true);
    // Whether the other end runs out of the part is not asked.
    const open = slotsDown([slot(Z), slot(Z, true, true)]);
    expect(open).toEqual([0, 0, -1]);
    expect(Object.is(open?.[0], 0)).toBe(true);
    // A slot with two round ends has no way up, and its axis is the frame's choice.
    expect(slotsDown([slot(Z, false)])).toBeNull();
    // One slot with a way up among slots with none says nothing, wherever it stands in the list.
    expect(slotsDown([slot([1, 0, 0], false), slot(Z)])).toBeNull();
    expect(slotsDown([slot(Z), slot(Z, false)])).toBeNull();
    expect(slotsDown([slot(Z), slot(Z), slot(Z, false)])).toBeNull();
    // Slots that could not go onto one board together say nothing.
    expect(slotsDown([slot(Z), slot([0, 0, -1])])).toBeNull();
    expect(slotsDown([slot(Z), slot([1, 0, 0])])).toBeNull();
    expect(slotsDown([slot(Z), slot(Z), slot(Z), slot([0, 0, -1])])).toBeNull();
    expect(slotsDown([slot(off(0)), slot(off(2.1))])).toBeNull();
    // Within DETECT_PARALLEL_DEG: the unit mean, against it.
    const near = slotsDown([slot(off(0)), slot(off(1.8))]) as Vec3;
    expect(near[0]).toBeCloseTo(-Math.sin((0.9 * Math.PI) / 180), 9);
    expect(near[1]).toBe(0);
    expect(near[2]).toBeCloseTo(-Math.cos((0.9 * Math.PI) / 180), 9);
    expect(Math.abs(Math.hypot(...near) - 1)).toBeLessThan(1e-12);
  });

  it('leadOf: sure hooks, then a plate the cut can take off, then hedged hooks', () => {
    const down: FoundMount = { ...SURE, down: [0, 0, -1] };
    // Sure hooks lead, whatever the recess find.
    for (const recess of [null, SLOTS, PLATE]) {
      const lead = leadOf(down, recess);
      expect(lead).toEqual({ kind: 'mount', surface: WALL, tier: 'sure', down: [0, 0, -1] });
      expect(lead?.surface).toBe(down.surface);
      expect(lead?.down).toBe(down.down);
    }
    // A plate leads over nothing and over hedged hooks, said as sure, by the find's own object.
    for (const mount of [null, MAYBE]) {
      const lead = leadOf(mount, PLATE);
      expect(lead).toEqual({ kind: 'recess', surface: BACK, tier: 'sure', down: null });
      expect(lead?.surface).toBe(PLATE.standsOn);
    }
    // Slots with nothing to cut off change nothing: the lead is the hooks' or none.
    for (const recess of [null, SLOTS]) {
      expect(leadOf(null, recess)).toBeNull();
      const lead = leadOf(MAYBE, recess);
      expect(lead).toEqual({ kind: 'mount', surface: WALL, tier: 'maybe', down: null });
      expect(lead?.surface).toBe(MAYBE.surface);
    }
    // Hooks by themselves (§8.1 step 7b) are a maybe with a way down: it reaches the lead, and a plate still leads.
    const lone = leadOf(ALONE_HOOK, null);
    expect(lone).toEqual({ kind: 'mount', surface: WALL, tier: 'maybe', down: [0, 0, -1] });
    expect(lone?.surface).toBe(ALONE_HOOK.surface);
    expect(lone?.down).toBe(ALONE_HOOK.down);
    const overPlate = leadOf(ALONE_HOOK, PLATE);
    expect(overPlate).toEqual({ kind: 'recess', surface: BACK, tier: 'sure', down: null });
    expect(overPlate?.surface).toBe(PLATE.standsOn);
    expect(leadOf(ALONE_HOOK, SLOTS)).toEqual({ kind: 'mount', surface: WALL, tier: 'maybe', down: [0, 0, -1] });
    // A plate whose slots have a way up says it: down is against the slots' axis, by the find's own surface.
    const hung: FoundRecess = { ...PLATE, slots: [slot([0, 0, 1], true, true), slot([0, 0, 1], true, true)] };
    const plate = leadOf(null, hung);
    expect(plate).toEqual({ kind: 'recess', surface: BACK, tier: 'sure', down: [0, 0, -1] });
    expect(plate?.surface).toBe(hung.standsOn);
    // Over a hedged hook with a way of its own, the way down is the plate's.
    const sideways = leadOf({ ...ALONE_HOOK, down: [1, 0, 0] }, hung);
    expect(sideways).toEqual({ kind: 'recess', surface: BACK, tier: 'sure', down: [0, 0, -1] });
    expect(sideways?.surface).toBe(hung.standsOn);
    // Sure hooks still lead with their own way, and with none where their lips say none: the slots are not asked.
    expect(leadOf({ ...SURE, down: [1, 0, 0] }, hung)).toEqual({ kind: 'mount', surface: WALL, tier: 'sure', down: [1, 0, 0] });
    expect(leadOf(SURE, hung)).toEqual({ kind: 'mount', surface: WALL, tier: 'sure', down: null });
    // The same slots with nothing the cut can take off lead nothing.
    expect(leadOf(null, { ...hung, standsOn: null })).toBeNull();
  });

  it('foundState: the answer as given with its lead, and `kept` only when kept', () => {
    const part = model();
    const plain = foundState(part, said(MAYBE, PLATE));
    expect(Object.keys(plain)).toEqual(['model', 'mount', 'recess', 'lead']);
    expect(plain.model).toBe(part);
    expect(plain.mount).toBe(MAYBE);
    expect(plain.recess).toBe(PLATE);
    expect(plain.lead).toEqual(leadOf(MAYBE, PLATE));
    expect(foundState(part, said(null, SLOTS), true)).toEqual({ model: part, mount: null, recess: SLOTS, lead: null, kept: true });
    expect(foundState(part, said(null))).toEqual({ model: part, mount: null, recess: null, lead: null });
  });

  it('one answer for both finds: written once, kept by identity, and a failure says nothing of either', async () => {
    const { store, client, scans } = alone();
    const part = store.get().model as ModelData;
    let writes = 0;
    store.subscribe(() => writes++);
    scans.want();
    expect(client.ops()).toEqual(['analyze.existing']);
    expect(client.calls[0]?.args).toEqual({});
    client.calls[0]?.resolve(said(null, PLATE));
    await flush();
    expect(writes).toBe(1);
    const written = store.get().found;
    expect(written).toEqual({ model: part, mount: null, recess: PLATE, lead: { kind: 'recess', surface: BACK, tier: 'sure', down: null } });
    expect(written?.recess).toBe(PLATE);
    expect(written?.lead?.surface).toBe(PLATE.standsOn);
    expect(foundOf(store.get())).toBe(written?.lead);
    // "Keep them" writes the flag beside the same lead and the same surface.
    scans.keep(part);
    expect(writes).toBe(2);
    expect(store.get().found).toEqual({ ...written, kept: true });
    expect(store.get().found?.lead).toBe(written?.lead);
    expect(store.get().found?.lead?.surface).toBe(PLATE.standsOn);

    // A failure, and a second cancelled, say nothing of either find.
    const failed = alone();
    failed.scans.want();
    failed.client.calls[0]?.reject(new AppError('internal', 'boom'));
    await flush();
    expect(failed.store.get().found).toEqual({ model: failed.store.get().model, mount: null, recess: null, lead: null });
    const twice = alone();
    twice.scans.want();
    twice.client.calls[0]?.reject(cancelled());
    await flush();
    twice.client.calls[1]?.reject(cancelled());
    await flush();
    expect(twice.store.get().found).toEqual({ model: twice.store.get().model, mount: null, recess: null, lead: null });
    expect(twice.client.ops()).toEqual(['analyze.existing', 'analyze.existing']);

    // One cancelled sends the one op once more, the bar does not go back, and its answer is written once.
    const again = alone();
    let seen = 0;
    again.store.subscribe(() => seen++);
    again.scans.want();
    again.client.calls[0]?.options.onProgress?.({ stage: 'detect', frac: 0.5 });
    again.client.calls[0]?.reject(cancelled());
    await flush();
    expect(again.client.ops()).toEqual(['analyze.existing', 'analyze.existing']);
    again.client.calls[1]?.options.onProgress?.({ stage: 'detect', frac: 0.2 });
    expect(again.scans.progress()).toBe(0.5);
    expect(seen).toBe(0);
    again.client.calls[1]?.resolve(said(MAYBE, PLATE));
    await flush();
    expect(seen).toBe(1);
    expect(again.store.get().found).toEqual(foundState(again.store.get().model as ModelData, said(MAYBE, PLATE)));
    expect(again.store.get().found?.lead).toMatchObject({ kind: 'recess', tier: 'sure' });
  });
});

describe('app/foundMount: behind the seat card’s example', () => {
  it('waits while the example of the pose shown is to come, and asks once it has answered, ready or failed', async () => {
    for (const end of ['ready', 'failed'] as const) {
      const { client, scans, exampleIs } = alone();
      // Hangs shows an unconfirmed pose with no example: the card's own effect is about to ask for one.
      exampleIs(null);
      scans.want();
      exampleIs('pending');
      scans.want();
      expect(client.calls).toHaveLength(0);
      exampleIs(end);
      scans.want();
      expect(client.ops()).toEqual(['analyze.existing']);
    }
  });

  it('waits while the side skadify suggests is about to be answered; not on a side opened again, a confirmed pose or a part with no frame', () => {
    // Side is the active step and the seat card shows its suggestion: Side is answered a render later, then Hangs asks.
    const suggested = alone(seated({ flow: { answered: { board: true, model: true }, open: null, returnTo: null } }));
    suggested.exampleIs(null);
    suggested.scans.want();
    expect(suggested.client.calls).toHaveLength(0);

    const { back, flow } = seated();
    const none: Partial<AppState>[] = [
      // Side opened again from Hangs: nothing asks for an example there.
      { flow: { ...flow, open: 'side' } },
      // A confirmed pose shows its real layouts.
      { back: back && { ...back, confirmed: true } },
      // No frame: no example can be asked.
      { mount: null, up: null },
    ];
    for (const over of none) {
      const { client, scans, exampleIs } = alone(seated(over));
      exampleIs(null);
      scans.want();
      expect(client.ops(), JSON.stringify(Object.keys(over))).toEqual(['analyze.existing']);
    }
  });

  it('on the controller: the scan is posted after the example’s place.suggest has answered, never before', async () => {
    const { store, client, controller, scans } = await onController();
    // The page: the note's effect at every render, and the card's effect that asks for the example after it.
    scans.want();
    expect(client.calls).toHaveLength(0);
    void controller.exampleFor();
    scans.want();
    await flush();
    scans.want();
    expect(client.ops()).toEqual(['place.suggest']);
    client.last('place.suggest').resolve(NO_LAYOUT);
    await flush();
    expect(controller.example()).toMatchObject({ status: 'ready' });
    scans.want();
    expect(client.ops()).toEqual(['place.suggest', 'analyze.existing']);
    expect(store.get().busy).toBeNull();
    // A turn asks no scan: the example is dropped and asked again for the new pose, the scan stays out.
    void controller.turnHangs(90);
    scans.want();
    expect(client.scans()).toHaveLength(1);
    expect(client.last('analyze.existing').options.signal).toBeUndefined();
  });
});

describe('app/foundMount: asked again for every new model object', () => {
  it('a unit change, a body toggle, a removal and "Put them back" each scan again', async () => {
    const { store, client, controller, scans, example, analysedAgain } = await onController();
    const original = store.get().model as ModelData;
    /** The seat card shown for the store's part: its example, then the scan, answered `mount`. */
    const scanned = async (mount: FoundMount | null, count: number, kept = false): Promise<void> => {
      await example();
      scans.want();
      expect(client.scans(), `scan ${count}`).toHaveLength(count);
      client.last('analyze.existing').resolve(said(mount));
      await flush();
      expect(store.get().found).toEqual(kept ? foundState(store.get().model as ModelData, said(mount), true) : foundState(store.get().model as ModelData, said(mount)));
    };
    await scanned(SURE, 1);

    // A unit change in Model's drawer.
    const inch = controller.setUnit('inch');
    await flush();
    client.last('session.setUnit').resolve({ ...original, unit: { ...original.unit, applied: 'inch', scaleToMm: 25.4 } });
    await inch;
    expect(store.get().model).not.toBe(original);
    expect(store.get().found).toBeNull();
    await analysedAgain();
    await scanned(SURE, 2);

    // A body left out: the mesh is the same object, the model is not.
    const unit = store.get().model as ModelData;
    const body = controller.setBodyIncluded(1, false);
    await flush();
    client.last('session.setBodies').resolve({ bodies: unit.bodies.map((b, i) => ({ ...b, included: i === 0 })), volume: 500, comM: [0, 15, 0] });
    await body;
    expect(store.get().model?.mesh).toBe(unit.mesh);
    expect(store.get().found).toBeNull();
    await analysedAgain();
    await scanned(MAYBE, 3);

    // A removal at the found wall: the new part is scanned like any other, and nothing is found on it.
    const whole = store.get().model as ModelData;
    const card = oldMountOf(controller);
    card.start(MAYBE.surface);
    await flush();
    client.last('analyze.surfaces').resolve([WALL]);
    await flush();
    client.last('build.removal').resolve({ plane: WALL.plane, removed: whole.mesh, pieces: 2, depth: 10.6, blocked: null });
    await flush();
    const removing = card.remove();
    await flush();
    const cut: ModelData = { ...whole, mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) }, removed: { bodies: [0], plane: { n: [0, -1, 0], d: 10 } } };
    client.last('session.removeMount').resolve(cut);
    await removing;
    expect(store.get().found).toBeNull();
    await analysedAgain();
    await scanned(null, 4);

    // "Put them back": the very object from before the removal, and its note with it.
    expect(store.get().restore).toBe(whole);
    const back = card.putBack();
    await flush();
    client.last('session.load').resolve(structuredClone(whole));
    await back;
    expect(store.get().model).toBe(whole);
    expect(foundOf(store.get())).toBeUndefined();
    await analysedAgain();
    // Scanned again like any part; its answer says the user keeps the connectors, since they asked for them back.
    await scanned(MAYBE, 5, true);
  });

  it('kept is the part’s: an answer for a kept model is written kept, keep rewrites an answer already there, and a new model is asked again', async () => {
    // An answer already there is written again with the flag, once.
    const { store, client, scans } = alone();
    const part = store.get().model as ModelData;
    scans.want();
    client.calls[0]?.resolve(said(SURE));
    await flush();
    expect(store.get().found).toEqual(foundState(part, said(SURE)));
    let writes = 0;
    store.subscribe(() => writes++);
    scans.keep(part);
    expect(store.get().found).toEqual(foundState(part, said(SURE), true));
    expect(store.get().found?.mount).toBe(SURE);
    scans.keep(part);
    expect(writes).toBe(1);
    // The part stays the part through a turn or a board change: nothing is asked, and it stays kept.
    scans.want();
    expect(client.scans()).toHaveLength(1);

    // A new model object (a unit change, a body switched off) is not kept: asked again, and written without the flag.
    const next = model('Next');
    store.set({ model: next });
    expect(store.get().found).toBeNull();
    scans.want();
    expect(client.scans()).toHaveLength(2);
    client.calls[1]?.resolve(said(SURE));
    await flush();
    expect(store.get().found).toEqual(foundState(next, said(SURE)));

    // Kept before its answer (the part "Put them back" restores; a scan still out): the answer is written kept,
    // whatever it is, and keeping a part that is not on screen writes nothing.
    writes = 0;
    scans.keep(part);
    expect(writes).toBe(0);
    expect(store.get().found).toEqual(foundState(next, said(SURE)));
    store.set({ model: part });
    scans.want();
    expect(client.scans()).toHaveLength(3);
    client.calls[2]?.resolve(said(SURE));
    await flush();
    expect(store.get().found).toEqual(foundState(part, said(SURE), true));

    const out = alone();
    const waiting = out.store.get().model as ModelData;
    out.scans.want();
    out.scans.keep(waiting);
    expect(out.store.get().found ?? null).toBeNull();
    // A scan that could not finish is written kept too: the flag is the part's, not the find's.
    out.client.calls[0]?.reject(new AppError('internal', 'Failed.'));
    await flush();
    expect(out.store.get().found).toEqual(foundState(waiting, said(null), true));
  });

  it('after a cancelled load that left the worker ahead, the resync’s session.load is posted before the scan', async () => {
    const good = model('Good');
    const { store, client, controller, scans } = await onController({ ...initialState, phase: 'ready', model: good, fileName: 'good.stl' });
    // The page draws each change of the store a microtask later, and the seat card's note asks at every render.
    store.subscribe(() => void Promise.resolve().then(() => scans.want()));
    const file = (name: string) => ({ name, size: 684, arrayBuffer: async () => new ArrayBuffer(8) });
    const b = controller.loadFile(file('b.stl'));
    await flush();
    const c = controller.loadFile(file('c.stl'));
    // The superseded load is completed by the worker: its session holds b's model, the store still holds `good`.
    client.calls[0]?.resolve(model('B'));
    await flush();
    controller.cancel();
    client.calls[1]?.reject(cancelled());
    await Promise.all([b, c]);
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, model: good });
    expect(client.ops()).toEqual(['session.load', 'session.load', 'session.load', 'analyze.existing']);
    expect((client.calls[2]?.args as { model: ModelData }).model).toBe(good);
  });
});

describe('app/foundMount: how far the scan is', () => {
  it('the scan says how far it is: the highest fraction of its own scan, nothing after the answer, nothing from a scan the store has left, and no busy', async () => {
    const { store, client, scans } = alone();
    let told = 0;
    scans.watch(() => told++);
    expect(scans.progress()).toBeNull();
    scans.want();
    const say = (call: number, frac: number | null): void => client.calls[call]?.options.onProgress?.({ stage: 'detect', frac });
    expect(client.calls[0]?.options.onProgress).toBeTypeOf('function');
    // The worker's first message has no fraction: nothing to show yet, and nobody is told.
    say(0, null);
    expect([scans.progress(), told]).toEqual([null, 0]);
    say(0, 0);
    expect([scans.progress(), told]).toEqual([0, 1]);
    say(0, 0.25);
    expect([scans.progress(), told]).toEqual([0.25, 2]);
    // Never back, and the same value again tells nobody.
    say(0, 0.1);
    say(0, 0.25);
    say(0, null);
    expect([scans.progress(), told]).toEqual([0.25, 2]);
    say(0, 0.6);
    expect([scans.progress(), told]).toEqual([0.6, 3]);
    // The scan sets no `busy`: the status strip reads Ready and has no Cancel.
    expect(store.get().busy).toBeNull();

    // Sent once more after a respawn: it starts at nothing again, which does not move the bar back.
    client.calls[0]?.reject(cancelled());
    await flush();
    expect(client.scans()).toHaveLength(2);
    expect(scans.progress()).toBe(0.6);
    say(1, null);
    say(1, 0);
    say(1, 0.3);
    expect([scans.progress(), told]).toEqual([0.6, 3]);
    say(1, 0.7);
    expect([scans.progress(), told]).toEqual([0.7, 4]);
    // A late word of the first call, which was answered, is its scan's too; it cannot go back either.
    say(0, 0.65);
    expect(scans.progress()).toBe(0.7);
    expect(store.get().busy).toBeNull();

    // Nothing after the answer: the place is cleared with it, and the card is told. (The find asks, so the wait goes
    // on without a fraction: the tests of the sentence below.)
    client.calls[1]?.resolve(said(SURE));
    await flush();
    expect([scans.progress(), told]).toEqual([null, 5]);
    expect(foundOf(store.get())).toEqual(leadOf(SURE, null));
    say(1, 0.9);
    expect([scans.progress(), told]).toEqual([null, 5]);
    expect(store.get().busy).toBeNull();

    // Nothing from a scan the store has left: the next part's bar starts at nothing and takes only its own fractions.
    const left = alone();
    left.scans.want();
    const before = (frac: number): void => left.client.calls[0]?.options.onProgress?.({ stage: 'detect', frac });
    before(0.4);
    expect(left.scans.progress()).toBe(0.4);
    left.store.set({ model: model('Next') });
    expect(left.scans.progress()).toBeNull();
    left.scans.want();
    expect(left.client.scans()).toHaveLength(2);
    before(0.8);
    expect(left.scans.progress()).toBeNull();
    left.client.calls[1]?.options.onProgress?.({ stage: 'detect', frac: 0.2 });
    expect(left.scans.progress()).toBe(0.2);
    // The answer of the scan that was left writes nothing and clears nothing.
    left.client.calls[0]?.resolve(said(SURE));
    await flush();
    expect(left.scans.progress()).toBe(0.2);
    expect(left.store.get().found ?? null).toBeNull();
    expect(left.store.get().busy).toBeNull();
  });
});

describe('app/foundMount: "Checking…" only for a scan that takes long', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  it('nothing before 300 ms, checking after, gone on the answer; the card is told each time', async () => {
    const { store, client, scans } = alone();
    let told = 0;
    const stop = scans.watch(() => told++);
    scans.want();
    expect(CHECKING_AFTER_MS).toBe(300);
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    expect([scans.checking(), told]).toEqual([false, 0]);
    vi.advanceTimersByTime(1);
    expect([scans.checking(), told]).toEqual([true, 1]);
    // Nothing found: the wait ends with the answer.
    client.calls[0]?.resolve(said(null));
    await flush();
    expect([scans.checking(), told]).toEqual([false, 2]);
    expect(foundOf(store.get())).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    stop();
    // So does it for a find that does not ask: on a part already kept, and on a cut part.
    const kept = alone();
    kept.scans.keep(kept.store.get().model as ModelData);
    kept.scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    expect(kept.scans.checking()).toBe(true);
    kept.client.calls[0]?.resolve(said(SURE));
    await flush();
    expect([kept.scans.checking(), kept.store.get().found?.kept, vi.getTimerCount()]).toEqual([false, true, 0]);
    const cut = alone(seated({ model: { ...model(), removed: { bodies: [0], plane: WALL.plane } } as ModelData }));
    cut.scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    cut.client.calls[0]?.resolve(said(SURE));
    await flush();
    expect([cut.scans.checking(), foundOf(cut.store.get())?.tier, vi.getTimerCount()]).toEqual([false, 'sure', 0]);
  });

  it('a find that asks: checking() stays and progress() is null from the scan’s answer until the card is in the store or the part is kept; told once', async () => {
    const removal = { surfaces: [], picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true } as const;
    for (const tier of [SURE, MAYBE]) {
      for (const end of ['card', 'kept'] as const) {
        const { store, client, scans } = alone();
        let told = 0;
        scans.watch(() => told++);
        scans.want();
        vi.advanceTimersByTime(CHECKING_AFTER_MS);
        client.calls[0]?.options.onProgress?.({ stage: 'detect', frac: 0.5 });
        expect([scans.checking(), scans.progress(), told]).toEqual([true, 0.5, 2]);
        // The answer, with something found: the sentence stays and the fraction goes. Told once, for the fraction.
        client.calls[0]?.resolve(said(tier));
        await flush();
        expect(foundOf(store.get())).toEqual(leadOf(tier, null));
        expect([scans.checking(), scans.progress(), told]).toEqual([true, null, 3]);
        // No timer runs: the sentence is said already. A late fraction of the scan moves nothing.
        expect(vi.getTimerCount()).toBe(0);
        client.calls[0]?.options.onProgress?.({ stage: 'detect', frac: 0.9 });
        // Store changes that leave the find asked about leave the sentence where it is.
        store.set({ busy: { stage: 'update', frac: null } as AppState['busy'] });
        store.set({ busy: null });
        vi.advanceTimersByTime(10_000);
        expect([scans.checking(), scans.progress(), told]).toEqual([true, null, 3]);
        // The card in the store, or the part kept, ends it: told once more.
        if (end === 'card') store.set({ removal });
        else scans.keep(store.get().model as ModelData);
        expect([scans.checking(), scans.progress(), told]).toEqual([false, null, 4]);
        // And nothing after it.
        store.set({ removal: null });
        vi.advanceTimersByTime(10_000);
        expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 4, 0]);
      }
    }
    // With no fraction said, the answer tells nobody: nothing on the card changes.
    const quiet = alone();
    let told = 0;
    quiet.scans.watch(() => told++);
    quiet.scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    quiet.client.calls[0]?.resolve(said(SURE));
    await flush();
    expect([quiet.scans.checking(), quiet.scans.progress(), told]).toEqual([true, null, 1]);
  });

  it('a scan answered before 300 ms with a find that asks: the 300 ms start again, and nothing is said when the card comes within them', async () => {
    const removal = { surfaces: [], picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true } as const;
    const { store, client, scans } = alone();
    let told = 0;
    scans.watch(() => told++);
    scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    client.calls[0]?.resolve(said(SURE));
    await flush();
    // The scan's own timer is gone and a new one runs from the answer: one timer, a full 300 ms.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    expect([scans.checking(), told]).toEqual([false, 0]);
    // The card comes within them: nothing was ever said, and no timer is left.
    store.set({ removal });
    vi.advanceTimersByTime(10_000);
    expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 0, 0]);

    // A red that takes longer than 300 ms says the sentence, from the answer on, with no fraction; gone with the card.
    const slow = alone();
    let heard = 0;
    slow.scans.watch(() => heard++);
    slow.scans.want();
    slow.client.calls[0]?.options.onProgress?.({ stage: 'detect', frac: 0.4 });
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    slow.client.calls[0]?.resolve(said(MAYBE));
    await flush();
    expect([slow.scans.checking(), slow.scans.progress(), heard]).toEqual([false, null, 2]);
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    expect(slow.scans.checking()).toBe(false);
    vi.advanceTimersByTime(1);
    expect([slow.scans.checking(), slow.scans.progress(), heard]).toEqual([true, null, 3]);
    slow.store.set({ removal });
    expect([slow.scans.checking(), heard, vi.getTimerCount()]).toEqual([false, 4, 0]);
  });

  it('`waitOn()` with no scan out: checking() after 300 ms, gone when the card is in the store; no effect while a timer is armed or the sentence is said', async () => {
    const removal = { surfaces: [], picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true } as const;
    const { store, client, scans } = alone();
    let told = 0;
    scans.watch(() => told++);
    scans.want();
    client.calls[0]?.resolve(said(SURE));
    await flush();
    // The first wait ended with its card; Back, and the wait again: no scan is sent (the answer stands), so nothing
    // of the scan would ever say the sentence.
    store.set({ removal });
    store.set({ removal: null });
    expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 0, 0]);
    scans.want();
    expect(client.scans()).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(scans.checking()).toBe(false);
    // `waitOn()`, as the wait calls it beside the card's start: the 300 ms run.
    scans.waitOn();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 100);
    // While the timer is armed a second call (the wait's next render) does not start it again.
    scans.waitOn();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(99);
    expect([scans.checking(), told]).toEqual([false, 0]);
    vi.advanceTimersByTime(1);
    expect([scans.checking(), scans.progress(), told]).toEqual([true, null, 1]);
    // Said: further calls arm nothing.
    scans.waitOn();
    expect(vi.getTimerCount()).toBe(0);
    // The card in the store ends it.
    store.set({ removal });
    expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 2, 0]);
    // And a card that comes within the 300 ms of a later wait takes the timer with it: nothing is said.
    store.set({ removal: null });
    scans.waitOn();
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    store.set({ removal });
    vi.advanceTimersByTime(10_000);
    expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 2, 0]);
    // While a scan is out its own timer is the one armed: `waitOn()` adds none.
    const out = alone();
    out.scans.want();
    out.scans.waitOn();
    expect(vi.getTimerCount()).toBe(1);
  });

  it('`waitOff()`: a wait that leaves while its card is worked out stops the clock and takes the sentence back; the wait come back to starts its own 300 ms; a scan still out keeps its clock', async () => {
    const removal = { surfaces: [], picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: null, failed: null, asked: true } as const;
    const { store, client, scans } = alone();
    let told = 0;
    scans.watch(() => told++);
    scans.want();
    client.calls[0]?.resolve(said(SURE));
    await flush();
    // The scan has answered with a find that asks: the 300 ms run again, for the card being worked out.
    expect([scans.checking(), vi.getTimerCount()]).toEqual([false, 1]);
    vi.advanceTimersByTime(50);
    // The wait leaves the screen (Model opened from the step strip): the clock stops, so nothing is said to nobody.
    scans.waitOff();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect([scans.checking(), told]).toEqual([false, 0]);
    // The wait drawn again: its own 300 ms, from its `waitOn()`.
    scans.want();
    scans.waitOn();
    expect(client.scans()).toHaveLength(1);
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    expect(scans.checking()).toBe(false);
    vi.advanceTimersByTime(1);
    expect([scans.checking(), told]).toEqual([true, 1]);
    // Left with the sentence said: taken back, and told.
    scans.waitOff();
    expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 2, 0]);
    // Again, and the card comes within the 300 ms: nothing is said.
    scans.waitOn();
    store.set({ removal });
    vi.advanceTimersByTime(10_000);
    expect([scans.checking(), told, vi.getTimerCount()]).toEqual([false, 2, 0]);

    // A scan still out when the wait leaves keeps its clock and its fraction: it has been out that long, and the wait
    // come back to says so.
    const out = alone();
    out.scans.want();
    vi.advanceTimersByTime(100);
    out.scans.waitOff();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    expect(out.scans.checking()).toBe(true);
    // Its answer asks, with no wait on screen: settled as any other, so the wait drawn again starts afresh.
    out.client.calls[0]?.resolve(said(SURE));
    await flush();
    expect([out.scans.checking(), out.scans.progress(), vi.getTimerCount()]).toEqual([false, null, 0]);
    expect(foundOf(out.store.get())?.tier).toBe('sure');
    out.scans.want();
    out.scans.waitOn();
    expect([out.scans.checking(), vi.getTimerCount()]).toEqual([false, 1]);
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    expect(out.scans.checking()).toBe(true);
  });

  it('a scan answered within 300 ms never says it; a part the store leaves stops saying it', async () => {
    const quick = alone();
    let told = 0;
    quick.scans.watch(() => told++);
    quick.scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS - 1);
    quick.client.calls[0]?.resolve(said(null));
    await flush();
    vi.advanceTimersByTime(10_000);
    expect([quick.scans.checking(), told, vi.getTimerCount()]).toEqual([false, 0, 0]);

    const left = alone();
    left.scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    expect(left.scans.checking()).toBe(true);
    left.store.set({ model: model('Next') });
    expect(left.scans.checking()).toBe(false);
    // Left before the 300 ms: the timer goes with the scan.
    left.scans.want();
    left.store.set({ model: model('Third') });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a scan asked once more after a respawn keeps saying it from its first 300 ms on', async () => {
    const { client, scans } = alone();
    scans.want();
    vi.advanceTimersByTime(CHECKING_AFTER_MS);
    client.calls[0]?.reject(cancelled());
    await flush();
    expect(client.scans()).toHaveLength(2);
    expect(scans.checking()).toBe(true);
    client.calls[1]?.reject(cancelled());
    await flush();
    expect(scans.checking()).toBe(false);
  });
});

describe('app/foundMount: the words', () => {
  it('says each of the five strings to the letter, and “connectors”, never “hooks”', () => {
    expect(FOUND_CHECKING).toBe('Checking for connectors the part already has…');
    expect(OLD_MOUNT_FOUND).toBe('The surface skadify found');
    // The card that asks (R1b4; one card since R1h2): its title, the first sentence of its help and its second answer.
    expect(FOUND_TITLE).toBe('Remove the old connectors first?');
    expect(FOUND_WHY).toBe('The side that goes on the board is easier to find without them.');
    expect(FOUND_KEEP).toBe('Keep them');
    // The second answer's name is the one the help page quotes.
    expect(NAMES.FOUND_KEEP).toBe(FOUND_KEEP);
    for (const words of [FOUND_CHECKING, OLD_MOUNT_FOUND, FOUND_TITLE, FOUND_WHY, FOUND_KEEP]) expect(words).not.toMatch(/hooks?/i);
    // The four that went with the found card and the seat card's line are gone from both modules.
    const all = { ...NAMES, ...COPY } as Record<string, unknown>;
    for (const name of ['FOUND_SURE', 'FOUND_MAYBE', 'FOUND_STILL', 'FOUND_SHOW']) expect(all[name], name).toBeUndefined();
  });
});
