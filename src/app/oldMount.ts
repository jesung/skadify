// The card that removes the connectors a part already has, the part that acts (DESIGN §8.2, §8.4; what the card shows
// is ui/steps/OldMount.tsx). In the `steps` chunk: nothing in the first load imports this file. It reaches the
// controller through `modelHost()` (the store, and a model update of kind 'part') and the worker's client.
//
// The rules every method keeps:
// - Nothing is aborted. The list, the pick and the previews go to the worker with no signal, outside the controller's
//   queue: an abort of one would be a hard cancel inside the cut, a respawn, and a `cancelled` for whatever the
//   controller had sent behind it. A call nobody wants any more runs to its end and its answer is dropped.
// - One at a time, the latest wins. Every action takes the next number (the button, a chip, a click, "Remove them",
//   leaving). The card's calls go to the worker one at a time, a call left in flight by a closed card counted too; of
//   the actions waiting only the latest is sent. A click on the part is an action only once it hits: until pick.ray
//   has answered it has written nothing, so it displaces no list or preview that waits, and one that misses leaves
//   that one to be sent. A preview is written only while the card's plane is the one it was asked for.
// - A click on the red changes nothing, unless the flat surface under it is another listed surface. The red is what
//   the preview shows to come off: everything that stands more than the cut's own margin past the card's plane. Such
//   a click writes nothing until its surface is known, and ends as a miss does unless that surface is a listed one on
//   another plane (a raised pad the connectors stand on, inside the red of the wall under it), which is chosen.
// - Only over its own last write. `removal` is written only while the store's is still the object written last here,
//   on the model the card was opened on. The controller's `removal: null` and `end()` break that chain; only `start()`
//   begins a new one. A card that was closed is never written back, whatever arrives later.
// - No store `busy` for the list, the pick and the previews: picking stays on and the chips stay live.
// - The card the scan opens (`start`'s `asked`, §8.4) is worked out behind the wait card and written once, whole: the
//   list and the first preview change `last` here and nothing in the store (`quiet`), so the wait stays until the red
//   is ready. At its end the card is written only while it can still be asked (`asksFirst`, nothing in flight, the
//   seat's steps shown); a part no cut can be made on (the list or the preview failed, or the part is not solid) is
//   kept instead, so the seat card follows the wait. A run whose wait left the screen is dropped (`leave`).
// - A call answered `cancelled` (a respawn another call caused) is sent once more. A second one, or any other error, is
//   the action's failure, said on the card. An error only a reload helps is the error phase.
// - A call left in flight that crashes the worker takes the controller's calls behind it along, as `cancelled`. It is
//   still not aborted at leaving (that would be the same respawn, every time, instead of only on a crash): the client
//   names the crash in those answers (`detail.cause`), and `describeError` says it in place of a load's words.
// "Remove them" and "Put them back" replace the model through the controller, as its model updates of kind 'part'.
import { BEHIND_DIST, WALL_DIST } from '../geom/tolerances';
import type { MarkedSurface, ModelData, Plane, Vec3 } from '../geom/types';
import { AppError, type AppErrorJSON, type GeomOps, type OpArgs, type OpName, type OpResult } from '../rpc/protocol';
import type { Controller, GeomClient, ModelHost } from './controller';
import { toErrorJSON } from './errors';
import { flowView } from './flow';
import { asksFirst } from './guided';
import { foundMountOf, foundOf } from './foundMount';
import type { RemovalState } from './store';

/** A removal that was never sent ends as one the user cancelled does: only the user's Cancel stops it before it is sent. */
const NOT_SENT: AppErrorJSON = { code: 'cancelled', message: 'Cancelled.', recoverable: true };

/** A put-back a respawn interrupted, with nothing to say what caused it: the part is as it was, and a second press works. */
const PUT_BACK_INTERRUPTED: AppErrorJSON = { code: 'internal', message: 'Put them back was interrupted.', recoverable: true };

/** The list's own rule for repeats (§8.3): one surface when the normals are within 1° and the offsets within WALL_DIST. */
const SAME_COS = Math.cos(Math.PI / 180);
const samePlane = (a: Plane, b: Plane): boolean => a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] >= SAME_COS && Math.abs(a.d - b.d) <= WALL_DIST;

