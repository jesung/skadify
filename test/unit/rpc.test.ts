import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRASH_WINDOW_MS, HARD_CANCEL_MS, RpcClient, type WorkerLike } from '../../src/rpc/client';
import { AppError, type Req, type Res } from '../../src/rpc/protocol';
import { serve, type ServerPort } from '../../src/rpc/server';

const THROWN = {
  plain: () => new Error('boom'),
  range: () => new RangeError('Invalid typed array length: 1e12'),
  grow: () => new RangeError('WebAssembly.Memory.grow(): Maximum memory size exceeded'),
  abort: () => new WebAssembly.RuntimeError('Aborted(test)'),
};

type NoArgs = Record<string, never>;

interface TestOps {
  'test.load': (a: { data: ArrayBuffer }) => { bytes: number };
  'test.ping': (a: NoArgs) => 'pong';
  /** Reports progress, then loops until cancelled. */
  'test.spin': (a: NoArgs) => never;
  /** Paces, checking at each tick, until the test lets it end: a long paced op that nobody aborts (8.1's scan). */
  'test.paced': (a: NoArgs) => 'done';
  /** Never settles and never checks: an op inside a synchronous WASM call. */
  'test.hang': (a: NoArgs) => never;
  'test.throw': (a: { kind: keyof typeof THROWN }) => never;
}

/**
 * A worker that runs `serve` in this thread. Messages cross as between threads:
 * structured-cloned with their transfer list, so a transferred buffer is detached on the
 * sending side, and delivered in a later task.
 */
class InProcessWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<Res>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  /** Every call the worker received, in order, as it received it. */
  readonly received: Array<{ op: string; args: unknown }> = [];
  /** Set once the worker has started a test.hang call. */
  hanging = false;
  /** Set once the worker has started a test.paced call, which runs until `finish` is set. */
  pacing = false;
  finish = false;
  /** Answers sent by the worker and held back from the main thread, while holding. */
  private held: Array<() => void> | null = null;
  private readonly port: ServerPort = {
    onmessage: null,
    postMessage: (message) => {
      const answer = (): void => this.deliver(message, [], (copy) => this.onmessage?.({ data: copy } as MessageEvent<Res>));
      if (this.held) this.held.push(answer);
      else answer();
    },
  };

  constructor() {
    serve<TestOps>(this.port, {
      'test.load': ({ data }) => ({ bytes: data.byteLength }),
      'test.ping': () => 'pong',
      'test.spin': async (_args, ctx) => {
        ctx.progress('read', null);
        for (;;) {
          await ctx.yield();
          ctx.check();
        }
      },
      'test.paced': async (_args, ctx) => {
        this.pacing = true;
        while (!this.finish) {
          await ctx.yield();
          ctx.check();
        }
        return 'done' as const;
      },
      'test.hang': () => {
        this.hanging = true;
        return new Promise<never>(() => {});
      },
      'test.throw': ({ kind }) => {
        throw THROWN[kind]();
      },
    });
  }

  postMessage(message: Req, transfer: Transferable[]): void {
    this.deliver(message, transfer, (copy) => {
      if ('op' in copy) this.received.push({ op: copy.op, args: copy.args });
      this.port.onmessage?.({ data: copy } as MessageEvent<Req>);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  /** Keeps the worker's answers from reaching the main thread, as if still on their way. */
  holdAnswers(): void {
    this.held = [];
  }

  releaseAnswers(): void {
    const held = this.held ?? [];
    this.held = null;
    for (const answer of held) answer();
  }

  private deliver<T>(message: T, transfer: Transferable[], receive: (copy: T) => void): void {
    const copy = structuredClone(message, { transfer });
    setImmediate(() => {
      if (!this.terminated) receive(copy);
    });
  }
}

function setup(): { client: RpcClient<TestOps>; workers: InProcessWorker[] } {
  const workers: InProcessWorker[] = [];
  const client = new RpcClient<TestOps>(() => {
    const worker = new InProcessWorker();
    workers.push(worker);
    return worker;
  });
  return { client, workers };
}

const bytesOf = (buffer: unknown): number[] => [...new Uint8Array(buffer as ArrayBuffer)];

/** Lets messages cross (setImmediate is not faked) until `condition` holds. */
async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  // Only the client's timers and clock; message delivery and ctx.yield() stay real.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('soft cancel', () => {
  it('ends a running op at its next ctx.check(), without replacing the worker', async () => {
    const { client, workers } = setup();
    const abort = new AbortController();
    const progress: unknown[] = [];
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const spin = client.call('test.spin', {}, {
      signal: abort.signal,
      onProgress: (p) => {
        progress.push(p);
        started();
      },
    });
    await running;
    abort.abort();
    await expect(spin).rejects.toMatchObject({ code: 'cancelled' });
    expect(progress).toEqual([{ stage: 'read', frac: null }]);
    expect(vi.getTimerCount()).toBe(0); // the hard-cancel timer is cleared
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(1);
    expect(workers[0]?.terminated).toBe(false);
  });

  it('ends a queued call at once and leaves the running op alone', async () => {
    const { client, workers } = setup();
    const abortSpin = new AbortController();
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const spin = client.call('test.spin', {}, { signal: abortSpin.signal, onProgress: () => started() });
    await running;
    const abortQueued = new AbortController();
    const queued = client.call('test.ping', {}, { signal: abortQueued.signal });
    abortQueued.abort();
    await expect(queued).rejects.toMatchObject({ code: 'cancelled' });
    expect(vi.getTimerCount()).toBe(0);
    abortSpin.abort();
    await expect(spin).rejects.toMatchObject({ code: 'cancelled' });
    expect(workers).toHaveLength(1);
  });

  // The scan for a part's own connectors (8.1, 8.4) is such a call: no signal, paced, never the aborted oldest call.
  it('a call aborted behind a paced call that nobody aborts rejects at once, and no worker is ever replaced', async () => {
    const { client, workers } = setup();
    const worker = workers[0];
    if (!worker) throw new Error('no worker');
    const scan = client.call('test.paced', {});
    await until(() => worker.pacing);
    const abort = new AbortController();
    const behind = client.call('test.ping', {}, { signal: abort.signal });
    abort.abort();
    await expect(behind).rejects.toMatchObject({ code: 'cancelled' });
    // The oldest call is not the aborted one: no hard-cancel timer runs while the scan does.
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * HARD_CANCEL_MS);
    expect(worker.terminated).toBe(false);
    // The scan is answered. The aborted call is then the oldest and gets the timer, and the worker, which was told
    // of the cancel at one of the scan's ticks, answers it `cancelled` the moment its turn comes.
    worker.finish = true;
    await expect(scan).resolves.toBe('done');
    expect(vi.getTimerCount()).toBe(1);
    await until(() => vi.getTimerCount() === 0);
    await vi.advanceTimersByTimeAsync(2 * HARD_CANCEL_MS);
    expect(worker.terminated).toBe(false);
    expect(worker.received.map((r) => r.op)).toEqual(['test.paced', 'test.ping']);
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(1);
  });

  it('rejects at once when the signal is already aborted', async () => {
    const { client, workers } = setup();
    await expect(client.call('test.ping', {}, { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'cancelled' });
    expect(workers[0]?.received).toEqual([]);
  });
});

