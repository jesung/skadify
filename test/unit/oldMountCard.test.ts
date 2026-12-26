// The marking card's component as Preact commits it (ui/steps/OldMount.tsx, DESIGN §8.2): what leaving the card does in
// the commit that takes it away, and the double click on "Remove them" that outlasts a quick removal (ui/Guided.tsx,
// ui/GuidedParts.tsx). The card's logic is oldMount.test's; this file is about the order of things in a real render,
// which render-to-string does not have. Vitest runs in Node, so the document below is the little of one that Preact
// and the card use.
import { h, render, type ComponentChild } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { Controller, type GeomClient } from '../../src/app/controller';
import { flowView, reconcile } from '../../src/app/flow';
import { setGuidedFlags } from '../../src/app/guided';
import { oldMountOf } from '../../src/app/oldMount';
import { createStore, initialState, type AppState, type RemovalState } from '../../src/app/store';
import type { BackCandidate, MarkedSurface, ModelData, MountContext } from '../../src/geom/types';
import type { CallOptions, ReplayCall } from '../../src/rpc/client';
import { AppError, type GeomOps, type OpArgs, type OpName, type OpResult, type RemovalPreview } from '../../src/rpc/protocol';
import { Guided } from '../../src/ui/Guided';
import { DOUBLE_PRESS_MS } from '../../src/ui/GuidedParts';
import { OldMountCard } from '../../src/ui/steps/OldMount';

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
  /** A press as a browser delivers it: not at all on a disabled button, else to the node and up. */
  click(): void {
    if (this.matches(':disabled')) return;
    const event = { type: 'click', target: this, stopPropagation: () => {}, preventDefault: () => {} };
    for (let node: FakeNode | null = this; node; node = node.parentNode) for (const l of [...(node.listeners.get('click') ?? [])]) l.call(node, event);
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

/** The marking card on screen, Surface A previewed: "Remove them" is live. */
async function opened() {
  const store = createStore(analysed(), reconcile);
  const client = new FakeClient();
  const controller = new Controller(store, () => client, () => {});
  const card = oldMountOf(controller);
  card.start();
  await flush();
  client.last('analyze.surfaces').resolve([A]);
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