export class OldMount {
  /** The number of the latest action. */
  private seq = 0;
  /** The number the open card began with: an action numbered below it belongs to a card that was left. */
  private since = 0;
  /** The card's state as written last here; null once the card was left. */
  private last: RemovalState | null = null;
  /** The model the open card's list and previews are of; null once the card was left, so the mesh is not kept. */
  private model: ModelData | null = null;
  /** A call of the card is with the worker. */
  private running = false;
  /** The latest list or preview waiting behind it: its action has written the card's state, so it must be sent. */
  private waiting: (() => Promise<void>) | null = null;
  /** The card's list is the one waiting: nothing of the card goes before it. */
  private listWaits = false;
  /** The latest click waiting behind it. It has chosen nothing yet, so it replaces `waiting` only once it selects. */
  private clicked: (() => Promise<void>) | null = null;
  /** "Put them back" is under way. */
  private restoring = false;
  /** The scan's card is being worked out behind the wait card (`start`'s `asked`): `last` is not in the store yet. */
  private quiet = false;

  constructor(
    private readonly host: ModelHost,
    private readonly geom: () => Pick<GeomClient, 'call'>,
    private readonly cancelAll: () => void,
    /** The user keeps the connectors of a model (app/foundMount.ts's `keep`): what "Put them back" says of the part. */
    private readonly keepModel: (model: ModelData) => void,
  ) {}

  /** The open card, while the store's is this object's last write on the model it was opened on. */
  private card(): RemovalState | null {
    const s = this.host.store.get();
    return this.last !== null && (this.quiet ? !s.removal : s.removal === this.last) && s.model === this.model ? this.last : null;
  }

  /** Writes `patch` for action `n`; false, with nothing written, when the card is no longer that action's. */
  private write(n: number, patch: Partial<RemovalState>): boolean {
    const card = n < this.since ? null : this.card();
    if (!card) return false;
    this.last = { ...card, ...patch };
    if (!this.quiet) this.host.store.set({ removal: this.last });
    return true;
  }

  /** An action's last write: the card stops working with it, unless a later action waits. */
  private done(n: number, patch: Partial<RemovalState>): void {
    this.write(n, this.waiting || this.clicked ? patch : { ...patch, working: null });
  }

  /**
   * Runs `task` once the card's call in flight has answered. A list or a preview that waited is dropped for a later
   * one, and takes any click waiting with it (the click is the older action). A click that waited is dropped for a
   * later click only: the list or preview waiting stays.
   */
  private run(task: () => Promise<void>, kind: 'list' | 'preview' | 'click'): void {
    if (!this.running) return this.send(task);
    if (kind === 'click') {
      this.clicked = task;
      return;
    }
    this.waiting = task;
    this.listWaits = kind === 'list';
    this.clicked = null;
  }

  private send(task: () => Promise<void>): void {
    this.running = true;
    void task().then(() => {
      this.running = false;
      // A click goes before the preview that waits: pick.ray is short, and a hit saves the preview nobody would see.
      // It never goes before the card's list, which a click needs to find its chip.
      const click = this.listWaits ? null : this.clicked;
      const next = click ?? this.waiting;
      if (click) this.clicked = null;
      else this.waiting = null;
      if (!click) this.listWaits = false;
      if (next) this.send(next);
      // An action that ended without a word (a click that missed): nothing is in flight or waiting any more.
      else if (this.last?.working === 'list' || this.last?.working === 'preview') this.write(this.since, { working: null });
    });
  }

  /**
   * One call of action `n`, with no signal. Answered `cancelled`, it is sent once more while the card is still that
   * action's: a card that was left has nobody to answer, and a second call would only keep the worker from the next.
   */
  private async ask<K extends OpName<GeomOps>>(n: number, op: K, args: OpArgs<GeomOps, K>): Promise<OpResult<GeomOps, K>> {
    try {
      return await this.geom().call(op, args);
    } catch (e) {
      if (!(e instanceof AppError && e.code === 'cancelled') || n < this.since || !this.card()) throw e;
      return this.geom().call(op, args);
    }
  }

  /** After repeated crashes only a reload helps: the error phase, as for any update. The card closes with the phase. */
  private stop(error: AppErrorJSON): void {
    if (this.host.store.get().phase === 'ready') this.host.store.set({ phase: 'error', error });
  }

  /** Action `n`'s call failed: said on the card while `shown` holds, the selection and its plane kept. */
  private fail(n: number, e: unknown, shown: boolean): void {
    const error = toErrorJSON(e);
    if (error.detail?.reload === 1) this.stop(error);
    else if (shown) this.done(n, { failed: error, preview: null });
  }

