// The marking card's component as Preact commits it (ui/steps/OldMount.tsx, DESIGN §8.2): what leaving the card does in
// the commit that takes it away, the double click on "Remove them" that outlasts a quick removal (ui/Guided.tsx,
// ui/GuidedParts.tsx), and the card that asks (§8.4): its two answers, what follows "Keep them", and the wait that works
// it out and leaves with its component. The card's logic is oldMount.test's; this file is about the order of things in a real render,
// which render-to-string does not have. Vitest runs in Node, so the document below is the little of one that Preact
// and the card use.
import { h, render, type ComponentChild } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { Controller, type GeomClient } from '../../src/app/controller';
import { flowView, reconcile } from '../../src/app/flow';
import { CHECKING_AFTER_MS, foundMountOf, foundState } from '../../src/app/foundMount';
import { asksFirst, guidedScreen, setGuidedFlags } from '../../src/app/guided';
import { oldMountOf } from '../../src/app/oldMount';
import { createStore, initialState, type AppState, type RemovalState } from '../../src/app/store';
import type { BackCandidate, MarkedSurface, ModelData, MountContext } from '../../src/geom/types';
import type { CallOptions, ReplayCall } from '../../src/rpc/client';
import { AppError, type FoundMount, type GeomOps, type OpArgs, type OpName, type OpResult, type RemovalPreview } from '../../src/rpc/protocol';
import { Guided } from '../../src/ui/Guided';
import { DOUBLE_PRESS_MS } from '../../src/ui/GuidedParts';
import type { Later } from '../../src/ui/LaterSteps';
import { focusAfter, OldMountButton, OldMountCard, RemovedNote, ScanWait } from '../../src/ui/steps/OldMount';

// ── The document ─────────────────────────────────────────────────────────────────────────────────────────────────────

type Listener = (this: FakeNode, e: unknown) => void;

/** One simple selector: `.class`, `[name="value"]`, `[name]` or `:disabled`. */
function matchesOne(node: FakeNode, selector: string): boolean {
  if (node.nodeType !== 1) return false;
  if (selector === ':disabled') return node.getAttribute('disabled') !== null;
  if (selector.startsWith('.')) return (node.getAttribute('class') ?? '').split(/\s+/).includes(selector.slice(1));
  const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(selector);
  if (!attr) throw new Error(`selector not supported here: ${selector}`);
  const value = node.getAttribute(attr[1] as string);
  return attr[2] === undefined ? value !== null : value === attr[2];
}

class FakeNode {
  parentNode: FakeNode | null = null;
  readonly childNodes: FakeNode[] = [];
  readonly attributes: { name: string; value: string }[] = [];
  readonly style: Record<string, string> = {};
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  data = '';
  private readonly listeners = new Map<string, Set<Listener>>();
  constructor(
    readonly ownerDocument: FakeDocument | null,
    readonly nodeType: number,
    readonly localName: string | undefined,
  ) {}
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.remove();
    const at = before ? this.childNodes.indexOf(before) : -1;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: FakeNode): FakeNode {
    return this.insertBefore(node, null);
  }
  remove(): void {
    const all = this.parentNode?.childNodes;
    if (all) all.splice(all.indexOf(this), 1);
    this.parentNode = null;
  }
  getAttribute(name: string): string | null {
    return this.attributes.find((a) => a.name === name)?.value ?? null;
  }
  setAttribute(name: string, value: unknown): void {
    const found = this.attributes.find((a) => a.name === name);
    if (found) found.value = String(value);
    else this.attributes.push({ name, value: String(value) });
  }
  removeAttribute(name: string): void {
    const at = this.attributes.findIndex((a) => a.name === name);
    if (at >= 0) this.attributes.splice(at, 1);
  }
  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }
  /** Whether anything listens here for `type`. */
  listens(type: string): boolean {
    return (this.listeners.get(type)?.size ?? 0) > 0;
  }
  /** A press as a browser delivers it: not at all on a disabled button, else to the node and up. */
  click(): void {
    if (this.matches(':disabled')) return;
    const event = { type: 'click', target: this, stopPropagation: () => {}, preventDefault: () => {} };
    for (let node: FakeNode | null = this; node; node = node.parentNode) for (const l of [...(node.listeners.get('click') ?? [])]) l.call(node, event);
  }
  /**
   * Any other event, as a browser delivers it: to the node and up, then to the document, each listener with the node
   * it stands on as `currentTarget`. `init` is the event's own fields (a key, its modifiers).
   */
  fire(type: string, init: Record<string, unknown> = {}): void {
    const event = { type, target: this as FakeNode, currentTarget: this as FakeNode | null, stopPropagation: () => {}, preventDefault: () => {}, ...init };
    const path: FakeNode[] = [];
    for (let node: FakeNode | null = this; node; node = node.parentNode) path.push(node);
    if (this.ownerDocument && !path.includes(this.ownerDocument)) path.push(this.ownerDocument);
    for (const node of path) {
      event.currentTarget = node;
      for (const l of [...(node.listeners.get(type) ?? [])]) l.call(node, event);
    }
  }
  matches(selector: string): boolean {
    return matchesOne(this, selector);
  }
  contains(other: unknown): boolean {
    for (let node = other as FakeNode | null; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  closest(selector: string): FakeNode | null {
    for (let node: FakeNode | null = this; node; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }
  querySelectorAll(selector: string): FakeNode[] {
    return this.childNodes.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]);
  }
  querySelector(selector: string): FakeNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
}

