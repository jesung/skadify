import { describe, expect, it } from 'vitest';
import { Controller, FRAME_CHANGED, type GeomClient } from '../../src/app/controller';
import { createStore, initialState, selectedSuggestion, type AppState, type Phase, type Store } from '../../src/app/store';
import { frameOf } from '../../src/analysis/mountFrame';
import type { BackCandidate, ModelData, MountContext, Unit, UpCandidate, Vec2, Vec3 } from '../../src/geom/types';
import type { Suggestion, SuggestResult } from '../../src/systems/types';
import { cross } from '../../src/geom/vec';
import { LIMITS } from '../../src/io/limits';
import { RpcClient, type CallOptions, type ReplayCall, type WorkerLike } from '../../src/rpc/client';
import { AppError, type FrameRef, type GeomOps, type OpArgs, type OpName, type OpResult, type PreviewResult, type Req, type Res } from '../../src/rpc/protocol';
import { serve, type ServerPort } from '../../src/rpc/server';
import type { BuildSummary } from '../../src/build/apply';
import { createSettingsStore, SETTINGS_KEY, today, type StorageLike } from '../../src/app/settings';
import { activeStepOf, flowView, reachable, reconcile } from '../../src/app/flow';

interface RecordedCall {
  op: string;
  args: unknown;
  options: CallOptions;
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
}

/** Records each call and leaves it pending until the test settles it. */
class FakeClient implements GeomClient {
  readonly calls: RecordedCall[] = [];
  replay: (() => ReplayCall<GeomOps>[]) | null = null;
  /**
   * While true, build.apply answers SUMMARY at once and is recorded in `applied`, not `calls`: the placement tests
   * written before L5a2 see the build that now follows every drawn card without counting it. The build's tests set it
   * false and settle build.apply as any other call.
   */
  autoBuild = true;
  readonly applied: unknown[] = [];

  call<K extends OpName<GeomOps>>(op: K, args: OpArgs<GeomOps, K>, options: CallOptions = {}): Promise<OpResult<GeomOps, K>> {
    if (op === 'build.apply' && this.autoBuild) {
      this.applied.push(args);
      return Promise.resolve(SUMMARY as OpResult<GeomOps, K>);
    }
    return new Promise((resolve, reject) => {
      this.calls.push({ op, args, options, resolve: resolve as (result: unknown) => void, reject });
    });
  }

  setReplay(provider: (() => ReplayCall<GeomOps>[]) | null): void {
    this.replay = provider;
  }

  /** The nth call; fails the test if it was never made. */
  nth(n: number): RecordedCall {
    const call = this.calls[n];
    if (!call) throw new Error(`no call #${n}; ${this.calls.length} made`);
    return call;
  }
}

/** A build's summary: one solid body, 0.9 cm³ added, printed as it stands, on its side recommended. */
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
/** SUMMARY built for a print on its side: 0.4 mm narrower (§6.12, owner decision 32). */
const NARROW: BuildSummary = { ...SUMMARY, volumeAfter: 120_881, widthMargin: 0.4 };

function fakeModel(): ModelData {
  return {
    mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) },
    bodies: [{ name: 'Body 1', triStart: 0, triCount: 1, solid: false, included: true }],
    format: 'stl',
    unit: { declared: null, applied: 'mm', scaleToMm: 1, suggestion: null },
    bbox: { min: [0, 0, 0], max: [1, 1, 0] },
    volume: null,
    comM: [0.5, 0.5, 0],
    report: { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped: 0 },
    proxy: null,
    notes: [],
  };
}

/** A dropped file that counts its reads. */
function fakeFile(name: string, size = 684) {
  const buffer = new ArrayBuffer(8);
  const file = {
    name,
    size,
    buffer,
    reads: 0,
    arrayBuffer: async (): Promise<ArrayBuffer> => {
      file.reads++;
      return buffer;
    },
  };
  return file;
}

function setup(
  initial: AppState = initialState,
  save: (blob: Blob, fileName: string) => void = () => {},
): { store: Store; client: FakeClient; controller: Controller; clients: () => number } {
  const store = createStore(initial);
  const client = new FakeClient();
  let created = 0;
  const controller = new Controller(
    store,
    () => {
      created++;
      return client;
    },
    save,
  );
  return { store, client, controller, clients: () => created };
}

/** Lets every pending promise reaction run. */
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const cancelled = (): AppError => new AppError('cancelled', 'Cancelled.');
const withModel = (model: ModelData): AppState => ({ ...initialState, phase: 'ready', model, fileName: 'good.stl' });

describe('app/controller', () => {
  it('loads a file: empty, loading, ready', async () => {
    const { store, client, controller, clients } = setup();
    const phases: Phase[] = [];
    store.subscribe((state) => phases.push(state.phase));
    const file = fakeFile('slab.stl');

    const done = controller.loadFile(file);
    expect(store.get()).toMatchObject({ phase: 'loading', busy: { stage: 'read', frac: null }, error: null });
    await flush();
    const call = client.nth(0);
    expect(call.op).toBe('session.load');
    expect(call.args).toEqual({ file: file.buffer, name: 'slab.stl' });
    expect((call.args as { file: ArrayBuffer }).file).toBe(file.buffer);
    expect(call.options.transfer).toHaveLength(1);
    expect(call.options.transfer?.[0]).toBe(file.buffer);
    expect(call.options.signal?.aborted).toBe(false);
    expect(call.options.waitForAnswer).toBe(true);

    call.options.onProgress?.({ stage: 'parse', frac: null });
    expect(store.get().busy).toEqual({ stage: 'parse', frac: null });

    const model = fakeModel();
    call.resolve(model);
    await done;
    // The analysis follows in the same store update: busy never passes through null (§4.6).
    expect(store.get()).toEqual({
      ...initialState,
      phase: 'ready',
      busy: { stage: 'candidates', frac: null },
      error: null,
      model,
      fileName: 'slab.stl',
      dismissed: [],
      back: null,
      up: null,
      mount: null,
      choice: initialState.choice,
      place: null,
      exportFormat: '3mf-merged',
      orientation: 'auto',
    });
    expect(phases).toEqual(['loading', 'loading', 'ready']);
    await flush();
    expect(client.calls.map((c) => c.op)).toEqual(['session.load', 'analyze.back']);
    expect(client.nth(1).args).toEqual({});
    expect(client.nth(1).options.waitForAnswer).toBeUndefined();
    const result = { candidates: [candidateOf(6000)], confidence: 1 };
    client.nth(1).resolve(result);
    await flush();
    // The up and the frame of the back face found follow on the same signal; the store takes all three at the end.
    expect(store.get()).toMatchObject({ busy: { stage: 'up' }, back: null });
    expect(client.nth(2)).toMatchObject({ op: 'analyze.up', args: { plane: { n: [0, -1, 0], d: 10 } } });
    expect(client.nth(2).options.signal).toBe(client.nth(1).options.signal);
    // `opening` (§6.7: candidate 0 is the opening's projection) is the analysis's own word: the store keeps it with the up.
    const up = { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, opening: true as const };
    client.nth(2).resolve(up);
    await flush();
    expect(store.get()).toMatchObject({ busy: { stage: 'frame' }, back: null });
    expect(client.nth(3)).toMatchObject({ op: 'session.setFrame', args: { plane: { n: [0, -1, 0], d: 10 }, upM: [0, 0, 1], pad: null } });
    const mount = mountOf([0, -1, 0], [0, 0, 1]);
    client.nth(3).resolve(mount);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, back: { ...result, chosen: 0, picked: null }, up: { ...up, chosen: 0, rollDeg: 0 }, mount });
    expect(phases).toEqual(['loading', 'loading', 'ready', 'ready', 'ready', 'ready']);
    expect(clients()).toBe(1);
    // The replay restores the frame after the model.
    expect(client.replay?.()).toEqual([
      ['session.load', { model }],
      ['session.setFrame', { plane: mount.frame.planeM, upM: mount.frame.upM, pad: null }],
    ]);
  });

  it('shows a failure and keeps the last good model', async () => {
    const good = fakeModel();
    const { store, client, controller } = setup(withModel(good));
    const done = controller.loadFile(fakeFile('fake.f3d'));
    await flush();
    client.nth(0).reject(new AppError('f3d-archive', 'The file is a Fusion archive.'));
    await done;
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, model: good, fileName: 'good.stl' });
    expect(store.get().error?.code).toBe('f3d-archive');
    expect(store.get().model).toBe(good);
  });

  it('refuses a file over the size limit without reading or sending it', async () => {
    const { store, client, controller } = setup();
    const file = fakeFile('huge.stl', LIMITS.maxFileBytes + 1);
    await controller.loadFile(file);
    expect(file.reads).toBe(0);
    expect(client.calls).toEqual([]);
    expect(store.get()).toMatchObject({
      phase: 'error',
      error: { code: 'too-large', detail: { bytes: LIMITS.maxFileBytes + 1, limit: LIMITS.maxFileBytes } },
    });
  });

  it('reports a file the browser cannot read as parse-failed', async () => {
    const { store, client, controller } = setup();
    const file = { name: 'gone.stl', size: 10, arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')) };
    await controller.loadFile(file);
    expect(client.calls).toEqual([]);
    expect(store.get().error).toMatchObject({ code: 'parse-failed', detail: { reason: 'read' } });
  });

  it('aborts the previous load and sends the next one only after it settles', async () => {
    const { store, client, controller } = setup();
    const first = controller.loadFile(fakeFile('a.stl'));
    await flush();
    const second = controller.loadFile(fakeFile('b.stl'));
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    await flush();
    expect(client.calls).toHaveLength(1);

    const shown: AppState[] = [];
    store.subscribe((state) => shown.push(state));
    client.nth(0).reject(cancelled());
    await flush();
    expect(shown).toEqual([]);
    expect(store.get().phase).toBe('loading');
    expect(client.calls).toHaveLength(2);
    expect(client.nth(1).args).toMatchObject({ name: 'b.stl' });
    expect(client.nth(1).options.signal?.aborted).toBe(false);

    const model = fakeModel();
    client.nth(1).resolve(model);
    await Promise.all([first, second]);
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, model, fileName: 'b.stl', dismissed: [], back: null });
  });

  it("ignores a superseded load's progress", async () => {
    const { store, client, controller } = setup();
    void controller.loadFile(fakeFile('a.stl'));
    await flush();
    void controller.loadFile(fakeFile('b.stl'));
    client.nth(0).options.onProgress?.({ stage: 'parse', frac: 0.5 });
    expect(store.get().busy).toEqual({ stage: 'read', frac: null });
  });

  it("resyncs the worker's session after a superseded success and a current failure", async () => {
    const good = fakeModel();
    const { store, client, controller } = setup(withModel(good));
    const b = controller.loadFile(fakeFile('b.stl'));
    await flush();
    const c = controller.loadFile(fakeFile('c.stl'));
    client.nth(0).resolve(fakeModel());
    await flush();
    client.nth(1).reject(new AppError('parse-failed', 'Bad facet.'));
    await Promise.all([b, c]);

    expect(client.calls).toHaveLength(3);
    expect(client.nth(2).op).toBe('session.load');
    expect(client.nth(2).args).toEqual({ model: good });
    expect((client.nth(2).args as { model: ModelData }).model).toBe(good);
    expect(store.get()).toMatchObject({ phase: 'error', model: good, fileName: 'good.stl' });
  });

  it('sends no resync while the store has no model, nor after a later current success', async () => {
    const { store, client, controller } = setup();
    const b = controller.loadFile(fakeFile('b.stl'));
    await flush();
    const c = controller.loadFile(fakeFile('c.stl'));
    client.nth(0).resolve(fakeModel());
    await flush();
    client.nth(1).reject(new AppError('parse-failed', 'Bad facet.'));
    await Promise.all([b, c]);
    expect(client.calls).toHaveLength(2);
    expect(store.get()).toMatchObject({ phase: 'error', model: null });

    const d = controller.loadFile(fakeFile('d.stl'));
    await flush();
    const model = fakeModel();
    client.nth(2).resolve(model);
    await d;
    expect(client.calls).toHaveLength(3);
    expect(store.get()).toMatchObject({ phase: 'ready', model, fileName: 'd.stl' });

    const e = controller.loadFile(fakeFile('e.stl'));
    await flush();
    client.nth(3).reject(new AppError('parse-failed', 'Bad facet.'));
    await e;
    expect(client.calls).toHaveLength(4);
  });

  it("resyncs the worker's session after a superseded success and a user cancel", async () => {
    const good = fakeModel();
    const { store, client, controller } = setup(withModel(good));
    const b = controller.loadFile(fakeFile('b.stl'));
    await flush();
    const c = controller.loadFile(fakeFile('c.stl'));
    client.nth(0).resolve(fakeModel());
    await flush();
    controller.cancel();
    expect(client.nth(1).options.signal?.aborted).toBe(true);
    client.nth(1).reject(cancelled());
    await Promise.all([b, c]);

    expect(client.calls).toHaveLength(3);
    expect(client.nth(2).op).toBe('session.load');
    expect((client.nth(2).args as { model: ModelData }).model).toBe(good);
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, model: good });
  });

  it('returns to the empty state when the user cancels the first load', async () => {
    const { store, client, controller } = setup();
    const done = controller.loadFile(fakeFile('a.stl'));
    await flush();
    controller.cancel();
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    client.nth(0).reject(cancelled());
    await done;
    expect(store.get()).toEqual(initialState);
  });

  it('returns to the model loaded before when the user cancels', async () => {
    const good = fakeModel();
    const { store, client, controller } = setup(withModel(good));
    const done = controller.loadFile(fakeFile('a.stl'));
    await flush();
    controller.cancel();
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    client.nth(0).reject(cancelled());
    await done;
    expect(store.get()).toEqual(withModel(good));
    expect(client.calls).toHaveLength(1);
  });

  it('shows a cancel it did not ask for, from a respawn caused by another call', async () => {
    const good = fakeModel();
    const { store, client, controller } = setup(withModel(good));
    const done = controller.loadFile(fakeFile('a.stl'));
    await flush();
    client.nth(0).reject(cancelled());
    await done;
    expect(client.nth(0).options.signal?.aborted).toBe(false);
    expect(store.get()).toMatchObject({ phase: 'error', error: { code: 'cancelled' }, model: good, fileName: 'good.stl' });
  });

  it('reports anything else thrown as internal, and still resolves', async () => {
    const { store, client, controller } = setup();
    const done = controller.loadFile(fakeFile('a.stl'));
    await flush();
    client.nth(0).reject(new TypeError('boom'));
    await expect(done).resolves.toBeUndefined();
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, error: { code: 'internal', message: 'boom' } });
  });

  describe('the memory question', () => {
    const question = (): AppError => new AppError('too-large', 'This model may need about 5.4 GB.', { detail: { memory: 5_360_000_000, say: 'Open it anyway?', yes: 'Open anyway', no: 'Don’t open' } });
    const refusal = (): AppError => new AppError('too-large', 'This model needs about 5.4 GB.', { detail: { memory: 5_360_000_000, say: 'Export it with less detail.' } });
    /** A load of `file` answered with `error`. */
    const answered = async ({ client, controller }: ReturnType<typeof setup>, file: ReturnType<typeof fakeFile>, error: AppError): Promise<void> => {
      const done = controller.loadFile(file);
      await flush();
      client.calls.at(-1)?.reject(error);
      await done;
    };

    it('ends a load answered with the question as an error, the model before kept; Open anyway reads the file again and sends the override', async () => {
      const good = fakeModel();
      const all = setup(withModel(good));
      const { store, client, controller } = all;
      const file = fakeFile('big.glb');
      await answered(all, file, question());
      expect(store.get()).toMatchObject({ phase: 'error', busy: null, model: good, fileName: 'good.stl', error: question().toJSON() });
      expect(client.nth(0).args).toEqual({ file: file.buffer, name: 'big.glb' });
      expect(client.nth(0).args).not.toMatchObject({ anyway: true });
      expect(file.reads).toBe(1);

      controller.openAnyway();
      expect(store.get()).toMatchObject({ phase: 'loading', error: null, model: good });
      await flush();
      expect(file.reads).toBe(2);
      // session.load, the resync after its failure, then the second load.
      const again = client.calls.at(-1);
      expect(again?.op).toBe('session.load');
      expect(again?.args).toEqual({ file: file.buffer, name: 'big.glb', anyway: true });
      expect(again?.options.transfer?.[0]).toBe(file.buffer);
      // A second press has nothing to open.
      const sent = client.calls.length;
      controller.openAnyway();
      await flush();
      expect(client.calls).toHaveLength(sent);
      expect(file.reads).toBe(2);

      const model = fakeModel();
      again?.resolve(model);
      await flush();
      expect(store.get()).toMatchObject({ phase: 'ready', error: null, model, fileName: 'big.glb' });
    });

    it('lets go of the file on Don’t open, on another load and on a refusal, and asks again for the same file', async () => {
      const all = setup();
      const { store, client, controller } = all;
      const file = fakeFile('big.glb');
      const nothingSent = async (): Promise<void> => {
        const loads = (): number => client.calls.filter((c) => c.op === 'session.load').length;
        const [sent, reads] = [loads(), file.reads];
        controller.openAnyway();
        await flush();
        expect(loads()).toBe(sent);
        expect(file.reads).toBe(reads);
      };
      await nothingSent(); // no question yet

      await answered(all, file, question());
      controller.dismissError();
      expect(store.get()).toEqual(initialState);
      await nothingSent();

      // Another file's load, refused without a question.
      await answered(all, file, question());
      await answered(all, fakeFile('other.glb'), refusal());
      expect(store.get().error?.detail).not.toHaveProperty('yes');
      await nothingSent();

      // The same file again: asked again. Opened anyway, the file is let go of: an error of that load keeps none.
      await answered(all, file, question());
      controller.openAnyway();
      await flush();
      expect(client.calls.at(-1)?.args).toMatchObject({ name: 'big.glb', anyway: true });
      client.calls.at(-1)?.reject(refusal());
      await flush();
      await nothingSent();

      // Another file's load that succeeds.
      await answered(all, file, question());
      const other = controller.loadFile(fakeFile('slab.stl'));
      await flush();
      client.calls.at(-1)?.resolve(fakeModel());
      await other;
      await nothingSent();
    });

    it('keeps no file for a question answered to a load that another has superseded', async () => {
      const { store, client, controller } = setup();
      const big = fakeFile('big.glb');
      const first = controller.loadFile(big);
      await flush();
      const second = controller.loadFile(fakeFile('b.stl'));
      client.nth(0).reject(question());
      await flush();
      const model = fakeModel();
      client.nth(1).resolve(model);
      await Promise.all([first, second]);
      expect(store.get()).toMatchObject({ phase: 'ready', model, fileName: 'b.stl' });
      controller.openAnyway();
      await flush();
      expect(client.calls.filter((c) => c.op === 'session.load')).toHaveLength(2);
      expect(big.reads).toBe(1);
    });

    it('cancelling the second load ends as cancelling any load, and nothing is asked again', async () => {
      const good = fakeModel();
      const all = setup(withModel(good));
      const { store, client, controller } = all;
      const file = fakeFile('big.glb');
      await answered(all, file, question());
      controller.openAnyway();
      await flush();
      const again = client.calls.at(-1);
      controller.cancel();
      expect(again?.options.signal?.aborted).toBe(true);
      again?.reject(cancelled());
      await flush();
      expect(store.get()).toMatchObject({ phase: 'ready', error: null, model: good, fileName: 'good.stl' });
      const reads = file.reads;
      controller.openAnyway();
      await flush();
      expect(file.reads).toBe(reads);
    });

    it('a file that cannot be read a second time ends in parse-failed', async () => {
      const all = setup();
      const { store, client, controller } = all;
      const file = fakeFile('big.glb');
      await answered(all, file, question());
      file.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
      controller.openAnyway();
      await flush();
      expect(store.get()).toMatchObject({ phase: 'error', error: { code: 'parse-failed', detail: { reason: 'read' } } });
      expect(store.get().error?.detail).not.toHaveProperty('yes');
      expect(client.calls.filter((c) => c.op === 'session.load')).toHaveLength(1);
    });
  });

  it('dismissing an error returns to the model loaded before', async () => {
    const good = fakeModel();
    const { store, client, controller } = setup(withModel(good));
    const done = controller.loadFile(fakeFile('garbage.bin'));
    await flush();
    client.nth(0).reject(new AppError('unsupported-format', 'This file type is not supported.'));
    await done;
    expect(store.get().phase).toBe('error');
    controller.dismissError();
    expect(store.get()).toEqual(withModel(good));
    expect(store.get().model).toBe(good);
  });

  it('dismissing an error with no model before returns to the empty state', async () => {
    const { store, client, controller } = setup();
    const done = controller.loadFile(fakeFile('garbage.bin'));
    await flush();
    client.nth(0).reject(new AppError('unsupported-format', 'This file type is not supported.'));
    await done;
    controller.dismissError();
    expect(store.get()).toEqual(initialState);
  });

  it('dismissing has no effect while a load is in flight', async () => {
    const { store, client, controller } = setup();
    void controller.loadFile(fakeFile('a.stl'));
    await flush();
    const before = store.get();
    controller.dismissError();
    expect(store.get()).toBe(before);
    expect(client.nth(0).options.signal?.aborted).toBe(false);
  });

  it("replays the store's model after a respawn", async () => {
    const { client, controller } = setup();
    expect(controller.geom()).toBe(client);
    expect(controller.geom()).toBe(client);
    const replay = client.replay;
    if (!replay) throw new Error('no replay provider');
    expect(replay()).toEqual([]);

    const done = controller.loadFile(fakeFile('a.stl'));
    await flush();
    const model = fakeModel();
    client.nth(0).resolve(model);
    await done;
    const calls = replay();
    expect(calls).toEqual([['session.load', { model }]]);
    expect((calls[0]?.[1] as { model: ModelData }).model).toBe(model);
  });

  it("sends no resync after a respawn replayed the store's model", async () => {
    const good = fakeModel();
    const { client, controller } = setup(withModel(good));
    const b = controller.loadFile(fakeFile('b.stl'));
    await flush();
    const c = controller.loadFile(fakeFile('c.stl'));
    client.nth(0).resolve(fakeModel()); // superseded: the worker holds b
    await flush();
    expect(client.replay?.()).toEqual([['session.load', { model: good }]]); // a respawn: the worker holds good again
    client.nth(1).reject(new AppError('parse-failed', 'Bad facet.'));
    await Promise.all([b, c]);
    expect(client.calls).toHaveLength(2);
  });
});