  /** build.removal of `plane`, written while it is still the card's plane. */
  private async preview(n: number, plane: Plane): Promise<void> {
    try {
      const preview = await this.ask(n, 'build.removal', { plane });
      if (this.last?.plane === plane) this.done(n, { preview });
    } catch (e) {
      this.fail(n, e, this.last?.plane === plane);
    }
  }

  /**
   * The button, and the wait for a find that asks (`asked`; the quiet run, above): opens the card, lists the surfaces
   * with something standing on them, selects one and previews it. With
   * `found`, the surface the scan found (app/foundMount.ts), the card opens on it: on its chip when the list has it,
   * previewed at the row's own plane, else on the extra chip at the found plane, as a click on the part chooses
   * (`markAt`). Without it, on the first row. No effect unless a ready model with at least one side is on screen,
   * nothing is in flight and no card is open.
   */
  start(found?: MarkedSurface, asked = false): void {
    const s = this.host.store.get();
    if (s.phase !== 'ready' || s.busy !== null || !s.model || !s.back?.candidates.length || s.removal || (this.quiet && this.model === s.model)) return;
    const n = (this.since = ++this.seq);
    this.model = s.model;
    this.last = { surfaces: null, picked: null, selected: null, plane: null, preview: null, notFlat: false, marks: 0, working: 'list', failed: null, ...(asked && { asked }) };
    this.quiet = asked;
    if (!asked) this.host.store.set({ removal: this.last });
    this.run(async () => {
      try {
        const surfaces = await this.ask(n, 'analyze.surfaces', {});
        const listed = found ? surfaces.findIndex((row) => samePlane(row.plane, found.plane)) : 0;
        const row = surfaces[listed];
        const patch: Partial<RemovalState> | null = row ? { selected: listed, plane: row.plane } : found ? { selected: 'picked', picked: found, plane: found.plane } : null;
        if (!patch?.plane) this.done(n, { surfaces });
        else if (this.write(n, { surfaces, ...patch, working: 'preview' })) await this.preview(n, patch.plane);
      } catch (e) {
        this.fail(n, e, true);
      }
      // The scan's card: shown whole, while the part is still on the seat's screens with nothing in flight. Else it
      // is dropped, and the wait card asks for it again when it is drawn again.
      if (!asked || n !== this.since || !this.quiet) return;
      const now = this.host.store.get();
      const card = this.card();
      const { shown } = flowView(now);
      this.quiet = false;
      const cannot = card && (card.failed !== null || card.preview?.blocked === 'not-solid');
      if (card && !cannot && asksFirst(now) && now.busy === null && (shown === 'side' || shown === 'hangs')) this.host.store.set({ removal: card });
      else {
        this.end();
        if (cannot && now.model) this.keepModel(now.model);
      }
    }, 'list');
  }

  /** A chip: that surface is selected and previewed, again too. No effect without a card or while it removes. */
  select(which: number | 'picked'): void {
    const card = this.card();
    const surface = which === 'picked' ? card?.picked : card?.surfaces?.[which];
    if (!card || !surface || card.working === 'remove') return;
    const n = ++this.seq;
    const { plane } = surface;
    this.write(n, { selected: which, plane, preview: null, notFlat: false, failed: null, working: 'preview' });
    this.run(() => this.preview(n, plane), 'preview');
  }

