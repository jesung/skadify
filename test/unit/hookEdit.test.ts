// Hand editing of the picked layout (B3b; owner decision 4): the controller's edits through the undo history, what
// follows each (the check, the drawing, the build), the red hook's block of the build, the flow's attention signal,
// re-runs that keep a hand-placed hook, and the names of holes. The worker is a fake that records calls.
import { describe, expect, it } from 'vitest';
import { frameOf } from '../../src/analysis/mountFrame';
import { Controller, type GeomClient } from '../../src/app/controller';
import { emptyLine, statusLine } from '../../src/app/copy/hooks';
import { fixFirst, hookName } from '../../src/app/copy/hooksEdit';
import { hookEditorOf } from '../../src/app/hookEditing';
import { flowView, reconcile, stepDone } from '../../src/app/flow';
import { choicesOf, EDIT_FROM_BEHIND, editGround, editReady, editSummary, editView, holeMarks, holesOf, lockLineNow, MAX_EDIT_HOLES, placementOf, pointedHook, recordCheck, type EditView } from '../../src/app/hookEdit';
import { lockRoomLine } from '../../src/app/layoutFacts';
import { spreadOf } from '../../src/app/compare';
import { createStore, initialState, type AppState, type Store } from '../../src/app/store';
import type { BuildSummary } from '../../src/build/apply';
import type { ModelData, MountContext, Vec2 } from '../../src/geom/types';
import type { ItemCheck, ItemReason, PlacementCheck } from '../../src/placement/check';
import type { CallOptions, ReplayCall } from '../../src/rpc/client';
import type { GeomOps, OpArgs, OpName, OpResult, PreviewResult } from '../../src/rpc/protocol';
import { AppError } from '../../src/rpc/protocol';
import type { Placement, Suggestion, SuggestResult } from '../../src/systems/types';

