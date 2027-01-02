// The scan for the connectors a part already has, asked for the part the seat card is about to show (DESIGN §8.1, §8.4;
// the wait for it is ui/steps/OldMount.tsx's `ScanWait`, and the card that shows a find in red and asks is the marking
// card, which app/oldMount.ts works out behind that wait). In the `steps` chunk: nothing in the first load imports this
// file. The first load reads only its answer's place in the store (`found`), which the seat card waits for
// (app/guided.ts's `scanHeld`, and `asksFirst` for a find that is asked about first).
//
// The rules:
// - Once per model object. `want()` asks for the store's model when no scan of that object is out or written; a turn,
//   a board change, Back and a reopened step keep the object, so they ask nothing.
// - After the example. The scan is sent once the seat card's example of the pose shown has answered (or none will be
//   asked), so the example connectors are drawn first; the seat card waits for both either way.
// - Nothing is aborted and nothing aborts it. The call has no signal and goes straight to the client, outside the
//   controller's queue, and never sets `busy`. A call nobody wants any more runs to its end and its answer is dropped.
// - Every scan ends in the store or is forgotten. An answer, nothing found and a failure are each written as `found`
//   for their model. A scan whose model the store has left is forgotten the moment the model changes, so "asked and
//   not written" always means "still out": the part asks again when it is shown again.
// - A call answered `cancelled` (a respawn another call caused) is sent once more. A second one, or any other error,
//   ends the scan as nothing to say.
// - Both finds come in one answer; one of them leads (`leadOf`).
// - How far it is. The worker's fractions are kept as the highest of the scan out, so the wait's bar never moves back,
//   not even when the call is sent once more. A fraction of a scan the store has left is dropped.
// - The wait goes on past the answer of a find that asks (`asksFirst`): the sentence stays, with no fraction, until the
//   card is in the store or the find no longer asks. The sentence's 300 ms start again at such an answer when it has
//   not been said yet, and `waitOn()` starts them for a wait with no scan out (a return to the wait).
// - The sentence's clock is the wait's. A wait that leaves the screen with no scan out (`waitOff()`: a step opened from
//   the strip while the card is worked out) stops the clock and takes the sentence back, and an answer that asks with no
//   wait on screen settles as any other; the wait drawn again starts its 300 ms afresh. A scan still out keeps its clock:
//   it has been out that long.
// - Kept is the part's. "Keep them" and "Put them back" mark a model object, and so does a part whose card could not
//   be worked out (nothing can be cut from it, or the list or the cut failed); every answer for a marked object is
//   written with `kept`. A unit change or a body switched off makes a new object, which is asked again. Nothing is
//   stored in the browser.
import { DETECT_PARALLEL_DEG } from '../geom/tolerances';
import type { ModelData, Vec3 } from '../geom/types';
import { AppError, type FoundExisting, type FoundMount, type FoundRecess, type RecessSlot } from '../rpc/protocol';
import type { Controller, GeomClient } from './controller';
import { flowView } from './flow';
import { asksFirst } from './guided';
import { exampleOf, type HangsExample } from './side';
import type { AppState, FoundLead, FoundState, Store } from './store';

/** How long a wait lasts before the wait card says it is checking: a scan of a few milliseconds says nothing. */
export const CHECKING_AFTER_MS = 300;

const PARALLEL_COS = Math.cos((DETECT_PARALLEL_DEG * Math.PI) / 180);

/**
 * The way down the slots say (§6.7): a slot hangs from its round top and is entered at its other end, so down is
 * against the `axis` of a slot that has a way up. The unit mean of them; null when there is no slot, when one of them
 * has no way up (two round ends), or when one is not within DETECT_PARALLEL_DEG of the first: slots that could not go
 * onto one board together say nothing.
 */
export function slotsDown(slots: readonly RecessSlot[]): Vec3 | null {
  const first = slots[0]?.axis;
  if (!first) return null;
  let [x, y, z] = [0, 0, 0];
  for (const { up, axis: a } of slots) {
    if (!up || a[0] * first[0] + a[1] * first[1] + a[2] * first[2] < PARALLEL_COS) return null;
    [x, y, z] = [x + a[0], y + a[1], z + a[2]];
  }
  const len = Math.hypot(x, y, z);
  return [-x / len + 0, -y / len + 0, -z / len + 0];
}

/**
 * Which find is said (§8.4): sure hooks; else a slotted plate the cut can take off, said as sure; else hooks that are
 * a maybe; else nothing. Slots with no `standsOn` say nothing. A plate that leads says the way its slots hung
 * (`slotsDown`), as hooks say their lips'.
 */
export function leadOf(mount: FoundMount | null, recess: FoundRecess | null): FoundLead | null {
  const plate = recess?.standsOn ?? null;
  if (mount?.tier === 'sure') return { kind: 'mount', surface: mount.surface, tier: 'sure', down: mount.down };
  if (plate && recess) return { kind: 'recess', surface: plate, tier: 'sure', down: slotsDown(recess.slots) };
  if (mount) return { kind: 'mount', surface: mount.surface, tier: 'maybe', down: mount.down };
  return null;
}

/** The store's `found` for an answer of the scan of `model`. */
export function foundState(model: ModelData, { mount, recess }: FoundExisting, kept = false): FoundState {
  const found: FoundState = { model, mount, recess, lead: leadOf(mount, recess) };
  return kept ? { ...found, kept: true } : found;
}