  /**
   * A click on the part: the flat surface under it is marked, selected and previewed. A miss changes nothing; a spot
   * that is not flat clears the selection and says so. Nothing is written until pick.ray has answered, and the steps
   * after it happen only while this click is still the latest action, so a chip chosen since is never overwritten.
   * Only when it writes its choice is the click the action that counts: a preview that waited (a chip chosen before
   * the click) is dropped then, or with the click's failure, which is the card's last word; after a miss, or a hit a
   * later click replaced before its surface was known, it is sent.
   *
   * A click on the red (a point more than BEHIND_DIST past the card's plane, while its preview takes something off:
   * the cut's own rule for what comes off) is a click on what is already chosen. It writes nothing until its surface
   * is known, and then goes on only when that surface is a listed one on another plane; on anything else (a
   * connector's own face or side, a spot that is not flat, the card's own surface) it ends as a miss does.
   * A failure while its surface is asked for is the click's failure, as for any click.
   */
  markAt(originM: Vec3, dirM: Vec3): void {
    const open = this.card();
    if (!open || open.working === 'remove') return;
    const n = ++this.seq;
    this.run(async () => {
      try {
        const hit = await this.ask(n, 'pick.ray', { originM, dirM });
        if (!hit || n !== this.seq) return;
        const at = this.last;
        const onRed = !!at?.preview?.removed && at.plane !== null && at.plane.n[0] * hit.pointM[0] + at.plane.n[1] * hit.pointM[1] + at.plane.n[2] * hit.pointM[2] - at.plane.d > BEHIND_DIST;
        if (!onRed && !this.write(n, { marks: (this.last?.marks ?? 0) + 1, working: 'preview' })) return;
        const surface = await this.ask(n, 'analyze.surfaceAt', { tri: hit.tri });
        if (n !== this.seq) return;
        // A surface the list has selects its chip; any other is the picked one, in the place of the one before it.
        const listed = surface ? (this.last?.surfaces ?? []).findIndex((s) => samePlane(s.plane, surface.plane)) : -1;
        const row = this.last?.surfaces?.[listed];
        // On the red, anything but another listed surface ends as a miss does: nothing written, a preview that waited
        // is sent.
        if (onRed && (!row || !at?.plane || samePlane(row.plane, at.plane))) return;
        // Only here does the click choose: a later click that came while the surface was asked for leaves the preview
        // that waits to be sent, should it miss.
        this.waiting = null;
        if (!surface) return this.done(n, { selected: null, plane: null, preview: null, notFlat: true, failed: null });
        const marked: MarkedSurface = row ?? surface;
        const patch: Partial<RemovalState> = row ? { selected: listed } : { selected: 'picked', picked: surface };
        // A click on the red is counted only here: it wrote nothing before its surface was known.
        const counted = onRed ? { marks: (this.last?.marks ?? 0) + 1 } : {};
        if (this.write(n, { ...patch, ...counted, plane: marked.plane, preview: null, notFlat: false, failed: null, working: 'preview' })) await this.preview(n, marked.plane);
      } catch (e) {
        if (n === this.seq) this.waiting = null;
        this.fail(n, e, n === this.seq);
      }
    }, 'click');
  }

  /**
   * "Remove them": session.removeMount at the previewed plane, with the way the found lips hang when that plane is the
   * found wall's, as a model update of kind 'part'. No effect without a card, while it works, after a failure, on a
   * refused preview, or on another model than the previewed one. The controller's update resolves to nothing, so what
   * happened is read here when it settles.
   */
  async remove(): Promise<void> {
    const card = this.card();
    const model = this.model;
    const plane = card?.plane;
    if (!card || !model || !plane || card.working !== null || card.failed || !card.preview?.removed) return;
    const n = ++this.seq;
    const { restore } = this.host.store.get();
    // Only a cut at the found surface carries the way the old connectors hung (§6.7): the lips of hooks, the slots of a
    // plate. On another surface they did not stand.
    const find = foundOf(this.host.store.get());
    const down = find && samePlane(plane, find.surface.plane) ? find.down : null;
    this.write(n, { working: 'remove' });
    const out: { model: ModelData | null; error: AppErrorJSON; own: boolean } = { model: null, error: NOT_SENT, own: true };
    await this.host.replace((now) =>
      now !== model
        ? null
        : async (options) => {
            try {
              out.model = await this.geom().call('session.removeMount', down ? { plane, down } : { plane }, options);
            } catch (e) {
              out.error = toErrorJSON(e);
              // Its own signal aborted: the user cancelled it, by the card's Cancel or the status strip's.
              out.own = options.signal?.aborted === true;
              throw e;
            }
            const cut = out.model;
            return () => cut;
          },
    );
    // The removal stands, cancelled on the way or not (the store follows the session): the controller's patch has
    // closed the card and ended what could be put back, which is written again here, long before the seat card returns
    // (the analysis runs first): the part before the first removal, so a second removal keeps the first's. A part whose
    // first connectors went before a unit or body change has none. A file loaded meanwhile superseded the removal:
    // nothing is written, and the controller resyncs.
    if (out.model) {
      const kept = restore ?? (model.removed ? null : model);
      if (kept && this.host.store.get().model === out.model) this.host.store.set({ restore: kept });
      return;
    }
    const s = this.host.store.get();
    if (out.error.detail?.reload === 1) this.stop(out.error);
    // Cancelled, or never sent: the card is as it was before the press. One the user did not cancel (a respawn another
    // call caused) says so, so a press never looks as if it did nothing.
    else if (out.error.code === 'cancelled') this.write(n, { working: null, failed: out.own ? null : out.error });
    // Any other failure is said on the card. With the card gone (a step opened from the strip) and the part still the
    // one on screen, it is the error phase, as a failed unit change: no card is left to say it.
    else if (!this.write(n, { working: null, preview: null, failed: out.error }) && s.phase === 'ready' && s.model === model) this.host.store.set({ phase: 'error', error: out.error });
  }