// The real RpcClient and serve(), with a worker in this thread.

const SCALE: Record<Unit, number> = { mm: 1, cm: 10, m: 1000, inch: 25.4, micron: 0.001, foot: 304.8 };

/** A model named `name`, its bodies `${name}0`, `${name}1`, …, all included, in mm. */
function namedModel(name: string, bodies: number): ModelData {
  return {
    ...fakeModel(),
    bodies: Array.from({ length: bodies }, (_, i) => ({ name: `${name}${i}`, triStart: 0, triCount: 1, solid: true, included: true })),
  };
}

/** A place.suggest answer with `n` suggestions (ids s0…), or the too-small failure for 0. */
function suggestResultOf(n: number): SuggestResult {
  const suggestions: Suggestion[] = Array.from({ length: n }, (_, k) => ({
    id: `s${k}`,
    label: `Layout ${k}`,
    patternId: `p${k}`,
    key: `k${k}`,
    placement: { kind: 'points', systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {}, standoff: 0, t: [k, 0], items: Array.from({ length: k + 1 }, (_, i) => ({ site: [i, 0] as Vec2, role: 'primary' as const })) },
    score: 1 - k / 10,
    terms: { span: 0, lever: 0, com: 0, margin: 0, sym: 0, count: 0 },
    stability: 2,
    warnings: [],
  }));
  const failure = n === 0 ? { reason: 'too-small' as const, detail: { contactW: 6, contactH: 30, needW: 8.6, needH: 10.5 }, try: null } : null;
  return { connectorId: 'skadis.hook', attach: 'fused', suggestions, failure };
}

/** A preview mesh of `k` triangles. */
const previewOf = (k: number): PreviewResult => ({ connectors: { positions: new Float32Array(9 * k), indices: Uint32Array.from({ length: 3 * k }, (_, i) => i) }, removed: null });

/** A back-face candidate of contact area `area`, the rest fixed. */
function candidateOf(area: number): BackCandidate {
  const terms = { a: 1, h: 1, dth: 1, c: 1, f: 1, bed: 0, openMul: 1, bedMul: 1 };
  return { source: 'hull', groupId: null, plane: { n: [0, -1, 0], d: 10 }, score: 0.9, terms, fit: 3, contactArea: area, twinOf: null, padSuggested: false, reasons: ['a', 'f'] };
}

/** The up candidate +Z for a back of normal n ⟂ Z. */
function upCandidateOf(n: Vec3): UpCandidate {
  const u: Vec3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : cross(n, [1, 0, 0]);
  return { u, score: 0.4, terms: { gOpen: 0, gPrior: 1, gLow: 0, gWide: 1 } };
}

/** A mount context of the frame of n and upM at the origin, with one-cell masks. */
function mountOf(n: Vec3, upM: Vec3): MountContext {
  const mask = { x0: 0, z0: 0, cell: 1, w: 1, h: 1, data: Uint8Array.of(1) };
  return {
    frame: frameOf({ n, d: 0 }, upM, [0, 0, 0]),
    contact: mask,
    silhouette: { ...mask, data: Uint8Array.of(1) },
    contactOutline: [],
    comW: [0, 0, 0],
    volume: null,
    size: { w: 1, h: 1, depth: 1 },
    contactRect: { x0: 0, z0: 0, x1: 1, z1: 1 },
    backIsBedFace: false,
    bed: { down: [0, 0, -1], level: 0 },
    padApplied: false,
  };
}

/** "<model> <unit> <flags>", e.g. "M0 inch 10". */
const describeModel = (m: ModelData | null): string | null =>
  m && `${m.bodies[0]?.name.slice(0, -1)} ${m.unit.applied} ${m.bodies.map((b) => Number(b.included)).join('')}`;

/**
 * The geometry worker in this thread, running serve(). Its session is a ModelData; each op builds
 * the new state, checks, then assigns it, as the real session does. Answers can be held back.
 */
class FakeGeomWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<Res>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  /** Each call as received: `setUnit inch`, `setBodies [1,0]`, or the op name. */
  readonly received: string[] = [];
  /** setUnit's pace checks; with `ignoreCancel` it and analyze.back never check and always finish. */
  unitSteps = 30;
  ignoreCancel = false;
  /** setUnit never answers: an op inside a synchronous WASM call. */
  hang = false;
  /** setUnit fails with `internal`. */
  failUnit = false;
  /** smoke.manifold waits 20 timer turns, then dies as WASM does: the client respawns. */
  fatalSmoke = false;
  /** analyze.back's pace checks; each model it answered for, as describeModel writes it. */
  backSteps = 5;
  readonly analysed: string[] = [];
  /** analyze.back fails with `internal`, or never answers (inside the hull's WASM call). */
  failBack = false;
  hangBack = false;
  /** The session's mount frame (setFrame's), which the place ops must name; a load drops it. */
  frame: FrameRef | null = null;
  /** place.suggest's pace checks; it fails with `internal`; it answers with no suggestion. */
  placeSteps = 3;
  /** How many paces build.apply yields for (a cancel lands between them). */
  buildSteps = 3;
  failPlace = false;
  noFit = false;
  /** Refuse the next place op as the session does for a frame that is not its own, even when it is. */
  refuseFrame = 0;
  private held: Array<() => void> | null = null;
  private readonly port: ServerPort = {
    onmessage: null,
    postMessage: (message) => {
      const answer = (): void => {
        const copy = structuredClone(message);
        setImmediate(() => {
          if (!this.terminated) this.onmessage?.({ data: copy } as MessageEvent<Res>);
        });
      };
      if (this.held) this.held.push(answer);
      else answer();
    },
  };

  constructor(public session: ModelData | null) {
    serve<GeomOps>(this.port, {
      'session.load': async (args, ctx) => {
        this.frame = null;
        if ('model' in args) {
          this.session = args.model;
          return args.model;
        }
        const name = new TextDecoder().decode(args.file);
        await ctx.yield();
        ctx.check();
        if (name === 'bad') throw new AppError('parse-failed', 'Bad facet.');
        this.session = namedModel(name, 2);
        return this.session;
      },
      'session.setUnit': async ({ unit }, ctx) => {
        const s = this.session;
        if (!s) throw new AppError('internal', 'No model is loaded.');
        if (this.hang) return new Promise<never>(() => {});
        if (this.failUnit) throw new AppError('internal', 'boom');
        for (let i = 0; i < this.unitSteps; i++) {
          await ctx.yield();
          if (!this.ignoreCancel) ctx.check();
        }
        const next: ModelData = {
          ...s,
          mesh: { ...s.mesh, positions: new Float32Array(9).fill(SCALE[unit]) },
          unit: { ...s.unit, applied: unit, scaleToMm: SCALE[unit] },
        };
        if (!this.ignoreCancel) ctx.check();
        this.session = next;
        return next;
      },
      'session.setBodies': ({ included }, ctx) => {
        const s = this.session;
        if (!s) throw new AppError('internal', 'No model is loaded.');
        const bodies = s.bodies.map((b, i) => ({ ...b, included: included[i] ?? false }));
        const patch = { bodies, volume: included.filter(Boolean).length, comM: s.comM };
        ctx.check();
        this.session = { ...s, ...patch };
        return patch;
      },
      // One candidate whose contact area is the session's first coordinate, so a test can tell which unit was analysed.
      'analyze.back': async (_args, ctx) => {
        const s = this.session;
        if (!s) throw new AppError('internal', 'No model is loaded.');
        if (this.hangBack) return new Promise<never>(() => {});
        if (this.failBack) throw new AppError('internal', 'boom');
        for (let i = 0; i < this.backSteps; i++) {
          await ctx.yield();
          if (!this.ignoreCancel) ctx.check();
        }
        this.analysed.push(describeModel(s) ?? '');
        return { candidates: [candidateOf(s.mesh.positions[0] ?? 0)], confidence: 1 };
      },
      'analyze.up': async ({ plane }) => {
        if (!this.session) throw new AppError('internal', 'No model is loaded.');
        return { candidates: [upCandidateOf(plane.n)], confidence: 1 };
      },
      'session.setFrame': async ({ plane, upM }, ctx) => {
        if (!this.session) throw new AppError('internal', 'No model is loaded.');
        await ctx.yield();
        ctx.check();
        const mount = mountOf(plane.n, upM);
        this.frame = { plane: mount.frame.planeM, upM: mount.frame.upM };
        return mount;
      },
      'place.suggest': async ({ frame }, ctx) => {
        this.checkFrame(frame);
        for (let i = 0; i < this.placeSteps; i++) {
          await ctx.yield();
          ctx.check();
        }
        if (this.failPlace) throw new AppError('internal', 'boom');
        return this.noFit ? suggestResultOf(0) : suggestResultOf(3);
      },
      'place.check': async ({ frame }) => {
        this.checkFrame(frame);
        return { items: [], issues: [], buildable: true, ok: true };
      },
      'build.preview': async ({ frame, placement }, ctx) => {
        this.checkFrame(frame);
        await ctx.yield();
        ctx.check();
        return previewOf(placement.items.length);
      },
      'build.apply': async ({ frame, build }, ctx) => {
        this.checkFrame(frame);
        for (let i = 0; i < this.buildSteps; i++) {
          await ctx.yield();
          ctx.check();
        }
        return build.margin > 0 ? NARROW : SUMMARY;
      },
      'export.encode': async ({ frame, format, baseName }) => {
        this.checkFrame(frame);
        return { bytes: Uint8Array.of(1, 2, 3), fileName: `${baseName}.${format}`, mime: 'model/3mf' };
      },
      // The coupons are called from App, not the controller.
      'coupon.build': () => {
        throw new AppError('internal', 'Not used by the controller yet.');
      },
      // A hit on triangle 0 whenever the ray points along −X; its face is the +X side.
      'pick.ray': async ({ dirM }) => {
        if (!this.session) throw new AppError('internal', 'No model is loaded.');
        return dirM[0] < 0 ? { tri: 0, pointM: [1, 0, 0], groupId: null } : null;
      },
      'analyze.planeAt': async () => {
        if (!this.session) throw new AppError('internal', 'No model is loaded.');
        return { ...candidateOf(42), source: 'picked', plane: { n: [1, 0, 0], d: 1 } };
      },
      'probe.network': () => ({ fetchBlocked: true }),
      'smoke.manifold': async () => {
        if (!this.fatalSmoke) return { volume: 1000 };
        for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1));
        throw new WebAssembly.RuntimeError('Aborted()');
      },
    });
  }

  private checkFrame(frame: FrameRef): void {
    if (!this.session) throw new AppError('internal', 'No model is loaded.');
    const f = this.frame;
    const same = f !== null && JSON.stringify([f.plane, f.upM]) === JSON.stringify([frame.plane, frame.upM]);
    if (this.refuseFrame > 0 || !same) {
      this.refuseFrame = Math.max(0, this.refuseFrame - 1);
      throw new AppError('internal', FRAME_CHANGED);
    }
  }

  postMessage(message: Req, transfer: Transferable[]): void {
    if ('op' in message) {
      const args = message.args as { unit?: Unit; included?: boolean[] };
      this.received.push(
        message.op === 'session.setUnit'
          ? `setUnit ${args.unit}`
          : message.op === 'session.setBodies'
            ? `setBodies ${JSON.stringify(args.included?.map(Number))}`
            : message.op,
      );
    }
    const copy = structuredClone(message, { transfer });
    setImmediate(() => {
      if (!this.terminated) this.port.onmessage?.({ data: copy } as MessageEvent<Req>);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  holdAnswers(): void {
    this.held = [];
  }

  releaseAnswers(): void {
    const held = this.held ?? [];
    this.held = null;
    for (const answer of held) answer();
  }
}

const until = async (condition: () => boolean): Promise<void> => {
  for (let i = 0; !condition(); i++) {
    if (i > 5000) throw new Error('condition never held');
    await flush();
  }
};
/** A dropped file whose bytes are its text. */
const textFile = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  return { name: `${text}.stl`, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer };
};

/** The analysis's calls: back, then up and the frame for the back face found. */
const ANALYSIS_OPS = ['analyze.back', 'analyze.up', 'session.setFrame'];

/** A store holding M0 with `bodies` bodies, the real client, and one worker per spawn (the first holds M0). */
function live(bodies: number) {
  const m0 = namedModel('M0', bodies);
  const store = createStore(withModel(m0));
  const workers: FakeGeomWorker[] = [];
  const client = new RpcClient<GeomOps>(() => {
    const w = new FakeGeomWorker(workers.length === 0 ? m0 : null);
    workers.push(w);
    return w;
  });
  const options: CallOptions[] = [];
  const recording: GeomClient = {
    call: (op, args, o = {}) => {
      options.push(o);
      return client.call(op, args, o);
    },
    setReplay: (provider) => client.setReplay(provider),
  };
  const controller = new Controller(store, () => recording);
  controller.geom();
  const worker = (): FakeGeomWorker => workers[workers.length - 1] as FakeGeomWorker;
  /** The calls sent but the analysis that follows a load or an update, which 'the analysis' tests count. */
  const sent = (): string[] => workers.flatMap((w) => w.received).filter((op) => !ANALYSIS_OPS.includes(op));
  /** Every call but analyze.up and session.setFrame, which follow each analyze.back the analysis completes. */
  const sentAll = (): string[] => workers.flatMap((w) => w.received).filter((op) => op === 'analyze.back' || !ANALYSIS_OPS.includes(op));
  /** Until nothing is in flight: the update or load and the analysis after it. */
  const idle = (): Promise<void> => until(() => store.get().busy === null);
  const both = (): [string | null, string | null] => [describeModel(store.get().model), describeModel(worker().session)];
  return { store, controller, workers, worker, sent, sentAll, idle, both, options, client };
}

describe('app/controller on the real client: the race fix', () => {
  it('resyncs a worker that completed an aborted load while an earlier answer was on its way', async () => {
    const { store, controller, worker, both } = live(1);
    worker().holdAnswers();
    const smoke = controller.geom().call('smoke.manifold', {});
    const a = controller.loadFile(textFile('A'));
    await until(() => worker().session?.bodies[0]?.name === 'A0');
    const bad = controller.loadFile(textFile('bad')); // aborts A, which is not the oldest pending call
    await flush();
    worker().releaseAnswers();
    await Promise.all([smoke, a, bad]);
    await until(() => both()[1] === 'M0 mm 1');
    expect(both()).toEqual(['M0 mm 1', 'M0 mm 1']);
    expect(store.get().phase).toBe('error');
  });
});

describe('app/controller on the real client: model updates', () => {
  it('setUnit: busy update, waitForAnswer, the result and the unit answered in one store update', async () => {
    const { store, controller, sent, idle, options, both } = live(2);
    const states: AppState[] = [];
    store.subscribe((s) => states.push(s));
    const done = controller.setUnit('inch');
    expect(store.get().busy).toEqual({ stage: 'update', frac: null });
    expect(store.get().dismissed).toEqual([]);
    await done;
    expect(sent()).toEqual(['setUnit inch']);
    expect(options[0]?.waitForAnswer).toBe(true);
    expect(both()).toEqual(['M0 inch 11', 'M0 inch 11']);
    expect(states).toHaveLength(2);
    expect(states[1]).toMatchObject({ busy: { stage: 'candidates' }, dismissed: ['unit'], model: { unit: { applied: 'inch' } }, back: null });
    await idle();

    await controller.setUnit('inch'); // the applied unit: nothing sent
    expect(sent()).toEqual(['setUnit inch']);
    expect(store.get()).toMatchObject({ busy: null, dismissed: ['unit'] });
  });

  it('setUnit of the applied unit answers the unit question without a call', async () => {
    const { store, controller, sent } = live(2);
    await controller.setUnit('mm');
    expect(sent()).toEqual([]);
    expect(store.get()).toMatchObject({ busy: null, dismissed: ['unit'] });
  });

  it('does nothing outside ready, or without a model', async () => {
    const { store, controller, sent } = live(2);
    store.set({ phase: 'error' });
    const states: AppState[] = [];
    store.subscribe((s) => states.push(s));
    void controller.setUnit('inch');
    void controller.setBodyIncluded(1, false);
    expect(states).toEqual([]);
    store.set({ phase: 'loading', busy: { stage: 'read', frac: null } });
    void controller.setUnit('inch');
    expect(store.get().busy).toEqual({ stage: 'read', frac: null });
    await flush();
    expect(sent()).toEqual([]);

    const second = live(2);
    const load = second.controller.loadFile(textFile('B'));
    const unit = second.controller.setUnit('inch');
    expect(second.store.get().busy).toEqual({ stage: 'read', frac: null });
    await Promise.all([load, unit]);
    expect(second.sent()).toEqual(['session.load']);
    expect(second.both()).toEqual(['B mm 11', 'B mm 11']);
  });

  it('three quick toggles all count, each built from the store at send time (S1a)', async () => {
    const { store, controller, sent, idle, both } = live(4);
    const busy: Array<string | null> = [];
    store.subscribe((s) => busy.push(s.busy?.stage ?? null));
    await Promise.all([controller.setBodyIncluded(1, false), controller.setBodyIncluded(2, false), controller.setBodyIncluded(3, false)]);
    expect(sent()).toEqual(['setBodies [1,0,1,1]', 'setBodies [1,0,0,1]', 'setBodies [1,0,0,0]']);
    expect(both()).toEqual(['M0 mm 1000', 'M0 mm 1000']);
    // Three clicks, then three results: only the last ends the update, and the analysis follows it.
    await idle();
    expect(busy).toEqual(['update', 'update', 'update', 'update', 'update', 'candidates', 'up', 'frame', null]);
  });

  it('three toggles, the first in flight, all count (S1b)', async () => {
    const { controller, worker, both } = live(4);
    const first = controller.setBodyIncluded(1, false);
    await until(() => worker().received.length > 0);
    await Promise.all([first, controller.setBodyIncluded(2, false), controller.setBodyIncluded(3, false)]);
    expect(both()).toEqual(['M0 mm 1000', 'M0 mm 1000']);
  });

  it('a toggle after a setUnit in flight keeps the unit (S2)', async () => {
    const { controller, worker, sent, both, options } = live(2);
    const unit = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    const toggle = controller.setBodyIncluded(1, false);
    expect(options[0]?.signal?.aborted).toBe(false);
    await Promise.all([unit, toggle]);
    expect(sent()).toEqual(['setUnit inch', 'setBodies [1,0]']);
    expect(both()).toEqual(['M0 inch 10', 'M0 inch 10']);
  });

  it('a setUnit supersedes a pending setUnit only (S3a, S3c)', async () => {
    const first = live(2);
    const inch = first.controller.setUnit('inch');
    await until(() => first.worker().received.includes('setUnit inch'));
    const cm = first.controller.setUnit('cm');
    expect(first.options[0]?.signal?.aborted).toBe(true);
    await until(() => first.worker().received.includes('setUnit cm'));
    expect(first.store.get().busy).toEqual({ stage: 'update', frac: null }); // inch's cancel did not clear it
    await Promise.all([inch, cm]);
    expect(first.sent()).toEqual(['setUnit inch', 'setUnit cm']);
    expect(first.both()).toEqual(['M0 cm 11', 'M0 cm 11']);
    expect(first.store.get().dismissed).toEqual(['unit']);

    const second = live(2);
    const a = second.controller.setUnit('inch');
    await until(() => second.worker().received.includes('setUnit inch'));
    const b = second.controller.setBodyIncluded(1, false);
    const c = second.controller.setUnit('mm');
    await Promise.all([a, b, c]);
    expect(second.sent()).toEqual(['setUnit inch', 'setBodies [1,0]']);
    expect(second.both()).toEqual(['M0 mm 10', 'M0 mm 10']);
    expect(second.store.get().dismissed).toEqual(['unit']);
  });

  it('a queued setUnit superseded before it is sent is never sent (S3b)', async () => {
    const { store, controller, worker, sent, both } = live(2);
    const toggle = controller.setBodyIncluded(1, false);
    await until(() => worker().received.length > 0);
    const inch = controller.setUnit('inch');
    const cm = controller.setUnit('cm');
    await until(() => worker().received.includes('setUnit cm'));
    expect(store.get().busy).toEqual({ stage: 'update', frac: null }); // inch's skip did not clear it
    await Promise.all([toggle, inch, cm]);
    expect(sent()).toEqual(['setBodies [1,0]', 'setUnit cm']);
    expect(both()).toEqual(['M0 cm 10', 'M0 cm 10']);
  });

  it("an update superseded by a load leaves the load's busy and phase alone; a queued one is never sent (S4a)", async () => {
    const shown = (states: AppState[]): string[] => states.map((s) => `${s.phase}/${s.busy?.stage ?? '-'}`);
    const first = live(2);
    const unit = first.controller.setUnit('inch');
    await until(() => first.worker().received.includes('setUnit inch'));
    const states: AppState[] = [];
    first.store.subscribe((s) => states.push(s));
    const load = first.controller.loadFile(textFile('B'));
    expect(first.options[0]?.signal?.aborted).toBe(true);
    await Promise.all([unit, load]);
    expect(shown(states)).toEqual(['loading/read', 'ready/candidates']);
    expect(first.both()).toEqual(['B mm 11', 'B mm 11']);

    const second = live(2);
    const inch = second.controller.setUnit('inch');
    await until(() => second.worker().received.includes('setUnit inch'));
    const toggle = second.controller.setBodyIncluded(1, false);
    const states2: AppState[] = [];
    second.store.subscribe((s) => states2.push(s));
    await Promise.all([inch, toggle, second.controller.loadFile(textFile('B'))]);
    expect(shown(states2)).toEqual(['loading/read', 'ready/candidates']);
    expect(second.sent()).toEqual(['setUnit inch', 'session.load']);
    expect(second.both()).toEqual(['B mm 11', 'B mm 11']);
  });

  it('an overtaken update the worker finished, then a failed load: resync (S4b)', async () => {
    const { store, controller, worker, both } = live(2);
    worker().ignoreCancel = true;
    const unit = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    await Promise.all([unit, controller.loadFile(textFile('bad'))]);
    await until(() => both()[1] === 'M0 mm 11');
    expect(both()).toEqual(['M0 mm 11', 'M0 mm 11']);
    expect(store.get().phase).toBe('error');
  });

  it('setBodyIncluded merges the patch: the mesh stays the same object', async () => {
    const { store, controller } = live(2);
    const mesh = store.get().model?.mesh;
    await controller.setBodyIncluded(1, false);
    expect(store.get().model?.mesh).toBe(mesh);
    expect(store.get().model?.bodies.map((b) => b.included)).toEqual([true, false]);
    expect(store.get().model?.volume).toBe(1);
    expect(store.get().dismissed).toEqual([]); // a toggle does not answer the unit question
  });

  it('never sends a toggle that would leave no body included', async () => {
    const { store, controller, sent, idle } = live(2);
    await controller.setBodyIncluded(1, false);
    await controller.setBodyIncluded(0, false);
    await idle();
    expect(sent()).toEqual(['setBodies [1,0]']);
    expect(store.get()).toMatchObject({ busy: null, phase: 'ready' });
  });

  it('cancel() aborts every pending update (S5a)', async () => {
    const { store, controller, worker, sent, both, options } = live(3);
    const unit = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    const b1 = controller.setBodyIncluded(1, false);
    const b2 = controller.setBodyIncluded(2, false);
    controller.cancel();
    await Promise.all([unit, b1, b2]);
    expect(options.map((o) => o.signal?.aborted)).toEqual([true]);
    expect(sent()).toEqual(['setUnit inch']);
    expect(both()).toEqual(['M0 mm 111', 'M0 mm 111']);
    expect(store.get()).toMatchObject({ busy: null, phase: 'ready', dismissed: [] });
  });

  it('cancel() during a setUnit the worker finishes anyway applies its result (S5b)', async () => {
    const { store, controller, worker, both } = live(3);
    worker().ignoreCancel = true;
    const unit = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    const toggle = controller.setBodyIncluded(1, false);
    controller.cancel();
    await Promise.all([unit, toggle]);
    expect(both()).toEqual(['M0 inch 111', 'M0 inch 111']);
    expect(store.get()).toMatchObject({ busy: null, dismissed: ['unit'] });
  });

  it('a hard cancel under queued updates replays, then sends them in order (S7)', async () => {
    const { controller, worker, workers, sent, both } = live(2);
    worker().hang = true;
    const inch = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    await Promise.all([inch, controller.setBodyIncluded(1, false), controller.setUnit('cm')]);
    expect(workers).toHaveLength(2);
    expect(sent()).toEqual(['setUnit inch', 'session.load', 'setBodies [1,0]', 'setUnit cm']);
    expect(both()).toEqual(['M0 cm 10', 'M0 cm 10']);
  });

  it('cancel() during a hanging setUnit: hard cancel, replay, the queued toggle not sent (S8)', async () => {
    const { store, controller, worker, workers, sent, both } = live(2);
    worker().hang = true;
    const unit = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    const toggle = controller.setBodyIncluded(1, false);
    controller.cancel();
    await Promise.all([unit, toggle]);
    await until(() => worker().session !== null);
    expect(workers).toHaveLength(2);
    expect(sent()).toEqual(['setUnit inch', 'session.load']);
    expect(both()).toEqual(['M0 mm 11', 'M0 mm 11']);
    expect(store.get()).toMatchObject({ busy: null, phase: 'ready', dismissed: [] });
  });

  it('dismissBanner adds a banner once; a failed load keeps dismissed, the next successful load clears it', async () => {
    const { store, controller } = live(2);
    controller.dismissBanner('not-solid');
    controller.dismissBanner('not-solid');
    expect(store.get().dismissed).toEqual(['not-solid']);
    await controller.loadFile(textFile('bad'));
    expect(store.get()).toMatchObject({ phase: 'error', dismissed: ['not-solid'] });
    controller.dismissError();
    await controller.loadFile(textFile('B'));
    expect(store.get().dismissed).toEqual([]);
  });

  it('a cancelled or failed setUnit leaves the unit question open', async () => {
    const first = live(2);
    const unit = first.controller.setUnit('inch');
    await until(() => first.worker().received.includes('setUnit inch'));
    first.controller.cancel();
    await unit;
    expect(first.both()).toEqual(['M0 mm 11', 'M0 mm 11']);
    expect(first.store.get()).toMatchObject({ phase: 'ready', busy: null, dismissed: [] });

    const second = live(2);
    second.worker().failUnit = true;
    await second.controller.setUnit('inch');
    expect(second.store.get()).toMatchObject({ phase: 'error', busy: null, dismissed: [], error: { code: 'internal' } });
    expect(second.both()).toEqual(['M0 mm 11', 'M0 mm 11']);
  });

  it('a queued setUnit that cancel() aborts before it is sent leaves the unit question open', async () => {
    const { store, controller, worker, sent, both } = live(2);
    const toggle = controller.setBodyIncluded(1, false);
    await until(() => worker().received.length > 0);
    const unit = controller.setUnit('inch');
    controller.cancel();
    await Promise.all([toggle, unit]);
    expect(sent()).toEqual(['setBodies [1,0]']);
    expect(both()).toEqual(['M0 mm 10', 'M0 mm 10']);
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, dismissed: [] });
  });

  it('a queued setUnit skipped because a failure set error leaves the unit question open', async () => {
    const { store, controller, worker, sent } = live(2);
    worker().failUnit = true;
    const inch = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    const mm = controller.setUnit('mm');
    await Promise.all([inch, mm]);
    expect(sent()).toEqual(['setUnit inch']);
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, dismissed: [] });
  });

  it('Keep mm over a pending Use: setUnit mm after an inch the worker finishes anyway ends in mm, answered', async () => {
    const { store, controller, worker, sent, idle, both } = live(2);
    worker().ignoreCancel = true;
    const inch = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    const mm = controller.setUnit('mm');
    await Promise.all([inch, mm]);
    await idle();
    expect(sent()).toEqual(['setUnit inch', 'setUnit mm']);
    expect(both()).toEqual(['M0 mm 11', 'M0 mm 11']);
    expect(store.get()).toMatchObject({ busy: null, dismissed: ['unit'] });
  });

  it('a setUnit rejected cancelled by a respawn another call caused is shown', async () => {
    const { store, controller, worker, workers, both } = live(2);
    worker().fatalSmoke = true;
    const smoke = controller.geom().call('smoke.manifold', {}).catch((e: unknown) => e);
    const unit = controller.setUnit('inch');
    await Promise.all([smoke, unit]);
    await until(() => workers.length === 2 && worker().session !== null);
    expect(both()).toEqual(['M0 mm 11', 'M0 mm 11']);
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, error: { code: 'cancelled' }, dismissed: [] });
  });
});

