// The main-thread side of the RPC (DESIGN §4.4, §4.5). A worker that cannot stop (hard
// cancel) or whose WASM instance died (fatal error) is replaced by a fresh one, which is
// sent the calls of the replay provider to restore the session.
import { AppError, type OpArgs, type OpName, type OpResult, type Req, type Res, type StageName } from './protocol';

/** What the client needs of a Worker; tests pass an in-process stand-in. */
export interface WorkerLike {
  postMessage(message: Req, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<Res>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

export interface CallOptions {
  signal?: AbortSignal;
  onProgress?: (progress: { stage: StageName; frac: number | null }) => void;
  /** Buffers in args to move to the worker; they are unusable here afterwards. */
  transfer?: Transferable[];
  /**
   * On abort, settle only with the worker's own answer (its result, or `cancelled` once it stops) or with a
   * respawn's `cancelled`; never at once. For calls whose effect on the worker's state the caller must know.
   */
  waitForAnswer?: boolean;
}

export type ReplayCall<Ops> = { [K in OpName<Ops>]: [op: K, args: OpArgs<Ops, K>] }[OpName<Ops>];

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: AppError) => void;
  onProgress: CallOptions['onProgress'];
  /**
   * The caller aborted. The entry stays until the worker answers the call, because until
   * then the worker may be running it.
   */
  aborted: boolean;
  /** CallOptions.waitForAnswer. */
  waitForAnswer: boolean;
  hardCancel: ReturnType<typeof setTimeout> | undefined;
  /** Stops listening to the call's signal and clears its hard-cancel timer. */
  release: () => void;
}

/** How long an aborted op may run on before the worker is terminated. */
export const HARD_CANCEL_MS = 400;
/** A crash this soon after the respawn that followed another crash is not retried. */
export const CRASH_WINDOW_MS = 10_000;

const cancelled = (): AppError => new AppError('cancelled', 'Cancelled.');
const reloadNeeded = (error: AppError): AppError =>
  new AppError(error.code, error.message, { detail: { ...error.detail, reload: 1 }, recoverable: false });

export class RpcClient<Ops> {
  private readonly spawn: () => WorkerLike;
  private worker: WorkerLike | null = null; // null once the client has given up
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private crashRespawnedAt: number | null = null;
  private replay: (() => ReplayCall<Ops>[]) | null = null;

  constructor(spawn: () => WorkerLike) {
    this.spawn = spawn;
    this.start();
  }

  call<K extends OpName<Ops>>(op: K, args: OpArgs<Ops, K>, options: CallOptions = {}): Promise<OpResult<Ops, K>> {
    return this.request(op, args, options) as Promise<OpResult<Ops, K>>;
  }

  /**
   * The calls that rebuild the worker's session from data the main thread holds. After a
   * respawn they are sent in order, without a transfer list, before any later call.
   */
  setReplay(provider: (() => ReplayCall<Ops>[]) | null): void {
    this.replay = provider;
  }

  private request(op: string, args: unknown, { signal, onProgress, transfer = [], waitForAnswer = false }: CallOptions): Promise<unknown> {
    const worker = this.worker;
    if (!worker) {
      const stopped = new AppError('internal', 'The worker stopped after repeated failures. Reload the page.');
      return Promise.reject(reloadNeeded(stopped));
    }
    if (signal?.aborted) return Promise.reject(cancelled());
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const onAbort = (): void => this.abort(id);
      const entry: Pending = {
        resolve,
        reject,
        onProgress,
        aborted: false,
        waitForAnswer,
        hardCancel: undefined,
        release: () => {
          signal?.removeEventListener('abort', onAbort);
          clearTimeout(entry.hardCancel);
        },
      };
      this.pending.set(id, entry);
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        worker.postMessage({ id, op, args }, transfer);
      } catch (e) {
        this.settle(id); // args that cannot be cloned, or a buffer already transferred
        reject(new AppError('internal', `Could not send ${op}: ${e instanceof Error ? e.message : String(e)}`));
      }
    });
  }

  private start(): void {
    const worker = this.spawn();
    // A terminated worker's late messages must not settle calls made to its successor.
    worker.onmessage = ({ data }) => {
      if (worker === this.worker) this.receive(data);
    };
    worker.onerror = () => {
      if (worker === this.worker) this.replace(() => new AppError('internal', 'The worker stopped unexpectedly.'), true);
    };
    this.worker = worker;
  }

  private settle(id: number): Pending | undefined {
    const entry = this.pending.get(id);
    this.pending.delete(id);
    entry?.release();
    return entry;
  }

  private receive(res: Res): void {
    if ('progress' in res) {
      const entry = this.pending.get(res.id);
      if (entry && !entry.aborted) entry.onProgress?.(res.progress);
      return;
    }
    if (!res.ok && res.error.fatal) {
      const failed = AppError.fromJSON(res.error);
      // The other calls did not fail, they were lost with the worker: `cancelled`, as after a hard cancel, but naming
      // what killed it, so their callers can say that and not that somebody cancelled.
      this.replace((id) => (id === res.id ? failed : new AppError('cancelled', 'Cancelled.', { detail: { cause: failed.code } })), true);
      return;
    }
    const entry = this.settle(res.id);
    if (res.ok) entry?.resolve(res.result);
    else entry?.reject(AppError.fromJSON(res.error));
    this.watchRunning();
  }

  private abort(id: number): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    entry.aborted = true;
    this.worker?.postMessage({ id, cancel: true }, []);
    // The worker runs calls in the order sent, so it can only be running the oldest call it
    // has not answered. The caller of a later call is answered here; its entry stays, since
    // the worker may have started it while an earlier answer is still on its way. A caller
    // that asked to wait for the answer gets the worker's own, or the hard cancel's.
    if (this.pending.keys().next().value !== id && !entry.waitForAnswer) entry.reject(cancelled());
    this.watchRunning();
  }

  /**
   * Once the worker's current call (the oldest unanswered one) is an aborted one, it has
   * HARD_CANCEL_MS to answer. An op inside a synchronous WASM call never sees the cancel;
   * only terminating the worker stops it.
   */
  private watchRunning(): void {
    const running = this.pending.values().next().value;
    if (running?.aborted && running.hardCancel === undefined) {
      running.hardCancel = setTimeout(() => this.replace(cancelled, false), HARD_CANCEL_MS);
    }
  }

  /**
   * Terminates the worker and rejects every pending call with `errorFor(id)`. Then a fresh
   * worker replays the session, unless this crash comes within CRASH_WINDOW_MS of the
   * respawn after an earlier crash (a hard cancel is not a crash): then the client stops,
   * and every call fails with detail { reload: 1 }.
   */
  private replace(errorFor: (id: number) => AppError, crashed: boolean): void {
    this.worker?.terminate();
    const stop =
      crashed && this.crashRespawnedAt !== null && Date.now() - this.crashRespawnedAt < CRASH_WINDOW_MS;
    for (const id of [...this.pending.keys()]) {
      const error = errorFor(id);
      this.settle(id)?.reject(stop ? reloadNeeded(error) : error);
    }
    if (stop) {
      this.worker = null;
      return;
    }
    if (crashed) this.crashRespawnedAt = Date.now();
    this.start();
    for (const [op, args] of this.replay?.() ?? []) {
      // Nobody awaits a replayed call: if it fails, the next call that needs the session reports it.
      this.request(op, args, {}).catch(() => {});
    }
  }
}
