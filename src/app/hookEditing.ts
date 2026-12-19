// Hand editing of the picked layout, the part that edits (B3b; owner decision 4; app/hookEdit.ts for what the screen
// shows; placement/edit.ts; app/history.ts). It loads with the later steps (DESIGN §3.4): nothing in the first load
// imports this file, and the undo history and the edit engine come with it. The controller reaches it through the seam
// in app/hookGround.ts (`provideHookEditing`, filled at the foot of this file when the chunk loads), and keeps only
// what `build`, `exportFile` and the frame need. An edit can exist only once this file is loaded: Hooks is a later step.
//
// The undo history is the single writer of the hooks the user chose (`EditChoices`): every edit below builds one
// `next` and calls `apply` once; `applyHooks` writes `hookEdit` synchronously and `deriveHooks` follows (the check,
// the drawing, the build), latest wins. The controller's `build` and `exportFile` read `placementToBuild`.
import type { TriMesh, Vec2 } from '../geom/types';
import { addItem, afterRerun, itemAt, moveItem, removeAll, removeItem, type EditOutcome } from '../placement/edit';
import { AppError } from '../rpc/protocol';
import type { Placement, SuggestResult, Suggestion } from '../systems/types';
import { FRAME_CHANGED, frameOf, type Controller } from './controller';
import { toErrorJSON } from './errors';
import { editsRemoved, unanswer } from './flow';
import { createHistory, historyLabel, type ConnectorNoun, type History, type HistoryCommand } from './history';
import {
  checkFor,
  choicesOf,
  drawnFor,
  editGround,
  editReady,
  placementOf,
  provideHookEditing,
  recordCheck,
  recordDrawn,
  type EditChoices,
  type EditGround,
  type HookHost,
  type HookNotice,
} from './hookGround';
import { pickedSuggestion, volumeBehind } from './layoutPick';
import { withSpacing } from './spacing';
import type { AppState } from './store';

/** What an edit stands on (`syncHooks`). */
interface HookSeen {
  mesh: object | null;
  mount: object | null;
  system: string;
  connector: string;
  result: SuggestResult | null;
  picked: string | null;
}

/** One controller's hook editing: its undo history, the notices, and the derivation of what follows an edit. */
export class HookEditor {
  constructor(private readonly host: HookHost) {}

  // The controller's own, as the methods below call them.
  private get store(): HookHost['store'] {
    return this.host.store;
  }
  private geom(): ReturnType<HookHost['geom']> {
    return this.host.geom();
  }
  private build(): Promise<void> {
    return this.host.build();
  }
  private compareDraw(index: number): boolean {
    return this.host.compareDraw(index);
  }
  private compareHarvest(): void {
    this.host.compareHarvest();
  }

  /** `pickLayout`: the layout `id` of `result` is the one the history's steps are about, so a pick of it keeps them. */
  keeps(result: SuggestResult | undefined, id: string): boolean {
    const base = this.hookBase;
    return base !== null && base.result === result && base.id === id;
  }

  private hookHistory: History<EditChoices> | null = null;
  /** The layout the history's steps are about: a pick of another one clears it. */
  private hookBase: { result: SuggestResult; id: string } | null = null;
  /** The number of the latest derivation. */
  private hookSeq = 0;
  /** The derivations on the way: the watcher starts none while one runs. */
  private hookBusy = 0;
  /** What the edit stood on when the store last changed (`syncHooks`). */
  private hookSeen: HookSeen | null = null;
  private hookSyncQueued = false;
  private hookListeners: ReadonlyArray<() => void> = [];
  /** What skadify did to the user's hooks, for the panel's status line (owner decision 20); memory only, never stored. */
  private hookNote: HookNotice | null = null;
  /** The notice the edit now being applied sets (the nearest-hole fix). */
  private hookNoteNext: HookNotice | null = null;
  /**
   * The `removed` notice was set while no layout stood picked (the board or the side changed and the comparison came
   * back), so the panel has not shown it yet: it stays through the next pick, whose edit view shows it.
   */
  private hookNoteUnseen = false;