  /** The card's Cancel, shown while the removal is being applied. */
  cancel(): void {
    this.cancelAll();
  }

  /**
   * "Put them back" is under way: its link says so. Read at a render, which follows a change of the store: a put-back
   * cancelled before it was sent ends with the store's change before this object learns of it, so it holds only while
   * the store is still busy with a model update.
   */
  puttingBack(): boolean {
    return this.restoring && this.host.store.get().busy?.stage === 'update';
  }

  /**
   * "Put them back": the part as it was before any removal, and the analysis again. The store takes the object main
   * kept, not the worker's copy of it. No effect with nothing to put back, while something is in flight, or with the
   * card open. A failure is the error phase, with the part to put back kept; so is a put-back another call's respawn
   * interrupted. Only one the user cancelled ends without a word.
   *
   * It counts as "Keep them" for the part that comes back (§8.4): the user has just asked for its connectors, so the
   * scan of it brings the seat card with its line, not the card that asks whether to remove them first. Said before the
   * part is restored, so the answer of its scan is written kept; on a put-back that fails it marks a part that is not
   * on screen, which changes nothing.
   */
  async putBack(): Promise<void> {
    const { restore, busy, removal, model } = this.host.store.get();
    if (!restore || busy !== null || removal) return;
    const out: { error: AppErrorJSON | null; own: boolean } = { error: null, own: false };
    this.keepModel(restore);
    this.restoring = true;
    await this.host.replace(() => async (options) => {
      try {
        await this.geom().call('session.load', { model: restore }, options);
      } catch (e) {
        out.error = toErrorJSON(e);
        // Its own signal aborted: the user cancelled it. Any other `cancelled` is a respawn another call caused.
        out.own = out.error.code === 'cancelled' && options.signal?.aborted === true;
        throw e;
      } finally {
        // Answered, whichever way: the update's last change of the store follows, and the link's render reads this.
        this.restoring = false;
      }
      return () => restore;
    });
    this.restoring = false;
    const s = this.host.store.get();
    if (!out.error || out.own || s.phase !== 'ready' || s.model !== model) return;
    // One the user did not cancel is said too, so a press never looks as if it did nothing: by the crash that caused
    // it when the answer names one, else as something to try again. Never as a `cancelled`, which reads as a load's.
    const interrupted = out.error.code === 'cancelled' && out.error.detail?.cause === undefined;
    this.host.store.set({ phase: 'error', error: interrupted ? PUT_BACK_INTERRUPTED : out.error });
  }

  /** The wait card left the screen: a card still being worked out behind it is dropped. */
  leave(): void {
    if (this.quiet) this.end();
  }

  /** "Keep them" (§8.4): the part's connectors are kept as it stands, then the card closes. Kept first: a card closed on a find not yet kept would be asked for again. */
  keep(): void {
    const { model } = this.host.store.get();
    if (model) this.keepModel(model);
    this.end();
  }

  /**
   * Leaving the card, by Back or by its component's unmount (a step opened from the strip, a file, an error, a removal
   * that stood). It aborts nothing.
   */
  end(): void {
    this.seq++;
    this.quiet = false;
    this.last = null;
    // The part is not kept for a card that is gone: a call still in flight took what it needs at its press.
    this.model = null;
    this.waiting = null;
    this.listWaits = false;
    this.clicked = null;
    if (this.host.store.get().removal) this.host.store.set({ removal: null });
  }
}

const mounts = new WeakMap<Controller, OldMount>();

/** The one `OldMount` of a controller. */
export function oldMountOf(controller: Controller): OldMount {
  let mount = mounts.get(controller);
  if (!mount) {
    mount = new OldMount(controller.modelHost(), () => controller.geom(), () => controller.cancel(), (model) => foundMountOf(controller).keep(model));
    mounts.set(controller, mount);
  }
  return mount;
}