class FakeDocument extends FakeNode {
  activeElement: FakeNode | null = null;
  constructor() {
    super(null, 9, undefined);
  }
  createElement(name: string): FakeNode {
    return new FakeNode(this, 1, name);
  }
  createElementNS(_ns: string, name: string): FakeNode {
    return new FakeNode(this, 1, name);
  }
  createTextNode(text: string): FakeNode {
    const node = new FakeNode(this, 3, undefined);
    node.data = text;
    return node;
  }
}

let root: FakeNode;
const draw = (what: ComponentChild): void => render(what, root as unknown as Element);
const byTestId = (id: string): FakeNode | null => root.querySelector(`[data-testid="${id}"]`);
/**
 * The marking card listens on the document for keys and pointers from an effect, which Preact runs after the paint, by
 * a timer. A key fired before that is not seen, so a test that fires one waits for the listener itself: a fixed wait
 * is too short on a busy machine.
 */
async function listening(): Promise<void> {
  const doc = document as unknown as FakeDocument;
  for (let i = 0; i < 1000 && !doc.listens('keydown'); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(doc.listens('keydown')).toBe(true);
  expect(doc.listens('pointerdown')).toBe(true);
}

beforeEach(() => {
  const document = new FakeDocument();
  vi.stubGlobal('document', document);
  root = document.createElement('div');
});
afterEach(async () => {
  setGuidedFlags({ unscanned: false });
  draw(null);
  // Preact runs effects and their cleanups after the paint, by a timer: they are let run while the document is still
  // there, on whichever clock the test left them. A queue left behind would keep the next test's effects from running.
  if (vi.isFakeTimers()) vi.runAllTimers();
  vi.useRealTimers();
  await new Promise((resolve) => setTimeout(resolve, 60));
  vi.unstubAllGlobals();
});

// ── The app under it ─────────────────────────────────────────────────────────────────────────────────────────────────

interface Call {
  op: string;
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}
/** Records each call and leaves it pending until the test settles it. */
class FakeClient implements GeomClient {
  readonly calls: Call[] = [];
  call<K extends OpName<GeomOps>>(op: K, _args: OpArgs<GeomOps, K>, _options: CallOptions = {}): Promise<OpResult<GeomOps, K>> {
    return new Promise((resolve, reject) => {
      this.calls.push({ op, resolve: resolve as (r: unknown) => void, reject });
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
const SOLID = { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) };

function model(): ModelData {
  return {
    mesh: SOLID,
    bodies: [{ name: 'Part', triStart: 0, triCount: 1, solid: true, included: true }],
    format: 'stl',
    unit: { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null },
    bbox: { min: [-60, 0, -40], max: [60, 30, 40] },
    volume: 1000,
    comM: [0, 15, 0],
    report: { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 },
    proxy: null,
  };
}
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
const UP = { candidates: [{ u: [0, 0, 1], score: 1, terms: { gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 } }], confidence: 1 } as const;
/** A part analysed, Board and Model answered: the seat card's state. */
function analysed(): AppState {
  return {
    ...initialState,
    phase: 'ready',
    model: model(),
    fileName: 'part.stl',
    back: { candidates: [SIDE], confidence: 1, chosen: 'picked', picked: SIDE, confirmed: false },
    up: { ...UP, candidates: [...UP.candidates], chosen: 0, rollDeg: 0 } as AppState['up'],
    mount: mount(),
    flow: { answered: { board: true, model: true }, open: null, returnTo: null },
  };
}
const A: MarkedSurface = { plane: { n: [0, -1, 0], d: 10 }, area: 6000, depth: 10.6 };
const PREVIEW: RemovalPreview = { plane: A.plane, removed: SOLID, pieces: 4, depth: 10.6, blocked: null };

/** The marking card on screen, the first of `surfaces` (Surface A) previewed: "Remove them" is live. */
async function opened(surfaces: readonly MarkedSurface[] = [A]) {
  const store = createStore(analysed(), reconcile);
  const client = new FakeClient();
  const controller = new Controller(store, () => client, () => {});
  const card = oldMountOf(controller);
  card.start();
  await flush();
  client.last('analyze.surfaces').resolve(surfaces);
  await flush();
  client.last('build.removal').resolve(PREVIEW);
  await flush();
  /** The page as App draws it after each change of the store: the card while it is open, else the next card's place. */
  const page = (): void => {
    const { removal } = store.get();
    draw(removal ? h(OldMountCard, { removal: removal as RemovalState, controller }) : h('div', { 'data-testid': 'next' }));
  };
  page();
  expect(byTestId('g-old-mount-go')?.matches(':disabled')).toBe(false);
  return { store, client, controller, card, page };
}

/** The whole guided page of `state`, as a string: the cards of the first load. */
const guided = (state: AppState, controller: Controller): string => renderToString(h(Guided, { state, view: flowView(state), controller, later: null, laterFailed: true, onFile: () => {} }));
const disabledIn = (html: string, testId: string): boolean | null => {
  const found = new RegExp(`<button([^>]*data-testid="${testId}"[^>]*)>`).exec(html);
  return found ? /\sdisabled(\s|=|$)/.test(found[1] ?? '') : null;
};

describe('the marking card leaves in the commit that takes it away', () => {
  it('a step opened from the strip: `removal` is cleared before anything else runs, not after the next paint', async () => {
    const { store, controller } = await opened();
    // `openStep` changes only `flow`: what clears `removal` is the card's unmount.
    controller.openStep('board');
    expect(store.get().removal).not.toBeNull();
    draw(h('div', { 'data-testid': 'next' }));
    expect(store.get().removal).toBeNull();
  });

  it('a removal that fails just after the card was left is the error phase: no card is left to say it', async () => {
    const { store, client, controller, page } = await opened();
    const before = store.get().model;
    byTestId('g-old-mount-go')?.click();
    await flush();
    page();
    controller.openStep('board');
    draw(h('div', { 'data-testid': 'next' }));
    // Rejected in the same task as the commit, before a paint could come.
    client.last('session.removeMount').reject(new AppError('removal-failed', 'removal-failed'));
    await flush();
    expect(store.get()).toMatchObject({ removal: null, phase: 'error', error: { code: 'removal-failed' }, busy: null });
    expect(store.get().model).toBe(before);
  });
});

describe('a double click on "Remove them" that outlasts the removal', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  });

  /** "Remove them" pressed and answered at once: the waiting card is up, its analysis with the worker. */
  async function removedFast() {
    const s = await opened();
    const before = s.store.get().model as ModelData;
    byTestId('g-old-mount-go')?.click();
    await flush();
    s.page();
    // While it removes, the button stays where it was, disabled (§8.2).
    expect(byTestId('g-old-mount-go')?.matches(':disabled')).toBe(true);
    s.client.last('session.removeMount').resolve(cut(before));
    await flush();
    expect(s.store.get()).toMatchObject({ removal: null, back: null, busy: { stage: 'candidates' } });
    return s;
  }

  it('the waiting card’s Cancel is disabled until a second press can no longer belong to the first', async () => {
    const { store, controller } = await removedFast();
    expect(guided(store.get(), controller)).toContain('data-testid="g-wait"');
    expect(disabledIn(guided(store.get(), controller), 'g-cancel')).toBe(true);
    vi.advanceTimersByTime(DOUBLE_PRESS_MS - 1);
    expect(disabledIn(guided(store.get(), controller), 'g-cancel')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(disabledIn(guided(store.get(), controller), 'g-cancel')).toBe(false);
  });

  it('the second press does not stop the analysis, and Cancel comes alive by itself', async () => {
    const { store, controller } = await removedFast();
    const page = (): void => draw(h(Guided, { state: store.get(), view: flowView(store.get()), controller, later: null, laterFailed: true, onFile: () => {} }));
    const cancel = vi.spyOn(controller, 'cancel');
    page();
    byTestId('g-cancel')?.click();
    await flush();
    expect(cancel).not.toHaveBeenCalled();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: { stage: 'candidates' } });
    // Nothing else changes the store while the analysis runs: the card draws itself again when the time is over.
    await vi.advanceTimersByTimeAsync(DOUBLE_PRESS_MS + 100);
    expect(byTestId('g-cancel')?.matches(':disabled')).toBe(false);
    byTestId('g-cancel')?.click();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('the seat card’s "Looks good!" waits the same time when the analysis was over first', async () => {
    const { store, client, controller } = await removedFast();
    // The page drawn here has no later steps (`laterFailed`): as on the real page then (ui/LaterSteps.tsx), no scan
    // for old connectors will come, so the seat card is not held for one (app/guided.ts's `scanHeld`).
    setGuidedFlags({ unscanned: true });
    await flush();
    client.last('analyze.back').resolve({ candidates: [SIDE], confidence: 1 });
    await flush();
    client.last('analyze.up').resolve(UP);
    await flush();
    client.last('session.setFrame').resolve(mount());
    await flush();
    // The fixture's side carries no score, so it is selected as a user's pick is. Then what the page's own effects do
    // once the part is analysed: Model and Side answer themselves, and the example is asked for.
    const back = store.get().back as NonNullable<AppState['back']>;
    store.set({ back: { ...back, chosen: 'picked', picked: back.candidates[0] as BackCandidate } });
    controller.autoAnswerModel();
    controller.confirmSide();
    void controller.exampleFor();
    await flush();
    client.last('place.suggest').resolve({ connectorId: 'skadis.hook', attach: 'fused', suggestions: [{ id: 'top', key: 'top', label: 'top', style: 'top', placement: { t: [0, 0], items: [] } }], failure: null });
    await flush();
    client.last('build.preview').resolve({ connectors: SOLID, removed: null });
    await flush();
    expect(guided(store.get(), controller)).toContain('data-testid="g-seat"');
    expect(controller.canConfirmHangs()).toBe(true);
    expect(disabledIn(guided(store.get(), controller), 'g-seat-good')).toBe(true);
    vi.advanceTimersByTime(DOUBLE_PRESS_MS);
    expect(disabledIn(guided(store.get(), controller), 'g-seat-good')).toBe(false);
  });

  it('a card that did not follow a press of "Remove them" is not held', async () => {
    const { store, controller, card } = await opened();
    // Well past any press an earlier test made, on whichever clock it read.
    vi.advanceTimersByTime(3_600_000);
    const before = store.get().model as ModelData;
    // The removal by the logic alone: no button was pressed.
    void card.remove();
    await flush();
    (controller as unknown as { geom: () => FakeClient }).geom().last('session.removeMount').resolve(cut(before));
    await flush();
    expect(disabledIn(guided(store.get(), controller), 'g-cancel')).toBe(false);
  });
});

// ── The card that asks (§8.4) ────────────────────────────────────────────────────────────────────────────────────────

/** The wall the scan found: Surface A's plane, as the scan's own object. */
const FOUND: FoundMount = { surface: { ...A, plane: { ...A.plane } }, tier: 'sure', confidence: 0.9, matched: 4, others: 0, down: null };
const FLAGS = { fixing: false, manual: false };
/** The chunk's parts the first load's cards draw, without the later steps' own cards. */
const LATER = { OldMountButton, ScanWait, RemovedNote } as unknown as Later;

/** A part on Hangs, its example drawn, whose scan found `FOUND`: the wait holds the seat card for the card that asks. */
async function found() {
  const store = createStore({ ...analysed(), flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null } }, reconcile);
  const client = new FakeClient();
  const controller = new Controller(store, () => client, () => {});
  void controller.exampleFor();
  await flush();
  client.last('place.suggest').resolve({ connectorId: 'skadis.hook', attach: 'fused', suggestions: [{ id: 'top', key: 'top', label: 'top', style: 'top', placement: { t: [0, 0], items: [] } }], failure: null });
  await flush();
  client.last('build.preview').resolve({ connectors: SOLID, removed: null });
  await flush();
  const part = store.get().model as ModelData;
  // The scan, as the wait asks for it, answered with the find.
  foundMountOf(controller).want();
  await flush();
  client.last('analyze.existing').resolve({ mount: FOUND, recess: null });
  await flush();
  expect(store.get().found).toEqual(foundState(part, { mount: FOUND, recess: null }));
  const screen = (): string => guidedScreen(store.get(), flowView(store.get()), FLAGS);
  expect([asksFirst(store.get(), FLAGS), screen()]).toEqual([true, 'wait']);
  return { store, client, controller, card: oldMountOf(controller), part, screen };
}

/** `found()`, with the card worked out behind the wait and on screen: it asks. */
async function asking() {
  const s = await found();
  s.card.start(FOUND.surface, true);
  await flush();
  s.client.last('analyze.surfaces').resolve([A]);
  await flush();
  s.client.last('build.removal').resolve(PREVIEW);
  await flush();
  expect(s.store.get().removal).toMatchObject({ asked: true, selected: 0, working: null });
  /** The page as App draws it after each change of the store: the card while it is open, else the next card's place. */
  const page = (): void => {
    const { removal, found: answer } = s.store.get();
    draw(removal ? h(OldMountCard, { removal: removal as RemovalState, found: answer?.lead, controller: s.controller }) : h('div', { 'data-testid': 'next' }));
  };
  page();
  return { ...s, page };
}

/** The first load's cards of `state` with the chunk's parts, as a string. */
const seatPage = (state: AppState, controller: Controller): string => renderToString(h(Guided, { state, view: flowView(state), controller, later: LATER, laterFailed: false, onFile: () => {} }));

describe('the card that asks: its two answers', () => {
  it('the two answers: Keep them and Remove them are the children of one `.g-pair` in the bar’s right-hand slot, Keep them first; neither is inside `g-old-mount-list` or the bar’s middle', async () => {
    await asking();
    const keep = byTestId('g-found-keep');
    const go = byTestId('g-old-mount-go');
    const pair = root.querySelector('.g-pair');
    expect(pair?.childNodes).toEqual([keep, go]);
    expect(pair?.parentNode).toBe(root.querySelector('.g-bar-right'));
    expect(root.querySelector('.g-bar-right')?.childNodes).toEqual([pair]);
    // "Keep them" is a plain button and "Remove them" the primary: one `.g-go` on the card.
    expect([keep?.getAttribute('class'), go?.getAttribute('class')]).toEqual(['button', 'g-go']);
    expect(root.querySelectorAll('.g-go')).toEqual([go]);
    // The chips have the bar's middle to themselves: "Keep them" is no chip and not among them.
    const middle = root.querySelector('.g-bar-mid');
    const list = byTestId('g-old-mount-list');
    expect(middle?.contains(list)).toBe(true);
    for (const answer of [keep, go]) {
      expect(middle?.contains(answer)).toBe(false);
      expect(list?.contains(answer)).toBe(false);
      expect(answer?.getAttribute('role')).toBeNull();
    }
    expect(list?.querySelectorAll('[role="radio"]')).toHaveLength(1);
    expect(middle?.querySelectorAll('[data-testid="g-found-keep"]')).toEqual([]);
  });

  it('the card that asks: Back is the file; the card from the button: Back closes it and there is no Keep them', async () => {
    const s = await asking();
    expect(byTestId('g-found-keep')).not.toBeNull();
    (root.querySelector('.g-back') as FakeNode).click();
    // The file: Model is the step shown. The card is still in the store until its component leaves with the screen.
    expect(flowView(s.store.get()).shown).toBe('model');
    expect(s.store.get().removal).not.toBeNull();
    draw(h('div', { 'data-testid': 'next' }));
    expect(s.store.get().removal).toBeNull();
    // Nothing was answered: the find is not kept, and the part is as it was.
    expect(s.store.get().found?.kept).toBeUndefined();
    expect(s.store.get().model).toBe(s.part);

    // The button's card: no question, so no "Keep them"; Back closes it, on the step it was opened on.
    const plain = await opened();
    expect(byTestId('g-found-keep')).toBeNull();
    expect(root.querySelectorAll('.g-pair')).toHaveLength(1);
    expect(root.querySelector('.g-pair')?.childNodes).toEqual([byTestId('g-old-mount-go')]);
    const shown = flowView(plain.store.get()).shown;
    (root.querySelector('.g-back') as FakeNode).click();
    expect(plain.store.get().removal).toBeNull();
    expect(flowView(plain.store.get()).shown).toBe(shown);
  });

  it('while it removes, Keep them is disabled and Cancel is in the bar’s middle; after a cancel Cancel is gone, a second press on it has nothing to hit, the card is open and the find is not kept; pressed by Enter, the focus is on the checked chip, not on Keep them', async () => {
    const s = await asking();
    const go = byTestId('g-old-mount-go') as FakeNode;
    go.focus();
    // Let the card's effect see where the focus is and add its listeners (after the paint).
    await listening();
    // "Remove them" pressed by Enter: the key is seen on the button, in the card, before the press it makes.
    go.fire('keydown', { key: 'Enter' });
    go.click();
    await flush();
    s.page();
    expect(s.store.get().removal).toMatchObject({ asked: true, working: 'remove' });
    expect(byTestId('g-found-keep')?.matches(':disabled')).toBe(true);
    expect(byTestId('g-old-mount-go')?.matches(':disabled')).toBe(true);
    const cancel = byTestId('g-cancel') as FakeNode;
    expect(root.querySelector('.g-bar-mid')?.contains(cancel)).toBe(true);
    expect(root.querySelector('.g-pair')?.contains(cancel)).toBe(false);
    // No Back while it removes.
    expect(root.querySelector('.g-back')).toBeNull();
    // A press on the disabled "Keep them" is no press.
    byTestId('g-found-keep')?.click();
    expect(s.store.get().found?.kept).toBeUndefined();
    // The focus went from the disabled "Remove them" to Cancel.
    expect((document as unknown as FakeDocument).activeElement).toBe(cancel);

    // Cancel: the card as before the press, still asking.
    cancel.click();
    s.client.last('session.removeMount').reject(new AppError('cancelled', 'cancelled'));
    await flush();
    s.page();
    expect(s.store.get().removal).toMatchObject({ asked: true, working: null, failed: null, selected: 0 });
    expect(s.store.get()).toMatchObject({ phase: 'ready', busy: null });
    expect(s.store.get().model).toBe(s.part);
    expect(s.screen()).toBe('old-mount');
    // Cancel is gone: the second press of a double click has nothing to hit, and "Keep them" is not where it stood.
    expect(byTestId('g-cancel')).toBeNull();
    expect(root.querySelector('.g-bar-mid')?.contains(byTestId('g-found-keep'))).toBe(false);
    expect(s.store.get().found?.kept).toBeUndefined();
    // The focus is on the checked chip, in the bar's middle: not on "Keep them", where a key press would answer. The
    // last input was a key pressed in the card, so the chip may take the focus (and the group is drawn for it).
    const chip = root.querySelector('[aria-checked="true"]');
    expect(chip).not.toBeNull();
    expect((document as unknown as FakeDocument).activeElement).toBe(chip);
    expect((document as unknown as FakeDocument).activeElement).not.toBe(byTestId('g-found-keep'));
    // Both answers are live again.
    expect(byTestId('g-found-keep')?.matches(':disabled')).toBe(false);
    expect(byTestId('g-old-mount-go')?.matches(':disabled')).toBe(false);
  });

  // The chip takes the focus only from a keyboard user: a chip with the focus draws the group of surfaces, which a
  // mouse or touch user never sees.
  for (const [what, input] of [
    ['a pointer pressed last (after a key in the card)', (go: FakeNode) => (go.fire('keydown', { key: 'Enter' }), go.fire('pointerdown'))],
    ['no key at all (a press that came without one)', () => {}],
    ['a key pressed outside the card', (_go: FakeNode, outside: FakeNode) => outside.fire('keydown', { key: 'Tab' })],
    ['Shift alone, in the card', (go: FakeNode) => go.fire('keydown', { key: 'Shift', shiftKey: true })],
    ['a shortcut (c with Control), in the card', (go: FakeNode) => go.fire('keydown', { key: 'c', ctrlKey: true })],
    ['Enter with Alt, in the card', (go: FakeNode) => go.fire('keydown', { key: 'Enter', altKey: true })],
    ['a key in the card, then one outside it', (go: FakeNode, outside: FakeNode) => (go.fire('keydown', { key: 'Enter' }), outside.fire('keydown', { key: 'Tab' }))],
  ] as const) {
    it(`Remove them pressed and cancelled after ${what}: the focus goes to Cancel, then to the card’s title, never to a chip`, async () => {
      const s = await asking();
      const outside = root.appendChild((document as unknown as FakeDocument).createElement('button'));
      const go = byTestId('g-old-mount-go') as FakeNode;
      go.focus();
      await listening();
      input(go, outside);
      go.click();
      await flush();
      s.page();
      const cancel = byTestId('g-cancel') as FakeNode;
      expect((document as unknown as FakeDocument).activeElement).toBe(cancel);
      cancel.click();
      s.client.last('session.removeMount').reject(new AppError('cancelled', 'cancelled'));
      await flush();
      s.page();
      expect(s.store.get().removal).toMatchObject({ asked: true, working: null, failed: null, selected: 0 });
      const title = root.querySelector('.g-title');
      expect(title).not.toBeNull();
      expect(byTestId('g-old-mount')?.contains(title)).toBe(true);
      expect((document as unknown as FakeDocument).activeElement).toBe(title);
      expect((document as unknown as FakeDocument).activeElement?.getAttribute('role')).not.toBe('radio');
    });
  }

  it('a modifier or a shortcut pressed after a key in the card leaves the keyboard its chip', async () => {
    const s = await asking();
    const go = byTestId('g-old-mount-go') as FakeNode;
    go.focus();
    await listening();
    go.fire('keydown', { key: ' ' });
    go.fire('keydown', { key: 'Shift', shiftKey: true });
    go.fire('keydown', { key: 'c', ctrlKey: true });
    go.click();
    await flush();
    s.page();
    (byTestId('g-cancel') as FakeNode).click();
    s.client.last('session.removeMount').reject(new AppError('cancelled', 'cancelled'));
    await flush();
    s.page();
    expect((document as unknown as FakeDocument).activeElement).toBe(root.querySelector('[aria-checked="true"]'));
  });

  it('where the focus goes: after a key Cancel, the checked chip, Back; after a pointer Cancel or the title, and no chip', () => {
    expect(focusAfter(true)).toEqual(['[data-testid="g-cancel"]', '[aria-checked="true"]', '.g-back']);
    expect(focusAfter(false)).toEqual(['[data-testid="g-cancel"]', '.g-title']);
    expect(focusAfter(false).join(' ')).not.toMatch(/aria-checked|radio|g-answer|g-old-mount-row/);
  });
});

describe('the surfaces: the keyboard’s group', () => {
  const B2: MarkedSurface = { plane: { n: [0, -1, 0], d: 18 }, area: 900, depth: 2.6 };
  const C2: MarkedSurface = { plane: { n: [0, 1, 0], d: 30 }, area: 500, depth: 4 };
  const radios = (): FakeNode[] => byTestId('g-old-mount-list')?.querySelectorAll('[role="radio"]') ?? [];
  const stops = (): (string | null)[] => radios().map((r) => r.getAttribute('tabindex') ?? r.getAttribute('tabIndex'));
  const active = (): FakeNode | null => (document as unknown as FakeDocument).activeElement;

  it('a radio group named for what it lists, marked as the group that is out of sight until focused, with one tab stop: the checked chip, or the first when none is', async () => {
    const s = await opened([A, B2, C2]);
    const list = byTestId('g-old-mount-list') as FakeNode;
    expect((list.getAttribute('class') ?? '').split(' ')).toEqual(['g-answers', 'g-surfaces']);
    expect(list.getAttribute('role')).toBe('radiogroup');
    expect(list.getAttribute('aria-label')).toBe('Surfaces with something sticking out');
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(stops()).toEqual(['0', '-1', '-1']);
    s.card.select(2);
    s.page();
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    expect(stops()).toEqual(['-1', '-1', '0']);
    // None checked (a spot clicked that was not flat): the first chip is the stop.
    draw(h(OldMountCard, { removal: { ...(s.store.get().removal as RemovalState), selected: null, plane: null, preview: null, notFlat: true, working: null }, controller: s.controller }));
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    expect(stops()).toEqual(['0', '-1', '-1']);
  });

  it('an arrow key, Home or End on a chip focuses the chip it lands on and selects it; while it removes, it moves the focus only', async () => {
    const s = await opened([A, B2, C2]);
    const selected = (): unknown => s.store.get().removal?.selected;
    radios()[0]?.focus();
    for (const [key, to] of [['ArrowRight', 1], ['ArrowDown', 2], ['ArrowRight', 0], ['ArrowLeft', 2], ['ArrowUp', 1], ['Home', 0], ['End', 2]] as const) {
      const previews = s.client.count('build.removal');
      let prevented = 0;
      (active() as FakeNode).fire('keydown', { key, preventDefault: () => void prevented++ });
      s.page();
      expect(active(), key).toBe(radios()[to]);
      expect(selected(), key).toBe(to);
      expect(prevented, key).toBe(1);
      expect(s.store.get().removal, key).toMatchObject({ working: 'preview', preview: null });
      expect(radios().map((r) => r.getAttribute('aria-checked'))[to], key).toBe('true');
      expect(stops()[to], key).toBe('0');
      // The card sends one call at a time: the preview of this chip is asked for once the one before it has answered.
      await flush();
      s.client.last('build.removal').resolve({ ...PREVIEW, plane: [A, B2, C2][to]?.plane });
      await flush();
      expect(s.client.count('build.removal'), key).toBe(previews + 1);
      s.page();
    }
    // Any other key is left alone: nothing moves and nothing is selected.
    for (const key of ['a', 'Tab', 'Shift', 'Escape']) {
      let prevented = 0;
      (active() as FakeNode).fire('keydown', { key, preventDefault: () => void prevented++ });
      expect([active(), selected(), prevented], key).toEqual([radios()[2], 2, 0]);
    }

    // While it removes the chips say so (`aria-disabled`) and select nothing; the arrows still move the focus.
    (byTestId('g-old-mount-go') as FakeNode).click();
    await flush();
    s.page();
    expect(s.store.get().removal).toMatchObject({ working: 'remove', selected: 2 });
    expect(radios().map((r) => r.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    const previews = s.client.count('build.removal');
    radios()[2]?.focus();
    (active() as FakeNode).fire('keydown', { key: 'Home' });
    s.page();
    expect(active()).toBe(radios()[0]);
    expect(s.store.get().removal).toMatchObject({ working: 'remove', selected: 2 });
    expect(s.client.count('build.removal')).toBe(previews);
  });
});

describe('a double click on "Keep them"', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  });

  it('a double click on Keep them: the seat card’s three buttons are disabled for 500 ms', async () => {
    const s = await asking();
    // Well past any press an earlier test made, on whichever clock it read.
    vi.advanceTimersByTime(3_600_000);
    const three = (): (boolean | null)[] => ['g-seat-good', 'g-seat-no', 'g-old-mount-link'].map((id) => disabledIn(seatPage(s.store.get(), s.controller), id));
    byTestId('g-found-keep')?.click();
    // Kept, and the card closed, in the press itself: the seat card is the screen at once.
    expect(s.store.get().found?.kept).toBe(true);
    expect(s.store.get().removal).toBeNull();
    expect(s.screen()).toBe('seat');
    s.page();
    // The second press of the double click: the card's button is gone with the card.
    expect(byTestId('g-found-keep')).toBeNull();
    // What stands there now is the seat card's bar: "Looks good!", "No, this isn't right" and the button that opens
    // the card again. All three wait out the time a double click takes.
    expect(s.controller.canConfirmHangs()).toBe(true);
    expect(three()).toEqual([true, true, true]);
    vi.advanceTimersByTime(DOUBLE_PRESS_MS - 1);
    expect(three()).toEqual([true, true, true]);
    vi.advanceTimersByTime(1);
    expect(three()).toEqual([false, false, false]);
    // Nothing was confirmed, opened or removed by it.
    expect(s.store.get()).toMatchObject({ removal: null, back: { confirmed: false } });
    expect(s.store.get().model).toBe(s.part);
  });

  it('on the page itself: the second press lands on a disabled button and does nothing, and the buttons come alive by themselves', async () => {
    const s = await asking();
    vi.advanceTimersByTime(3_600_000);
    const page = (): void => draw(h(Guided, { state: s.store.get(), view: flowView(s.store.get()), controller: s.controller, later: LATER, laterFailed: false, onFile: () => {} }));
    byTestId('g-found-keep')?.click();
    page();
    expect(byTestId('g-seat')).not.toBeNull();
    for (const id of ['g-seat-good', 'g-seat-no', 'g-old-mount-link']) {
      expect(byTestId(id)?.matches(':disabled'), id).toBe(true);
      byTestId(id)?.click();
    }
    await flush();
    expect(s.store.get()).toMatchObject({ removal: null, back: { confirmed: false } });
    expect(s.client.count('analyze.surfaces')).toBe(1);
    // Nothing else changes the store: the card draws itself again when the time is over.
    await vi.advanceTimersByTimeAsync(DOUBLE_PRESS_MS + 100);
    for (const id of ['g-seat-good', 'g-seat-no', 'g-old-mount-link']) expect(byTestId(id)?.matches(':disabled'), id).toBe(false);
    // A card that did not follow such a press is not held: the button's press opens the card.
    byTestId('g-old-mount-link')?.click();
    expect(s.store.get().removal).toMatchObject({ working: 'list' });
    expect('asked' in (s.store.get().removal as RemovalState)).toBe(false);
  });
});