  /** The status line's notice: null for none. It goes with the next edit, undo or pick. */
  hookNotice(): HookNotice | null {
    return this.hookNote;
  }

  private setHookNote(note: HookNotice | null): void {
    if (this.hookNote === note) return;
    this.hookNote = note;
    for (const listener of this.hookListeners) listener();
  }

  /** The edit's undo steps and its base go: nothing of an earlier layout's edit can be undone into another layout. */
  forgetHookEdits(): void {
    this.hookBase = null;
    this.hookSeq++;
    if (this.hookNoteUnseen) this.hookNoteUnseen = false;
    else this.setHookNote(null);
    const history = this.hookHistory;
    if (history && (history.canUndo() || history.canRedo() || history.choices().hooks !== null)) history.clear();
  }

  /** The user's edit of the picked layout, when one stands on the layout the history is about; else null. */
  standingEdit(s: AppState): EditGround | null {
    const ground = editGround(s);
    const base = this.hookBase;
    return ground?.edited && base !== null && base.result === s.place?.result && base.id === ground.picked.id ? ground : null;
  }

  private hookGround(s: AppState): HookSeen {
    return { mesh: s.model?.mesh ?? null, mount: s.mount, system: s.choice.system, connector: s.choice.connector, result: s.place?.result ?? null, picked: pickedSuggestion(s)?.id ?? null };
  }

  /** The history, created with the first selection or edit; from then on the store is watched for what an edit stands on. */
  private hooksHistory(): History<EditChoices> {
    if (this.hookHistory) return this.hookHistory;
    const history = createHistory<EditChoices>({
      read: () => {
        const ground = editGround(this.store.get());
        return ground?.edited ? choicesOf(ground.placement) : { hooks: null };
      },
      apply: (choices) => this.applyHooks(choices),
    });
    history.subscribe(() => {
      for (const listener of this.hookListeners) listener();
    });
    this.hookHistory = history;
    this.hookSeen = this.hookGround(this.store.get());
    // Never inside a store listener: the sync writes the store and may clear the history, so it runs in a microtask.
    this.store.subscribe(() => {
      if (this.hookSyncQueued) return;
      this.hookSyncQueued = true;
      queueMicrotask(() => {
        this.hookSyncQueued = false;
        this.syncHooks();
      });
    });
    return history;
  }

  /**
   * The history's adapter: the choices written to the store before anything is awaited (`hookEdit`, and `place`
   * without its build, so a build of the earlier hooks is dropped), then the derivation. Never rejects.
   */
  private applyHooks(choices: EditChoices): Promise<void> {
    const s = this.store.get();
    const picked = pickedSuggestion(s);
    const { place } = s;
    if (!picked || !place) return Promise.resolve();
    // The history told its listeners before this ran: they are told again when the notice changes.
    const note = this.hookNoteNext;
    this.hookNoteNext = null;
    this.setHookNote(note);
    // Owner decision 17: "These hooks are right" was said of the hooks as they were. A change of them, an undo or a
    // redo too, takes that answer away in the same update (the frame then asks every later step again), and never
    // gives one.
    // An edit ends the list's pointing (TODO GF2): a row removed from the keyboard tells no one it lost the focus, so
    // an undo would bring its hook back lit. The next pointer move or focus points again.
    const asks = { ...(s.flow.answered.hooks ? unanswer(s, 'hooks') : {}), ...(s.hookPointed ? { hookPointed: null } : {}) };
    if (choices.hooks === null) {
      this.store.set({ hookEdit: null, place: { ...place, build: null }, ...asks });
    } else {
      const placement = placementOf(picked.placement, choices.hooks);
      const was = s.hookEdit?.selected ?? null;
      const selected = was !== null && itemAt(placement, was) >= 0 ? was : null;
      this.store.set({ hookEdit: { placement, selected, moving: false }, place: { ...place, build: null }, ...asks });
    }
    return this.deriveHooks();
  }