describe('hard cancel', () => {
  it('terminates an op that ignores the cancel, rejects every pending call, respawns and replays', async () => {
    const { client, workers } = setup();
    const snapshot = Uint8Array.of(1, 2, 3, 4).buffer; // the data the main thread keeps
    client.setReplay(() => [['test.load', { data: snapshot }]]);

    const original = Uint8Array.of(1, 2, 3, 4).buffer;
    await expect(client.call('test.load', { data: original }, { transfer: [original] })).resolves.toEqual({ bytes: 4 });
    expect(original.byteLength).toBe(0); // transferred, as a real postMessage does

    const abort = new AbortController();
    const hung = expect(client.call('test.hang', {}, { signal: abort.signal })).rejects.toMatchObject({ code: 'cancelled' });
    const queued = expect(client.call('test.ping', {})).rejects.toMatchObject({ code: 'cancelled' });
    abort.abort();
    await vi.advanceTimersByTimeAsync(HARD_CANCEL_MS - 1);
    expect(workers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(workers[0]?.terminated).toBe(true);
    await hung;
    await queued;

    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(2);
    const [replayed, next] = workers[1]?.received ?? [];
    expect(replayed?.op).toBe('test.load');
    expect(bytesOf((replayed?.args as { data: ArrayBuffer }).data)).toEqual([1, 2, 3, 4]);
    expect(next?.op).toBe('test.ping');
    expect(snapshot.byteLength).toBe(4); // replay sends copies, never transfers
  });

  it('applies to an aborted call the worker started while an earlier answer was on its way', async () => {
    const { client, workers } = setup();
    const worker = workers[0];
    if (!worker) throw new Error('no worker');
    worker.holdAnswers();
    const ping = client.call('test.ping', {});
    const abort = new AbortController();
    const hung = client.call('test.hang', {}, { signal: abort.signal });
    await until(() => worker.hanging); // the worker answered ping and moved on
    abort.abort();
    await expect(hung).rejects.toMatchObject({ code: 'cancelled' });
    worker.releaseAnswers();
    await expect(ping).resolves.toBe('pong');
    await vi.advanceTimersByTimeAsync(HARD_CANCEL_MS - 1);
    expect(worker.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(worker.terminated).toBe(true);
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(2);
  });

  it("with waitForAnswer, settles such a call with the worker's own answer, not at once", async () => {
    const { client, workers } = setup();
    const worker = workers[0];
    if (!worker) throw new Error('no worker');
    worker.holdAnswers();
    const ping = client.call('test.ping', {});
    const abort = new AbortController();
    let settled = false;
    const load = client.call('test.load', { data: new ArrayBuffer(3) }, { signal: abort.signal, waitForAnswer: true });
    void load.then(
      () => (settled = true),
      () => (settled = true),
    );
    await until(() => worker.received.length === 2); // the worker has it, and answers it before the cancel arrives
    abort.abort();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);
    worker.releaseAnswers();
    await expect(ping).resolves.toBe('pong');
    await expect(load).resolves.toEqual({ bytes: 3 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not count as a crash: a fatal error soon after it is retried', async () => {
    const { client, workers } = setup();
    const abort = new AbortController();
    const hung = expect(client.call('test.hang', {}, { signal: abort.signal })).rejects.toMatchObject({ code: 'cancelled' });
    abort.abort();
    await vi.advanceTimersByTimeAsync(HARD_CANCEL_MS);
    await hung;
    await vi.advanceTimersByTimeAsync(3000);
    await expect(client.call('test.throw', { kind: 'abort' })).rejects.toMatchObject({ code: 'out-of-memory', recoverable: true });
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(3);
  });
});

describe('fatal errors', () => {
  it('respawn the worker and replay; the failed call rejects once and the next call succeeds', async () => {
    const { client, workers } = setup();
    const snapshot = Uint8Array.of(7, 8, 9).buffer;
    client.setReplay(() => [['test.load', { data: snapshot }]]);

    const error: unknown = await client.call('test.throw', { kind: 'abort' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'out-of-memory', message: 'Aborted(test)', recoverable: true });
    expect(error).not.toHaveProperty('fatal');
    expect(workers[0]?.terminated).toBe(true);

    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(2);
    expect(workers[1]?.received.map((call) => call.op)).toEqual(['test.load', 'test.ping']);
    expect(bytesOf((workers[1]?.received[0]?.args as { data: ArrayBuffer }).data)).toEqual([7, 8, 9]);
  });

  it('a call lost with the worker is cancelled and names the crash; one lost to a hard cancel names nothing', async () => {
    const { client } = setup();
    const crashed = expect(client.call('test.throw', { kind: 'abort' })).rejects.toMatchObject({ code: 'out-of-memory' });
    const behind: unknown = await client.call('test.ping', {}).catch((e: unknown) => e);
    await crashed;
    expect(behind).toMatchObject({ code: 'cancelled', detail: { cause: 'out-of-memory' }, recoverable: true });

    const abort = new AbortController();
    const hung = expect(client.call('test.hang', {}, { signal: abort.signal })).rejects.toMatchObject({ code: 'cancelled' });
    const queued = client.call('test.ping', {}).catch((e: unknown) => e);
    abort.abort();
    await vi.advanceTimersByTimeAsync(HARD_CANCEL_MS);
    await hung;
    expect(await queued).toMatchObject({ code: 'cancelled' });
    expect((await queued) as AppError).toHaveProperty('detail', undefined);
  });

  it('are not retried a second time within 10 s of a respawn', async () => {
    const { client, workers } = setup();
    await expect(client.call('test.throw', { kind: 'abort' })).rejects.toMatchObject({ code: 'out-of-memory' });
    await vi.advanceTimersByTimeAsync(CRASH_WINDOW_MS - 1);
    await expect(client.call('test.throw', { kind: 'grow' })).rejects.toMatchObject({
      code: 'out-of-memory',
      detail: { reload: 1 },
      recoverable: false,
    });
    expect(workers).toHaveLength(2);
    expect(workers[1]?.terminated).toBe(true);
    await expect(client.call('test.ping', {})).rejects.toMatchObject({ code: 'internal', detail: { reload: 1 } });
  });

  it('are retried again once 10 s have passed since the respawn', async () => {
    const { client, workers } = setup();
    await expect(client.call('test.throw', { kind: 'abort' })).rejects.toMatchObject({ code: 'out-of-memory' });
    await vi.advanceTimersByTimeAsync(CRASH_WINDOW_MS);
    await expect(client.call('test.throw', { kind: 'abort' })).rejects.toMatchObject({ code: 'out-of-memory' });
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(3);
  });

  it('include a worker error event: pending calls reject and the worker is replaced', async () => {
    const { client, workers } = setup();
    const hung = expect(client.call('test.hang', {})).rejects.toMatchObject({ code: 'internal' });
    workers[0]?.onerror?.({} as ErrorEvent);
    await hung;
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(2);
  });
});

describe('errors from ops', () => {
  it.each([
    ['plain', 'internal'],
    ['range', 'out-of-memory'],
  ] as const)('a %s throw maps to %s and keeps the worker', async (kind, code) => {
    const { client, workers } = setup();
    await expect(client.call('test.throw', { kind })).rejects.toMatchObject({ code });
    await expect(client.call('test.ping', {})).resolves.toBe('pong');
    expect(workers).toHaveLength(1);
  });

  it('a failed memory grow is fatal: out-of-memory, and the worker is replaced', async () => {
    const { client, workers } = setup();
    await expect(client.call('test.throw', { kind: 'grow' })).rejects.toMatchObject({ code: 'out-of-memory' });
    expect(workers).toHaveLength(2);
  });

  it('an unknown op is an internal error', async () => {
    const { client } = setup();
    const untyped = client as unknown as RpcClient<{ 'no.such.op': (a: NoArgs) => void }>;
    await expect(untyped.call('no.such.op', {})).rejects.toMatchObject({ code: 'internal' });
  });
});