describe('the wait that works the card out', () => {
  const wait = (s: { store: { get: () => AppState }; controller: Controller }, over: Partial<AppState> = {}): void => draw(h(ScanWait, { state: { ...s.store.get(), ...over }, controller: s.controller }));

  it('a wait of a part whose answer asks calls `waitOn`, and starts the card; not while something is in flight, and not for an answer that does not ask', async () => {
    const s = await found();
    const scans = foundMountOf(s.controller);
    const waitOn = vi.spyOn(scans, 'waitOn');
    const start = vi.spyOn(s.card, 'start');
    // Something in flight: `start` would refuse, so neither is called (no sentence for a card nobody works out).
    wait(s, { busy: { stage: 'frame', frac: null } });
    expect([waitOn.mock.calls.length, start.mock.calls.length]).toEqual([0, 0]);
    // Kept, or nothing found: no card to wait for.
    wait(s, { found: foundState(s.part, { mount: FOUND, recess: null }, true) });
    wait(s, { found: foundState(s.part, { mount: null, recess: null }) });
    expect([waitOn.mock.calls.length, start.mock.calls.length]).toEqual([0, 0]);
    // The answer that asks, with nothing in flight: the card is started on the found surface, and the clock runs.
    wait(s);
    expect(start.mock.calls).toEqual([[FOUND.surface, true]]);
    expect(start.mock.calls[0]?.[0]).toBe(s.store.get().found?.lead?.surface);
    expect(waitOn).toHaveBeenCalledTimes(1);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
    // No second scan was sent for it: the answer stands.
    expect(s.client.count('analyze.existing')).toBe(1);
  });

  it('a second wait on an answer that stands says the sentence after 300 ms, though no scan is out', async () => {
    const s = await found();
    // The first wait ended with its card, which was then left without an answer (Back is the file, and the file kept).
    s.store.set({ removal: { surfaces: [A], picked: null, selected: 0, plane: A.plane, preview: PREVIEW, notFlat: false, marks: 0, working: null, failed: null, asked: true } });
    s.store.set({ removal: null });
    await new Promise((resolve) => setTimeout(resolve, CHECKING_AFTER_MS + 80));
    expect(foundMountOf(s.controller).checking()).toBe(false);
    wait(s);
    await flush();
    expect(s.client.count('analyze.existing')).toBe(1);
    expect(byTestId('g-scan-bar')).toBeNull();
    expect(root.querySelector('.g-spinner')).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, CHECKING_AFTER_MS + 80));
    // The sentence's clock told the wait, which drew itself again: the bar, with no value, in the spinner's place.
    expect(foundMountOf(s.controller).checking()).toBe(true);
    expect(byTestId('g-scan-bar')).not.toBeNull();
    expect(byTestId('g-scan-bar')?.getAttribute('value')).toBeNull();
    expect(root.querySelector('.g-spinner')).toBeNull();
  });

  it('a wait left within its 300 ms and come back to later (Model opened from the strip and closed) says nothing at once: the spinner, then the sentence after its own 300 ms', async () => {
    const s = await found();
    const scans = foundMountOf(s.controller);
    const ms = (n: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, n));
    wait(s);
    await ms(50);
    // Model opened from the step strip, 50 ms into the wait: the wait leaves the screen, and its clock stops with it.
    draw(h('div', { 'data-testid': 'next' }));
    s.store.set({ flow: { ...s.store.get().flow, open: 'model' } });
    await ms(CHECKING_AFTER_MS + 100);
    expect(scans.checking()).toBe(false);
    // "Keep this part": the wait again, with a fresh run.
    s.store.set({ flow: { ...s.store.get().flow, open: null } });
    wait(s);
    await flush();
    expect([scans.checking(), byTestId('g-scan-bar') !== null, root.querySelector('.g-spinner') !== null, byTestId('g-scan')?.childNodes.map((c) => c.data).join('') ?? '']).toEqual([false, false, true, '']);
    await ms(CHECKING_AFTER_MS + 80);
    expect([scans.checking(), byTestId('g-scan-bar') !== null]).toEqual([true, true]);
  });

  it('the wait asks for the scan of a part that has none: one `analyze.existing`, at its first render', async () => {
    const store = createStore({ ...analysed(), flow: { answered: { board: true, model: true, side: true }, open: null, returnTo: null } }, reconcile);
    const client = new FakeClient();
    const controller = new Controller(store, () => client, () => {});
    void controller.exampleFor();
    await flush();
    client.last('place.suggest').resolve({ connectorId: 'skadis.hook', attach: 'fused', suggestions: [], failure: null });
    await flush();
    expect(client.count('analyze.existing')).toBe(0);
    wait({ store, controller });
    await flush();
    expect(client.count('analyze.existing')).toBe(1);
    wait({ store, controller });
    await flush();
    expect(client.count('analyze.existing')).toBe(1);
  });

  it('a re-render of the held wait during the quiet run sends one `analyze.surfaces`', async () => {
    const s = await found();
    wait(s);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(1);
    // Drawn again by its parent (any change of the store), and by its own `watch` listener (the sentence, at 300 ms).
    wait(s);
    wait(s, { choice: { ...s.store.get().choice } });
    await new Promise((resolve) => setTimeout(resolve, CHECKING_AFTER_MS + 80));
    expect(byTestId('g-scan-bar')).not.toBeNull();
    await flush();
    // The run it asked for is still the one out: the list answered is its own, and its preview follows.
    s.client.last('analyze.surfaces').resolve([A]);
    await flush();
    expect([s.client.count('analyze.surfaces'), s.client.count('build.removal')]).toEqual([1, 1]);
    s.client.last('build.removal').resolve(PREVIEW);
    await flush();
    expect(s.store.get().removal).toMatchObject({ asked: true, selected: 0, preview: PREVIEW, working: null });
    expect(s.client.count('analyze.surfaces')).toBe(1);
    expect(foundMountOf(s.controller).checking()).toBe(false);
  });

  it('ScanWait’s unmount calls `leave()`: once, at the unmount, and the run it had asked for writes nothing', async () => {
    const s = await found();
    const leave = vi.spyOn(s.card, 'leave');
    wait(s);
    await flush();
    // Not at a re-render.
    wait(s);
    wait(s, { choice: { ...s.store.get().choice } });
    expect(leave).not.toHaveBeenCalled();
    // The wait leaves the screen (a step opened from the strip, a file read, an error): in that commit.
    draw(h('div', { 'data-testid': 'next' }));
    expect(leave).toHaveBeenCalledTimes(1);
    let writes = 0;
    s.store.subscribe(() => writes++);
    s.client.last('analyze.surfaces').resolve([A]);
    await flush();
    expect([s.client.count('build.removal'), writes]).toEqual([0, 0]);
    expect(s.store.get().removal ?? null).toBeNull();
    expect(s.store.get().found?.kept).toBeUndefined();
    // Drawn again, it starts afresh.
    wait(s);
    await flush();
    expect(s.client.count('analyze.surfaces')).toBe(2);
    s.client.last('analyze.surfaces').resolve([A]);
    await flush();
    s.client.last('build.removal').resolve(PREVIEW);
    await flush();
    expect(writes).toBe(1);
    expect(s.store.get().removal).toMatchObject({ asked: true, working: null });
  });
});