  /**
   * What follows the hooks as they stand, the latest call only: `place.check` (kept by `recordCheck`; `hookEdit` is set
   * again so the panel, the view and the flow read it), the connectors drawn at the Spacing set (`build.preview`;
   * owner decision 19), and, when nothing is red, the frame's build at that Spacing. The check is the engine's own, on
   * the holes as the board has them: Spacing moves only what is built (systems/spacing.ts), and the build reports what
   * that did. Back at the layout as the engine made it, that layout is drawn and built again. Takes no
   * busy of its own. Never rejects: a failure is shown as the placement's failures are.
   */
  async deriveHooks(attempt = 0): Promise<void> {
    const seq = ++this.hookSeq;
    this.hookBusy++;
    try {
      const s = this.store.get();
      const { mount, place, spacing } = s;
      const ground = editGround(s);
      if (!mount || !place || !ground) return;
      const frame = frameOf(mount);
      const { placement, picked } = ground;
      const current = (): boolean => {
        const now = this.store.get();
        return seq === this.hookSeq && now.mount === mount && now.spacing === spacing && now.place?.result === place.result && editGround(now)?.placement === placement;
      };
      if (!ground.edited) {
        if (!this.compareDraw(place.selected)) {
          const { connectors } = await this.geom().call('build.preview', { frame, placement: withSpacing(placement, spacing) });
          const now = this.store.get().place;
          if (!current() || !now) return;
          this.store.set({ place: { ...now, preview: { id: picked.id, mesh: connectors }, build: null } });
        }
        if (this.store.get().place?.build === null) await this.build();
        return;
      }
      let check = checkFor(placement, mount);
      if (!check) {
        check = await this.geom().call('place.check', { frame, placement, lock: picked.lockFree !== undefined, nearest: true });
        if (!current()) return;
        recordCheck(placement, mount, check);
        const edit = this.store.get().hookEdit;
        if (edit) this.store.set({ hookEdit: { ...edit } });
      }
      const drawn = drawnFor(placement);
      if (!drawn || drawn.spacing !== spacing || this.store.get().place?.preview?.id !== drawn.id) {
        let mesh: TriMesh = { positions: new Float32Array(0), indices: new Uint32Array(0) };
        if (placement.items.length > 0) {
          try {
            mesh = (await this.geom().call('build.preview', { frame, placement: withSpacing(placement, spacing) })).connectors;
          } catch (e) {
            // A layout that cannot be built may not be drawable either: it stays red in the list and the view's marks.
            if (check.buildable) throw e;
          }
          if (!current()) return;
        }
        const now = this.store.get();
        if (!now.place || !now.hookEdit) return;
        const id = `${picked.id}+edit${seq}`;
        recordDrawn(placement, { id, addedMm3: volumeBehind(mesh, mount.frame), spacing });
        this.store.set({ place: { ...now.place, preview: { id, mesh }, build: null }, hookEdit: { ...now.hookEdit } });
      }
      if (check.buildable && this.store.get().place?.build === null) await this.build();
    } catch (e) {
      if (seq !== this.hookSeq) return;
      const again = e instanceof AppError && ((e.code === 'internal' && e.message === FRAME_CHANGED) || e.code === 'cancelled');
      if (again && attempt === 0) {
        // The worker's session holds another frame, or was replaced under the call: once more.
        if (e.code === 'internal') this.host.workerIsAhead();
        return this.deriveHooks(1);
      }
      if (!(e instanceof AppError && e.code === 'cancelled')) this.store.set({ phase: 'error', error: toErrorJSON(e) });
    } finally {
      this.hookBusy--;
    }
  }

  /**
   * The placement a build or a download of the chosen `suggestion` reads: the user's edit of it when one stands, else
   * the engine's. Null: the edit is not ready (its check or drawing is on the way, a hook is red, none is left), so
   * nothing is built and nothing can be downloaded.
   */
  placementToBuild(suggestion: Suggestion): Placement | null {
    const s = this.store.get();
    const ground = this.standingEdit(s);
    if (!ground || ground.picked !== suggestion) return suggestion.placement;
    return editReady(s) ? ground.placement : null;
  }