describe('app/controller on the real client: the analysis', () => {
  it('a model update during the analysis aborts it, applies, then analyses the new model (TODO L3 sub-note 9)', async () => {
    const { store, controller, worker, sentAll, idle, options } = live(1);
    worker().backSteps = 200;
    controller.retry();
    expect(store.get().busy).toEqual({ stage: 'candidates', frac: null });
    await until(() => worker().received.includes('analyze.back'));
    const unit = controller.setUnit('inch');
    expect(options[0]?.signal?.aborted).toBe(true);
    expect(store.get().busy).toEqual({ stage: 'update', frac: null });
    await unit;
    await idle();
    expect(sentAll()).toEqual(['analyze.back', 'setUnit inch', 'analyze.back']);
    expect(worker().analysed).toEqual(['M0 inch 1']);
    expect(store.get().back?.candidates[0]?.contactArea).toBe(Math.fround(25.4));
    expect(store.get().model?.unit.applied).toBe('inch');
  });

  it('an applied update and a load clear the answer with the model they replace, then analyse the new one', async () => {
    const { store, controller, worker, sentAll, idle } = live(1);
    await controller.retry();
    const seen: Array<[string | null, number | undefined]> = [];
    store.subscribe((state) => {
      const now: [string | null, number | undefined] = [describeModel(state.model), state.back?.candidates[0]?.contactArea];
      if (JSON.stringify(seen.at(-1)) !== JSON.stringify(now)) seen.push(now);
    });
    await controller.setUnit('inch');
    await idle();
    await controller.loadFile(textFile('B'));
    await idle();
    // The fake's contact area is the first coordinate: 0 in mm, 25.4 in inch.
    expect(seen).toEqual([
      ['M0 mm 1', 0],
      ['M0 inch 1', undefined],
      ['M0 inch 1', Math.fround(25.4)],
      ['B mm 11', undefined],
      ['B mm 11', 0],
    ]);
    expect(sentAll()).toEqual(['analyze.back', 'setUnit inch', 'analyze.back', 'session.load', 'analyze.back']);
  });

  it('an answer the worker sends after its abort is not stored: only the new model is analysed into the store', async () => {
    const { store, controller, worker, idle } = live(1);
    worker().backSteps = 50;
    worker().ignoreCancel = true; // the worker finishes the analysis it is running
    controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    const areas: Array<number | undefined> = [];
    store.subscribe((state) => {
      const area = state.back?.candidates[0]?.contactArea;
      if (areas.at(-1) !== area || areas.length === 0) areas.push(area);
    });
    await controller.setUnit('inch');
    await idle();
    expect(worker().analysed).toEqual(['M0 mm 1', 'M0 inch 1']);
    expect(areas).toEqual([undefined, Math.fround(25.4)]);
  });

  it('cancel() ends the analysis without an answer and does not restart it; retry() does', async () => {
    const { store, controller, worker, sentAll, idle } = live(1);
    worker().backSteps = 200;
    controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    void controller.retry(); // nothing while the analysis is in flight
    controller.cancel();
    await idle();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, back: null, error: null });
    await flush();
    expect(sentAll()).toEqual(['analyze.back']);
    worker().backSteps = 1;
    controller.retry();
    await idle();
    expect(sentAll()).toEqual(['analyze.back', 'analyze.back']);
    expect(store.get().back).toMatchObject({ confidence: 1, chosen: 0, picked: null });
  });

  it('cancel() after the worker finished the analysis, before its answer arrives, still ends busy; retry() runs it again', async () => {
    const { store, controller, worker, sentAll } = live(1);
    worker().backSteps = 20;
    worker().ignoreCancel = true; // the worker finishes the analysis and answers it: the aborted call settles with it
    const done = controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    controller.cancel();
    await done;
    expect(worker().analysed).toEqual(['M0 mm 1']);
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, back: null, error: null });
    await controller.retry();
    expect(sentAll()).toEqual(['analyze.back', 'analyze.back']);
    expect(store.get().back).toMatchObject({ confidence: 1 });
  });

  it('a load during the analysis aborts it; only the new model is analysed', async () => {
    const { store, controller, worker, sentAll, idle, options } = live(1);
    worker().backSteps = 200;
    controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    await controller.loadFile(textFile('B'));
    expect(options[0]?.signal?.aborted).toBe(true);
    await idle();
    expect(sentAll()).toEqual(['analyze.back', 'session.load', 'analyze.back']);
    expect(worker().analysed).toEqual(['B mm 11']);
    expect(store.get()).toMatchObject({ phase: 'ready', fileName: 'B.stl', back: { confidence: 1 } });
  });

  it('a failed analysis shows its error and stops; retry() in the error clears it and runs the analysis again', async () => {
    const { store, controller, worker, sentAll, idle } = live(1);
    worker().failBack = true;
    controller.retry();
    await idle();
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, back: null, error: { code: 'internal' } });
    await flush();
    expect(sentAll()).toEqual(['analyze.back']); // stopped: nothing re-runs it
    worker().failBack = false;
    const states: Pick<AppState, 'phase' | 'error'>[] = [];
    store.subscribe((s) => states.push({ phase: s.phase, error: s.error }));
    await controller.retry();
    expect(sentAll()).toEqual(['analyze.back', 'analyze.back']);
    expect(states[0]).toEqual({ phase: 'ready', error: null }); // cleared with the analysis's start
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, back: { confidence: 1 } });
  });

  it('a cancel inside the analysis is a hard cancel: respawn, replay of the model, back stays null and busy ends', async () => {
    const { store, controller, worker, workers, sentAll, both } = live(1);
    worker().hangBack = true;
    const done = controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    controller.cancel();
    await done;
    await until(() => workers.length === 2 && worker().session !== null);
    expect(sentAll()).toEqual(['analyze.back', 'session.load']);
    expect(both()).toEqual(['M0 mm 1', 'M0 mm 1']);
    expect(store.get()).toMatchObject({ phase: 'ready', back: null, error: null });
  });

  it("a hard cancel of an update keeps main's back face: the model it belongs to is unchanged", async () => {
    const { store, controller, worker, workers, idle } = live(1);
    await controller.retry();
    const back = store.get().back;
    expect(back).not.toBeNull();
    worker().hang = true;
    const unit = controller.setUnit('inch');
    await until(() => worker().received.includes('setUnit inch'));
    controller.cancel();
    await unit;
    await until(() => workers.length === 2 && worker().session !== null);
    expect(store.get().back).toBe(back);
    expect(store.get()).toMatchObject({ busy: null, model: { unit: { applied: 'mm' } } });
  });

  it('a click on the applied unit after cancel() answers the unit question and leaves the analysis stopped', async () => {
    const { store, controller, worker, sentAll, idle } = live(1);
    worker().backSteps = 200;
    controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    controller.cancel();
    await idle();
    await controller.setUnit('mm');
    await idle();
    await flush();
    expect(sentAll()).toEqual(['analyze.back']);
    expect(store.get()).toMatchObject({ phase: 'ready', back: null, busy: null });
    expect(store.get().dismissed).toContain('unit');
  });

  it('a click on the applied unit during the analysis leaves it running', async () => {
    const { store, controller, worker, sentAll, idle, options } = live(1);
    worker().backSteps = 200;
    const busy: Array<string | null> = [];
    store.subscribe((s) => busy.push(s.busy?.stage ?? null));
    controller.retry();
    await until(() => worker().received.includes('analyze.back'));
    await controller.setUnit('mm');
    await idle();
    expect(options[0]?.signal?.aborted).toBe(false);
    expect(sentAll()).toEqual(['analyze.back']);
    expect(worker().analysed).toEqual(['M0 mm 1']);
    expect(store.get().back).toMatchObject({ confidence: 1, candidates: [{ contactArea: 0 }] });
    expect(busy).not.toContain('update');
  });
});

describe('app/controller: the up turns (MVP1)', () => {
  /** A store whose model has been analysed: back −Y, up +Z, and the frame of the two. */
  const analysed = (): AppState => ({
    ...withModel(fakeModel()),
    back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: false },
    up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mountOf([0, -1, 0], [0, 0, 1]),
  });

  it('turn sends setFrame with the rolled up and applies its answer; left is +90°, the right of that −X', async () => {
    const { store, client, controller } = setup(analysed());
    const done = controller.turn(90);
    expect(store.get().busy).toEqual({ stage: 'frame', frac: null });
    await flush();
    // Back −Y and up +Z: x_W = n × u = −X_M, which a left turn makes up.
    expect(client.nth(0)).toMatchObject({ op: 'session.setFrame', args: { plane: { n: [0, -1, 0], d: 10 }, upM: [-1, 0, 0], pad: null } });
    expect(client.nth(0).options.waitForAnswer).toBe(true);
    const mount = mountOf([0, -1, 0], [-1, 0, 0]);
    client.nth(0).resolve(mount);
    await done;
    expect(store.get()).toMatchObject({ busy: null, up: { rollDeg: 90 }, mount });
    expect(client.replay?.()[1]).toEqual(['session.setFrame', { plane: mount.frame.planeM, upM: [-1, 0, 0], pad: null }]);
    const flip = controller.turn(180);
    await flush();
    expect(client.nth(1).args).toMatchObject({ upM: [1, 0, 0] });
    client.nth(1).resolve(mountOf([0, -1, 0], [1, 0, 0]));
    await flip;
    expect(store.get().up?.rollDeg).toBe(-90);
  });

  it('a turn without a mount sends nothing; a cancelled turn changes nothing; a failed one shows its error', async () => {
    const empty = setup(withModel(fakeModel()));
    await empty.controller.turn(90);
    expect(empty.client.calls).toHaveLength(0);
    expect(empty.store.get().busy).toBeNull();

    const { store, client, controller } = setup(analysed());
    const before = store.get().mount;
    const done = controller.turn(-90);
    await flush();
    controller.cancel();
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    client.nth(0).reject(cancelled());
    await done;
    expect(store.get()).toMatchObject({ busy: null, up: { rollDeg: 0 } });
    expect(store.get().mount).toBe(before);

    const failed = controller.turn(-90);
    await flush();
    client.nth(1).reject(new AppError('internal', 'boom'));
    await failed;
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, error: { code: 'internal' }, up: { rollDeg: 0 } });
  });

  it('a turn the worker finished after a cancel is applied: the store follows the session', async () => {
    const { store, client, controller } = setup(analysed());
    const done = controller.turn(90);
    await flush();
    controller.cancel();
    const mount = mountOf([0, -1, 0], [-1, 0, 0]);
    client.nth(0).resolve(mount);
    await done;
    expect(store.get()).toMatchObject({ busy: null, up: { rollDeg: 90 }, mount });
  });

  it("a turn clicked during an update sends nothing and leaves the update's busy and the analysis after it alone", async () => {
    const { store, controller, worker, idle } = live(2);
    await controller.retry();
    await idle();
    expect(store.get().mount).not.toBeNull();
    const busy: Array<string | null> = [];
    store.subscribe((s) => busy.push(s.busy?.stage ?? null));
    const frames = (): number => worker().received.filter((op) => op === 'session.setFrame').length;
    expect(frames()).toBe(1);
    const toggle = controller.setBodyIncluded(1, false);
    const turn = controller.turn(90);
    await Promise.all([toggle, turn]);
    await idle();
    expect(busy).toEqual(['update', 'candidates', 'up', 'frame', null]);
    expect(frames()).toBe(2); // the analysis's, not the turn's
    expect(store.get().up?.rollDeg).toBe(0);
  });

  it('a click picks: pick.ray, analyze.planeAt, analyze.up and setFrame in order, applied as the picked back (MVP2)', async () => {
    const { store, client, controller } = setup(analysed());
    const done = controller.pickAt([5, 0, 0], [-1, 0, 0]);
    expect(store.get().busy).toEqual({ stage: 'candidates', frac: null });
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'pick.ray', args: { originM: [5, 0, 0], dirM: [-1, 0, 0] } });
    client.nth(0).resolve({ tri: 3, pointM: [1, 0, 0], groupId: null });
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'analyze.planeAt', args: { tri: 3, pointM: [1, 0, 0] } });
    const picked = { ...candidateOf(42), source: 'picked' as const, plane: { n: [1, 0, 0] as Vec3, d: 1 } };
    client.nth(1).resolve(picked);
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'analyze.up', args: { plane: picked.plane } });
    expect(store.get().busy?.stage).toBe('up');
    client.nth(2).resolve({ candidates: [upCandidateOf([1, 0, 0])], confidence: 1 });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'session.setFrame', args: { plane: picked.plane, upM: [0, 0, 1], pad: null } });
    expect(store.get().busy?.stage).toBe('frame');
    const mount = mountOf([1, 0, 0], [0, 0, 1]);
    client.nth(3).resolve(mount);
    await done;
    expect(store.get()).toMatchObject({ busy: null, back: { chosen: 'picked', picked, confirmed: false }, up: { chosen: 0, rollDeg: 0 }, mount });
    expect(client.replay?.()[1]).toEqual(['session.setFrame', { plane: mount.frame.planeM, upM: [0, 0, 1], pad: null }]);
  });

  it('a miss changes nothing; a cancelled pick changes nothing; a pick after a model change sends no planeAt', async () => {
    const { store, client, controller } = setup(analysed());
    const before = store.get();
    const miss = controller.pickAt([5, 0, 0], [1, 0, 0]);
    await flush();
    client.nth(0).resolve(null);
    await miss;
    expect(store.get()).toEqual({ ...before, busy: null });

    const cancelledPick = controller.pickAt([5, 0, 0], [-1, 0, 0]);
    await flush();
    controller.cancel();
    client.nth(1).reject(cancelled());
    await cancelledPick;
    expect(store.get()).toMatchObject({ busy: null, back: before.back, mount: before.mount });
    expect(client.calls).toHaveLength(2);

    // Queued behind a body toggle, the pick is aborted by it and sends nothing.
    const live2 = live(2);
    await live2.controller.retry();
    await live2.idle();
    const toggle = live2.controller.setBodyIncluded(1, false);
    const pick = live2.controller.pickAt([5, 0, 0], [-1, 0, 0]);
    await Promise.all([toggle, pick]);
    await live2.idle();
    expect(live2.worker().received).not.toContain('analyze.planeAt');
    expect(live2.store.get()).toMatchObject({ busy: null, back: { chosen: 0, confirmed: false } });
  });

  it('Looks right confirms only when nothing is in flight; a turn, a pick, Change and a model update clear it', async () => {
    const { store, client, controller } = setup(analysed());
    controller.confirm();
    expect(store.get().back?.confirmed).toBe(true);
    controller.change();
    expect(store.get().back?.confirmed).toBe(false);
    controller.confirm();
    const turn = controller.turn(90);
    // Busy: Looks right waits.
    controller.change();
    controller.confirm();
    expect(store.get().back?.confirmed).toBe(false);
    await flush();
    client.nth(0).resolve(mountOf([0, -1, 0], [-1, 0, 0]));
    await turn;
    controller.confirm();
    expect(store.get().back?.confirmed).toBe(true);
    const turned = controller.turn(-90);
    await flush();
    client.nth(1).resolve(mountOf([0, -1, 0], [0, 0, 1]));
    await turned;
    expect(store.get().back?.confirmed).toBe(false);

    const live2 = live(2);
    await live2.controller.retry();
    await live2.idle();
    live2.controller.confirm();
    expect(live2.store.get().back?.confirmed).toBe(true);
    await live2.controller.setBodyIncluded(1, false);
    await live2.idle();
    expect(live2.store.get().back).toMatchObject({ chosen: 0, confirmed: false });
  });

  it('two turns clicked in a row, or a turn during a pick, end with busy cleared', async () => {
    const { store, client, controller } = setup(analysed());
    const first = controller.turn(90);
    const second = controller.turn(90);
    expect(store.get().busy?.stage).toBe('frame');
    await flush();
    client.nth(0).resolve(mountOf([0, -1, 0], [-1, 0, 0]));
    await flush();
    expect(store.get().busy?.stage).toBe('frame');
    client.nth(1).resolve(mountOf([0, -1, 0], [0, 0, -1]));
    await Promise.all([first, second]);
    expect(store.get()).toMatchObject({ busy: null, up: { rollDeg: 180 } });

    const pick = controller.pickAt([5, 0, 0], [-1, 0, 0]);
    const turn = controller.turn(90);
    await flush();
    client.nth(2).resolve(null); // a miss
    await flush();
    client.nth(3).resolve(mountOf([0, -1, 0], [1, 0, 0]));
    await Promise.all([pick, turn]);
    expect(store.get()).toMatchObject({ busy: null, up: { rollDeg: -90 } });
  });

  it("a pick settling does not clear an analysis's busy", async () => {
    const { store, controller, worker, idle } = live(2);
    await controller.retry();
    await idle();
    const busy: Array<string | null> = [];
    store.subscribe((s) => busy.push(s.busy?.stage ?? null));
    const pick = controller.pickAt([5, 0, 0], [-1, 0, 0]);
    await until(() => worker().received.includes('analyze.planeAt'));
    const toggle = controller.setBodyIncluded(1, false);
    await pick;
    expect(store.get().busy?.stage).toBe('update');
    await toggle;
    await idle();
    expect(busy.filter((b) => b === null)).toEqual([null]);
    expect(store.get()).toMatchObject({ busy: null, back: { chosen: 0 } });
  });

  it("an update clicked during a turn keeps busy 'update' when the turn settles", async () => {
    const { store, controller, worker, idle } = live(2);
    await controller.retry();
    await idle();
    const busy: Array<string | null> = [];
    store.subscribe((s) => busy.push(s.busy?.stage ?? null));
    const turn = controller.turn(90);
    await until(() => worker().received.filter((op) => op === 'session.setFrame').length === 2);
    const toggle = controller.setBodyIncluded(1, false);
    await turn;
    expect(store.get().busy?.stage).toBe('update');
    await toggle;
    await idle();
    expect(busy[0]).toBe('frame');
    expect(busy.slice(1).filter((b) => b === null)).toEqual([null]);
    expect(store.get()).toMatchObject({ up: { rollDeg: 0 }, busy: null });
  });
});

