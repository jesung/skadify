// The scan for the connectors a part already has, asked for the part the seat card shows (DESIGN §8.1, §8.4; what the
// card says of it is ui/steps/OldMount.tsx's `SeatNote`). In the `steps` chunk: nothing in the first load imports this
// file. The first load reads only its answer's place in the store (`found`), which "Looks good!" waits for.
//
// The rules:
// - Once per model object. `want()` asks for the store's model when no scan of that object is out or written; a turn,
//   a board change, Back and a reopened step keep the object, so they ask nothing.
// - After the example. The scan is sent once the seat card's example of the pose shown has answered (or none will be
//   asked), so the example connectors are drawn first; "Looks good!" waits for both either way.
// - Nothing is aborted and nothing aborts it. The call has no signal and goes straight to the client, outside the
//   controller's queue, and never sets `busy`. A call nobody wants any more runs to its end and its answer is dropped.
// - Every scan ends in the store or is forgotten. An answer, nothing found and a failure are each written as `found`
//   for their model. A scan whose model the store has left is forgotten the moment the model changes, so "asked and
//   not written" always means "still out": the part asks again when it is shown again.
// - A call answered `cancelled` (a respawn another call caused) is sent once more. A second one, or any other error,
//   ends the scan as nothing to say.
import type { ModelData } from '../geom/types';
import { AppError, type FoundMount } from '../rpc/protocol';
import type { Controller, GeomClient } from './controller';
import { flowView } from './flow';
import { exampleOf, type HangsExample } from './side';
import type { AppState, Store } from './store';

/** How long a scan is out before the seat card says it is checking: a scan of a few milliseconds says nothing. */
export const CHECKING_AFTER_MS = 300;

/**
 * What the scan of the state's model found: undefined while it has not ended, null for nothing to say (nothing found,
 * or a scan that could not finish), else the find.
 */
export function foundOf({ found, model }: Pick<AppState, 'found' | 'model'>): FoundMount | null | undefined {
  return found && found.model === model ? found.mount : undefined;
}

export class FoundMounts {
  /** The model whose scan is out or written; null when the store's model has neither. */
  private asked: ModelData | null = null;
  /** The number of the scan that may still be written: a model change raises it. */
  private seq = 0;
  /** The scan out has been out for CHECKING_AFTER_MS. */
  private slow = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: Store,
    private readonly geom: () => Pick<GeomClient, 'call'>,
    private readonly example: () => HangsExample | null,
  ) {
    // In the notification that changes the model: the scan out is forgotten, and an answer of the model before is
    // dropped, so its mesh is not kept alive here.
    store.subscribe((s) => {
      if (this.asked !== null && s.model !== this.asked) this.forget();
      if (s.found && s.found.model !== s.model) store.set({ found: null });
    });
  }

  /** The scan of the model on screen has been out long enough to say so. */
  checking(): boolean {
    return this.slow;
  }

  /** Calls `listener` when `checking()` changes; returns the unsubscribe function. */
  watch(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private settle(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.slow) return;
    this.slow = false;
    for (const listener of [...this.listeners]) listener();
  }

  private forget(): void {
    this.asked = null;
    this.seq++;
    this.settle();
  }

  /**
   * The example of the pose shown is still to come: asked for and not answered, or about to be asked (ui/Guided.tsx
   * asks once Hangs shows an unconfirmed pose that has none, and the side skadify suggests is answered a render before
   * that). The scan goes behind it.
   */
  private exampleAhead(s: AppState): boolean {
    if (!s.mount || !s.back || s.back.confirmed) return false;
    const example = exampleOf(s, this.example());
    if (example) return example.status === 'pending';
    const { shown, active } = flowView(s);
    return shown === 'hangs' || shown === active;
  }

  /**
   * The seat card's wish, at each of its renders: the scan of the store's model, unless one is out or written. No
   * effect outside ready, while something is in flight (a model update on its way would be what the scan reads), or
   * while the example is still to come: the render that follows each of those ends asks again.
   */
  want(): void {
    const s = this.store.get();
    const { model } = s;
    if (s.phase !== 'ready' || s.busy !== null || !model || model === this.asked || this.exampleAhead(s)) return;
    this.asked = model;
    const seq = ++this.seq;
    this.timer = setTimeout(() => {
      this.slow = true;
      for (const listener of [...this.listeners]) listener();
    }, CHECKING_AFTER_MS);
    void this.scan(seq, model);
  }

  private async scan(seq: number, model: ModelData): Promise<void> {
    let mount: FoundMount | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        mount = await this.geom().call('analyze.mounts', {});
        break;
      } catch (e) {
        // Sent once more only after another call's respawn, and only while the model is still the store's.
        if (!(e instanceof AppError && e.code === 'cancelled') || seq !== this.seq) break;
      }
    }
    // The store has left the model: `forget` has cleared its place already.
    if (seq !== this.seq) return;
    this.settle();
    this.store.set({ found: { model, mount } });
  }
}

const scans = new WeakMap<Controller, FoundMounts>();

/** The one `FoundMounts` of a controller. */
export function foundMountOf(controller: Controller): FoundMounts {
  let found = scans.get(controller);
  if (!found) {
    found = new FoundMounts(controller.modelHost().store, () => controller.geom(), () => controller.example());
    scans.set(controller, found);
  }
  return found;
}