  /**
   * Keeps the edit true to what it stands on, after any change of the store (in a microtask):
   * - a new mesh, mount, board or connector: the edit goes and the history is cleared (history.ts: clear on every model
   *   change; a hook's site means nothing on another mount);
   * - the layouts found again on the same mount (a fit change): placement/edit.ts's `afterRerun`, so a hook the user
   *   placed or moved stays where it is and takes the new fit; an edit without one (removals only) gives way to the
   *   fresh layout, as the engine's rule has it;
   * - a pick of another layout: the edit goes with the layout it was made on (`pickLayout` drops it at the pick); the
   *   same layout picked again keeps it.
   * Where skadify takes the user's edit away (the first two cases, on the same model), the panel's status line says so
   * (owner decision 20), and a Hooks answer given for the edited layout is taken back (decision 17).
   */
  private syncHooks(): void {
    const history = this.hookHistory;
    const seen = this.hookSeen;
    const s = this.store.get();
    const now = this.hookGround(s);
    this.hookSeen = now;
    if (!history || !seen) return;
    const drop = (tell = true): void => {
      const lost = tell && history.choices().hooks !== null;
      const before = this.store.get();
      const asks = lost && before.flow.answered.hooks ? unanswer(before, 'hooks') : {};
      // B6: an edit taken away is carried by the kept-answers note, so Review names it (owner decision 20).
      if (before.hookEdit !== null || 'flow' in asks || lost) this.store.set({ ...(before.hookEdit !== null ? { hookEdit: null } : {}), ...asks, ...(lost ? editsRemoved(before) : {}) });
      this.hookNoteUnseen = false;
      this.forgetHookEdits();
      if (lost) {
        this.setHookNote({ kind: 'removed' });
        this.hookNoteUnseen = pickedSuggestion(this.store.get()) === null;
      }
    };
    // A new model starts clean: its Hooks step says nothing of the model before.
    if (now.mesh !== seen.mesh) return drop(false);
    if (now.mount !== seen.mount || now.system !== seen.system || now.connector !== seen.connector) return drop();
    const edit = s.hookEdit;
    const idle = !history.canUndo() && !history.canRedo();
    if (now.result !== seen.result) {
      // Null: the layouts are being found again; the edit waits for them.
      if (now.result === null || (edit === null && idle)) return;
      // The layouts the edit stands on, put back as they were (a new file's load cancelled, owner decision 61): not
      // found again, so the edit stands as it is, removals too.
      if (this.hookBase?.result === now.result) return;
      const picked = pickedSuggestion(s);
      if (!picked || !s.place) {
        // The picked kind has no layout any more (Hooks asks again); an open comparison decides at its pick.
        if (s.comparePreview === null) drop();
        return;
      }
      if (history.choices().hooks === null || !edit) {
        // Nothing edited now (a selection, or every edit undone): the fresh layout stands, the steps keep their holes.
        this.hookBase = { result: now.result, id: picked.id };
        if (edit) this.store.set({ hookEdit: null });
        return;
      }
      const rerun = afterRerun(edit.placement, picked.placement);
      if (rerun.fresh || rerun.placement === edit.placement) return drop();
      this.hookBase = { result: now.result, id: picked.id };
      this.store.set({ hookEdit: { placement: rerun.placement, selected: edit.selected, moving: false }, place: { ...s.place, build: null } });
      void this.deriveHooks();
      return;
    }
    if (now.picked !== seen.picked && now.picked !== null && s.place) {
      const base = this.hookBase;
      // The user's own pick of another layout: nothing to tell.
      if (base && (base.result !== now.result || base.id !== now.picked)) return drop(false);
      if (edit && base && history.choices().hooks !== null) {
        // The edited layout picked again from the comparison, which drew the engine's: the edit is drawn and built.
        this.store.set({ place: { ...s.place, build: null } });
        void this.deriveHooks();
      } else if (edit) {
        // A selection made on the layout picked before: it goes with that layout.
        this.store.set({ hookEdit: null });
      }
      return;
    }
    // Nothing the edit stands on changed. An edit left without its check or its own drawing, with nothing on the way
    // (a failed call the user has dismissed, or the engine's drawing of the layout answered over the edit's), is
    // derived again, so the edit never stays unready for good.
    if (this.hookBusy > 0 || s.phase !== 'ready' || !s.mount || !s.place || history.choices().hooks === null) return;
    const ground = this.standingEdit(s);
    if (!ground) return;
    const drawn = drawnFor(ground.placement);
    const preview = s.place.preview;
    const lost = !checkFor(ground.placement, s.mount) || !drawn || drawn.spacing !== s.spacing || (preview !== null && preview.id !== drawn.id);
    if (lost) void this.deriveHooks();
  }