describe('app/controller: the placement (L4b-lite)', () => {
  /** Analysed as in the turns' tests: back −Y, up +Z, the frame of the two, not yet confirmed. */
  const analysed = (): AppState => ({
    ...withModel(fakeModel()),
    back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: false },
    up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mountOf([0, -1, 0], [0, 0, 1]),
  });
  const stages = (store: Store): Array<string | null> => {
    const seen: Array<string | null> = [];
    store.subscribe((s) => {
      const b = s.busy?.stage ?? null;
      if (seen.at(-1) !== b) seen.push(b);
    });
    return seen;
  };

  it('Looks right: place.suggest on the store frame and choice, the first card previewed, one update; busy place → connectors → null', async () => {
    const { store, client, controller } = setup(analysed());
    const busy = stages(store);
    const mount = store.get().mount as MountContext;
    const done = controller.confirm();
    expect(store.get()).toMatchObject({ back: { confirmed: true }, busy: { stage: 'place' }, place: null });
    await flush();
    expect(client.nth(0)).toMatchObject({
      op: 'place.suggest',
      args: { systemId: 'skadis', connectorId: 'auto', attach: 'auto', params: {}, frame: { plane: mount.frame.planeM, upM: mount.frame.upM } },
    });
    const result = suggestResultOf(3);
    client.nth(0).resolve(result);
    await flush();
    expect(store.get().busy?.stage).toBe('connectors');
    expect(client.nth(1)).toMatchObject({ op: 'build.preview', args: { frame: { plane: mount.frame.planeM }, placement: result.suggestions[0]?.placement } });
    const mesh = previewOf(1).connectors;
    client.nth(1).resolve({ connectors: mesh, removed: null });
    await done;
    await flush();
    // The build of the drawn card follows, holding busy on (L5a2).
    expect(client.applied).toEqual([{ frame: { plane: mount.frame.planeM, upM: mount.frame.upM }, build: { placement: result.suggestions[0]?.placement, removal: null, pad: null, margin: 0 } }]);
    expect(store.get()).toMatchObject({ busy: null, place: { result, selected: 0, preview: { id: 's0', mesh }, build: { ok: true } } });
    expect(busy).toEqual([null, 'place', 'connectors', 'boolean', null]);
  });

  it('a failure result sends no preview and keeps the failure', async () => {
    const { store, client, controller } = setup(analysed());
    const done = controller.confirm();
    await flush();
    client.nth(0).resolve(suggestResultOf(0));
    await done;
    expect(client.calls).toHaveLength(1);
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 0, preview: null, result: { failure: { reason: 'too-small' } } } });
  });

  it('select shows the card chosen at once and applies its preview; a superseded preview answer is dropped, not aborted', async () => {
    const { store, client, controller } = setup(analysed());
    const done = controller.confirm();
    await flush();
    client.nth(0).resolve(suggestResultOf(3));
    await flush();
    client.nth(1).resolve(previewOf(1));
    await done;
    await flush();
    const busy = stages(store);
    const one = controller.select(1);
    expect(store.get()).toMatchObject({ busy: { stage: 'connectors' }, place: { selected: 1, preview: null } });
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'build.preview', args: { placement: { t: [1, 0] } } });
    const two = controller.select(2);
    expect(store.get().place?.selected).toBe(2);
    expect(client.nth(2).options.signal?.aborted).toBe(false);
    client.nth(2).resolve(previewOf(2));
    await one;
    expect(store.get()).toMatchObject({ busy: { stage: 'connectors' }, place: { selected: 2, preview: null } });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'build.preview', args: { placement: { t: [2, 0] } } });
    client.nth(3).resolve(previewOf(3));
    await two;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 2, preview: { id: 's2' }, build: { ok: true } } });
    expect(store.get().place?.preview?.mesh.indices.length).toBe(9);
    // Busy stays the family's from the first click to the last build; card 2's build was never sent.
    expect(busy).toEqual([null, 'connectors', 'boolean', null]);
    expect(client.applied.map((a) => (a as { build: { placement: { t: Vec2 } } }).build.placement.t)).toEqual([[0, 0], [2, 0]]);
    await controller.select(2); // already chosen: nothing
    expect(client.calls).toHaveLength(4);
  });

  it('setChoice before a model only stores it; after Looks right it re-runs place.suggest only; the same choice sends nothing', async () => {
    const empty = setup();
    await empty.controller.setChoice({ connector: 'skadis.hook' });
    expect(empty.store.get().choice).toEqual({ system: 'skadis', connector: 'skadis.hook', attach: 'auto', slotPct: 0 });
    expect(empty.client.calls).toHaveLength(0);

    const { store, client, controller } = setup(analysed());
    const first = controller.confirm();
    await flush();
    client.nth(0).resolve(suggestResultOf(3));
    await flush();
    client.nth(1).resolve(previewOf(1));
    await first;
    await flush();
    await controller.setChoice({ connector: 'auto' });
    expect(client.calls).toHaveLength(2);
    const again = controller.setChoice({ connector: 'skadis.hook' });
    expect(store.get()).toMatchObject({ place: null, busy: { stage: 'place' }, back: { confirmed: true } });
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'place.suggest', args: { connectorId: 'skadis.hook' } });
    client.nth(2).resolve(suggestResultOf(2));
    await flush();
    client.nth(3).resolve(previewOf(1));
    await again;
    await flush();
    expect(client.calls.map((c) => c.op)).toEqual(['place.suggest', 'build.preview', 'place.suggest', 'build.preview']);
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 0 } });
  });

  it('Slot fit (Multiboard): place.suggest carries its slotTolerance; a change re-runs place.suggest; the same value sends nothing', async () => {
    const { store, client, controller } = setup(analysed());
    await controller.setChoice({ system: 'multiboard', slotPct: -1 });
    const first = controller.confirm();
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'place.suggest', args: { systemId: 'multiboard', params: { slotTolerance: 0.99 } } });
    client.nth(0).resolve(suggestResultOf(2));
    await flush();
    client.nth(1).resolve(previewOf(1));
    await first;
    await flush();
    await controller.setChoice({ slotPct: -1 });
    expect(client.calls).toHaveLength(2);
    const again = controller.setChoice({ slotPct: 2.5 });
    expect(store.get()).toMatchObject({ place: null, busy: { stage: 'place' } });
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'place.suggest', args: { params: { slotTolerance: 1.025 } } });
    client.nth(2).resolve(suggestResultOf(2));
    await flush();
    client.nth(3).resolve(previewOf(1));
    await again;
    await flush();
    expect(store.get().choice.slotPct).toBe(2.5);
  });

  it('Slot fit changed twice before the layouts answer: the chosen layout is kept by its key (L1)', async () => {
    const { store, client, controller } = setup(analysed());
    await controller.setChoice({ system: 'multiboard' });
    const first = controller.confirm();
    await flush();
    client.nth(0).resolve(suggestResultOf(3));
    await flush();
    client.nth(1).resolve(previewOf(1));
    await first;
    await flush();
    const place = store.get().place;
    if (!place) throw new Error('no layouts');
    store.set({ place: { ...place, selected: 1 } });
    void controller.setChoice({ slotPct: 1 });
    const again = controller.setChoice({ slotPct: 2 });
    await flush();
    const last = client.calls.length - 1;
    expect(client.nth(last)).toMatchObject({ op: 'place.suggest' });
    client.nth(last).resolve(suggestResultOf(3));
    await flush();
    client.nth(last + 1).resolve(previewOf(1));
    await again;
    await flush();
    expect(store.get().place).toMatchObject({ selected: 1 });
  });

  it('the picked layout kind is chosen among the layouts of a new pose or board (B6); with nothing picked, or the kind gone, the first', async () => {
    const { store, client, controller } = setup(analysed());
    store.set({ layoutKind: 'k2' });
    const first = controller.confirm();
    await flush();
    client.nth(0).resolve(suggestResultOf(3));
    await flush();
    expect(client.nth(1)).toMatchObject({ op: 'build.preview' });
    client.nth(1).resolve(previewOf(1));
    await first;
    await flush();
    expect(store.get().place).toMatchObject({ selected: 2, preview: { id: 's2' } });
    // Another board, whose layouts have no such kind: its first layout.
    const again = controller.setChoice({ system: 'multiboard' });
    await flush();
    const last = client.calls.length - 1;
    expect(client.nth(last)).toMatchObject({ op: 'place.suggest' });
    client.nth(last).resolve(suggestResultOf(2));
    await flush();
    client.nth(last + 1).resolve(previewOf(1));
    await again;
    await flush();
    expect(store.get().place).toMatchObject({ selected: 0 });
    expect(store.get().layoutKind).toBe('k2');
  });

  it('Change then a turn while place.suggest is unanswered: the turn owns busy, it ends null, and Looks right works again', async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    expect(client.nth(0).op).toBe('place.suggest');
    controller.change();
    // Released at the click: the late cancelled owns nothing.
    expect(store.get()).toMatchObject({ busy: null, place: null, back: { confirmed: false } });
    expect(client.nth(0).options.signal?.aborted).toBe(true);
    const turn = controller.turn(90);
    expect(store.get().busy?.stage).toBe('frame');
    client.nth(0).reject(cancelled());
    await placing;
    expect(store.get().busy?.stage).toBe('frame');
    await flush();
    expect(client.nth(1).op).toBe('session.setFrame');
    client.nth(1).resolve(mountOf([0, -1, 0], [-1, 0, 0]));
    await turn;
    expect(store.get()).toMatchObject({ busy: null, place: null });
    const again = controller.confirm();
    expect(store.get()).toMatchObject({ back: { confirmed: true }, busy: { stage: 'place' } });
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'place.suggest', args: { frame: { upM: store.get().mount?.frame.upM } } });
    client.nth(2).resolve(suggestResultOf(1));
    await flush();
    client.nth(3).resolve(previewOf(1));
    await again;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 0 } });
  });

  it("a placement aborted by a model update leaves the update's busy, and the late answer is dropped", async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    const unit = controller.setUnit('inch');
    expect(store.get()).toMatchObject({ busy: { stage: 'update' }, place: null });
    // The worker finished before it saw the abort: the answer is dropped, and busy stays the update's.
    client.nth(0).resolve(suggestResultOf(3));
    await placing;
    expect(store.get()).toMatchObject({ busy: { stage: 'update' }, place: null });
    await flush();
    expect(client.calls.map((c) => c.op)).toEqual(['place.suggest', 'session.setUnit']);
    client.nth(1).resolve({ ...fakeModel(), unit: { declared: null, applied: 'inch', scaleToMm: 25.4, suggestion: null } });
    await unit;
    expect(store.get()).toMatchObject({ busy: { stage: 'candidates' }, back: null, mount: null, place: null });
  });

  it('a failure that answers an aborted placement is dropped, not shown', async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    controller.change();
    client.nth(0).reject(new AppError('internal', FRAME_CHANGED));
    await placing;
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: null, place: null });
    expect(client.calls).toHaveLength(1);
  });

  it('a placement answer after a load is dropped', async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    const load = controller.loadFile(fakeFile('other.stl'));
    client.nth(0).resolve(suggestResultOf(3));
    await placing;
    expect(store.get()).toMatchObject({ phase: 'loading', busy: { stage: 'read' }, place: null });
    await flush();
    client.nth(1).resolve(fakeModel());
    await load;
    expect(store.get().place).toBeNull();
  });

  it('cancel during placement leaves no layouts and busy null; retry places again', async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    controller.cancel();
    expect(store.get()).toMatchObject({ busy: null, place: null, back: { confirmed: true } });
    client.nth(0).reject(cancelled());
    await placing;
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, place: null, error: null });
    const again = controller.retry();
    expect(store.get().busy?.stage).toBe('place');
    await flush();
    client.nth(1).resolve(suggestResultOf(1));
    await flush();
    client.nth(2).resolve(previewOf(1));
    await again;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 0 } });
  });

  it('a place.suggest failure is shown; retry clears it and places', async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    client.nth(0).reject(new AppError('internal', 'boom'));
    await placing;
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, place: null, error: { message: 'boom' } });
    const again = controller.retry();
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: { stage: 'place' } });
    await flush();
    client.nth(1).resolve(suggestResultOf(0));
    await again;
    expect(store.get()).toMatchObject({ busy: null, place: { result: { failure: { reason: 'too-small' } } } });
  });

  it('a turn clicked while a placement holds busy is not left without busy, and the placement does not clear the turn\'s', async () => {
    const { store, client, controller } = setup(analysed());
    const placing = controller.confirm();
    await flush();
    // The Mount step is collapsed after Looks right; a turn reaches the controller only after Change, or from code.
    const turn = controller.turn(90);
    expect(store.get().busy?.stage).toBe('frame');
    client.nth(0).resolve(suggestResultOf(3));
    await placing;
    expect(store.get()).toMatchObject({ busy: { stage: 'frame' }, place: null });
    await flush();
    client.nth(1).resolve(mountOf([0, -1, 0], [-1, 0, 0]));
    await turn;
    expect(store.get()).toMatchObject({ busy: null, place: null, back: { confirmed: false } });
  });
});

describe('app/controller on the real client: the placement', () => {
  /** Analysed and confirmed on the fake worker. */
  async function confirmed() {
    const l = live(2);
    await l.controller.retry();
    await l.idle();
    return l;
  }

  it('places on Looks right and draws the first card', async () => {
    const { store, controller, worker, idle } = await confirmed();
    await controller.confirm();
    await idle();
    expect(worker().received.slice(-3)).toEqual(['place.suggest', 'build.preview', 'build.apply']);
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 0, preview: { id: 's0' }, build: { ok: true, summary: SUMMARY } } });
  });

  it('the frame refusal resyncs the worker and places once more; a second refusal is shown', async () => {
    const { store, controller, worker, idle } = await confirmed();
    worker().refuseFrame = 1;
    await controller.confirm();
    await idle();
    expect(worker().received.slice(-6)).toEqual(['place.suggest', 'session.load', 'session.setFrame', 'place.suggest', 'build.preview', 'build.apply']);
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, place: { selected: 0, preview: { id: 's0' } } });

    controller.change();
    worker().refuseFrame = 2;
    await controller.confirm();
    await until(() => store.get().phase === 'error');
    expect(store.get()).toMatchObject({ busy: null, place: null, error: { message: FRAME_CHANGED } });
  });

  it('a body toggle during placement aborts it; the new analysis leaves the step unconfirmed with no layouts', async () => {
    const { store, controller, worker, idle } = await confirmed();
    worker().placeSteps = 50;
    const placing = controller.confirm();
    await until(() => worker().received.at(-1) === 'place.suggest');
    await controller.setBodyIncluded(1, false);
    await placing;
    await idle();
    expect(store.get().error).toBeNull();
    expect(store.get()).toMatchObject({ busy: null, place: null, back: { confirmed: false } });
    expect(worker().received).not.toContain('build.preview');
  });
});