/**
 * What the scan of the state's model found, as it is said: undefined while it has not ended, null for nothing to say
 * (nothing found, nothing that leads, or a scan that could not finish), else the find that leads.
 */
export function foundOf({ found, model }: Pick<AppState, 'found' | 'model'>): FoundLead | null | undefined {
  return found && found.model === model ? found.lead : undefined;
}

export class FoundMounts {
  /** The model whose scan is out or written; null when the store's model has neither. */
  private asked: ModelData | null = null;
  /** The number of the scan that may still be written: a model change raises it. */
  private seq = 0;
  /** The wait has lasted CHECKING_AFTER_MS: the sentence is said. */
  private slow = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** How far the scan out is: the highest fraction the worker has said of it; null before the first and after its end. */
  private frac: number | null = null;
  /** A scan is out: sent and not answered. */
  private out = false;
  /** The wait card is on screen: from its first `want()` or `waitOn()` to its `waitOff()`. */
  private shown = false;
  /** The models whose connectors the user said to keep. */
  private readonly kept = new WeakSet<ModelData>();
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
      // The wait of a find that asks ends with its card in the store, or when the find no longer asks (kept, removed,
      // confirmed).
      else if (s.found && s.found.model === this.asked && (s.removal || !asksFirst(s))) this.settle();
    });
  }

  /** The scan of the model on screen has been out long enough to say so. */
  checking(): boolean {
    return this.slow;
  }

  /** How far the scan out is, from 0 to under 1; null while the worker has said no fraction of it. It never goes back. */
  progress(): number | null {
    return this.frac;
  }

  /** Calls `listener` when `checking()` or `progress()` changes; returns the unsubscribe function. */
  watch(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private settle(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const said = this.slow || this.frac !== null;
    this.slow = false;
    this.frac = null;
    if (said) this.tell();
  }

  /**
   * The connectors of `model` are kept as it stands: a find of it is not asked about. "Keep them", "Put them back", and a
   * part whose card could not be worked out (app/oldMount.ts). The answer already written for it is written again with
   * the flag; one still to come is written with it.
   */
  keep(model: ModelData): void {
    this.kept.add(model);
    const { found } = this.store.get();
    if (found && found.model === model && !found.kept) this.store.set({ found: { ...found, kept: true } });
  }

  private forget(): void {
    this.asked = null;
    this.seq++;
    this.out = false;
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
   * The wait card's wish, at each of its renders: the scan of the store's model, unless one is out or written. No
   * effect outside ready, while something is in flight (a model update on its way would be what the scan reads), or
   * while the example is still to come: the render that follows each of those ends asks again.
   */
  want(): void {
    this.shown = true;
    const s = this.store.get();
    const { model } = s;
    if (s.phase !== 'ready' || s.busy !== null || !model || model === this.asked || this.exampleAhead(s)) return;
    this.asked = model;
    const seq = ++this.seq;
    this.arm();
    void this.scan(seq, model);
  }

  /** The sentence's clock: said once the wait has lasted CHECKING_AFTER_MS from here. */
  private arm(): void {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.slow = true;
      this.tell();
    }, CHECKING_AFTER_MS);
  }

  /**
   * The card of a find is being worked out behind the wait (`ScanWait`, beside app/oldMount.ts's `start`): the
   * sentence's clock runs when it does not already and the sentence is not said. That is the wait come back to, where
   * no scan is sent (the answer stands) and nothing else would ever say the sentence.
   */
  waitOn(): void {
    this.shown = true;
    if (this.slow || this.timer !== undefined) return;
    this.arm();
  }

  /**
   * The wait card left the screen (`ScanWait`'s unmount). With no scan out the clock stops and the sentence is taken
   * back: nothing would settle them while a find's card is not written, and the wait drawn again would say the
   * sentence at once, however short its own run.
   */
  waitOff(): void {
    this.shown = false;
    if (!this.out) this.settle();
  }

  private async scan(seq: number, model: ModelData): Promise<void> {
    let said: FoundExisting = { mount: null, recess: null };
    // Only while the scan is out and still the one that may be written, and only forward: the call sent once more
    // starts at nothing again, which must not move the bar back.
    let out = true;
    this.out = true;
    const onProgress = ({ frac }: { frac: number | null }): void => {
      if (!out || seq !== this.seq || frac === null || frac <= (this.frac ?? -1)) return;
      this.frac = frac;
      this.tell();
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        said = await this.geom().call('analyze.existing', {}, { onProgress });
        break;
      } catch (e) {
        // Sent once more only after another call's respawn, and only while the model is still the store's.
        if (!(e instanceof AppError && e.code === 'cancelled') || seq !== this.seq) break;
      }
    }
    out = false;
    // The store has left the model: `forget` has cleared its place already, and a scan of the next model may be out.
    if (seq !== this.seq) return;
    this.out = false;
    const found = foundState(model, said, this.kept.has(model));
    // A find that asks: the wait goes on while its card is worked out (app/oldMount.ts). The list and the cut report
    // no fraction, so the bar has none from here (a bar standing at the scan's last value would look stuck). A scan
    // answered before its sentence was due starts the 300 ms again: the red is a second wait, and a part quick in both
    // is told nothing. With no wait on screen (it left while the scan was out) there is nobody to tell: settled, and the
    // wait drawn again starts its own 300 ms.
    if (!this.shown || !asksFirst({ ...this.store.get(), found })) this.settle();
    else {
      if (this.frac !== null) {
        this.frac = null;
        this.tell();
      }
      if (!this.slow) {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.waitOn();
      }
    }
    this.store.set({ found });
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