interface Call {
  op: string;
  args: { placement?: Placement; build?: { placement: Placement }; nearest?: boolean; lock?: boolean };
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

const SUMMARY: BuildSummary = {
  mode: 'merged',
  bodies: 1,
  looseParts: [],
  volumeBefore: 120_000,
  volumeAfter: 120_900,
  triangles: 200,
  warnings: [],
  orientation: { auto: 'original', autoReason: null, autoWhy: null, printability: 0, recommend: 'on-side', recommendReason: 'Print it on its side.', supports: { original: 'hung-plate', 'on-side': 'flat', 'as-hung': 'hung-plate' }, tabs: true, widens: { original: false, 'on-side': true, 'as-hung': false }, width: 4.6, widthAt: { original: 4.6, 'on-side': 4.2, 'as-hung': 4.6 }, plate: null },
  widthMargin: 0,
};

/** Records each call and leaves it pending; build.apply answers at once and is recorded in `applied`. */
class FakeClient implements GeomClient {
  readonly calls: Call[] = [];
  readonly applied: Array<{ build: { placement: Placement } }> = [];
  call<K extends OpName<GeomOps>>(op: K, args: OpArgs<GeomOps, K>, _options: CallOptions = {}): Promise<OpResult<GeomOps, K>> {
    if (op === 'build.apply') {
      this.applied.push(args as unknown as { build: { placement: Placement } });
      return Promise.resolve(SUMMARY as OpResult<GeomOps, K>);
    }
    return new Promise((resolve, reject) => {
      this.calls.push({ op, args: args as Call['args'], resolve: resolve as (r: unknown) => void, reject });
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

function model(): ModelData {
  return {
    mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
    bodies: [{ name: 'Body 1', triStart: 0, triCount: 1, solid: true, included: true }],
    format: 'stl',
    unit: { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null },
    // Larger than one hole of the board: Model's size question stays closed (app/sizeRule.ts).
    bbox: { min: [-60, 0, -40], max: [60, 30, 40] },
    volume: null,
    comM: null,
    proxy: null,
  } as unknown as ModelData;
}

/** A mount whose contact is 120 × 80 mm round the origin: Skadis holes in five rows. */
function mount(): MountContext {
  const mask = { x0: -60, z0: -40, cell: 1, w: 120, h: 80, data: new Uint8Array(120 * 80).fill(1) };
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

/** Skadis hooks at lattice sites, offset 0. */
function hooks(sites: Vec2[], params: Record<string, number> = {}): Placement {
  return { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params, standoff: 0, t: [0, 0], items: sites.map((site) => ({ site, role: 'primary' as const })) };
}

function suggestion(k: number, sites: Vec2[], style: string, params: Record<string, number> = {}): Suggestion {
  return { id: `s${k}`, label: `Layout ${k}`, patternId: `p${k}`, key: `k${k}`, placement: hooks(sites, params), score: 1, terms: { span: 0, lever: 0, com: 0, margin: 0, sym: 0, count: 0 }, stability: 2, warnings: [], style };
}

/** Two layouts: top hooks only (two in the top row), and top and bottom hooks (two more in a lower row). */
const result = (params: Record<string, number> = {}): SuggestResult => ({
  connectorId: 'skadis.hook',
  attach: 'fused',
  suggestions: [
    suggestion(0, [[-1, 2], [0, 2]], 'top', params),
    suggestion(1, [[-1, 2], [0, 2], [0, -2], [1, -2]], 'balanced', params),
  ],
  failure: null,
});

const preview = (k: number): PreviewResult => ({ connectors: { positions: new Float32Array(9 * k), indices: Uint32Array.from({ length: 3 * k }, (_, i) => i) }, removed: null });

/** A check of `placement`: every item ok, but item `bad` with `reason` (and its nearest good site). */
function checkOf(placement: Placement, bad: { item: number; reason: ItemReason; nearest?: Vec2 | null } | null = null): PlacementCheck {
  const items = placement.items.map((it, k): ItemCheck => {
    const hit = bad?.item === k ? bad : null;
    const warn = hit?.reason === 'no-lock-room';
    return {
      item: k,
      role: it.role,
      site: it.site,
      w: [0, 0],
      user: it.user === true,
      status: hit ? hit.reason : 'ok',
      reasons: hit ? [hit.reason] : [],
      severity: hit ? (warn ? 'warn' : 'error') : null,
      ...(hit && !warn ? { nearest: hit.nearest ? { site: hit.nearest, w: [0, 0] as Vec2 } : null } : {}),
    };
  });
  const issues: PlacementCheck['issues'] = placement.items.length === 0 ? ['empty'] : [];
  const buildable = issues.length === 0 && items.every((c) => c.severity !== 'error');
  return { items, issues, buildable, ok: buildable && items.every((c) => c.severity === null) };
}

const SIDE = { plane: { n: [0, -1, 0], d: 0 } } as never;

/** A model analysed and confirmed, its layouts found, layout `pick` picked and built. */
async function picked(pick = 1): Promise<{ store: Store; client: FakeClient; controller: Controller }> {
  const initial: AppState = {
    ...initialState,
    phase: 'ready',
    model: model(),
    fileName: 'part.stl',
    // The side is the user's own pick, so Side counts as selected whatever the analysis would suggest (app/side.ts).
    back: { candidates: [SIDE], confidence: 1, chosen: 'picked', picked: SIDE, confirmed: true },
    up: { candidates: [{ u: [0, 0, 1] } as never], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mount(),
    flow: { answered: { board: true, model: true, side: true, use: true }, open: null, returnTo: null },
    use: 'unsure',
  };
  const store = createStore(initial, reconcile);
  const client = new FakeClient();
  const controller = new Controller(store, () => client, () => {});
  const done = controller.retry();
  await flush();
  client.last('place.suggest').resolve(result());
  await flush();
  client.last('build.preview').resolve(preview(1));
  await done;
  await flush();
  const picking = controller.pickLayout(pick);
  await flush();
  if (pick !== 0) client.last('build.preview').resolve(preview(2));
  await picking;
  await flush();
  expect(store.get()).toMatchObject({ layoutKind: pick === 0 ? 'top' : 'balanced', place: { selected: pick, build: { ok: true } } });
  return { store, client, controller };
}

/** Answers the latest place.check as all ok (or `bad`), then the drawing that follows it. */
async function derived(client: FakeClient, bad: Parameters<typeof checkOf>[1] = null): Promise<void> {
  await flush();
  const check = client.last('place.check');
  const before = client.count('build.preview');
  check.resolve(checkOf(check.args.placement as Placement, bad));
  await flush();
  if (client.count('build.preview') > before) client.last('build.preview').resolve(preview(3));
  await flush();
}

/** The layouts found leave room for a lock plug (GF14's `Suggestion.lockFree`), 6 mm above each top hook. */
function withRoom(store: Store): void {
  const place = store.get().place;
  if (!place) throw new Error('no layouts');
  store.set({ place: { ...place, result: { ...place.result, suggestions: place.result.suggestions.map((sg) => ({ ...sg, lockFree: 6 })) } } });
}

const sites = (s: AppState): string => (editGround(s)?.placement.items ?? []).map((it) => `${it.site[0]},${it.site[1]}${it.user ? 'u' : ''}`).join(' ');

describe('app/hookEdit: names and holes', () => {
  it('a large part: every hole under it is offered by the lists; the view marks a limited number and every nearest-hole target', () => {
    // 600 × 600 mm on Skadis: more holes than the view marks.
    const rect = { x0: -300, z0: -300, x1: 300, z1: 300 };
    const placement = hooks([[0, 0]]);
    const holes = holesOf(placement, rect);
    expect(holes.length).toBeGreaterThan(MAX_EDIT_HOLES);
    // None left out: each row's holes are numbered without a gap, and the corners of the rectangle are reached.
    expect(Math.min(...holes.map((h) => h.w[1]))).toBeLessThanOrEqual(-280);
    expect(Math.max(...holes.map((h) => h.w[1]))).toBeGreaterThanOrEqual(280);
    expect(Math.min(...holes.map((h) => h.w[0]))).toBeLessThanOrEqual(-260);
    const free = holes.filter((h) => h.item === null);
    const hook = holes.find((h) => h.item === 0);
    const last = free[free.length - 1];
    if (!hook || !last) throw new Error('no holes');
    expect(free.length).toBe(holes.length - 1);
    // A red hook whose nearest good hole is past the view's limit: it is still marked.
    const view = { id: 's0', moving: false, placement, free, hooks: [{ ...hook, n: 1, item: 0, role: 'primary', user: true, status: 'hollow', severity: 'error', line: '', nearest: last, selected: false }] } as unknown as EditView;
    const marks = holeMarks(view, mount(), () => '', '').marks;
    expect(marks.filter((m) => m.kind === 'free')).toHaveLength(MAX_EDIT_HOLES + 1);
    expect(marks.filter((m) => m.nearest)).toMatchObject([{ site: last.site, kind: 'free' }]);
    expect(marks.filter((m) => m.kind === 'hook')).toHaveLength(1);
  });

  it('rows are numbered from the top and holes from the left as the edit view shows them (from behind the board), over the holes under the part and the hooks', () => {
    const holes = holesOf(hooks([[-1, 2], [0, -2]]), mount().contactRect);
    // Skadis: rows 20 mm apart, staggered; z from 40 down to -40.
    expect(new Set(holes.map((h) => h.row)).size).toBe(5);
    const top = holes.filter((h) => h.row === 1);
    expect(top.map((h) => h.hole)).toEqual(top.map((_, k) => k + 1));
    // The view looks at the back of the part, where x_W runs to the left: hole 1 has the largest x_W.
    expect(EDIT_FROM_BEHIND).toBe(true);
    expect(top.length).toBeGreaterThan(1);
    expect(top.every((h, k) => k === 0 || h.w[0] < (top[k - 1]?.w[0] ?? 0))).toBe(true);
    expect(holes.filter((h) => h.item !== null).map((h) => h.item)).toEqual([0, 1]);
    expect(hookName({ n: 1, role: 'primary', row: 1, hole: 2 }, false)).toBe('Hook 1: row 1 (top), hole 2');
    expect(hookName({ n: 2, role: 'primary', row: 3, hole: 1 }, true)).toBe('Slot 2: row 3, hole 1');
    expect(hookName({ n: 3, role: 'secondary', row: 3, hole: 1 }, false)).toBe('Foot 3: row 3, hole 1');
  });

  it('choices are plain data by lattice site and round-trip to the placement', () => {
    const p: Placement = { ...hooks([[-1, 2], [0, 2]]), items: [{ site: [-1, 2], role: 'primary' }, { site: [1, 0], role: 'primary', user: true }] };
    const c = choicesOf(p);
    expect(JSON.parse(JSON.stringify(c))).toEqual(c);
    expect(c).toEqual({ hooks: { t: [0, 0], items: [{ site: [-1, 2], role: 'primary' }, { site: [1, 0], role: 'primary', user: true }] } });
    expect(placementOf(hooks([]), c.hooks as NonNullable<typeof c.hooks>).items).toEqual(p.items);
  });

  it('no sentence of a slot board says hook', () => {
    const reasons: ItemReason[] = ['off-part', 'hollow', 'edge', 'below-bed', 'overlap', 'off-row', 'lift-room'];
    for (const r of reasons) {
      expect(statusLine(r, true)).not.toMatch(/hook/i);
      expect(statusLine(r, false)).not.toMatch(/slot|backing plate/i);
    }
    expect(emptyLine(true)).toBe('The part cannot hang with no slots. Add at least one.');
    expect(fixFirst(true)).toBe('Fix the red slot first');
    expect(statusLine('hollow', false)).toBe('This hook is over a hollow in the back, so it would not be attached.');
  });
});

describe('app/controller: hook edits (B3b)', () => {
  it('add: one undo step; the hook is the user’s; the check, the drawing and the build of the edit follow', async () => {
    const { store, client, controller } = await picked();
    const builds = client.applied.length;
    const place = store.get().place;
    void hookEditorOf(controller).addHook([1, 0]);
    // Written before anything is awaited: the edit, and the layout without its build.
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 1,0u');
    expect(store.get().place).not.toBe(place);
    expect(store.get().place?.build).toBeNull();
    expect(editReady(store.get())).toBe(false);
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: 'Undo: add hook', redo: null });
    await flush();
    expect(client.last('place.check').args).toMatchObject({ nearest: true, lock: false, placement: { items: [{}, {}, {}, {}, { site: [1, 0], user: true }] } });
    await derived(client);
    expect(store.get().place).toMatchObject({ preview: { id: expect.stringMatching(/^s1\+edit/) }, build: { ok: true } });
    expect(client.applied).toHaveLength(builds + 1);
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(5);
    expect(editReady(store.get())).toBe(true);
    const view = flowView(store.get());
    expect(view.steps.find((s) => s.id === 'hooks')).toMatchObject({ value: 'Top and bottom hooks, edited', mark: 'you-chose', attention: null });
  });

  it('undo and redo of add, move and remove; a moved hook is the user’s', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    void hookEditorOf(controller).moveHook([0, -2], [-1, 0]);
    expect(sites(store.get())).toBe('-1,2 0,2 -1,0u 1,-2 1,0u');
    await derived(client);
    void hookEditorOf(controller).removeHook([1, -2]);
    expect(sites(store.get())).toBe('-1,2 0,2 -1,0u 1,0u');
    await derived(client);
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: 'Undo: remove hook', redo: null });
    void hookEditorOf(controller).undoHooks();
    expect(sites(store.get())).toBe('-1,2 0,2 -1,0u 1,-2 1,0u');
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: 'Undo: move hook', redo: 'Redo: remove hook' });
    await derived(client);
    void hookEditorOf(controller).undoHooks();
    await derived(client);
    void hookEditorOf(controller).undoHooks();
    // Back at the layout as the engine made it: no edit, its own drawing and build again.
    expect(store.get().hookEdit).toBeNull();
    expect(editGround(store.get())?.edited).toBe(false);
    await flush();
    expect(store.get().place).toMatchObject({ preview: { id: 's1' }, build: { ok: true } });
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(4);
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')?.value).toBe('Top and bottom hooks');
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: 'Redo: add hook' });
    void hookEditorOf(controller).redoHooks();
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 1,0u');
  });

  it('refusals change nothing: an occupied hole, a hook that is not there', async () => {
    const { store, controller } = await picked();
    const state = store.get();
    await hookEditorOf(controller).addHook([0, 2]);
    await hookEditorOf(controller).moveHook([5, 5], [1, 0]);
    await hookEditorOf(controller).moveHook([0, 2], [-1, 2]);
    await hookEditorOf(controller).removeHook([5, 5]);
    expect(store.get()).toBe(state);
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: null });
  });

  it('Remove all is one undo step; with no hooks nothing is built, Hooks is not done and says why', async () => {
    const { store, client, controller } = await picked();
    controller.confirmHooks();
    expect(stepDone('hooks', store.get())).toBe(true);
    const builds = client.applied.length;
    const drawings = client.count('build.preview');
    void hookEditorOf(controller).removeAllHooks();
    expect(sites(store.get())).toBe('');
    await derived(client);
    // Nothing to draw and nothing built.
    expect(client.count('build.preview')).toBe(drawings);
    expect(client.applied).toHaveLength(builds);
    expect(store.get().place).toMatchObject({ preview: { mesh: { indices: new Uint32Array(0) } }, build: null });
    const view = editView(store.get());
    expect(view).toMatchObject({ blocked: true, reason: emptyLine(false), red: null, issues: ['empty'] });
    // The sentence shows once, in the panel's status line: the "Fits your part?" row says No without repeating it.
    expect(view?.issueLines).toEqual([emptyLine(false)]);
    const fits = view && editSummary(store.get(), view)?.rows(undefined).find((r) => r.key === 'fits');
    expect(fits).toMatchObject({ value: 'No' });
    expect(fits?.small).toBeUndefined();
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')?.attention).toBe('The part cannot hang with no hooks. Add at least one.');
    expect(stepDone('hooks', store.get())).toBe(false);
    expect(flowView(store.get()).active).toBe('hooks');
    // The download has nothing to send.
    await controller.exportFile();
    expect(client.count('export.encode')).toBe(0);
    expect(hookEditorOf(controller).hookHistoryLabels().undo).toBe('Undo: remove all added hooks');
    void hookEditorOf(controller).undoHooks();
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2');
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: 'Redo: remove all added hooks' });
    await flush();
    // Owner decision 17: the answer was given for the hooks as they were; an edit, and its undo, leave Hooks asking.
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')?.attention).toBeNull();
    expect(stepDone('hooks', store.get())).toBe(false);
    controller.confirmHooks();
    expect(stepDone('hooks', store.get())).toBe(true);
  });

  it('a red hook: not built, the primary waits, the flow’s Hooks step has the sentence; the nearest-hole fix clears it', async () => {
    const { store, client, controller } = await picked();
    controller.confirmHooks();
    const builds = client.applied.length;
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client, { item: 4, reason: 'hollow', nearest: [0, 0] });
    expect(client.applied).toHaveLength(builds);
    expect(store.get().place?.build).toBeNull();
    const view = editView(store.get());
    const line = 'This hook is over a hollow in the back, so it would not be attached.';
    expect(view).toMatchObject({ blocked: true, reason: line, checked: true });
    const red = view?.hooks.find((h) => h.severity === 'error');
    expect(red).toMatchObject({ site: [1, 0], status: 'hollow', line, nearest: { site: [0, 0] }, user: true });
    expect(view?.red).toBe(red?.n);
    expect(editSummary(store.get(), view as NonNullable<typeof view>)).toMatchObject({ primary: 'Fix the red hook first', blocked: true, name: 'Top and bottom hooks, edited' });
    const hooksStep = flowView(store.get()).steps.find((s) => s.id === 'hooks');
    expect(hooksStep).toMatchObject({ attention: line, status: 'active' });
    // Review's own guards: no build to download, and a Build again builds nothing while the hook is red.
    await controller.exportFile();
    await controller.retry();
    await flush();
    expect(client.applied).toHaveLength(builds);
    expect(client.count('export.encode')).toBe(0);
    // The view's marks: the red hook, and its nearest good hole.
    const marks = holeMarks(view as NonNullable<typeof view>, store.get().mount as MountContext, () => '', '');
    expect(marks.marks.find((m) => m.state === 'red')).toMatchObject({ site: [1, 0], kind: 'hook' });
    expect(marks.marks.filter((m) => m.nearest)).toMatchObject([{ site: [0, 0], kind: 'free' }]);
    void hookEditorOf(controller).fixHook([1, 0]);
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 0,0u');
    expect(hookEditorOf(controller).hookHistoryLabels().undo).toBe('Undo: move hook');
    await derived(client);
    expect(editView(store.get())).toMatchObject({ blocked: false, reason: null });
    expect(client.applied).toHaveLength(builds + 1);
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')?.attention).toBeNull();
    // The fix is an edit: it answers nothing (owner decision 17). The step's own primary does.
    expect(stepDone('hooks', store.get())).toBe(false);
    expect(flowView(store.get()).active).toBe('hooks');
    controller.confirmHooks();
    expect(stepDone('hooks', store.get())).toBe(true);
  });

  it('the engine\'s drawing answering over the edit\'s: the edit is drawn and built again, never left unready', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([0, 0]);
    await derived(client);
    const place = store.get().place;
    if (!place?.preview) throw new Error('not drawn');
    expect(place.build).toMatchObject({ ok: true });
    const builds = client.applied.length;
    const draws = client.count('build.preview');
    // A late answer of the layout's own preview (select, after a pick from the comparison).
    store.set({ place: { ...place, preview: { id: 's1', mesh: place.preview.mesh }, build: null } });
    await flush();
    expect(client.count('build.preview')).toBe(draws + 1);
    expect((client.last('build.preview').args.placement as Placement).items).toHaveLength(5);
    client.last('build.preview').resolve(preview(3));
    await flush();
    expect(store.get().place?.preview?.id).toMatch(/^s1\+edit/);
    expect(client.applied).toHaveLength(builds + 1);
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(5);
    expect(store.get().place?.build).toMatchObject({ ok: true });
  });

  it('only the latest edit is drawn and built: an earlier check that answers late is dropped', async () => {
    const { store, client, controller } = await picked();
    const builds = client.applied.length;
    void hookEditorOf(controller).addHook([1, 0]);
    await flush();
    const first = client.last('place.check');
    void hookEditorOf(controller).addHook([-1, 0]);
    await flush();
    const second = client.last('place.check');
    expect(second).not.toBe(first);
    first.resolve(checkOf(first.args.placement as Placement, { item: 4, reason: 'hollow' }));
    await flush();
    expect(editView(store.get())).toMatchObject({ checked: false, blocked: false });
    second.resolve(checkOf(second.args.placement as Placement));
    await flush();
    client.last('build.preview').resolve(preview(3));
    await flush();
    expect(client.applied).toHaveLength(builds + 1);
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(6);
  });

  it('a tap in the view: an empty hole gets a hook at once, a hook is selected, and Move sends it to the next hole', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).tapHole([1, 0]);
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 1,0u');
    await derived(client);
    void hookEditorOf(controller).tapHole([1, 0]);
    expect(store.get().hookEdit).toMatchObject({ selected: [1, 0], moving: false });
    expect(editView(store.get())?.hooks.find((h) => h.selected)?.site).toEqual([1, 0]);
    // A second tap unselects; selecting is no undo step.
    void hookEditorOf(controller).tapHole([1, 0]);
    expect(store.get().hookEdit?.selected).toBeNull();
    expect(hookEditorOf(controller).hookHistoryLabels().undo).toBe('Undo: add hook');
    hookEditorOf(controller).selectHook([1, 0], true);
    expect(editView(store.get())?.moving).toBe(true);
    // Another hook tapped while moving: it is the selected one now, nothing moves.
    void hookEditorOf(controller).tapHole([0, 2]);
    expect(store.get().hookEdit).toMatchObject({ selected: [0, 2], moving: false });
    hookEditorOf(controller).selectHook([1, 0], true);
    void hookEditorOf(controller).tapHole([-1, 0]);
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 -1,0u');
    expect(store.get().hookEdit).toMatchObject({ selected: null, moving: false });
    expect(hookEditorOf(controller).hookHistoryLabels().undo).toBe('Undo: move hook');
  });

  it('a selection alone edits nothing: the name, the build and the history stand', async () => {
    const { store, client, controller } = await picked();
    const builds = client.applied.length;
    const place = store.get().place;
    hookEditorOf(controller).selectHook([0, 2]);
    expect(store.get().hookEdit).toMatchObject({ selected: [0, 2] });
    expect(editGround(store.get())?.edited).toBe(false);
    expect(store.get().place).toBe(place);
    await flush();
    expect(client.applied).toHaveLength(builds);
    expect(client.count('place.check')).toBe(0);
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')?.value).toBe('Top and bottom hooks');
  });

  // Owner, 2026-12-18 (TODO GF2): the list's row pointed at lights its hook in the view.
  it('pointing at a hook from the list edits nothing, selects nothing, and lights only a hook that stands', async () => {
    const { store, client, controller } = await picked();
    const builds = client.applied.length;
    const place = store.get().place;
    const hookEdit = store.get().hookEdit;
    const editor = hookEditorOf(controller);
    editor.pointHook([0, 2]);
    expect(store.get().hookPointed).toEqual([0, 2]);
    expect(store.get().hookEdit).toBe(hookEdit);
    expect(store.get().place).toBe(place);
    // The same hook again: the store is not written.
    const before = store.get();
    editor.pointHook([0, 2]);
    expect(store.get()).toBe(before);
    const lit = (): Vec2 | null => pointedHook(editView(store.get()) as EditView, store.get().hookPointed);
    expect(lit()).toEqual([0, 2]);
    // A hole with no hook lights nothing.
    editor.pointHook([-1, 0]);
    expect(lit()).toBeNull();
    editor.pointHook(null);
    expect(store.get().hookPointed).toBeNull();
    await flush();
    expect(client.applied).toHaveLength(builds);
    expect(client.count('place.check')).toBe(0);
    expect(editor.hookHistoryLabels().undo).toBeNull();
    // An edit ends the pointing: the hook removed, then brought back by Undo, is not lit.
    editor.pointHook([0, 2]);
    void editor.removeHook([0, 2]);
    expect(store.get().hookPointed).toBeNull();
    await derived(client);
    void editor.undoHooks();
    await derived(client);
    expect(editView(store.get())?.hooks.some((h) => h.site[0] === 0 && h.site[1] === 2)).toBe(true);
    expect(lit()).toBeNull();
  });

  // TODO GF2's other half: the hook under the mouse in the view lights its row in the list.
  it('the hook under the mouse in the view is view state: written once, nothing edited or built, apart from pointing', async () => {
    const { store, client, controller } = await picked();
    const builds = client.applied.length;
    const editor = hookEditorOf(controller);
    editor.pointHook([0, 2]);
    editor.hoverHook([1, -2]);
    expect(store.get().hookHovered).toEqual([1, -2]);
    const before = store.get();
    editor.hoverHook([1, -2]);
    expect(store.get()).toBe(before);
    // Neither ends the other.
    expect(store.get().hookPointed).toEqual([0, 2]);
    editor.hoverHook(null);
    expect(store.get().hookHovered).toBeNull();
    expect(store.get().hookPointed).toEqual([0, 2]);
    await flush();
    expect(client.applied).toHaveLength(builds);
    expect(client.count('place.check')).toBe(0);
    expect(editor.hookHistoryLabels().undo).toBeNull();
  });

  it('the layouts found again on the same mount: a hand-placed hook stays where the user put it and takes the new fit', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    const again = controller.setChoice({ attach: 'fused' });
    await flush();
    expect(store.get().place).toBeNull();
    // The edit waits for the layouts.
    expect(store.get().hookEdit).not.toBeNull();
    client.last('place.suggest').resolve(result({ fitXy: 0.2 }));
    await flush();
    client.last('build.preview').resolve(preview(2));
    await again;
    await flush();
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 1,0u');
    expect(editGround(store.get())).toMatchObject({ edited: true, placement: { params: { fitXy: 0.2 } } });
    const builds = client.applied.length;
    await derived(client);
    expect(client.applied.length).toBeGreaterThan(builds);
    expect(client.applied.at(-1)?.build.placement).toMatchObject({ params: { fitXy: 0.2 }, items: [{}, {}, {}, {}, { site: [1, 0], user: true }] });
    expect(store.get().place?.build).toMatchObject({ ok: true });
    // The undo steps are still about the same holes.
    void hookEditorOf(controller).undoHooks();
    expect(store.get().hookEdit).toBeNull();
    void hookEditorOf(controller).redoHooks();
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2 1,0u');
  });

  it('an edit of removals only gives way to the fresh layout on a re-run (placement/edit.ts afterRerun), and the history is cleared', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).removeHook([1, -2]);
    await derived(client);
    const again = controller.setChoice({ attach: 'fused' });
    await flush();
    client.last('place.suggest').resolve(result({ fitXy: 0.2 }));
    await flush();
    client.last('build.preview').resolve(preview(2));
    await again;
    await flush();
    expect(store.get().hookEdit).toBeNull();
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2 1,-2');
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: null });
    expect(store.get().place?.build).toMatchObject({ ok: true });
  });

  it('a new mount or a new model: the edit goes and the history is cleared', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    expect(hookEditorOf(controller).hookHistoryLabels().undo).not.toBeNull();
    // A model update: the mount goes with the model's analysis.
    store.set({ back: null, up: null, mount: null, place: null });
    await flush();
    expect(store.get().hookEdit).toBeNull();
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: null });
    await hookEditorOf(controller).undoHooks();
    expect(store.get().hookEdit).toBeNull();
  });

  it('a pick of another layout drops the edit; the same layout picked again from the comparison keeps it', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    controller.compareAgain();
    await flush();
    // The comparison is open: nothing is picked, the edit rests.
    expect(editView(store.get())).toBeNull();
    expect(store.get().hookEdit).not.toBeNull();
    controller.previewLayout(1);
    expect(store.get().place?.preview?.id).toBe('s1');
    const builds = client.applied.length;
    void controller.pickLayout(1);
    await flush();
    // The engine's layout was on the model: the edit is drawn and built again, never the engine's.
    expect(editGround(store.get())?.edited).toBe(true);
    client.last('build.preview').resolve(preview(3));
    await flush();
    expect(store.get().place).toMatchObject({ preview: { id: expect.stringMatching(/^s1\+edit/) }, build: { ok: true } });
    expect(client.applied.slice(builds).every((b) => b.build.placement.items.length === 5)).toBe(true);
    expect(hookEditorOf(controller).hookHistoryLabels().undo).toBe('Undo: add hook');
    controller.compareAgain();
    await flush();
    void controller.pickLayout(0);
    await flush();
    expect(store.get().hookEdit).toBeNull();
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: null });
    expect(store.get()).toMatchObject({ layoutKind: 'top', place: { selected: 0, build: { ok: true } } });
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(2);
  });

  it('a selection made on one layout goes when another is picked: the new layout is not taken for an edit', async () => {
    const { store, client, controller } = await picked();
    hookEditorOf(controller).selectHook([0, 2]);
    controller.compareAgain();
    await flush();
    void controller.pickLayout(0);
    await flush();
    expect(store.get().hookEdit).toBeNull();
    expect(editGround(store.get())).toMatchObject({ edited: false });
    expect(store.get()).toMatchObject({ layoutKind: 'top', place: { selected: 0, preview: { id: 's0' }, build: { ok: true } } });
    expect(client.count('place.check')).toBe(0);
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(2);
  });

  it('a layout with room for a lock plug edited so a plug no longer fits: a warning on the hook, the lock line goes, nothing is blocked', async () => {
    const { store, client, controller } = await picked();
    // The picked layout (Top and bottom hooks) has room for a lock plug (GF14): the check is asked to look at it again.
    withRoom(store);
    const view0 = editView(store.get());
    expect(view0 && editSummary(store.get(), view0)).toBeUndefined();
    // The picked layout's line, on the hooks card and in the summary alike.
    expect(lockLineNow(store.get(), view0)).toBe(lockRoomLine(6));
    void hookEditorOf(controller).addHook([1, 2]);
    await flush();
    const check = client.last('place.check');
    expect(check.args.lock).toBe(true);
    const answer = checkOf(check.args.placement as Placement, { item: 4, reason: 'no-lock-room' });
    answer.items.forEach((c, k) => (c.lockFree = k === 4 ? 1 : 6));
    check.resolve(answer);
    await flush();
    client.last('build.preview').resolve(preview(3));
    await flush();
    const view = editView(store.get());
    expect(view).toMatchObject({ blocked: false, red: null, reason: null });
    expect(view?.hooks.find((h) => h.severity === 'warn')).toMatchObject({ site: [1, 2], line: 'No room is left for a lock plug above this hook, so the part can lift off.', nearest: null });
    const summary = editSummary(store.get(), view as NonNullable<typeof view>);
    expect(summary).toMatchObject({ lockLine: null, primary: null, blocked: false });
    expect(lockLineNow(store.get(), view)).toBeNull();
    expect(Object.fromEntries((summary?.rows(undefined) ?? []).map((r) => [r.key, r.value]))).toMatchObject({ lifts: 'Yes', pieces: '1' });
    expect(store.get().place?.build).toMatchObject({ ok: true });
    expect(flowView(store.get()).steps.find((st) => st.id === 'hooks')?.attention).toBeNull();
    // The part downloads as edited.
    expect(editGround(store.get())?.edited).toBe(true);
    // Undo: the room is back, as the layout was picked, and so is its line.
    void hookEditorOf(controller).undoHooks();
    expect(editGround(store.get())?.edited).toBe(false);
    expect(lockLineNow(store.get(), editView(store.get()))).toBe(lockRoomLine(6));
  });

  it('lockLineNow (GF14): the line of the layout as it stands; while its check has not answered, the picked one; none without room', async () => {
    const { store, client, controller } = await picked();
    // No room on the picked layout: no line, edited or not.
    expect(lockLineNow(store.get(), editView(store.get()))).toBeNull();
    withRoom(store);
    void hookEditorOf(controller).addHook([1, 0]);
    // Edited, its check on the way: the picked layout's line (it does not flicker).
    expect(editGround(store.get())?.edited).toBe(true);
    expect(lockLineNow(store.get(), editView(store.get()))).toBe(lockRoomLine(6));
    await flush();
    // Answered: the smallest free length of the top hooks as they stand.
    const check = client.last('place.check');
    const answer = checkOf(check.args.placement as Placement);
    answer.items.forEach((c, k) => {
      if (k < 2) c.lockFree = k === 0 ? 5.6 : 6;
    });
    check.resolve(answer);
    await flush();
    expect(lockLineNow(store.get(), editView(store.get()))).toBe(lockRoomLine(5.6));
    expect(lockLineNow(store.get(), editView(store.get()))).toBe('Room for a lock plug: about 5.5 mm is free above each top hook.');
    // No edit view (none is drawn outside `ready`): the picked layout's line.
    expect(lockLineNow(store.get(), null)).toBe(lockRoomLine(6));
  });

  it('lockLineNow: an edit loses the room when any hook’s reasons hold no-lock-room, whatever its first, or when no top hook is left (plan check 2)', async () => {
    const { store } = await picked();
    withRoom(store);
    const s0 = store.get();
    const pick = editGround(s0)?.picked as Suggestion;
    const mount0 = s0.mount as MountContext;
    const edited = (placement: Placement): AppState => ({ ...s0, hookEdit: { placement, selected: null, moving: false } });
    // A top hook short of room that is also too near the edge: its status is `edge`, `no-lock-room` only in its reasons.
    const near: Placement = { ...pick.placement, items: [...pick.placement.items, { site: [1, 2], role: 'primary', user: true }] };
    const nearCheck = checkOf(near, { item: 4, reason: 'edge', nearest: null });
    nearCheck.items.forEach((c, k) => {
      if (k === 0 || k === 1) c.lockFree = 6;
    });
    nearCheck.items[4] = { ...(nearCheck.items[4] as ItemCheck), reasons: ['edge', 'no-lock-room'], lockFree: 1.0 };
    recordCheck(near, mount0, nearCheck);
    const s1 = edited(near);
    const v1 = editView(s1) as EditView;
    expect(v1.hooks.find((h) => h.site[0] === 1 && h.site[1] === 2)?.status).toBe('edge');
    expect(editSummary(s1, v1)?.lockLine).toBeNull();
    expect(lockLineNow(s1, v1)).toBeNull();
    // Every hook removed, the tabs left: no checked item carries a free length. Never "about 0.0 mm".
    const tabs: Placement = { ...pick.placement, items: [{ site: [0, -2], role: 'secondary', user: true }, { site: [1, -2], role: 'secondary', user: true }] };
    const tabsCheck: PlacementCheck = { ...checkOf(tabs), issues: ['no-primary'], buildable: false, ok: false };
    recordCheck(tabs, mount0, tabsCheck);
    const s2 = edited(tabs);
    const v2 = editView(s2) as EditView;
    expect(v2.hooks).toHaveLength(2);
    expect(editSummary(s2, v2)?.lockLine).toBeNull();
    expect(lockLineNow(s2, v2)).toBeNull();
  });

  it('the summary rows follow the edit: without the lower hooks it can swing', async () => {
    const { store, client, controller } = await picked();
    const rows = (): Record<string, string> => {
      const view = editView(store.get());
      const summary = view && editSummary(store.get(), view);
      return Object.fromEntries((summary?.rows(undefined) ?? []).map((r) => [r.key, r.value]));
    };
    void hookEditorOf(controller).removeHook([0, -2]);
    await derived(client);
    expect(rows()).toMatchObject({ swings: 'Steady', fits: 'Yes' });
    void hookEditorOf(controller).removeHook([1, -2]);
    await derived(client);
    expect(rows()).toMatchObject({ swings: 'Can swing', lifts: 'Yes', pieces: '1' });
    void hookEditorOf(controller).removeHook([0, 2]);
    await derived(client);
    expect(rows()).toMatchObject({ swings: 'Swings: one hook' });
  });
  it('Spacing (owner decision 19): the edit is drawn and built at the Spacing set, again when it moves, and a wide edit carries the warning the comparison shows', async () => {
    const { store, client, controller } = await picked(0);
    const rows = (): Record<string, { value: string; small?: string }> => {
      const view = editView(store.get());
      const summary = view && editSummary(store.get(), view);
      return Object.fromEntries((summary?.rows(undefined) ?? []).map((r) => [r.key, r]));
    };
    // The picked top hooks are 40 mm apart: no warning. A hook added four holes on makes the outer ones 160 mm apart
    // (at the 4.6 mm hook's 0.4 mm of play, owner decision 30, 120 mm apart no longer warns).
    expect(spreadOf(store.get().place?.result.suggestions[0]?.placement as Placement, 0)).toBeNull();
    void hookEditorOf(controller).addHook([3, 2]);
    await derived(client);
    const edited = editGround(store.get())?.placement as Placement;
    const warning = spreadOf(edited, 0);
    expect(warning).toMatch(/^Hooks 160 mm apart: /);
    expect(rows().fits).toMatchObject({ value: 'Yes', small: warning });
    expect(client.last('build.preview').args.placement?.params.spacing).toBeUndefined();
    // Spacing set: the same hooks drawn and built again with it; nothing of the edit moves, and no undo step is made.
    const draws = client.count('build.preview');
    const builds = client.applied.length;
    const spaced = controller.setSpacing(0.3);
    expect(store.get().place?.build).toBeNull();
    expect(editReady(store.get())).toBe(false);
    await flush();
    expect(client.count('build.preview')).toBe(draws + 1);
    expect(client.last('build.preview').args.placement).toMatchObject({ params: { spacing: 0.3 }, items: [{}, {}, { site: [3, 2], user: true }] });
    client.last('build.preview').resolve(preview(3));
    await spaced;
    await flush();
    expect(client.applied).toHaveLength(builds + 1);
    expect(client.applied.at(-1)?.build.placement).toMatchObject({ params: { spacing: 0.3 }, items: [{}, {}, { site: [3, 2], user: true }] });
    expect(editReady(store.get())).toBe(true);
    expect(sites(store.get())).toBe('-1,2 0,2 3,2u');
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: 'Undo: add hook', redo: null });
    // Undo after the Spacing change: the engine's layout, drawn and built at the Spacing set.
    void hookEditorOf(controller).undoHooks();
    await flush();
    if (client.count('build.preview') > draws + 1) client.last('build.preview').resolve(preview(1));
    await flush();
    expect(client.applied.at(-1)?.build.placement).toMatchObject({ params: { spacing: 0.3 } });
    expect(client.applied.at(-1)?.build.placement.items).toHaveLength(2);
  });

  it('an edit after Hooks was answered asks Hooks again, and every later step with it (owner decision 17); undo answers nothing', async () => {
    const { store, client, controller } = await picked();
    controller.confirmHooks();
    controller.confirmFit();
    controller.confirmPrint();
    expect(flowView(store.get()).active).toBe('review');
    // A selection is no edit: the answers stand.
    hookEditorOf(controller).selectHook([0, 2]);
    expect(flowView(store.get()).active).toBe('review');
    void hookEditorOf(controller).addHook([1, 0]);
    expect(store.get().flow.answered).toEqual({ board: true, model: true, side: true, use: true });
    expect(flowView(store.get()).active).toBe('hooks');
    await derived(client);
    expect(flowView(store.get()).active).toBe('hooks');
    void hookEditorOf(controller).undoHooks();
    await flush();
    expect(flowView(store.get()).active).toBe('hooks');
    // One answer, one step.
    controller.confirmHooks();
    expect(flowView(store.get()).active).toBe('fit');
  });

  it('a new fit: the kept edit is checked again; a hook that no longer passes needs attention, nothing is built and Hooks is not done', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    controller.confirmHooks();
    controller.confirmFit();
    expect(flowView(store.get()).active).toBe('print');
    const checks = client.count('place.check');
    const again = controller.setChoice({ attach: 'fused' });
    await flush();
    client.last('place.suggest').resolve(result({ fitXy: 0.2 }));
    await flush();
    client.last('build.preview').resolve(preview(2));
    await again;
    await flush();
    // The same hooks at the new fit are another placement: asked of the engine again.
    expect(client.count('place.check')).toBe(checks + 1);
    expect(client.last('place.check').args.placement).toMatchObject({ params: { fitXy: 0.2 }, items: [{}, {}, {}, {}, { site: [1, 0], user: true }] });
    const builds = client.applied.length;
    await derived(client, { item: 4, reason: 'edge', nearest: [0, 0] });
    const line = statusLine('edge', false);
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')).toMatchObject({ status: 'active', attention: line });
    expect(store.get().flow.answered.hooks).toBe(true);
    expect(stepDone('hooks', store.get())).toBe(false);
    expect(client.applied).toHaveLength(builds);
    expect(store.get().place?.build).toBeNull();
    await controller.exportFile();
    expect(client.count('export.encode')).toBe(0);
    // The fix is skadify's choice of hole: the status line names it (owner decision 20), until the next edit.
    expect(hookEditorOf(controller).hookNotice()).toBeNull();
    void hookEditorOf(controller).fixHook([1, 0]);
    expect(hookEditorOf(controller).hookNotice()).toEqual({ kind: 'moved', to: [0, 0] });
    await derived(client);
    expect(flowView(store.get()).steps.find((s) => s.id === 'hooks')?.attention).toBeNull();
    // The fix changed the hooks: Hooks asks again.
    expect(flowView(store.get()).active).toBe('hooks');
    void hookEditorOf(controller).addHook([-1, 0]);
    expect(hookEditorOf(controller).hookNotice()).toBeNull();
  });

  it('an edit skadify takes away on a re-run is named (owner decision 20), and the answer given for it is taken back', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).removeHook([1, -2]);
    await derived(client);
    controller.confirmHooks();
    const again = controller.setChoice({ attach: 'fused' });
    await flush();
    client.last('place.suggest').resolve(result({ fitXy: 0.2 }));
    await flush();
    client.last('build.preview').resolve(preview(2));
    await again;
    await flush();
    expect(store.get().hookEdit).toBeNull();
    expect(hookEditorOf(controller).hookNotice()).toEqual({ kind: 'removed' });
    expect(store.get().flow.answered.hooks).toBeUndefined();
    expect(flowView(store.get()).active).toBe('hooks');
    // B6: a removal-only edit lost on the same mount is carried by the kept-answers note, so Review names it.
    expect(store.get().kept?.removedHooks).toBe(1);
    expect(flowView(store.get()).steps.find((st) => st.id === 'hooks')?.changed).toEqual(['skadify placed the hooks again, so your own changes to the hooks were removed.']);
  });

  it('the edit taken away with nothing picked any more (a new side): the line waits for the next pick, then goes with the next edit', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    // Another mount (a turn): the hooks' sites mean nothing on it. The comparison is open again.
    store.set({ mount: mount(), place: null, layoutKind: null });
    await flush();
    expect(store.get().hookEdit).toBeNull();
    expect(hookEditorOf(controller).hookNotice()).toEqual({ kind: 'removed' });
    store.set({ place: { result: result(), selected: 0, preview: null, build: null } });
    await flush();
    void controller.pickLayout(1);
    await flush();
    expect(hookEditorOf(controller).hookNotice()).toEqual({ kind: 'removed' });
    expect(hookEditorOf(controller).hookHistoryLabels()).toEqual({ undo: null, redo: null });
    // A second pick, or an edit, and it is gone.
    void hookEditorOf(controller).addHook([1, 0]);
    expect(hookEditorOf(controller).hookNotice()).toBeNull();
  });
});