describe('app/controller: a chosen card left undrawn (L4b-lite check 2)', () => {
  const analysed = (): AppState => ({
    ...withModel(fakeModel()),
    back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: true },
    up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mountOf([0, -1, 0], [0, 0, 1]),
  });
  /** Layouts placed: three cards, card 1 drawn. */
  async function placed() {
    const s = setup(analysed());
    const done = s.controller.retry();
    await flush();
    s.client.nth(0).resolve(suggestResultOf(3));
    await flush();
    s.client.nth(1).resolve(previewOf(1));
    await done;
    await flush();
    return s;
  }

  it('cancel during a card preview: the card stays chosen, undrawn; choosing it again or retry draws it', async () => {
    const { store, client, controller } = await placed();
    const one = controller.select(1);
    await flush();
    controller.cancel();
    client.nth(2).reject(cancelled());
    await one;
    expect(store.get()).toMatchObject({ busy: null, phase: 'ready', place: { selected: 1, preview: null } });
    const again = controller.select(1);
    expect(store.get().busy?.stage).toBe('connectors');
    await flush();
    client.nth(3).resolve(previewOf(2));
    await again;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 1, preview: { id: 's1' } } });
    await controller.select(1); // drawn: nothing
    expect(client.calls).toHaveLength(4);

    const two = controller.select(2);
    await flush();
    client.nth(4).reject(new AppError('internal', 'boom'));
    await two;
    expect(store.get()).toMatchObject({ phase: 'error', busy: null, place: { selected: 2, preview: null } });
    const retried = controller.retry();
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: { stage: 'connectors' } });
    await flush();
    expect(client.nth(5)).toMatchObject({ op: 'build.preview', args: { placement: { t: [2, 0] } } });
    client.nth(5).resolve(previewOf(3));
    await retried;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 2, preview: { id: 's2' } } });
  });

  /** placed(), card 2 chosen, drawn and confirmed as Hooks' answer: calls 0–2. */
  async function chose2() {
    const s = await placed();
    // B3a: Hooks is answered for a picked layout only; the pick of a card not drawn yet takes the frame's select().
    const two = s.controller.pickLayout(2);
    await flush();
    s.client.nth(2).resolve(previewOf(3));
    await two;
    await flush();
    s.controller.confirmHooks();
    expect(s.store.get()).toMatchObject({ place: { selected: 2 }, flow: { answered: { hooks: true } } });
    return s;
  }

  /** retry() places again: the confirmed card 2 is chosen and drawn again, and Hooks stays answered. */
  async function placesCard2Again({ store, client, controller }: Awaited<ReturnType<typeof chose2>>, at: number) {
    const again = controller.retry();
    await flush();
    expect(client.nth(at).op).toBe('place.suggest');
    client.nth(at).resolve(suggestResultOf(3));
    await flush();
    expect(client.nth(at + 1)).toMatchObject({ op: 'build.preview', args: { placement: { t: [2, 0] } } });
    client.nth(at + 1).resolve(previewOf(3));
    await again;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 2, preview: { id: 's2' } }, flow: { answered: { hooks: true } } });
  }

  it('a failed load keeps the confirmed card: retry places it again, Hooks still answered (review item 1)', async () => {
    const s = await chose2();
    const load = s.controller.loadFile(fakeFile('bad.stl'));
    await flush();
    expect(s.client.nth(3).op).toBe('session.load');
    s.client.nth(3).reject(new AppError('parse-failed', 'Bad facet.'));
    await load;
    expect(s.store.get()).toMatchObject({ phase: 'error', place: null, back: { confirmed: true } });
    await placesCard2Again(s, 4);
  });

  it('a cancelled model update keeps the confirmed card: retry places it again, Hooks still answered (review item 1)', async () => {
    const s = await chose2();
    const update = s.controller.setUnit('inch');
    await flush();
    expect(s.client.nth(3).op).toBe('session.setUnit');
    s.controller.cancel();
    s.client.nth(3).reject(cancelled());
    await update;
    expect(s.store.get()).toMatchObject({ phase: 'ready', busy: null, place: null, back: { confirmed: true } });
    await placesCard2Again(s, 4);
  });

  // L4c1: the SKADIS board's thickness. chose2: calls 0–2; the layouts found again are calls 3 (place.suggest) and 4.
  const suggestParams = (call: { args: unknown }): Record<string, number> => (call.args as { params: Record<string, number> }).params;
  /** Answers the re-run at call `at`: three layouts again, the chosen card drawn. */
  async function found(s: Awaited<ReturnType<typeof chose2>>, at: number, done: Promise<void>) {
    await flush();
    expect(s.client.nth(at).op).toBe('place.suggest');
    s.client.nth(at).resolve(suggestResultOf(3));
    await flush();
    expect(s.client.nth(at + 1)).toMatchObject({ op: 'build.preview', args: { placement: { t: [2, 0] } } });
    s.client.nth(at + 1).resolve(previewOf(3));
    await done;
    await flush();
  }

  it('board thickness (L4c1): place.suggest carries boardT; the picked layout is chosen again by its key and Hooks stays answered; 5 sends none', async () => {
    const s = await chose2();
    const { store, client, controller } = s;
    expect(suggestParams(client.nth(0))).not.toHaveProperty('boardT');
    const set = controller.setBoardThickness(4);
    // Found again, as on a fit change: the layouts go until the answer, the answers stand.
    expect(store.get()).toMatchObject({ boardT: 4, place: null, busy: { stage: 'place' }, flow: { answered: { hooks: true } } });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'place.suggest', args: { systemId: 'skadis' } });
    expect(suggestParams(client.nth(3)).boardT).toBe(4);
    await found(s, 3, set);
    expect(store.get()).toMatchObject({ boardT: 4, busy: null, place: { selected: 2, preview: { id: 's2' } }, flow: { answered: { hooks: true } } });
    expect(selectedSuggestion(store.get().place)?.key).toBe('k2');
    // A value off the slider's step is used exactly as given (L4c2: nothing is snapped): what is stored is what is sent.
    const exact = controller.setBoardThickness(4.83);
    await flush();
    expect(store.get().boardT).toBe(4.83);
    expect(suggestParams(client.nth(5)).boardT).toBe(4.83);
    await found(s, 5, exact);
    // Back to the usual board: no boardT is sent, the engine's default builds.
    const usual = controller.setBoardThickness(5);
    expect(store.get()).toMatchObject({ boardT: null, place: null });
    await flush();
    expect(client.nth(7).op).toBe('place.suggest');
    expect(suggestParams(client.nth(7))).not.toHaveProperty('boardT');
    await found(s, 7, usual);
    expect(store.get()).toMatchObject({ boardT: null, place: { selected: 2 }, flow: { answered: { hooks: true } } });
  });

  it('board thickness under the frame’s reconcile, as App wires the store: Hooks and Fit keep their answers', async () => {
    const store = createStore(analysed(), reconcile);
    const client = new FakeClient();
    const controller = new Controller(store, () => client, () => {});
    const done = controller.retry();
    await flush();
    client.nth(0).resolve(suggestResultOf(3));
    await flush();
    client.nth(1).resolve(previewOf(1));
    await done;
    await flush();
    const two = controller.pickLayout(2);
    await flush();
    client.nth(2).resolve(previewOf(3));
    await two;
    await flush();
    controller.confirmHooks();
    controller.confirmFit();
    const answered = store.get().flow.answered;
    expect(answered).toMatchObject({ hooks: true, fit: true });
    const fit = store.get().fit;
    const set = controller.setBoardThickness(6);
    expect(store.get().flow.answered).toEqual(answered);
    await flush();
    client.nth(3).resolve(suggestResultOf(3));
    await flush();
    client.nth(4).resolve(previewOf(3));
    await set;
    await flush();
    expect(store.get()).toMatchObject({ boardT: 6, place: { selected: 2 }, layoutKind: 'k2' });
    expect(store.get().flow.answered).toEqual(answered);
    expect(store.get().fit).toBe(fit);
    expect(store.get().kept).toBeNull();
  });

  it('board thickness: the same value twice makes no call, nor does the usual thickness while none is set; a value that is not valid changes nothing (L4c2)', async () => {
    const s = await chose2();
    const { store, client, controller } = s;
    const place = store.get().place;
    await controller.setBoardThickness(5);
    // Out of range, finer than 0.01 mm, not a number: never clamped or snapped into a value, so nothing happens.
    const invalid = [45, 2.99, 8.01, 4.834, NaN, Infinity, -Infinity];
    for (const v of invalid) await controller.setBoardThickness(v);
    await flush();
    expect(client.calls).toHaveLength(3);
    expect(store.get().place).toBe(place);
    expect(store.get().boardT).toBeNull();
    await found(s, 3, controller.setBoardThickness(4));
    const calls = client.calls.length;
    const placed4 = store.get().place;
    await controller.setBoardThickness(4);
    // A value that is not valid is not the usual board either: a set thickness stays.
    for (const v of invalid) await controller.setBoardThickness(v);
    await flush();
    expect(client.calls).toHaveLength(calls);
    expect(store.get().place).toBe(placed4);
    expect(store.get().boardT).toBe(4);
  });

  // L4c2: the thickness is stored as `thickness` and put in use at start-up.
  const kept = (initial?: string) => {
    const data = new Map<string, string>(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
    const storage: StorageLike = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    return { storage, stored: () => data.get(SETTINGS_KEY) ?? null };
  };

  it('a return visit (L4c2): restoreFit puts the stored thickness in use and place.suggest carries it; nothing is written', async () => {
    const { store, client, controller } = setup(analysed());
    const record = JSON.stringify({ thickness: 4, changed: today() });
    const { storage, stored } = kept(record);
    controller.useSettings(createSettingsStore(storage, null));
    expect(store.get().boardT).toBeNull();
    controller.restoreFit();
    expect(store.get().boardT).toBe(4);
    // No fit is stored: the thickness is set in restoreFit itself, and Fit is as on a first visit.
    expect(store.get()).toMatchObject({ fit: null, remembered: { fit: false } });
    void controller.retry();
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'place.suggest', args: { systemId: 'skadis' } });
    expect(suggestParams(client.nth(0)).boardT).toBe(4);
    expect(stored()).toBe(record);
  });

  it('a return visit with a slot board chosen: the stored thickness waits, and the slot board’s search carries none', async () => {
    const { store, client, controller } = setup(analysed());
    controller.useSettings(createSettingsStore(kept(JSON.stringify({ thickness: 4, changed: today() })).storage, null));
    controller.restoreFit();
    void controller.setChoice({ system: 'multiboard' });
    await flush();
    expect(client.nth(0)).toMatchObject({ op: 'place.suggest', args: { systemId: 'multiboard' } });
    expect(suggestParams(client.nth(0))).not.toHaveProperty('boardT');
    expect(store.get().boardT).toBe(4);
  });

  it('a return visit with nothing stored, or with a thickness the codec drops: the standard board', () => {
    for (const record of [undefined, JSON.stringify({ board: 'skadis', thickness: 45, changed: today() }), JSON.stringify({ board: 'skadis', thickness: 4.834, changed: today() })]) {
      const { store, controller } = setup({ ...initialState, boardT: 4 });
      controller.useSettings(createSettingsStore(kept(record).storage, null));
      controller.restoreFit();
      expect(store.get().boardT, String(record)).toBeNull();
    }
  });

  it('Forget with no model loaded: a restored thickness goes back to the standard', () => {
    const { store, controller } = setup();
    const { storage, stored } = kept(JSON.stringify({ board: 'skadis', thickness: 4, changed: today() }));
    controller.useSettings(createSettingsStore(storage, null));
    controller.restoreBoard();
    controller.restoreFit();
    expect(store.get()).toMatchObject({ boardT: 4, remembered: { board: true } });
    expect(controller.savedKeys()).toEqual(['board', 'thickness']);
    controller.forgetSettings();
    expect(store.get().boardT).toBeNull();
    expect(stored()).toBeNull();
    expect(controller.savedKeys()).toEqual([]);
  });

  it('Forget with a model loaded: the thickness stays in use for the visit and is no longer stored', () => {
    const { store, controller } = setup(analysed());
    const { storage, stored } = kept(JSON.stringify({ board: 'skadis', thickness: 4, changed: today() }));
    controller.useSettings(createSettingsStore(storage, null));
    controller.restoreFit();
    expect(controller.savedKeys()).toContain('thickness');
    controller.forgetSettings();
    expect(store.get().boardT).toBe(4);
    expect(controller.savedKeys()).not.toContain('thickness');
    expect(stored()).toBeNull();
  });

  it('board thickness changed twice before the layouts answer: the chosen layout is kept by its key', async () => {
    const s = await chose2();
    void s.controller.setBoardThickness(4);
    const again = s.controller.setBoardThickness(3);
    await flush();
    const last = s.client.calls.length - 1;
    expect(suggestParams(s.client.nth(last)).boardT).toBe(3);
    await found(s, last, again);
    expect(s.store.get()).toMatchObject({ boardT: 3, place: { selected: 2 }, flow: { answered: { hooks: true } } });
  });

  it('board thickness on a slot board: kept for Skadis, nothing laid out again, and never sent with a slot board’s params', async () => {
    const { store, client, controller } = setup(analysed());
    const first = controller.setChoice({ system: 'multiboard' });
    await flush();
    client.nth(0).resolve(suggestResultOf(2));
    await flush();
    client.nth(1).resolve(previewOf(1));
    await first;
    await flush();
    const place = store.get().place;
    expect(place).not.toBeNull();
    await controller.setBoardThickness(4);
    await flush();
    expect(client.calls).toHaveLength(2);
    expect(store.get().boardT).toBe(4);
    expect(store.get().place).toBe(place);
    // Back on Skadis the kept thickness is the one built.
    const back = controller.setChoice({ system: 'skadis' });
    await flush();
    expect(client.nth(2)).toMatchObject({ op: 'place.suggest', args: { systemId: 'skadis' } });
    expect(suggestParams(client.nth(2)).boardT).toBe(4);
    client.nth(2).resolve(suggestResultOf(2));
    await flush();
    client.nth(3).resolve(previewOf(1));
    await back;
    // And a slot board's search never carries it.
    const slots = controller.setChoice({ system: 'opengrid' });
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'place.suggest', args: { systemId: 'opengrid' } });
    expect(suggestParams(client.nth(4))).not.toHaveProperty('boardT');
    client.nth(4).resolve(suggestResultOf(2));
    await flush();
    client.nth(5).resolve(previewOf(1));
    await slots;
  });

  it('board thickness without a confirmed side: stored, nothing sent', async () => {
    const { store, client, controller } = setup({ ...analysed(), back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: false } });
    await controller.setBoardThickness(4);
    await flush();
    expect(store.get()).toMatchObject({ boardT: 4, place: null, busy: null });
    expect(client.calls).toHaveLength(0);
  });

  it('a load cancelled after a thickness change does not put the old layouts back: they are found again for it (owner decision 61)', async () => {
    const s = await chose2();
    const { store, client, controller } = s;
    const before = store.get().place;
    const load = controller.loadFile(fakeFile('next.stl'));
    await flush();
    expect(client.nth(3).op).toBe('session.load');
    expect(store.get().place).toBeNull();
    // Set during the load: stored, and nothing is laid out while the file loads.
    await controller.setBoardThickness(4);
    await flush();
    expect(client.calls).toHaveLength(4);
    controller.cancel();
    client.nth(3).reject(cancelled());
    await load;
    expect(store.get()).toMatchObject({ phase: 'ready', boardT: 4 });
    expect(store.get().place).not.toBe(before);
    expect(store.get().place).toBeNull();
    await flush();
    const at = client.calls.findIndex((c, k) => k > 3 && c.op === 'place.suggest');
    expect(at).toBeGreaterThan(3);
    expect(suggestParams(client.nth(at)).boardT).toBe(4);
    client.nth(at).resolve(suggestResultOf(3));
    await flush();
    client.nth(at + 1).resolve(previewOf(3));
    await flush();
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 2, preview: { id: 's2' } }, flow: { answered: { hooks: true } } });
    expect(store.get().place?.result).not.toBe(before?.result);
  });

  it('a load cancelled with the thickness unchanged puts the layouts back as they were', async () => {
    const s = await chose2();
    await found(s, 3, s.controller.setBoardThickness(4));
    const before = s.store.get().place;
    const calls = s.client.calls.length;
    const load = s.controller.loadFile(fakeFile('next.stl'));
    await flush();
    s.controller.cancel();
    s.client.nth(calls).reject(cancelled());
    await load;
    await flush();
    expect(s.store.get().place).toBe(before);
    expect(s.client.calls.filter((c) => c.op === 'place.suggest')).toHaveLength(2);
  });

  it("a superseded preview's failure is not shown", async () => {
    const { store, client, controller } = await placed();
    const one = controller.select(1);
    await flush();
    const two = controller.select(2);
    client.nth(2).reject(new AppError('internal', 'boom'));
    await one;
    await flush();
    client.nth(3).resolve(previewOf(3));
    await two;
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: null, place: { selected: 2, preview: { id: 's2' } } });
  });

  it('the frame refusal of a preview resyncs and draws once more', async () => {
    const { store, client, controller } = await placed();
    const one = controller.select(1);
    await flush();
    client.nth(2).reject(new AppError('internal', FRAME_CHANGED));
    await flush();
    expect(client.calls.slice(3, 5).map((c) => c.op)).toEqual(['session.load', 'session.setFrame']);
    await flush();
    expect(client.nth(5)).toMatchObject({ op: 'build.preview', args: { placement: { t: [1, 0] } } });
    client.nth(5).resolve(previewOf(2));
    await one;
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, place: { selected: 1, preview: { id: 's1' } } });
  });
});