  private hookNoun(placement: Placement): ConnectorNoun {
    return placement.attach === 'backer' ? 'slot' : 'hook';
  }

  /** One user edit: `make` gives the command and the edited placement; a refusal or no change does nothing. */
  private editHooks(make: (placement: Placement, noun: ConnectorNoun) => { command: HistoryCommand; outcome: EditOutcome } | null): Promise<void> {
    const s = this.store.get();
    const ground = editGround(s);
    if (!ground || !s.place || !s.mount || s.phase !== 'ready') return Promise.resolve();
    const made = make(ground.placement, this.hookNoun(ground.placement));
    if (!made || !made.outcome.ok || made.outcome.placement === ground.placement) return Promise.resolve();
    const history = this.hooksHistory();
    // The engine's drawing of the layout is kept before the edit's replaces it: undo and the comparison draw it at once.
    if (s.place.preview?.id === ground.picked.id) this.compareHarvest();
    this.hookBase = { result: s.place.result, id: ground.picked.id };
    return history.apply(made.command, choicesOf(made.outcome.placement)).catch(() => {});
  }

  /** A hook in the empty hole `site`: the user's. No effect on an occupied hole or a full layout. Never rejects. */
  addHook(site: Vec2): Promise<void> {
    return this.editHooks((placement, noun) => ({ command: { kind: 'add-connector', noun, site: [site[0], site[1]] }, outcome: addItem(placement, site) }));
  }

  /** The hook in hole `from` to the empty hole `to`: it becomes the user's. Never rejects. */
  moveHook(from: Vec2, to: Vec2): Promise<void> {
    return this.editHooks((placement, noun) => {
      const item = itemAt(placement, from);
      return item < 0 ? null : { command: { kind: 'move-connector', noun, item, from: [from[0], from[1]], to: [to[0], to[1]] }, outcome: moveItem(placement, item, to) };
    });
  }

  /** The hook in hole `site` removed. Never rejects. */
  removeHook(site: Vec2): Promise<void> {
    return this.editHooks((placement, noun) => {
      const item = itemAt(placement, site);
      return item < 0 ? null : { command: { kind: 'remove-connector', noun, item, site: [site[0], site[1]] }, outcome: removeItem(placement, item) };
    });
  }

  /** "Remove all added hooks": one undo step. Never rejects. */
  removeAllHooks(): Promise<void> {
    return this.editHooks((placement, noun) => (placement.items.length === 0 ? null : { command: { kind: 'remove-all', noun }, outcome: removeAll(placement) }));
  }

  /** "Move it to the nearest good hole": the red hook in `site` to the hole the check found. No effect without one. */
  fixHook(site: Vec2): Promise<void> {
    const s = this.store.get();
    const ground = editGround(s);
    const check = ground && s.mount ? checkFor(ground.placement, s.mount) : null;
    const to = check?.items.find((c) => c.site[0] === site[0] && c.site[1] === site[1] && c.severity === 'error')?.nearest?.site;
    if (!to) return Promise.resolve();
    // Where it went is skadify's choice, so the status line names the hole (owner decision 20).
    this.hookNoteNext = { kind: 'moved', to: [to[0], to[1]] };
    return this.moveHook(site, to).finally(() => {
      this.hookNoteNext = null;
    });
  }