describe('app/controller: a new file’s load cancelled returns to where you were (owner decision 61)', () => {
  const file = { name: 'next.stl', size: 684, arrayBuffer: async (): Promise<ArrayBuffer> => new ArrayBuffer(8) };
  /** Drops `file`, lets `meanwhile` act during the load, then cancels it as the card's Cancel does. */
  async function cancelledLoad(controller: Controller, client: FakeClient, meanwhile: () => unknown = () => {}): Promise<void> {
    const before = client.calls.length;
    const loading = controller.loadFile(file);
    await flush();
    const load = client.calls[before];
    if (!load) throw new Error('no load call');
    await meanwhile();
    await flush();
    controller.cancel();
    load.reject(new AppError('cancelled', 'Cancelled.'));
    await loading;
    await flush();
  }

  it('nothing changed meanwhile: the layouts come back as they were, an edit of removals only with them', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).removeHook([1, -2]);
    await derived(client);
    const { place, hookEdit } = store.get();
    const searches = client.count('place.suggest');
    await cancelledLoad(controller, client, () => expect(store.get().place).toBeNull());
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });
    expect(store.get().place).toBe(place);
    expect(store.get().hookEdit).toBe(hookEdit);
    expect(sites(store.get())).toBe('-1,2 0,2 0,-2');
    expect(hookEditorOf(controller).hookHistoryLabels().undo).not.toBeNull();
    // Nothing found or built again.
    expect(client.count('place.suggest')).toBe(searches);
  });

  it('a part update that fails or is cancelled (§8.2): the layouts and an edit of removals only stand, and nothing is asked again', async () => {
    for (const end of ['removal-failed', 'cancel'] as const) {
      const { store, client, controller } = await picked();
      void hookEditorOf(controller).removeHook([1, -2]);
      await derived(client);
      controller.confirmHooks();
      const { place, hookEdit, kept, flow } = store.get();
      expect(flow.answered.hooks).toBe(true);
      const searches = client.count('place.suggest');
      // The later steps' chunk replaces the model through the controller's seam, as a model update of kind 'part'.
      const update = controller.modelHost().replace(() => async (options) => {
        const result = await client.call('session.removeMount', { plane: { n: [0, -1, 0], d: 0 } }, options);
        return () => result;
      });
      expect(store.get().place).toBeNull();
      await flush();
      if (end === 'cancel') controller.cancel();
      client.last('session.removeMount').reject(new AppError(end === 'cancel' ? 'cancelled' : end, 'The cut failed.'));
      await update;
      await flush();
      expect(store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });
      expect(store.get().place).toBe(place);
      expect(store.get().hookEdit).toBe(hookEdit);
      expect(store.get().kept).toBe(kept);
      expect(store.get().flow.answered).toEqual(flow.answered);
      expect(sites(store.get())).toBe('-1,2 0,2 0,-2');
      expect(hookEditorOf(controller).hookHistoryLabels().undo).not.toBeNull();
      expect(client.count('place.suggest')).toBe(searches);
    }
  });

  it('a part update that replaces the model asks the later steps again, as every change of the model does', async () => {
    const { store, client, controller } = await picked();
    void hookEditorOf(controller).addHook([1, 0]);
    await derived(client);
    controller.confirmHooks();
    controller.openStep('hangs');
    expect(store.get()).toMatchObject({ flow: { answered: { use: true, hooks: true }, open: 'hangs' }, hookEdit: { placement: {} } });
    const next: ModelData = { ...model(), removed: { bodies: [0], plane: { n: [0, -1, 0], d: 10 } } };
    const update = controller.modelHost().replace(() => async (options) => {
      const result = await client.call('session.removeMount', { plane: { n: [0, -1, 0], d: 0 } }, options);
      return () => result;
    });
    await flush();
    client.last('session.removeMount').resolve(next);
    await update;
    await flush();
    // Nothing from Model on is answered, and the reopened step, which can no longer be reached, is closed.
    expect(store.get().flow).toEqual({ answered: { board: true }, open: null, returnTo: null });
    // The flow's note for a changed model: the use is kept, the hooks are asked again. The edit goes with the mesh it
    // stood on, and is not counted as taken away: another model starts clean (flow.ts, hookEditing.ts).
    expect(store.get().kept).toMatchObject({ after: 'model', removedHooks: 0 });
    expect(store.get().kept?.kept).toContain('use');
    expect(store.get().kept?.checked).toContain('hooks');
    expect(store.get().hookEdit).toBeNull();
    expect(hookEditorOf(controller).hookNotice()).toBeNull();
  });

  it('the spacing changed meanwhile: the layouts are found again for it, not put back', async () => {
    const { store, client, controller } = await picked();
    const { place, spacing } = store.get();
    const searches = client.count('place.suggest');
    await cancelledLoad(controller, client, () => controller.setSpacing(spacing === 100 ? 120 : 100));
    expect(store.get().spacing).not.toBe(spacing);
    expect(store.get().place).toBeNull();
    expect(client.count('place.suggest')).toBe(searches + 1);
    client.last('place.suggest').resolve(result());
    await flush();
    client.last('build.preview').resolve(preview(2));
    await flush();
    await flush();
    expect(store.get().place).not.toBe(place);
    expect(store.get().place).toMatchObject({ selected: 1, preview: { id: 's1' }, build: { ok: true } });
  });
});