describe('app/controller: the build and the export (L5a2)', () => {
  const confirmed = (): AppState => ({
    ...withModel(fakeModel()),
    back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: true },
    up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mountOf([0, -1, 0], [0, 0, 1]),
  });
  /** Layouts placed (three cards, card 1 drawn) and card 1's build sent, unanswered: calls 0–2. */
  async function building(save?: (blob: Blob, fileName: string) => void) {
    const s = setup(confirmed(), save);
    s.client.autoBuild = false;
    const done = s.controller.retry();
    await flush();
    s.client.nth(0).resolve(suggestResultOf(3));
    await flush();
    s.client.nth(1).resolve(previewOf(1));
    await done;
    await flush();
    expect(s.client.nth(2)).toMatchObject({ op: 'build.apply', args: { build: { placement: { t: [0, 0] }, removal: null, pad: null, margin: 0 } } });
    expect(s.store.get()).toMatchObject({ busy: { stage: 'boolean' }, place: { selected: 0, build: null } });
    return s;
  }
  const built = async (save?: (blob: Blob, fileName: string) => void) => {
    const s = await building(save);
    s.client.nth(2).resolve(SUMMARY);
    await flush();
    expect(s.store.get()).toMatchObject({ busy: null, place: { build: { ok: true, summary: SUMMARY } } });
    return s;
  };

  it("a build's progress shows while it owns busy; a card chosen during it drops its answer and builds the new card", async () => {
    const { store, client, controller } = await building();
    client.nth(2).options.onProgress?.({ stage: 'verify', frac: null });
    expect(store.get().busy?.stage).toBe('verify');
    const one = controller.select(1);
    // Not aborted: a WASM call ends only in a hard cancel.
    expect(client.nth(2).options.signal?.aborted).toBe(false);
    expect(store.get()).toMatchObject({ busy: { stage: 'connectors' }, place: { selected: 1, build: null } });
    client.nth(2).options.onProgress?.({ stage: 'boolean', frac: null });
    expect(store.get().busy?.stage).toBe('connectors');
    client.nth(2).resolve(SUMMARY);
    await flush();
    expect(store.get()).toMatchObject({ busy: { stage: 'connectors' }, place: { selected: 1, build: null } });
    client.nth(3).resolve(previewOf(2));
    await one;
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'build.apply', args: { build: { placement: { t: [1, 0] } } } });
    expect(store.get().busy?.stage).toBe('boolean');
    client.nth(4).resolve({ ...SUMMARY, bodies: 2 });
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { selected: 1, build: { ok: true, summary: { bodies: 2 } } } });
  });

  it('a turn during a build aborts it and owns busy; the late cancelled clears nothing', async () => {
    const { store, client, controller } = await building();
    const turn = controller.turn(90);
    expect(client.nth(2).options.signal?.aborted).toBe(true);
    expect(store.get()).toMatchObject({ busy: { stage: 'frame' } });
    client.nth(2).reject(cancelled());
    await flush();
    expect(store.get().busy?.stage).toBe('frame');
    client.nth(3).resolve(mountOf([0, -1, 0], [-1, 0, 0]));
    await turn;
    expect(store.get()).toMatchObject({ busy: null, place: null, phase: 'ready' });
  });

  it('cancel() during a build leaves the card unbuilt, busy null; retry() builds it again', async () => {
    const { store, client, controller } = await building();
    controller.cancel();
    expect(store.get().busy).toBeNull();
    client.nth(2).reject(cancelled());
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, error: null, place: { selected: 0, preview: { id: 's0' }, build: null } });
    const again = controller.retry();
    expect(store.get().busy?.stage).toBe('boolean');
    await flush();
    expect(client.nth(3).op).toBe('build.apply');
    client.nth(3).resolve(SUMMARY);
    await again;
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true } } });
  });

  it("a failed build is the card's, not the strip's; retry() builds a failed card again", async () => {
    const { store, client, controller } = await building();
    client.nth(2).reject(new AppError('not-solid', 'gaps'));
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: null, place: { build: { ok: false, error: { code: 'not-solid' } } } });
    const again = controller.retry();
    expect(store.get()).toMatchObject({ busy: { stage: 'boolean' }, place: { build: null } });
    await flush();
    client.nth(3).reject(new AppError('internal', 'boom'));
    await again;
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', busy: null, place: { build: { ok: false, error: { code: 'internal' } } } });
  });

  it('the frame refusal of a build resyncs the worker and builds once more', async () => {
    const { store, client } = await building();
    client.nth(2).reject(new AppError('internal', FRAME_CHANGED));
    await flush();
    expect(client.calls.slice(3, 5).map((c) => c.op)).toEqual(['session.load', 'session.setFrame']);
    await flush();
    expect(client.nth(5).op).toBe('build.apply');
    expect(store.get().busy?.stage).toBe('boolean');
    client.nth(5).resolve(SUMMARY);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true } } });
  });

  it('exportFile sends the build, format, orientation and file name, and saves the answered bytes; busy encode then null', async () => {
    const saved: Array<{ blob: Blob; fileName: string }> = [];
    const { store, client, controller } = await built((blob, fileName) => saved.push({ blob, fileName }));
    const mount = store.get().mount as MountContext;
    controller.setExportFormat('stl');
    controller.setOrientation('original');
    expect(store.get()).toMatchObject({ exportFormat: 'stl', orientation: 'original' });
    const done = controller.exportFile();
    expect(store.get().busy?.stage).toBe('encode');
    await flush();
    expect(client.nth(3)).toMatchObject({
      op: 'export.encode',
      args: {
        frame: { plane: mount.frame.planeM, upM: mount.frame.upM },
        build: { placement: { t: [0, 0] }, removal: null, pad: null, margin: 0 },
        format: 'stl',
        orientation: 'original',
        baseName: 'good.stl',
      },
    });
    client.nth(3).resolve({ bytes: Uint8Array.of(7, 8, 9), fileName: 'good-skadis-hook.stl', mime: 'model/stl' });
    await done;
    expect(store.get().busy).toBeNull();
    expect(saved).toHaveLength(1);
    expect(saved[0]?.fileName).toBe('good-skadis-hook.stl');
    expect(saved[0]?.blob.type).toBe('model/stl');
    expect([...new Uint8Array(await (saved[0] as { blob: Blob }).blob.arrayBuffer())]).toEqual([7, 8, 9]);
  });

  it('exportFile does nothing without a build; a cancelled one saves nothing; a failure is shown', async () => {
    const saved: string[] = [];
    const s = await building((_, name) => saved.push(name));
    await s.controller.exportFile();
    expect(s.client.calls).toHaveLength(3);
    s.client.nth(2).resolve(SUMMARY);
    await flush();
    const one = s.controller.exportFile();
    await flush();
    s.controller.cancel();
    s.client.nth(3).reject(cancelled());
    await one;
    expect(s.store.get()).toMatchObject({ phase: 'ready', busy: null, error: null });
    const two = s.controller.exportFile();
    await flush();
    s.client.nth(4).reject(new AppError('internal', 'boom'));
    await two;
    expect(s.store.get()).toMatchObject({ phase: 'error', busy: null, error: { message: 'boom' } });
    expect(saved).toEqual([]);
  });

  it('a position that narrows the hooks (owner decision 32): the card is built again for it, 0.4 mm narrower; Download sends that build’s own request; back at the set width it is built again', async () => {
    const { store, client, controller } = await built();
    // As it hangs leaves the hooks at the set width: the build stands, and no call is made.
    controller.setOrientation('as-hung');
    expect(client.calls).toHaveLength(3);
    expect(store.get().place?.build).toMatchObject({ ok: true, summary: SUMMARY });
    controller.setOrientation('on-side');
    expect(store.get()).toMatchObject({ orientation: 'on-side', busy: { stage: 'boolean' }, place: { build: null } });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0.4, orientation: 'on-side' } } });
    client.nth(3).resolve(NARROW);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true, summary: NARROW } } });
    controller.setOrientation('on-side');
    expect(client.calls).toHaveLength(4);
    const done = controller.exportFile();
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'export.encode', args: { build: { margin: 0.4, orientation: 'on-side' }, orientation: 'on-side' } });
    client.nth(4).resolve({ bytes: Uint8Array.of(1), fileName: 'good-skadis-hook.3mf', mime: 'model/3mf' });
    await done;
    controller.setOrientation('original');
    await flush();
    expect(client.nth(5)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0 } } });
    expect((client.nth(5).args as { build: object }).build).not.toHaveProperty('orientation');
    client.nth(5).resolve(SUMMARY);
    await flush();
    expect(store.get()).toMatchObject({ orientation: 'original', busy: null, place: { build: { ok: true, summary: SUMMARY } } });
    // A build at the set width names no position: Download writes it in any that leaves the hooks at that width.
    const plain = controller.exportFile();
    await flush();
    expect((client.nth(6).args as { build: object }).build).not.toHaveProperty('orientation');
    client.nth(6).resolve({ bytes: Uint8Array.of(1), fileName: 'good-skadis-hook.3mf', mime: 'model/3mf' });
    await plain;
  });

  it('printed sideways with supports (owner, 2027-01-01): the card is built again 0.4 mm narrower, named for no position; Download sends that build’s request, written as filed; off builds at the set width again; off the guided page it does nothing; it goes off when a file is loaded', async () => {
    const { store, client, controller } = await built();
    controller.setSideways(true);
    expect(controller.sideways).toBe(false);
    await flush();
    expect(client.calls).toHaveLength(3);
    expect(store.get().place?.build).toMatchObject({ ok: true, summary: SUMMARY });
    controller.keepAsFiled();
    controller.setSideways(true);
    expect(controller.sideways).toBe(true);
    expect(store.get()).toMatchObject({ orientation: 'original', busy: { stage: 'boolean' }, place: { build: null } });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0.4 } } });
    expect((client.nth(3).args as { build: object }).build).not.toHaveProperty('orientation');
    client.nth(3).resolve(NARROW);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true, summary: NARROW } } });
    expect(client.calls).toHaveLength(4);
    const done = controller.exportFile();
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'export.encode', args: { build: { margin: 0.4 }, orientation: 'original' } });
    expect((client.nth(4).args as { build: object }).build).not.toHaveProperty('orientation');
    client.nth(4).resolve({ bytes: Uint8Array.of(1), fileName: 'good-skadis-hook.3mf', mime: 'model/3mf' });
    await done;
    controller.setSideways(false);
    await flush();
    expect(client.nth(5)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0 } } });
    client.nth(5).resolve(SUMMARY);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true, summary: SUMMARY } } });
    expect(client.calls).toHaveLength(6);
    // On again, then a file is loaded (a sample, a drop): "my model" is the one that was there, and the button is off.
    controller.setSideways(true);
    await flush();
    client.nth(6).resolve(NARROW);
    await flush();
    expect(controller.sideways).toBe(true);
    // "Hang another part" pressed and nothing loaded ("Keep the part I have"): still on, and nothing is built again.
    controller.hangAnother();
    controller.closeStep();
    expect(controller.sideways).toBe(true);
    expect(store.get().place?.build).toMatchObject({ ok: true, summary: NARROW });
    expect(client.calls).toHaveLength(7);
    const loaded = controller.loadFile(fakeFile('other.stl'));
    await flush();
    const load = client.calls.findLast((c) => c.op === 'session.load');
    expect(controller.sideways).toBe(true);
    load?.resolve(fakeModel());
    await loaded;
    expect(store.get()).toMatchObject({ fileName: 'other.stl', place: null });
    expect(controller.sideways).toBe(false);
  });

  it('printed sideways with supports: with no build standing (none yet, or one in flight) the press is refused and the field is unchanged', async () => {
    const { store, client, controller } = await building();
    controller.keepAsFiled();
    // The first build has not answered: nothing is built again, and the field does not say a narrowing nothing shows.
    controller.setSideways(true);
    expect(controller.sideways).toBe(false);
    await flush();
    expect(client.calls).toHaveLength(3);
    client.nth(2).resolve(SUMMARY);
    await flush();
    controller.setSideways(true);
    expect(controller.sideways).toBe(true);
    // The narrowed build is in flight: a press to turn it off is refused too, and the field still names that build.
    expect(store.get().place?.build).toBeNull();
    controller.setSideways(false);
    expect(controller.sideways).toBe(true);
    await flush();
    expect(client.calls).toHaveLength(4);
    expect(client.nth(3)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0.4 } } });
    // A build that failed stands: the press is taken and the part is built again, at the width asked for.
    client.nth(3).reject(new AppError('boolean-failed', 'The hooks could not be joined.'));
    await flush();
    expect(store.get().place?.build).toMatchObject({ ok: false, error: { code: 'boolean-failed' } });
    controller.setSideways(false);
    expect(controller.sideways).toBe(false);
    await flush();
    expect(client.calls).toHaveLength(5);
    expect(client.nth(4)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0 } } });
    // No layouts at all: refused.
    const bare = setup(confirmed());
    bare.controller.keepAsFiled();
    bare.controller.setSideways(true);
    expect(bare.controller.sideways).toBe(false);
    expect(bare.client.calls).toHaveLength(0);
  });

  it('Auto that turns the part on its side (owner decision 32): the first build says so, and the card is built again narrowed for it; the next build on that mount is narrowed at once', async () => {
    const { store, client, controller } = await building();
    const turned = { ...SUMMARY, orientation: { ...SUMMARY.orientation, auto: 'on-side' as const } };
    client.nth(2).resolve(turned);
    await flush();
    expect(store.get()).toMatchObject({ orientation: 'auto', busy: { stage: 'boolean' }, place: { build: null } });
    expect(client.nth(3)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0.4, orientation: 'on-side' } } });
    const narrow = { ...turned, widthMargin: 0.4 };
    client.nth(3).resolve(narrow);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true, summary: narrow } } });
    expect(client.calls).toHaveLength(4);
    // A build that disagrees with its own advice is not built a third time.
    controller.setOrientation('original');
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0 } } });
    client.nth(4).resolve(narrow);
    await flush();
    expect(client.calls).toHaveLength(5);
  });

  it('Spacing (owner decision 19): draws and builds the chosen card again with it, no new search; 0 sends the placement as it was; Download sends the shown build’s', async () => {
    const { store, client, controller } = await built();
    const placement = store.get().place?.result.suggestions[0]?.placement;
    await controller.setSpacing(0);
    expect(client.calls).toHaveLength(3);
    const set = controller.setSpacing(0.26);
    expect(store.get()).toMatchObject({ spacing: 0.3, place: { preview: null, build: null } });
    await flush();
    expect(client.nth(3)).toMatchObject({ op: 'build.preview', args: { placement: { params: { ...placement?.params, spacing: 0.3 } } } });
    client.nth(3).resolve({ connectors: { positions: new Float32Array(), indices: new Uint32Array() }, removed: null });
    await set;
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'build.apply', args: { build: { placement: { params: { spacing: 0.3 } } } } });
    const spread = { ...SUMMARY, spread: { pct: 0.3, moved: 0.1, nearEdge: 0, margin: 2 } };
    client.nth(4).resolve(spread);
    await flush();
    expect(client.calls.filter((c) => c.op === 'place.suggest')).toHaveLength(1);
    // The setting moves; Download still names the shown build's Spacing.
    store.set({ spacing: 0.5 });
    const done = controller.exportFile();
    await flush();
    expect(client.nth(5)).toMatchObject({ op: 'export.encode', args: { build: { placement: { params: { spacing: 0.3 } } } } });
    client.nth(5).resolve({ bytes: Uint8Array.of(1), fileName: 'good-skadis-hook.3mf', mime: 'model/3mf' });
    await done;
    store.set({ spacing: 0.3 });
    const back = controller.setSpacing(0);
    await flush();
    expect(client.nth(6).args).toMatchObject({ placement });
    expect((client.nth(6).args as { placement: unknown }).placement).toBe(placement);
    client.nth(6).resolve({ connectors: { positions: new Float32Array(), indices: new Uint32Array() }, removed: null });
    await back;
  });

  it('Spacing changed twice while the card is drawn: the last drawing and the build are at the last value', async () => {
    const { store, client, controller } = await built();
    const mesh = { connectors: { positions: new Float32Array(), indices: new Uint32Array() }, removed: null };
    void controller.setSpacing(0.3);
    void controller.setSpacing(0.5);
    for (let k = 3; k < 12 && store.get().place?.build === null; k++) {
      await flush();
      const call = client.calls[k];
      if (!call) break;
      call.resolve(call.op === 'build.preview' ? mesh : { ...SUMMARY, spread: { pct: 0.5, moved: 0.2, nearEdge: 0, margin: 2 } });
      await flush();
    }
    const previews = client.calls.filter((c) => c.op === 'build.preview');
    const builds = client.calls.filter((c) => c.op === 'build.apply');
    expect(previews.at(-1)?.args).toMatchObject({ placement: { params: { spacing: 0.5 } } });
    expect(builds.at(-1)?.args).toMatchObject({ build: { placement: { params: { spacing: 0.5 } } } });
    expect(store.get().place?.build).toMatchObject({ ok: true, summary: { spread: { pct: 0.5 } } });
    expect(client.calls.filter((c) => c.op === 'place.suggest')).toHaveLength(1);
  });

  it('a build answered after the position changed is built again for the new one; Download sends the shown build’s own request', async () => {
    const { store, client, controller } = await building();
    controller.setOrientation('on-side');
    expect(client.calls).toHaveLength(3);
    client.nth(2).resolve(SUMMARY);
    await flush();
    expect(store.get()).toMatchObject({ busy: { stage: 'boolean' }, place: { build: null } });
    expect(client.nth(3)).toMatchObject({ op: 'build.apply', args: { build: { margin: 0.4, orientation: 'on-side' } } });
    client.nth(3).resolve(NARROW);
    await flush();
    expect(store.get()).toMatchObject({ busy: null, place: { build: { ok: true, summary: NARROW } } });
    const done = controller.exportFile();
    await flush();
    expect(client.nth(4)).toMatchObject({ op: 'export.encode', args: { build: { margin: 0.4, orientation: 'on-side' } } });
    client.nth(4).resolve({ bytes: Uint8Array.of(1), fileName: 'good-skadis-hook.3mf', mime: 'model/3mf' });
    await done;
  });

  it('on the real client: the build follows Looks right; the format and orientation are store-only', async () => {
    const l = live(2);
    await l.controller.retry();
    await l.idle();
    const store = l.store;
    await l.controller.confirm();
    await l.idle();
    expect(l.worker().received.slice(-3)).toEqual(['place.suggest', 'build.preview', 'build.apply']);
    expect(store.get().place?.build).toEqual({ ok: true, summary: SUMMARY });
    const before = l.worker().received.length;
    l.controller.setExportFormat('stl');
    l.controller.setOrientation('on-side');
    expect(l.worker().received).toHaveLength(before);
    expect(store.get()).toMatchObject({ exportFormat: 'stl', orientation: 'on-side' });
  });
});

describe('app/controller: Use, stored on this device (B3a)', () => {
  const memory = (initial?: string) => {
    const data = new Map<string, string>(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
    const storage: StorageLike = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    return { storage, stored: () => data.get(SETTINGS_KEY) ?? null };
  };

  it('a first visit: nothing is written until an answer; each answer is stored under its settings word; Not sure removes it', () => {
    const { store, controller } = setup();
    const { storage, stored } = memory();
    controller.useSettings(createSettingsStore(storage, null));
    controller.restoreUse();
    expect(store.get()).toMatchObject({ use: null, remembered: { use: false }, flow: { answered: {} } });
    expect(stored()).toBeNull();
    for (const [use, word] of [['often', 'pulled-often'], ['rarely', 'stays-put'], ['light', 'light-moved']] as const) {
      controller.setUse(use);
      expect(store.get().use).toBe(use);
      expect(JSON.parse(stored() ?? '{}')).toEqual({ use: word, changed: today() });
    }
    // Kept, not answered: only a click answers (answerUse).
    expect(store.get().flow.answered.use).toBeUndefined();
    controller.setUse('unsure');
    expect(store.get().use).toBe('unsure');
    expect(stored()).toBeNull();
  });

  it('a clicked answer is the answer (owner, 2026-12-17 evening): kept, stored and Use answered; "Not sure" too, storing nothing', () => {
    const { store, controller } = setup();
    const { storage, stored } = memory();
    controller.useSettings(createSettingsStore(storage, null));
    controller.answerUse('rarely');
    expect(store.get()).toMatchObject({ use: 'rarely', remembered: { use: false }, flow: { answered: { use: true } } });
    expect(JSON.parse(stored() ?? '{}')).toEqual({ use: 'stays-put', changed: today() });
    const unsure = setup();
    const mem = memory();
    unsure.controller.useSettings(createSettingsStore(mem.storage, null));
    unsure.controller.answerUse('unsure');
    expect(unsure.store.get()).toMatchObject({ use: 'unsure', flow: { answered: { use: true } } });
    expect(mem.stored()).toBeNull();
    // A remembered answer still waits; a click on it answers and it stays Remembered.
    const back = setup();
    back.controller.useSettings(createSettingsStore(memory(JSON.stringify({ board: 'skadis', use: 'stays-put', changed: today() })).storage, null));
    back.controller.restoreUse();
    expect(back.store.get().flow.answered.use).toBeUndefined();
    back.controller.answerUse('rarely');
    expect(back.store.get()).toMatchObject({ use: 'rarely', remembered: { use: true }, flow: { answered: { use: true } } });
  });

  it('"Not sure" kept without a click (setUse) stores nothing and answers nothing', () => {
    const { store, controller } = setup();
    const { storage, stored } = memory();
    controller.useSettings(createSettingsStore(storage, null));
    controller.setUse('unsure');
    expect(store.get().use).toBe('unsure');
    expect(store.get().flow.answered.use).toBeUndefined();
    expect(stored()).toBeNull();
  });

  it('a return visit: the stored answer pre-fills Use, Remembered, and the step waits for a click; a changed answer is the user’s', () => {
    const { store, controller } = setup();
    const { storage, stored } = memory(JSON.stringify({ board: 'skadis', use: 'stays-put', changed: today() }));
    controller.useSettings(createSettingsStore(storage, null));
    controller.restoreUse();
    expect(store.get()).toMatchObject({ use: 'rarely', remembered: { use: true, board: false } });
    // A remembered answer does not answer the step (decision 17): nothing is answered until a click.
    expect(store.get().flow.answered).toEqual({});
    // Reading wrote nothing.
    expect(stored()).toBe(JSON.stringify({ board: 'skadis', use: 'stays-put', changed: today() }));
    // A click on it answers it, and the answer stays Remembered.
    controller.answerUse('rarely');
    expect(store.get()).toMatchObject({ use: 'rarely', remembered: { use: true }, flow: { answered: { use: true } } });
    expect(stored()).toBe(JSON.stringify({ board: 'skadis', use: 'stays-put', changed: today() }));
    // The same answer again changes nothing.
    controller.setUse('rarely');
    expect(store.get().remembered.use).toBe(true);
    controller.setUse('light');
    expect(store.get()).toMatchObject({ use: 'light', remembered: { use: false } });
    // Only the use changed in what is stored.
    expect(JSON.parse(stored() ?? '{}')).toEqual({ board: 'skadis', use: 'light-moved', changed: today() });
    // Restoring never overrides an answer of this visit.
    controller.restoreUse();
    expect(store.get().use).toBe('light');
  });

  it('a return visit with a model at Use: Use is the active step and Hooks cannot be reached until it is answered', () => {
    const { store, controller } = setup({
      // Wider than a board's hole: Model's size question (B1, app/sizeRule.ts) is not open.
      ...withModel({ ...fakeModel(), bbox: { min: [0, 0, 0], max: [100, 100, 0] } }),
      back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: true },
      up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
      mount: mountOf([0, -1, 0], [0, 0, 1]),
      flow: { ...initialState.flow, answered: { board: true, model: true, side: true } },
    });
    const { storage } = memory(JSON.stringify({ use: 'light-moved', changed: today() }));
    controller.useSettings(createSettingsStore(storage, null));
    expect(activeStepOf(store.get())).toBe('use');
    controller.restoreUse();
    expect(store.get()).toMatchObject({ use: 'light', remembered: { use: true } });
    expect(store.get().flow.answered.use).toBeUndefined();
    expect(activeStepOf(store.get())).toBe('use');
    expect(reachable('hooks', store.get())).toBe(false);
    expect(flowView(store.get()).steps.find((x) => x.id === 'use')).toMatchObject({ status: 'active', value: 'Light, moved around', mark: 'remembered' });
    controller.answerUse('light');
    expect(activeStepOf(store.get())).toBe('hooks');
    expect(reachable('hooks', store.get())).toBe(true);
    // A second model in the same visit (the frame's reconcile, as App wires it): Model's answer goes with the mesh and
    // every answer after it, Use's too. The answer stays as the step's value, still Remembered; nothing answers it,
    // and restoring again changes nothing.
    const before = store.get();
    const next = reconcile(before, { ...before, model: { ...fakeModel(), mesh: { ...fakeModel().mesh } } });
    expect(next.flow.answered).toEqual({ board: true });
    expect(next).toMatchObject({ use: 'light', remembered: { use: true } });
    store.set(next);
    controller.restoreUse();
    expect(store.get().flow.answered.use).toBeUndefined();
    expect(activeStepOf(store.get())).toBe('model');
    expect(flowView(store.get()).steps.find((x) => x.id === 'use')).toMatchObject({ status: 'todo', value: 'Light, moved around', mark: 'remembered' });
  });
});

