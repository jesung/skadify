// The worker side of the RPC (DESIGN §4.4, §4.5): runs one op at a time in arrival order,
// lets ops observe cancellation, and never lets a raw error cross to the main thread.
import { AppError, type AppErrorJSON, type OpArgs, type OpResult, type Req, type Res, type StageName } from './protocol';

export interface OpContext {
  /** Throws AppError('cancelled') once the caller has aborted this call. */
  check(): void;
  progress(stage: StageName, frac: number | null): void;
  /** Gives queued messages, a cancel among them, a chance to arrive. */
  yield(): Promise<void>;
}

export type Handlers<Ops> = {
  [K in keyof Ops]: (args: OpArgs<Ops, K>, ctx: OpContext) => OpResult<Ops, K> | Promise<OpResult<Ops, K>>;
};

/** The worker's global scope, or one end of a channel in tests. */
export interface ServerPort {
  postMessage(message: Res): void;
  onmessage: ((event: MessageEvent<Req>) => void) | null;
}

const cancelled = (): AppError => new AppError('cancelled', 'Cancelled.');

/** One task later, so the event loop can deliver messages in between. */
function tick(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

// After an Emscripten abort or a failed memory grow the WASM instance is unusable.
function isFatal(e: unknown, message: string): boolean {
  return (
    (e instanceof WebAssembly.RuntimeError && /Aborted|unreachable|out of memory/.test(message)) ||
    (e instanceof RangeError && /memory/i.test(message))
  );
}

function toErrorJSON(e: unknown): AppErrorJSON {
  if (e instanceof AppError) return e.toJSON();
  const message = e instanceof Error ? e.message : String(e);
  // A fatal error is reported as out-of-memory (§4.5): manifold-3d's failed allocation arrives as an Emscripten
  // abort, RuntimeError('Aborted()'), not as a RangeError or a bad_alloc.
  const fatal = isFatal(e, message);
  const code = fatal || e instanceof RangeError || /memory/i.test(message) ? 'out-of-memory' : 'internal';
  const json: AppErrorJSON = { code, message, recoverable: true };
  if (fatal) json.fatal = true;
  return json;
}

export function serve<Ops>(port: ServerPort, handlers: Handlers<Ops>): void {
  // Calls received and not yet answered, with their cancel flag.
  const live = new Map<number, { cancelled: boolean }>();
  let queue = Promise.resolve();

  async function run(id: number, op: string, args: unknown, state: { cancelled: boolean }): Promise<void> {
    const ctx: OpContext = {
      check: () => {
        if (state.cancelled) throw cancelled();
      },
      progress: (stage, frac) => port.postMessage({ id, progress: { stage, frac } }),
      yield: tick,
    };
    try {
      ctx.check();
      if (!Object.hasOwn(handlers, op)) throw new AppError('internal', `Unknown operation ${op}.`);
      const handler = handlers[op as keyof Ops] as (args: unknown, ctx: OpContext) => unknown;
      port.postMessage({ id, ok: true, result: await handler(args, ctx) });
    } catch (e) {
      port.postMessage({ id, ok: false, error: toErrorJSON(e) });
    } finally {
      live.delete(id);
    }
  }

  port.onmessage = ({ data }) => {
    if ('cancel' in data) {
      const state = live.get(data.id);
      if (state) state.cancelled = true;
      return;
    }
    const state = { cancelled: false };
    live.set(data.id, state);
    const { id, op, args } = data;
    queue = queue.then(() => run(id, op, args, state));
  };
}