  /** Points at the hook in `site` from its row in the list (null: none): the view lights it. View state: no undo step. */
  pointHook(site: Vec2 | null): void {
    const was = this.store.get().hookPointed ?? null;
    if (was === site || (was !== null && site !== null && was[0] === site[0] && was[1] === site[1])) return;
    this.store.set({ hookPointed: site === null ? null : [site[0], site[1]] });
  }

  /** The hook under the mouse in the view (null: none): its row in the list is lit. View state: no undo step. */
  hoverHook(site: Vec2 | null): void {
    const was = this.store.get().hookHovered ?? null;
    if (was === site || (was !== null && site !== null && was[0] === site[0] && was[1] === site[1])) return;
    this.store.set({ hookHovered: site === null ? null : [site[0], site[1]] });
  }

  /** Selects the hook in `site` (null: none), `moving` when its next hole is to be picked. View state: no undo step. */
  selectHook(site: Vec2 | null, moving = false): void {
    const s = this.store.get();
    const ground = editGround(s);
    if (!ground) return;
    this.hooksHistory();
    const selected: Vec2 | null = site !== null && itemAt(ground.placement, site) >= 0 ? [site[0], site[1]] : null;
    const was = s.hookEdit;
    if (was === null && selected === null) return;
    if (was && was.moving === (moving && selected !== null) && (was.selected === selected || (was.selected !== null && selected !== null && was.selected[0] === selected[0] && was.selected[1] === selected[1]))) return;
    this.store.set({ hookEdit: { placement: ground.placement, selected, moving: moving && selected !== null } });
  }

  /**
   * A click or tap on hole `site` in the view: while a hook is being moved, an empty hole receives it; a hook is
   * selected (again: unselected); an empty hole gets a new hook at once.
   */
  tapHole(site: Vec2): Promise<void> {
    const s = this.store.get();
    const ground = editGround(s);
    if (!ground) return Promise.resolve();
    const edit = s.hookEdit;
    const occupied = itemAt(ground.placement, site) >= 0;
    if (edit?.moving && edit.selected && !occupied) return this.moveHook(edit.selected, site);
    if (occupied) {
      const again = edit?.selected && edit.selected[0] === site[0] && edit.selected[1] === site[1] && !edit.moving;
      this.selectHook(again ? null : site);
      return Promise.resolve();
    }
    return this.addHook(site);
  }

  /** Undo and redo of the hook edits. Never reject. */
  undoHooks(): Promise<void> {
    return this.hookHistory ? this.hookHistory.undo().catch(() => {}) : Promise.resolve();
  }

  redoHooks(): Promise<void> {
    return this.hookHistory ? this.hookHistory.redo().catch(() => {}) : Promise.resolve();
  }

  /** The Undo and Redo buttons' labels (`historyLabel`); null where there is nothing to undo or redo. */
  hookHistoryLabels(): { undo: string | null; redo: string | null } {
    const undo = this.hookHistory?.undoCommand() ?? null;
    const redo = this.hookHistory?.redoCommand() ?? null;
    return { undo: undo && historyLabel('undo', undo), redo: redo && historyLabel('redo', redo) };
  }

  /** Calls `listener` after every change of the hook history. Returns the unsubscribe function. */
  onHookHistory(listener: () => void): () => void {
    this.hookListeners = [...this.hookListeners, listener];
    return () => {
      this.hookListeners = this.hookListeners.filter((l) => l !== listener);
    };
  }
}

provideHookEditing((host) => new HookEditor(host));

/** The hook editing of `controller`. This file being loaded, there is one. */
export const hookEditorOf = (controller: Controller): HookEditor => controller.hookEditing() as HookEditor;