describe('app/controller: the comparison (B3a)', () => {
  const analysed = (): AppState => ({
    ...withModel(fakeModel()),
    back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: true },
    up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
    mount: mountOf([0, -1, 0], [0, 0, 1]),
  });
  /** Three layouts placed, layout 0 drawn and built by the frame: the table is up. Calls 0 and 1 are the frame's. */
  async function placed() {
    const s = setup(analysed());
    const done = s.controller.retry();
    await flush();
    s.client.nth(0).resolve(suggestResultOf(3));
    await flush();
    s.client.nth(1).resolve(previewOf(1));
    await done;
    await flush();
    return s;
  }
  const previewCalls = (client: FakeClient) => client.calls.slice(2).filter((c) => c.op === 'build.preview');

  it('nothing is picked when the layouts arrive: no kind, no step value, the primary does nothing', async () => {
    const { store, controller } = await placed();
    expect(store.get()).toMatchObject({ layoutKind: null, comparePreview: null, place: { selected: 0 } });
    controller.confirmHooks();
    expect(store.get().flow.answered.hooks).toBeUndefined();
  });

  it('the other layouts are drawn one after another, each announced as it arrives; no busy, and the table’s data is there before any answers', async () => {
    const { store, client, controller } = await placed();
    let arrivals = 0;
    const off = controller.onCompare(() => arrivals++);
    const filled = controller.fillCompare();
    await flush();
    // The frame's own drawing of layout 0 is kept, not asked for again; layout 1 is asked for, layout 2 not yet.
    expect([...controller.comparePreviews().keys()]).toEqual(['s0']);
    expect(previewCalls(client)).toHaveLength(1);
    expect(previewCalls(client)[0]?.args).toMatchObject({ placement: { t: [1, 0] } });
    expect(store.get()).toMatchObject({ busy: null, place: { result: { suggestions: [{ id: 's0' }, { id: 's1' }, { id: 's2' }] } } });
    // A second call while it runs starts nothing.
    void controller.fillCompare();
    await flush();
    expect(previewCalls(client)).toHaveLength(1);
    const before = arrivals;
    previewCalls(client)[0]?.resolve(previewOf(2));
    await flush();
    expect(arrivals).toBe(before + 1);
    expect([...controller.comparePreviews().keys()]).toEqual(['s0', 's1']);
    expect(controller.comparePreviews().get('s1')?.addedMm3).toBe(0);
    expect(previewCalls(client)).toHaveLength(2);
    previewCalls(client)[1]?.resolve(previewOf(3));
    await filled;
    expect([...controller.comparePreviews().keys()]).toEqual(['s0', 's1', 's2']);
    // Nothing on the model changed, nothing was built for them, nothing was picked.
    expect(store.get()).toMatchObject({ busy: null, layoutKind: null, place: { selected: 0, preview: { id: 's0' }, build: { ok: true } } });
    expect(client.applied).toHaveLength(1);
    off();
    // All drawn: another call asks for nothing.
    await controller.fillCompare();
    expect(previewCalls(client)).toHaveLength(2);
  });

  it('a preview that fails is tried twice, its layout stays pickable, and the next ones are still drawn', async () => {
    const { store, client, controller } = await placed();
    const filled = controller.fillCompare();
    await flush();
    previewCalls(client)[0]?.reject(new AppError('internal', 'no'));
    await flush();
    expect(previewCalls(client)[1]?.args).toMatchObject({ placement: { t: [1, 0] } });
    previewCalls(client)[1]?.reject(cancelled());
    await flush();
    expect(previewCalls(client)[2]?.args).toMatchObject({ placement: { t: [2, 0] } });
    previewCalls(client)[2]?.resolve(previewOf(3));
    await filled;
    expect([...controller.comparePreviews().keys()]).toEqual(['s0', 's2']);
    // No error is shown and the layouts stand.
    expect(store.get()).toMatchObject({ phase: 'ready', error: null, busy: null, place: { result: { suggestions: [{}, {}, {}] } } });
    // A pick of the undrawn layout goes the frame's own way: drawn, then built.
    const picked = controller.pickLayout(1);
    await flush();
    expect(store.get()).toMatchObject({ layoutKind: 'k1', comparePreview: null, place: { selected: 1, preview: null } });
    previewCalls(client)[3]?.resolve(previewOf(2));
    await picked;
    await flush();
    expect(store.get()).toMatchObject({ place: { selected: 1, preview: { id: 's1' }, build: { ok: true } } });
  });

  it('previewLayout: a drawn layout goes on the model at once, unbuilt; an undrawn one is asked for first and shown when it arrives', async () => {
    const { store, client, controller } = await placed();
    const filled = controller.fillCompare();
    await flush();
    // Layout 2 is pointed at while layout 1 is in flight.
    controller.previewLayout(2);
    expect(store.get()).toMatchObject({ comparePreview: 2, place: { selected: 0, preview: { id: 's0' } } });
    previewCalls(client)[0]?.resolve(previewOf(2));
    await flush();
    expect(store.get().place).toMatchObject({ selected: 0 });
    expect(previewCalls(client)[1]?.args).toMatchObject({ placement: { t: [2, 0] } });
    const mesh = previewOf(3).connectors;
    previewCalls(client)[1]?.resolve({ connectors: mesh, removed: null });
    await filled;
    expect(store.get()).toMatchObject({ comparePreview: 2, layoutKind: null, busy: null, place: { selected: 2, preview: { id: 's2', mesh }, build: null } });
    // Back to a drawn one: at once, no worker call, no build.
    const calls = client.calls.length;
    controller.previewLayout(1);
    expect(store.get()).toMatchObject({ comparePreview: 1, place: { selected: 1, preview: { id: 's1' }, build: null } });
    expect(client.calls).toHaveLength(calls);
    expect(client.applied).toHaveLength(1);
    // The one already drawn keeps its place object.
    const place = store.get().place;
    controller.previewLayout(1);
    expect(store.get().place).toBe(place);
    // An index the engine did not return does nothing.
    controller.previewLayout(7);
    expect(store.get().comparePreview).toBe(1);
  });

  it('previewing the layout the frame built keeps its build', async () => {
    const { store, controller } = await placed();
    const place = store.get().place;
    controller.previewLayout(0);
    expect(store.get()).toMatchObject({ comparePreview: 0 });
    expect(store.get().place).toBe(place);
  });

  it('pickLayout: the kind is the user’s, the comparison closes, the layout is built; then the primary answers Hooks', async () => {
    const { store, client, controller } = await placed();
    const filled = controller.fillCompare();
    await flush();
    previewCalls(client)[0]?.resolve(previewOf(2));
    await flush();
    previewCalls(client)[1]?.resolve(previewOf(3));
    await filled;
    controller.previewLayout(2);
    await controller.pickLayout(2);
    await flush();
    expect(store.get()).toMatchObject({ layoutKind: 'k2', comparePreview: null, busy: null, place: { selected: 2, preview: { id: 's2' }, build: { ok: true } } });
    expect(client.applied).toHaveLength(2);
    expect(client.applied[1]).toMatchObject({ build: { placement: { t: [2, 0] } } });
    controller.confirmHooks();
    expect(store.get().flow.answered.hooks).toBe(true);
    // Picking the layout the frame already built builds nothing more.
    controller.compareAgain();
    expect(store.get()).toMatchObject({ comparePreview: 2, layoutKind: 'k2' });
    expect(store.get().flow.answered.hooks).toBeUndefined();
    controller.confirmHooks();
    expect(store.get().flow.answered.hooks).toBeUndefined();
    await controller.pickLayout(2);
    expect(client.applied).toHaveLength(2);
    expect(store.get()).toMatchObject({ comparePreview: null, layoutKind: 'k2', place: { build: { ok: true } } });
    // Another pick from the kept previews: drawn at once, then built.
    controller.compareAgain();
    await controller.pickLayout(1);
    await flush();
    expect(store.get()).toMatchObject({ layoutKind: 'k1', comparePreview: null, place: { selected: 1, preview: { id: 's1' }, build: { ok: true } } });
    expect(client.applied).toHaveLength(3);
  });

  it('a pick belongs to its model: forgetPick clears the kind and the compared column', async () => {
    const { store, controller } = await placed();
    await controller.pickLayout(0);
    expect(store.get().layoutKind).toBe('k0');
    controller.forgetPick();
    expect(store.get()).toMatchObject({ layoutKind: null, comparePreview: null });
    const state = store.get();
    controller.forgetPick();
    expect(store.get()).toBe(state);
  });

  it('new layouts start with no previews kept; the fetch for the old ones stops', async () => {
    const { store, client, controller } = await placed();
    const filled = controller.fillCompare();
    await flush();
    const old = previewCalls(client)[0];
    const place = store.get().place as NonNullable<AppState['place']>;
    store.set({ place: { ...place, result: suggestResultOf(2) } });
    expect([...controller.comparePreviews().keys()]).toEqual([]);
    old?.resolve(previewOf(2));
    await filled;
    expect([...controller.comparePreviews().keys()]).toEqual([]);
    expect(previewCalls(client)).toHaveLength(1);
  });

  it('a slot board’s comparison is one column: only the first layout is drawn', async () => {
    const s = setup(analysed());
    const done = s.controller.retry();
    await flush();
    const slots = suggestResultOf(3);
    s.client.nth(0).resolve({ ...slots, attach: 'backer', suggestions: slots.suggestions.map((sg) => ({ ...sg, placement: { ...sg.placement, attach: 'backer' } })) });
    await flush();
    s.client.nth(1).resolve(previewOf(1));
    await done;
    await flush();
    await s.controller.fillCompare();
    expect([...s.controller.comparePreviews().keys()]).toEqual(['s0']);
    expect(previewCalls(s.client)).toHaveLength(0);
    // Its pick is the kind `slots`, whichever layout the engine puts first.
    await s.controller.pickLayout(0);
    expect(s.store.get().layoutKind).toBe('slots');
  });

  it('the comparison’s own drawing of its first column never undoes a column the user pointed at meanwhile', async () => {
    const { store, client, controller } = await placed();
    const filled = controller.fillCompare();
    await flush();
    previewCalls(client)[0]?.resolve(previewOf(2));
    await flush();
    previewCalls(client)[1]?.resolve(previewOf(3));
    await filled;
    // The comparison is rendered (it reads the count), the user focuses column 2, and only then the effect that draws
    // the first column runs: it is late, and has no effect.
    const seen = controller.comparePointed();
    controller.previewLayout(2);
    expect(store.get()).toMatchObject({ comparePreview: 2, place: { selected: 2, preview: { id: 's2' } } });
    controller.previewLayout(0, seen);
    expect(store.get()).toMatchObject({ comparePreview: 2, place: { selected: 2, preview: { id: 's2' } } });
    // The same when the user's column is still being drawn: the late call does not take its place in the queue.
    const s = await placed();
    const at = s.controller.comparePointed();
    s.controller.previewLayout(2);
    s.controller.previewLayout(0, at);
    await flush();
    expect(previewCalls(s.client)[0]?.args).toMatchObject({ placement: { t: [2, 0] } });
    previewCalls(s.client)[0]?.resolve(previewOf(3));
    await flush();
    expect(s.store.get()).toMatchObject({ comparePreview: 2, place: { selected: 2, preview: { id: 's2' } } });
    // With no pointing in between, the comparison's own call draws its column, and is not counted as the user's.
    const now = s.controller.comparePointed();
    s.controller.previewLayout(0, now);
    expect(s.store.get()).toMatchObject({ comparePreview: 0, place: { selected: 0, preview: { id: 's0' } } });
    expect(s.controller.comparePointed()).toBe(now);
  });

  it('Spacing (owner decision 19): the comparison’s layouts are drawn with it, and a drawing at another Spacing is not kept', async () => {
    const { store, client, controller } = await placed();
    // Fit's Spacing: the frame draws the chosen layout again at the new value (setSpacing).
    const set = controller.setSpacing(0.3);
    // The drawings kept at Spacing 0 are not the layouts that would be built now: none is kept.
    expect([...controller.comparePreviews().keys()]).toEqual([]);
    await flush();
    expect(previewCalls(client)[0]?.args).toMatchObject({ placement: { t: [0, 0], params: { spacing: 0.3 } } });
    previewCalls(client)[0]?.resolve(previewOf(1));
    await set;
    await flush();
    // The comparison asks for the others with Spacing in their params, as the frame's drawings and the build get it,
    // and keeps the frame's own drawing of layout 0.
    const filled = controller.fillCompare();
    await flush();
    expect(previewCalls(client)[1]?.args).toMatchObject({ placement: { t: [1, 0], params: { spacing: 0.3 } } });
    previewCalls(client)[1]?.resolve(previewOf(2));
    await flush();
    expect(previewCalls(client)[2]?.args).toMatchObject({ placement: { t: [2, 0], params: { spacing: 0.3 } } });
    previewCalls(client)[2]?.resolve(previewOf(3));
    await filled;
    expect([...controller.comparePreviews().keys()]).toEqual(['s0', 's1', 's2']);
    expect([...controller.comparePreviews().values()].every((kept) => kept.spacing === 0.3)).toBe(true);
    // Back at 0: again none is kept, and a column pointed at is drawn again, without Spacing.
    const back = controller.setSpacing(0);
    expect([...controller.comparePreviews().keys()]).toEqual([]);
    await flush();
    previewCalls(client)[3]?.resolve(previewOf(1));
    await back;
    await flush();
    controller.previewLayout(1);
    await flush();
    const again = previewCalls(client)[4];
    expect(again?.args).toMatchObject({ placement: { t: [1, 0] } });
    expect((again?.args as { placement: { params?: Record<string, number> } }).placement.params?.spacing).toBeUndefined();
    expect(store.get()).toMatchObject({ spacing: 0, place: { selected: 0 } });
  });
});

// Owner decision 84: "Your part" in the step names opens Model's panel again with the step its Continue leads to.
describe('app/controller: Model opened again with a step to go on to (`returnTo`)', () => {
  /** A part with its pose confirmed, under the frame's reconcile as App wires the store: Use is the active step. */
  const confirmed = (over: Partial<ModelData> = {}) => {
    const store = createStore(
      {
        // Wider than a board's hole: the size question is not open.
        ...withModel({ ...fakeModel(), bbox: { min: [0, 0, 0], max: [100, 100, 0] }, ...over }),
        back: { candidates: [candidateOf(6000)], confidence: 1, chosen: 0, picked: null, confirmed: true },
        up: { candidates: [upCandidateOf([0, -1, 0])], confidence: 1, chosen: 0, rollDeg: 0 },
        mount: mountOf([0, -1, 0], [0, 0, 1]),
        flow: { ...initialState.flow, answered: { board: true, model: true, side: true } },
      },
      reconcile,
    );
    return { store, controller: new Controller(store, () => new FakeClient(), () => {}) };
  };

  it('openStep keeps the step with the step it opens; the active step keeps none', () => {
    const { store, controller } = confirmed();
    expect(activeStepOf(store.get())).toBe('use');
    controller.openStep('model', 'hangs');
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: 'hangs' });
    // The same call again changes nothing, and sets nothing.
    const flow = store.get().flow;
    controller.openStep('model', 'hangs');
    expect(store.get().flow).toBe(flow);
    // Opened without one (Back, "Choose another file"): none is kept from before.
    controller.openStep('model');
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: null });
    controller.openStep('model', 'hangs');
    controller.openStep('hangs');
    expect(store.get().flow).toMatchObject({ open: 'hangs', returnTo: null });
    // The active step is no reopened step: nothing to go back from.
    controller.openStep('use', 'hangs');
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    // A step not reached opens nothing.
    controller.openStep('model', 'hangs');
    controller.openStep('hooks', 'hangs');
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: 'hangs' });
  });

  it('Continue in that panel shows the step kept and forgets it; without one it shows the active step', () => {
    const { store, controller } = confirmed();
    controller.openStep('model', 'hangs');
    controller.confirmModel();
    expect(store.get().flow).toMatchObject({ open: 'hangs', returnTo: null, answered: { board: true, model: true, side: true } });
    expect(flowView(store.get()).shown).toBe('hangs');
    expect(store.get().dismissed).toEqual(['unit']);
    // Without a step to go on to: the active step.
    controller.openStep('model');
    controller.confirmModel();
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    expect(flowView(store.get()).shown).toBe('use');
  });

  it('closeStep and hangAnother leave no step to go on to at Model', () => {
    const { store, controller } = confirmed();
    controller.openStep('model', 'hangs');
    controller.closeStep();
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    controller.openStep('model', 'hangs');
    controller.hangAnother();
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: null });
  });

  it('after a unit change in that panel the step kept cannot be opened yet: Continue answers Model and the flow goes on from Side', () => {
    const { store, controller } = confirmed();
    controller.openStep('model', 'hangs');
    // A new mesh, and the analysis to run again, as a settled unit change leaves the store.
    const model = store.get().model as ModelData;
    store.set({ model: { ...model, mesh: { ...model.mesh } }, back: null, up: null, mount: null });
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: 'hangs', answered: { board: true } });
    expect(store.get().flow.answered.model).toBeUndefined();
    controller.confirmModel();
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null, answered: { board: true, model: true } });
    expect(activeStepOf(store.get())).toBe('side');
  });

  it('a file read closes the panel and forgets the step kept (the frame’s reconcile)', () => {
    const { store, controller } = confirmed();
    controller.openStep('model', 'hangs');
    store.set({ phase: 'loading' });
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: 'hangs' });
    store.set({ phase: 'ready', model: { ...fakeModel(), bbox: { min: [0, 0, 0], max: [100, 100, 0] } }, back: null, up: null, mount: null });
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    expect(activeStepOf(store.get())).toBe('model');
  });

  it('while the size question is open Continue does nothing and the step stays kept; answered, Continue goes on to it', () => {
    // No press at `/` opens the size question in this panel (a unit chosen answers it, a body left out keeps the
    // file's size, a board is picked on its own card): the state is set here, so the rule is held all the same.
    const { store, controller } = confirmed();
    controller.openStep('model', 'hangs');
    store.set({ model: { ...(store.get().model as ModelData), bbox: { min: [0, 0, 0], max: [3, 2, 1] } } });
    const asked = store.get().flow;
    expect(asked).toMatchObject({ open: 'model', returnTo: 'hangs' });
    controller.confirmModel();
    expect(store.get().flow).toBe(asked);
    expect(store.get().dismissed).toEqual([]);
    // With the question open from the start, Model is the active step: it is opened as no reopened step, and keeps none.
    controller.openStep('model', 'hangs');
    expect(store.get().flow).toMatchObject({ open: null, returnTo: null });
    store.set({ flow: asked });
    // "No, it really is this small".
    controller.dismissBanner('unit');
    expect(store.get().flow).toMatchObject({ open: 'model', returnTo: 'hangs' });
    controller.confirmModel();
    expect(store.get().flow).toMatchObject({ open: 'hangs', returnTo: null });
  });
});
