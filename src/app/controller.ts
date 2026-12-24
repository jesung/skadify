// Drives a dropped file, the Model step's changes and the analysis that follows each of them into
// the store (DESIGN §4.6, §9.2 B–D) and keeps the geometry worker's session equal to the model
// main holds: the replay provider after a respawn, a resync after a superseded call succeeded in
// the worker.
import type { BackCandidate, ModelData, MountContext, Plane, Unit, Vec3 } from '../geom/types';
import { LIMITS } from '../io/limits';
import type { CallOptions, ReplayCall, RpcClient } from '../rpc/client';
import { AppError, type FrameRef, type GeomOps, type PickHit, type StageName } from '../rpc/protocol';
import type { Orientation } from '../export/orient';
import type { BuildSummary } from '../build/apply';
import { supportMargin } from '../build/margin';
import { connectorOf, systemOf } from '../systems/registry';
import { setEmptyBoard } from './board';
import { download } from './download';
import { choiceParams } from './slotFit';
import { withSpacing } from './spacing';
import { clampSpacingPct } from '../systems/spacing';
import { fitFromStored, fitInStorage, fitLetters, fitOfValue, fitParams, fitValue, normalValue, saveFit, slotFitBoard, storedFit } from './fitValue';
import { toErrorJSON } from './errors';
import { activeStepOf, answer, reachable, unanswer } from './flow';
import { EXAMPLE_STYLE, exampleKey, hangsConfirmable, keptUp, samePlane, selectedSide, sideChoice, suggestedSide, withoutCut, type HangsExample } from './side';
import type { ComparePreview } from './compare';
import { kindOf, pickedSuggestion, volumeBehind } from './layoutPick';
import { type SampleId, sampleFile } from './sample';
import { BOARD_IDS, createSettingsStore, today, type BoardFit, type BoardId, type SettingsStore, type Use as StoredUse } from './settings';
import { sizeAsked } from './sizeRule';
import type { Placement, SuggestResult, Suggestion } from '../systems/types';
import type { TriMesh, Vec2 } from '../geom/types';
import type { HookEditor } from './hookEditing';
import { hookEditingFor } from './hookGround';
import {
  selectedSuggestion,
  chosenBack,
  resolvedOrientation,
  upOf,
  type AppState,
  type BackState,
  type BuildState,
  type ConnectorChoice,
  type ModelBanner,
  type PlaceState,
  type Store,
  type UpState,
  type StepId,
  type Use,
  type FitState,
} from './store';

const isBoardId = (id: string): id is BoardId => (BOARD_IDS as readonly string[]).includes(id);

/** The session's refusal of a place op whose frame is not its own (session.ts `mountFor`). */
export const FRAME_CHANGED = 'The mount frame has changed.';

/** The Use answers as app/settings.ts stores them; "Not sure" is not stored. */
const STORED_OF_USE: Readonly<Record<Exclude<Use, 'unsure'>, StoredUse>> = { often: 'pulled-often', rarely: 'stays-put', light: 'light-moved' };
const USE_OF_STORED: Readonly<Record<StoredUse, Use>> = { 'pulled-often': 'often', 'stays-put': 'rarely', 'light-moved': 'light' };

/** The stages of the placement family: the search, the previews, the builds and the exports of step 5. */
const PLACE_STAGES: ReadonlyArray<StageName> = ['place', 'connectors', 'boolean', 'verify', 'encode'];

export type GeomClient = Pick<RpcClient<GeomOps>, 'call' | 'setReplay'>;

/** Where a download goes: a blob URL on an <a download> in the page (download.ts). */
export type Save = (blob: Blob, fileName: string) => void;

/** The calls that put the store's model and its mount frame into a worker's session: after a respawn, and as a resync. */
export function replayCalls({ model, mount }: AppState): ReplayCall<GeomOps>[] {
  if (!model) return [];
  const load: ReplayCall<GeomOps> = ['session.load', { model }];
  if (!mount) return [load];
  return [load, ['session.setFrame', { plane: mount.frame.planeM, upM: mount.frame.upM, pad: null }]];
}

/** The frame a place op means: the store's mount's plane and up (L4a1). */
export const frameOf = (mount: MountContext): FrameRef => ({ plane: mount.frame.planeM, upM: mount.frame.upM });

/** A turn's angle normalised to (−180, 180]. */
const normalised = (deg: number): number => {
  const q = (((deg % 360) + 360) % 360);
  return q > 180 ? q - 360 : q;
};

/**
 * A model update's call, built at send time from the store's model. It resolves to what turns the
 * store's model, when the answer arrives, into the worker's.
 */
export type Send = (options: CallOptions) => Promise<(model: ModelData) => ModelData>;

/**
 * What the later steps' chunk replaces the model through (`app/oldMount.ts`, §8.2): the store, and a model update of
 * kind 'part', queued, superseded and cancelled as a unit or body update is.
 */
export interface ModelHost {
  store: Store;
  replace(build: (model: ModelData) => Send | null): Promise<void>;
}

/**
 * The layouts on screen when a new file's load starts, with what they were found and built for and the layout kept
 * across a re-placement (`keepKey`): put back if the load is cancelled with none of it changed (owner decision 61).
 */
type PlaceBefore = Pick<AppState, 'mount' | 'choice' | 'fit' | 'spacing' | 'orientation'> & {
  place: NonNullable<AppState['place']>;
  keepKey: string | null;
};

export class Controller {
  private readonly store: Store;
  private readonly createClient: () => GeomClient;
  private client: GeomClient | null = null;
  /** The number of the latest loadFile call: the current load. */
  private current = 0;
  /** The current load's. */
  private abort: AbortController | null = null;
  /** Every model update not yet settled: cancel() and loadFile abort them all. */
  private readonly pending = new Set<AbortController>();
  /** The latest setUnit not yet settled: a later setUnit supersedes it. */
  private unitAbort: AbortController | null = null;
  /** The number of the latest setUnit or setBodyIncluded call. */
  private updates = 0;
  /** The last load or model update: the next one is sent only after it settles. */
  private previous: Promise<void> = Promise.resolve();
  /** A superseded call succeeded: the worker's session holds a model the store does not. */
  private workerAhead = false;
  /** The running analysis's; a model update, a load and cancel() abort it. */
  private analysis: AbortController | null = null;
  /** Every turn and pick not yet settled: cancel(), a load and a model update abort them. */
  private readonly turns = new Set<AbortController>();
  /** The number of the latest turn() or pickAt() call. */
  private turnSeq = 0;
  /**
   * Busy belongs to the turns and picks: one took it with nothing else in flight, and no load, update or analysis has
   * taken it since. The latest of them clears it, whichever took it.
   */
  private reframeBusy = false;
  /** cancel() or a failure stopped the analysis: it starts again only on a load, a model update or retry(). */
  private stopped = false;
  /** The running placement's (place.suggest and its first preview); a newer one, a stop and cancel() abort it. */
  private placing: AbortController | null = null;
  /** Every preview of a chosen card not yet settled: a stop and cancel() abort them; a newer select() does not. */
  private readonly previews = new Set<AbortController>();
  /** The numbers of the latest placement and of the latest preview. */
  private placeSeq = 0;
  private previewSeq = 0;
  /**
   * Busy belongs to the placements and previews: one took it while it was null, and nobody has taken it since. Only
   * the latest of them, with nothing else in flight, clears it; every stop releases it at the click.
   */
  private placeBusy = false;
  /** Every build and export not yet settled: a stop and cancel() abort them; a newer select() does not. */
  private readonly builds = new Set<AbortController>();
  /** The number of the latest build or export. */
  private buildSeq = 0;
  private readonly save: Save;
  /**
   * The chosen layout's key while a fit or attach change re-runs the layouts: the new layouts keep the suggestion with
   * that key chosen, so a Fit change does not swap the user's layout; when none has it, the first is chosen and Hooks is
   * asked again (L1).
   */
  private keepKey: string | null = null;

  constructor(store: Store, createClient: () => GeomClient, save: Save = download) {
    this.store = store;
    this.createClient = createClient;
    this.save = save;
    this.watchFit();
  }

  /** The geometry worker's client, created on first use. */
  geom(): GeomClient {
    if (!this.client) {
      this.client = this.createClient();
      this.client.setReplay(() => {
        // A respawned worker holds exactly what the replay sends: the store's model.
        this.workerAhead = false;
        return replayCalls(this.store.get());
      });
    }
    return this.client;
  }

  /** Never rejects: every outcome ends in the store. */
  loadFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>): Promise<void> {
    const id = ++this.current;
    this.abortAll();
    this.stopped = false;
    const abort = new AbortController();
    this.abort = abort;
    this.reframeBusy = false;
    this.placeBusy = false;
    // The layouts of the part on screen and what they were found and built for, put back if this load is cancelled
    // and none of it changed meanwhile (owner decision 61).
    const { place, mount, choice, fit, spacing, orientation } = this.store.get();
    const before: PlaceBefore | null = place ? { place, keepKey: this.keepKey, mount, choice, fit, spacing, orientation } : null;
    this.store.set({ phase: 'loading', busy: { stage: 'read', frac: null }, error: null, removal: null, ...this.clearPlace() });
    this.previous = this.load(id, file, abort.signal, this.previous, before);
    return this.previous;
  }

  /**
   * Aborts the current load, every pending model update and the analysis; no effect when none is in flight. The
   * analysis is not started again until a load, a model update or retry().
   */
  cancel(): void {
    this.stopped = true;
    this.abortAll();
    this.releasePlaceBusy();
  }

  /**
   * Starts the analysis of the current model when nothing is in flight and it has no back face (the Mount step's Find
   * it), clearing a shown error first, as dismissError() would. Never rejects.
   */
  retry(): Promise<void> {
    const { phase, model, busy, back, mount, place } = this.store.get();
    if ((phase !== 'ready' && phase !== 'error') || !model || busy) return Promise.resolve();
    if (back?.confirmed && mount && place?.preview && place.build?.ok !== true) {
      // The Export step's Build again: the chosen card's build stopped (a cancel) or failed.
      if (phase === 'error') this.store.set({ phase: 'ready', error: null });
      if (place.build) this.store.set({ place: { ...place, build: null } });
      return this.build();
    }
    if (back?.confirmed && mount && (!place || (place.preview === null && place.result.suggestions[place.selected]))) {
      // The Placement step's Find layouts, or Draw the connectors: the placement, or the chosen card's preview, stopped
      // (a cancel or a failure).
      if (phase === 'error') this.store.set({ phase: 'ready', error: null });
      return place ? this.select(place.selected) : this.place();
    }
    if (back) return Promise.resolve();
    this.stopped = false;
    this.settle(phase === 'error' ? { phase: 'ready', error: null } : {});
    return this.previous;
  }

  /** Clears a shown error: back to the model loaded before, or to empty. No effect outside `error`. */
  dismissError(): void {
    const { phase, model } = this.store.get();
    if (phase === 'error') this.store.set({ phase: model ? 'ready' : 'empty', error: null });
  }

  /** Applies a unit (§6.1). Never rejects. */
  setUnit(unit: Unit): Promise<void> {
    return this.update('unit', (model) => {
      if (unit === model.unit.applied) return null;
      return async (options) => {
        const result = await this.geom().call('session.setUnit', { unit }, options);
        return () => result;
      };
    });
  }

  /** Sends session.setBodies with the store's flags at send time, body `index` set to `included`. Never rejects. */
  setBodyIncluded(index: number, included: boolean): Promise<void> {
    return this.update('bodies', (model) => {
      const flags = model.bodies.map((body, i) => (i === index ? included : body.included));
      if (flags.every((flag, i) => flag === model.bodies[i]?.included) || !flags.includes(true)) return null;
      return async (options) => {
        const patch = await this.geom().call('session.setBodies', { included: flags }, options);
        // The mesh stays the same object, so the viewer neither uploads nor refits.
        return (now) => ({ ...now, ...patch });
      };
    });
  }

  /** The seam of the later steps' chunk (`app/oldMount.ts`): it replaces the model as a model update of kind 'part'. */
  modelHost(): ModelHost {
    return { store: this.store, replace: (build) => this.update('part', build) };
  }

  /** Hides a Model-step banner for the current model; no effect without a model, or when already hidden. */
  dismissBanner(banner: ModelBanner): void {
    const { model, dismissed } = this.store.get();
    if (model && !dismissed.includes(banner)) this.store.set({ dismissed: [...dismissed, banner] });
  }

  /**
   * Turns the up by `deg` about the back normal (§5 roll; +90 turns the part's +X_W side to the top, −90 its −X_W side,
   * 180 flips it) and sends session.setFrame with it, queued after the call before it and built from the store at send
   * time. No effect without a mount; a turn that finds none when it is sent (a model update before it cleared it)
   * sends nothing and changes nothing. Never rejects.
   */
  turn(deg: number): Promise<void> {
    if (!this.store.get().mount) return Promise.resolve();
    this.stopPlacing();
    return this.reframe('frame', async ({ back, up, mount }) => {
      const face = back && chosenBack(back);
      if (!back || !face || !up || !mount) return null;
      const rollDeg = normalised(up.rollDeg + deg);
      const upM = upOf({ ...up, rollDeg }, face.plane.n);
      if (!upM) return null;
      return { plane: face.plane, upM, patch: (mount) => ({ back: { ...back, confirmed: false }, up: { ...up, rollDeg }, mount, place: null }) };
    });
  }

  /**
   * A click in the view (MVP2): casts the ray, and makes the face it hits the back face — analyze.planeAt, analyze.up
   * and session.setFrame with its first up — queued as a turn is, on the model the store holds when it is sent, so a hit
   * is never applied to a model it was not cast on. A miss changes nothing. Works with no candidate found too (§6.6
   * "Nothing passes"). Never rejects.
   */
  pickAt(originM: Vec3, dirM: Vec3): Promise<void> {
    if (!this.store.get().back) return Promise.resolve();
    this.stopPlacing();
    return this.reframe('candidates', async ({ back }, signal, stage) => {
      if (!back) return null;
      const geom = this.geom();
      const hit = await geom.call('pick.ray', { originM, dirM }, { signal });
      if (!hit) return null;
      const picked = await geom.call('analyze.planeAt', { tri: hit.tri, pointM: hit.pointM }, { signal });
      stage('up');
      const found = await geom.call('analyze.up', { plane: picked.plane }, { signal });
      const up: UpState = { ...found, chosen: 0, rollDeg: 0 };
      const upM = upOf(up, picked.plane.n);
      if (!upM) return null;
      return { plane: picked.plane, upM, patch: (mount) => ({ back: { ...back, chosen: 'picked', picked, confirmed: false }, up, mount, place: null }) };
    });
  }

  /** pick.ray for the view's hover: no busy, no store change; null for a miss or any failure. */
  ray(originM: Vec3, dirM: Vec3): Promise<PickHit | null> {
    return this.geom()
      .call('pick.ray', { originM, dirM })
      .catch(() => null);
  }

  /**
   * Looks right (MVP2): confirms the back face and up shown, once nothing is in flight, and starts the placement
   * (owner, 2026-12-16: placement starts on Looks right). Never rejects.
   */
  confirm(): Promise<void> {
    const { phase, busy, back, mount } = this.store.get();
    if (phase !== 'ready' || busy !== null || !back || !mount || back.confirmed) return Promise.resolve();
    this.keepKey = null;
    this.store.set({ back: { ...back, confirmed: true }, place: null });
    return this.place();
  }

  /** Change (MVP2): opens the confirmed Mount step again; the layouts go with the confirmation. */
  change(): void {
    const { back } = this.store.get();
    if (!back?.confirmed) return;
    this.stopPlacing();
    this.store.set({ back: { ...back, confirmed: false }, place: null });
  }

  /**
   * Step 1's choice (owner, 2026-12-16: chosen first, before any model). Works in every phase; no effect when nothing
   * changes. After Looks right it re-runs place.suggest only: the mount and its analysis stand. Never rejects.
   */
  setChoice(patch: Partial<ConnectorChoice>): Promise<void> {
    const { choice } = this.store.get();
    const next: ConnectorChoice = { ...choice, ...patch };
    if (next.system === choice.system && next.connector === choice.connector && next.attach === choice.attach && next.slotPct === choice.slotPct) return Promise.resolve();
    this.stopPlacing();
    const sameConnector = next.system === choice.system && next.connector === choice.connector;
    // A second change while the first re-run is out (place null) keeps the key the first one saved.
    this.keepKey = sameConnector ? (selectedSuggestion(this.store.get().place)?.key ?? this.keepKey) : null;
    this.store.set({ choice: next, place: null });
    const { phase, mount, back } = this.store.get();
    return phase === 'ready' && mount && back?.confirmed ? this.place() : Promise.resolve();
  }

  /**
   * Chooses suggestion card `index` (step 4): shown chosen at once, its connectors drawn when build.preview answers.
   * An earlier card's preview is not aborted (a WASM call can only end in a hard cancel); its answer is dropped. No
   * effect without layouts, or on the chosen card while it is drawn or being drawn: a chosen card left undrawn (a
   * cancel, a failure) is drawn again. Never rejects.
   */
  select(index: number): Promise<void> {
    const { place } = this.store.get();
    if (!place?.result.suggestions[index]) return Promise.resolve();
    if (place.selected === index && (place.preview !== null || this.previews.size > 0)) return Promise.resolve();
    this.store.set({ place: { result: place.result, selected: index, preview: null, build: null } });
    return this.preview(index, 0);
  }

  /** build.preview of the chosen card `index`, queued; applied only while the layouts and the chosen card are the same. */
  private preview(index: number, attempt: number): Promise<void> {
    const result = this.store.get().place?.result;
    const suggestion = result?.suggestions[index];
    if (!result || !suggestion) return Promise.resolve();
    const seq = ++this.previewSeq;
    const abort = new AbortController();
    this.previews.add(abort);
    this.takePlaceBusy('connectors');
    const current = (): boolean => {
      const { place } = this.store.get();
      return !abort.signal.aborted && place?.result === result && place.selected === index;
    };
    const run = async (previous: Promise<void>): Promise<void> => {
      await previous;
      try {
        const { mount } = this.store.get();
        if (!mount || !current()) return this.patch(this.placeEnded(seq, 'preview'));
        let mesh;
        const drawnAt = this.store.get().spacing;
        try {
          ({ connectors: mesh } = await this.geom().call('build.preview', { frame: frameOf(mount), placement: withSpacing(suggestion.placement, drawnAt) }, { signal: abort.signal }));
        } catch (e) {
          if (!current() || this.store.get().mount !== mount) {
            // Another card, other layouts or an abort: the store has moved on, so the failure is not shown.
            this.patch(this.placeEnded(seq, 'preview'));
          } else if (e instanceof AppError && e.code === 'internal' && e.message === FRAME_CHANGED && attempt === 0) {
            this.workerAhead = true;
            this.resync();
            this.previews.delete(abort);
            void this.preview(index, 1);
          } else {
            this.placeFailed(e, abort.signal, this.placeEnded(seq, 'preview'));
          }
          return;
        }
        const applies = current() && this.store.get().mount === mount;
        // The build follows a drawn card, holding busy on from the preview's.
        if (applies) void this.build();
        this.patch({ ...(applies ? { place: { result, selected: index, preview: { id: suggestion.id, mesh }, build: null } } : {}), ...this.placeEnded(seq, 'preview') });
        // Spacing changed while it drew, and no newer drawing is queued: draw it again at the value now set.
        if (applies && this.store.get().spacing !== drawnAt && this.previews.size === 1) void this.redraw();
      } finally {
        this.previews.delete(abort);
      }
    };
    this.previous = run(this.previous);
    return this.previous;
  }

  /**
   * build.apply of the chosen card (§6.11, step 5), queued after the preview that drew it, so the hooks built are the
   * hooks drawn. Sent only while the card is drawn and has no build; applied only while the store's `place` is the
   * object it was sent for. A newer select() does not abort it (a WASM call can only end in a hard cancel): its answer
   * is dropped, and a build still queued is never sent. An abort or a `cancelled` leaves `build` null (Build again);
   * the worker's refusal of the frame resyncs and builds once more; any other failure is the card's, shown in step 5.
   */
  private build(attempt = 0): Promise<void> {
    const seq = ++this.buildSeq;
    const abort = new AbortController();
    this.builds.add(abort);
    this.takePlaceBusy('boolean');
    const { signal } = abort;
    const run = async (previous: Promise<void>): Promise<void> => {
      await previous;
      try {
        const { place, mount, back, orientation, spacing } = this.store.get();
        const suggestion = place?.result.suggestions[place.selected];
        // B3b: a hand-edited layout is built from the edit; one not ready (unchecked, a red hook, none left) is not built.
        const placement = suggestion ? this.placementToBuild(suggestion) : null;
        if (signal.aborted || !place || !suggestion || !placement || place.preview === null || place.build !== null || !mount || !back?.confirmed) {
          return this.patch(this.placeEnded(seq, 'build'));
        }
        let build: BuildState;
        // Owner decision 32: the hooks are as wide as the print position calls for. Auto is the position the last
        // build on this mount resolved it to; before any, the build is made at the set width, and made again below if
        // Auto turns out to narrow the hooks. A narrowed build names its position (the worker then writes it in no
        // other); one at the set width names none, and serves every position that leaves the hooks at that width.
        // As filed (owner, 2026-12-18): the slicer decides the position, so no build is made for one.
        const target = this.asFiled ? null : orientation !== 'auto' ? orientation : this.autoSeen?.mount === mount ? this.autoSeen.auto : null;
        try {
          const margin = target === null ? 0 : marginFor(placement, mount, target);
          const bound = margin > 0 ? target : null;
          const summary = await this.geom().call(
            'build.apply',
            {
              frame: frameOf(mount),
              build: {
                placement: withSpacing(placement, spacing),
                removal: null,
                pad: null,
                margin,
                ...(bound ? { orientation: bound } : {}),
              },
            },
            { signal, onProgress: ({ stage }) => this.buildStage(seq, stage) },
          );
          this.autoSeen = { mount, auto: summary.orientation.auto };
          this.builtFor.set(summary, bound);
          build = { ok: true, summary };
        } catch (e) {
          if (signal.aborted || this.store.get().place !== place || (e instanceof AppError && e.code === 'cancelled')) {
            return this.patch(this.placeEnded(seq, 'build'));
          }
          if (e instanceof AppError && e.code === 'internal' && e.message === FRAME_CHANGED && attempt === 0) {
            // The worker's session holds another frame: put the store's back, then build again, keeping busy.
            this.workerAhead = true;
            this.resync();
            this.builds.delete(abort);
            void this.build(1);
            return;
          }
          build = { ok: false, error: toErrorJSON(e) };
        }
        const applies = !signal.aborted && this.store.get().place === place;
        this.patch({ ...(applies ? { place: { ...place, build } } : {}), ...this.placeEnded(seq, 'build') });
        // Another position picked while it built, or Auto resolved to another than it was built for: build for that
        // one. Never for the position it was just built for (a build that disagrees with its own advice is not retried).
        if (applies && build.ok && !this.asFiled && target !== resolvedOrientation(this.store.get().orientation, build.summary) && !this.builtForPosition(build.summary)) this.rebuild();
        // Spacing changed while it built: setSpacing drew the card again, and that preview builds it.
      } finally {
        this.builds.delete(abort);
      }
    };
    this.previous = run(this.previous);
    return this.previous;
  }

  /**
   * A build's or export's progress: shown only while busy is the family's, this is the latest of them and no placement
   * or preview has started since.
   */
  private buildStage(seq: number, stage: StageName): void {
    const busy = this.store.get().busy;
    if (this.placeBusy && seq === this.buildSeq && this.placing === null && this.previews.size === 0 && busy && PLACE_STAGES.includes(busy.stage) && busy.stage !== stage) this.store.set({ busy: { stage, frac: null } });
  }

  /**
   * Download (step 5): export.encode of the chosen card's build in the store's format and orientation, queued, then
   * saved as one file. The worker encodes the build it keeps, or builds again first (a respawn keeps none). An abort
   * saves nothing; the frame refusal resyncs and asks once more; any other failure is shown. Never rejects.
   */
  exportFile(attempt = 0): Promise<void> {
    if (!this.store.get().place?.build?.ok) return Promise.resolve();
    const seq = ++this.buildSeq;
    const abort = new AbortController();
    this.builds.add(abort);
    this.takePlaceBusy('encode');
    const { signal } = abort;
    const run = async (previous: Promise<void>): Promise<void> => {
      await previous;
      try {
        const { place, mount, fileName, exportFormat, orientation } = this.store.get();
        const suggestion = place?.result.suggestions[place.selected];
        // B3b: the download is the build's placement, the hand-edited one when there is one.
        const placement = suggestion ? this.placementToBuild(suggestion) : null;
        if (signal.aborted || !place?.build?.ok || !suggestion || !placement || !mount || fileName === null) return this.patch(this.placeEnded(seq, 'build'));
        const bound = this.builtFor.get(place.build.summary) ?? null;
        let file;
        try {
          file = await this.geom().call(
            'export.encode',
            {
              frame: frameOf(mount),
              // The shown build's own request: its width (§6.12), the position it was made for (owner decision 32: the
              // worker refuses to write it in another), and its Spacing (owner decision 19), never the setting's if it
              // moved since.
              build: {
                placement: withSpacing(placement, place.build.summary.spread?.pct ?? 0),
                removal: null,
                pad: null,
                margin: place.build.summary.widthMargin,
                ...(bound ? { orientation: bound } : {}),
              },
              format: exportFormat,
              orientation,
              baseName: fileName,
            },
            { signal, onProgress: ({ stage }) => this.buildStage(seq, stage) },
          );
        } catch (e) {
          if (e instanceof AppError && e.code === 'internal' && e.message === FRAME_CHANGED && attempt === 0 && !signal.aborted && this.store.get().mount === mount) {
            this.workerAhead = true;
            this.resync();
            this.builds.delete(abort);
            void this.exportFile(1);
            return;
          }
          this.placeFailed(e, signal, this.placeEnded(seq, 'build'));
          return;
        }
        this.patch(this.placeEnded(seq, 'build'));
        if (!signal.aborted) this.save(new Blob([file.bytes], { type: file.mime }), file.fileName);
      } finally {
        this.builds.delete(abort);
      }
    };
    this.previous = run(this.previous);
    return this.previous;
  }

  /** Step 5's format; store only, sent with the next Download. */
  setExportFormat(exportFormat: AppState['exportFormat']): void {
    if (this.store.get().exportFormat !== exportFormat) this.store.set({ exportFormat });
  }

  /** What Auto resolved to in the last build on a mount: the next build there is made for that position. */
  private autoSeen: { mount: MountContext; auto: Orientation } | null = null;
  /** The position each narrowed build was made for (owner decision 32); null for one made at the set width. */
  private builtFor = new WeakMap<BuildSummary, Orientation | null>();

  /**
   * Whether a build is the one for the store's print position (owner decision 32): its hooks as wide as the build's
   * own advice says that position gets (`widthAt`; both subtract the same constants from the set width), and, where
   * that is narrower than set, made for that position.
   */
  private builtForPosition(summary: BuildSummary): boolean {
    if (this.asFiled) return true;
    const position = resolvedOrientation(this.store.get().orientation, summary);
    const { width, widthAt } = summary.orientation;
    const at = widthAt[position];
    if (width === null || at === null) return true;
    if (Math.abs(width - summary.widthMargin - at) > 1e-6) return false;
    const bound = this.builtFor.get(summary);
    return summary.widthMargin === 0 || bound === undefined || bound === position;
  }

  private asFiled = false;

  /**
   * The guided flow (owner, 2026-12-18: "Keep the orientation as-is and let it be decided by the slicer"): the download
   * is the part as it lies in the user's file, and the hooks are the set width whatever position that is.
   */
  keepAsFiled(): void {
    this.asFiled = true;
    this.store.set({ orientation: 'original' });
  }

  /** The chosen card's build again, when it has one (a build in flight checks its position when it answers). */
  private rebuild(): void {
    const { place } = this.store.get();
    if (!place?.build) return;
    this.store.set({ place: { ...place, build: null } });
    void this.build();
  }

  /**
   * The print position (§5): 'auto' or an explicit choice, sent with the next Download. The hooks are as wide as the
   * position calls for (owner decision 32), so a build made for another position is made again.
   */
  setOrientation(orientation: 'auto' | Orientation): void {
    if (this.store.get().orientation === orientation) return;
    this.store.set({ orientation });
    const { place } = this.store.get();
    if (place?.build?.ok && !this.builtForPosition(place.build.summary)) this.rebuild();
  }

  /**
   * The placement (§6.8, step 4), queued after the call before it and built at send time from the store: place.suggest
   * on the store's mount frame and choice, then build.preview of the first card, set in one update. Applied only when
   * not aborted and the mount it was built on is still the store's, confirmed. The ops keep nothing in the session, so
   * a dropped answer needs no resync. A refusal because the worker's frame is not the store's (a superseded call left
   * the worker ahead) resyncs the worker and places once more.
   */
  private place(attempt = 0): Promise<void> {
    this.placing?.abort();
    const seq = ++this.placeSeq;
    const abort = new AbortController();
    this.placing = abort;
    this.takePlaceBusy('place');
    const { signal } = abort;
    const run = async (previous: Promise<void>): Promise<void> => {
      let drawnAt = 0;
      await previous;
      try {
        const { phase, mount, back, choice } = this.store.get();
        if (signal.aborted || phase !== 'ready' || !mount || !back?.confirmed) return this.patch(this.placeEnded(seq, 'place'));
        const frame = frameOf(mount);
        const geom = this.geom();
        let result;
        let selected = 0;
        let lost = false;
        let preview: PlaceState['preview'] = null;
        try {
          result = await geom.call('place.suggest', { systemId: choice.system, connectorId: choice.connector, attach: choice.attach, params: { ...choiceParams(choice), ...fitParams(choice.system, this.store.get().fit) }, frame }, { signal });
          const kept = this.keepKey === null ? 0 : result.suggestions.findIndex((sg) => sg.key === this.keepKey);
          lost = kept < 0;
          // B6: the layout kind the user picked is kept (fable-review change 9): after another side, turn or board, or
          // where the confirmed layout itself is gone, the new layout of that kind is the one chosen. A pre-fill:
          // Hooks still asks.
          const { layoutKind, comparePreview } = this.store.get();
          const kind = (lost || this.keepKey === null) && layoutKind !== null && comparePreview === null ? result.suggestions.findIndex((sg) => kindOf(sg) === layoutKind) : -1;
          selected = Math.max(0, kind >= 0 ? kind : kept);
          const first = result.suggestions[selected];
          if (first && !signal.aborted) {
            if (this.placeBusy && seq === this.placeSeq && this.store.get().busy?.stage === 'place') this.store.set({ busy: { stage: 'connectors', frac: null } });
            drawnAt = this.store.get().spacing;
            const { connectors } = await geom.call('build.preview', { frame, placement: withSpacing(first.placement, drawnAt) }, { signal });
            preview = { id: first.id, mesh: connectors };
          }
        } catch (e) {
          if (e instanceof AppError && e.code === 'internal' && e.message === FRAME_CHANGED && attempt === 0 && !signal.aborted && this.store.get().mount === mount) {
            // The worker's session holds another frame: put the store's back, then place again, keeping busy.
            this.workerAhead = true;
            this.resync();
            void this.place(1);
            return;
          }
          this.placeFailed(e, signal, this.placeEnded(seq, 'place'));
          return;
        }
        const now = this.store.get();
        const applies = !signal.aborted && now.mount === mount && now.back?.confirmed === true;
        if (applies && preview) void this.build();
        if (applies) this.keepKey = null;
        // The layout the user confirmed is gone: Hooks asks again.
        const asked = applies && lost ? unanswer(now, 'hooks') : {};
        this.patch({ ...(applies ? { place: { result, selected, preview, build: null } } : {}), ...asked, ...this.placeEnded(seq, 'place') });
        // Spacing changed while the card was drawn: draw it again at the value now set.
        if (applies && preview && this.store.get().spacing !== drawnAt && this.previews.size === 0) void this.redraw();
      } finally {
        if (this.placing === abort) this.placing = null;
      }
    };
    this.previous = run(this.previous);
    return this.previous;
  }

  /**
   * `place: null`, as a patch, for a load or a model update that may fail or be cancelled with the confirmed mount
   * standing: the chosen card's key is kept so the next placement chooses it again, or asks Hooks again when the key
   * is gone from the new layouts (place()). A success drops the back face, and confirm() the key.
   */
  private clearPlace(): Pick<AppState, 'place'> {
    this.keepKey = selectedSuggestion(this.store.get().place)?.key ?? this.keepKey;
    return { place: null };
  }

  /** Busy for a placement or preview: taken only when null; kept when a placement or preview already holds it. */
  private takePlaceBusy(stage: StageName): void {
    const { busy } = this.store.get();
    if (busy === null) {
      this.placeBusy = true;
      this.store.set({ busy: { stage, frac: null } });
    } else if (this.placeBusy && PLACE_STAGES.includes(busy.stage) && busy.stage !== stage) {
      this.store.set({ busy: { stage, frac: null } });
    }
  }

  /**
   * The busy patch a placement (`place`) or preview number `seq` ends with: cleared only when busy is theirs, this is
   * the latest of both kinds that is still running, and no load, update, analysis or reframe is pending.
   */
  private placeEnded(seq: number, kind: 'place' | 'preview' | 'build'): Partial<AppState> {
    const latest =
      kind === 'place'
        ? seq === this.placeSeq && this.previews.size <= 0 && this.builds.size <= 0
        : kind === 'preview'
          ? seq === this.previewSeq && this.placing === null && this.builds.size <= 0
          : seq === this.buildSeq && this.placing === null && this.previews.size <= 0;
    const stage = this.store.get().busy?.stage;
    const others = this.pending.size > 0 || this.analysis !== null || this.turns.size > 0;
    if (!this.placeBusy || !latest || others || stage === undefined || !PLACE_STAGES.includes(stage)) return {};
    this.placeBusy = false;
    return { busy: null };
  }

  /**
   * A placement's or preview's failure: after its own abort it changes nothing more, whatever the answer (the ops keep
   * nothing in the session, and the store has moved on); anything else is shown.
   */
  private placeFailed(e: unknown, signal: AbortSignal, ended: Partial<AppState>): void {
    if (signal.aborted) this.patch(ended);
    else this.store.set({ phase: 'error', error: toErrorJSON(e), ...ended });
  }

  /**
   * Aborts the placement, every preview, build and export, and releases busy they hold, at the click: a late
   * `cancelled` owns nothing.
   */
  private stopPlacing(): void {
    this.placing?.abort();
    for (const preview of this.previews) preview.abort();
    for (const build of this.builds) build.abort();
    this.releasePlaceBusy();
  }

  private releasePlaceBusy(): void {
    if (!this.placeBusy) return;
    this.placeBusy = false;
    const stage = this.store.get().busy?.stage;
    if (stage !== undefined && PLACE_STAGES.includes(stage)) this.store.set({ busy: null });
  }

  /**
   * A change of the frame on the same model (a turn, a pick), queued after the call before it. `plan` runs at send
   * time on the store's state, may call the worker on `signal`, and returns the setFrame to send and the patch its
   * answer applies, or null to send nothing. Busy is the reframes' when one was clicked with nothing else in flight;
   * the latest reframe clears it, unless an update, load or analysis has taken it since. setFrame's answer is
   * applied when the store's model is still the one it was planned on, aborted or not, as the worker's session holds
   * it; a `cancelled` on an abort changes nothing; any other failure shows the error.
   */
  private reframe(
    first: StageName,
    plan: (
      state: AppState,
      signal: AbortSignal,
      stage: (s: StageName) => void,
    ) => Promise<{ plane: Plane; upM: Vec3; patch: (mount: MountContext) => Partial<AppState> } | null>,
  ): Promise<void> {
    // As a model update: only on a ready model (§9.3).
    if (this.store.get().phase !== 'ready') return Promise.resolve();
    const id = this.current;
    const seq = ++this.turnSeq;
    const abort = new AbortController();
    this.turns.add(abort);
    if (this.store.get().busy === null && this.pending.size === 0 && this.analysis === null) {
      this.reframeBusy = true;
      this.placeBusy = false;
      this.store.set({ busy: { stage: first, frac: null } });
    }
    /** Busy is the reframes', this is the latest of them, and nothing else has started since. */
    const mine = (): boolean => this.reframeBusy && seq === this.turnSeq && this.pending.size === 0 && this.analysis === null && this.store.get().busy !== null;
    const ended = (): Partial<AppState> => {
      if (!mine()) return {};
      this.reframeBusy = false;
      return { busy: null };
    };
    const stage = (s: StageName): void => {
      if (mine() && !abort.signal.aborted && this.store.get().busy?.stage !== s) this.store.set({ busy: { stage: s, frac: null } });
    };
    const run = async (previous: Promise<void>): Promise<void> => {
      await previous;
      try {
        const state = this.store.get();
        const { phase, model } = state;
        if (id !== this.current || abort.signal.aborted || phase !== 'ready' || !model) return this.patch(ended());
        let next: MountContext;
        let apply: (mount: MountContext) => Partial<AppState>;
        try {
          const planned = await plan(state, abort.signal, stage);
          if (!planned || abort.signal.aborted) return this.patch(ended());
          stage('frame');
          apply = planned.patch;
          next = await this.geom().call('session.setFrame', { plane: planned.plane, upM: planned.upM, pad: null }, { signal: abort.signal, waitForAnswer: true });
        } catch (e) {
          if (id !== this.current) return;
          if (e instanceof AppError && e.code === 'cancelled' && abort.signal.aborted) this.patch(ended());
          else this.store.set({ phase: 'error', error: toErrorJSON(e), ...ended() });
          return;
        }
        // The worker's session holds this frame, aborted or not: the store follows it while the model is the same. A
        // load since supersedes it; should that load fail, the resync puts the store's frame back.
        if (id === this.current && this.store.get().model === model) this.store.set({ ...apply(next), ...ended() });
        else this.workerAhead = true;
      } finally {
        this.turns.delete(abort);
      }
    };
    this.previous = run(this.previous);
    return this.previous;
  }

  private abortAll(): void {
    this.abort?.abort();
    for (const pending of this.pending) pending.abort();
    for (const turn of this.turns) turn.abort();
    this.analysis?.abort();
    this.placing?.abort();
    for (const preview of this.previews) preview.abort();
    for (const build of this.builds) build.abort();
  }

  /**
   * Sets `patch` as the last step of a load or of the latest model update, with `busy` cleared, or, when the result
   * is a ready model without a back face and the analysis was not stopped, with `busy` at 'candidates' and the
   * analysis started (§4.6: everything after a drop runs automatically).
   */
  private settle(patch: Partial<AppState>): void {
    const { phase, model, back } = { ...this.store.get(), ...patch };
    const analyse = phase === 'ready' && model !== null && back === null && !this.stopped;
    this.reframeBusy = false;
    this.placeBusy = false;
    this.store.set({ ...patch, busy: analyse ? { stage: 'candidates', frac: null } : null });
    if (analyse) this.analyse();
  }

  /**
   * analyze.back on the store's model, sent once the call before it settles. Every change of the store's model
   * aborts it first (a load at once, a model update at its click), so an answer not aborted is the current model's.
   * An abort leaves busy to whoever aborted it, except cancel()'s, which ends it here.
   *
   * After a removal the first side may be the one the old connectors were cut off (`cut`, §6.6). Whether hooks fit it
   * is then asked here, by the example's own question (place.suggest with the store's choice), before the one write:
   * with a suggestion the side is kept; with none, or when the side has no usable way up, it is taken back
   * (`withoutCut`) and the analysis's own first side is framed instead. So the seat card of the cleaned part comes
   * once, with the side it keeps, and nothing of the cut side is in the store while it is in doubt. The board that
   * decides is the one chosen at this moment; a board changed later asks only for new example hooks.
   */
  private analyse(): void {
    const abort = new AbortController();
    this.analysis = abort;
    const run = async (previous: Promise<void>): Promise<void> => {
      await previous;
      try {
        if (abort.signal.aborted) throw new AppError('cancelled', 'Cancelled.');
        const { signal } = abort;
        const geom = this.geom();
        const { candidates, confidence } = await geom.call('analyze.back', {}, { signal });
        let back: BackState = { candidates, confidence, chosen: 0, picked: null, confirmed: false };
        /** The up and the frame of `of`'s first side, on the same signal: they are one analysis (§4.6). `staged`: both
         *  stages are shown; the second time round only `frame` is, and only when the first round never came to it
         *  (a cut side with no way up), so the strip names the frame while it is set and never steps back. */
        const seatOf = async (of: BackState, staged: boolean): Promise<{ up: UpState | null; mount: MountContext | null }> => {
          const face = chosenBack(of);
          if (!face || signal.aborted) return { up: null, mount: null };
          if (staged) this.store.set({ busy: { stage: 'up', frac: null } });
          const found = await geom.call('analyze.up', { plane: face.plane }, { signal });
          const up: UpState = { ...found, chosen: 0, rollDeg: 0 };
          const upM = upOf(up, face.plane.n);
          if (!upM) return { up: null, mount: null };
          if (signal.aborted) return { up, mount: null };
          if (staged || this.store.get().busy?.stage === 'up') this.store.set({ busy: { stage: 'frame', frac: null } });
          return { up, mount: await geom.call('session.setFrame', { plane: face.plane, upM, pad: null }, { signal }) };
        };
        let { up, mount } = await seatOf(back, true);
        const cut = candidates[0]?.cut;
        if (cut !== undefined && !signal.aborted) {
          // A side that cannot be framed takes no hook. A question that fails without an abort is no answer: the
          // side stays, and the seat card's own example meets the failure. On an abort the check below ends the run.
          let fits = mount !== null;
          if (mount) {
            try {
              const { choice } = this.store.get();
              const asked = await geom.call('place.suggest', { systemId: choice.system, connectorId: choice.connector, attach: choice.attach, params: choiceParams(choice), frame: frameOf(mount) }, { signal });
              fits = asked.suggestions.length > 0;
            } catch {
              fits = true;
            }
          }
          if (!fits && !signal.aborted) {
            back = withoutCut(back);
            // With `cut: 0` the side was first anyway: only the mark goes, and its way up and frame stand.
            if (cut > 0) ({ up, mount } = await seatOf(back, false));
          }
        }
        // An answer the worker finished before it saw the abort settles the aborted call: dropped as a cancelled one.
        if (abort.signal.aborted) throw new AppError('cancelled', 'Cancelled.');
        this.store.set({ back, up, mount, place: null, busy: null });
      } catch (e) {
        if (!abort.signal.aborted) {
          this.stopped = true;
          this.store.set({ phase: 'error', busy: null, error: toErrorJSON(e) });
        } else if (this.stopped) {
          this.store.set({ busy: null });
        }
      } finally {
        if (this.analysis === abort) this.analysis = null;
      }
    };
    this.previous = run(this.previous);
  }

  /** Sets a non-empty patch; an empty one would notify the listeners of no change. */
  private patch(patch: Partial<AppState>): void {
    if (Object.keys(patch).length > 0) this.store.set(patch);
  }

  /** `'unit'` added to `dismissed`, as a patch; empty when it is there already. */
  private answered(): Partial<AppState> {
    const { dismissed } = this.store.get();
    return dismissed.includes('unit') ? {} : { dismissed: [...dismissed, 'unit'] };
  }

  /**
   * A model update (DESIGN §9.3), sent in click order once the call before it settles. A setUnit
   * supersedes only an earlier setUnit; cancel() and loadFile abort every update. `build` returns
   * null when the call would change nothing. Kind 'part' is a replacement of the model the later steps' chunk asks for
   * (`modelHost`, §8.2): it leaves the marking card open at the click, and one that ends without a new model leaves
   * the phase `ready` with no error set, its layouts put back or found again.
   */
  private update(kind: 'unit' | 'bodies' | 'part', build: (model: ModelData) => Send | null): Promise<void> {
    // Not guarded by busy: controls stay enabled while working (§9.3).
    const { phase, model } = this.store.get();
    if (phase !== 'ready' || !model) return Promise.resolve();
    // An update that would send nothing is not a model change: the analysis, running or stopped, stays as it is.
    if (this.pending.size === 0 && !build(model)) {
      if (kind === 'unit') this.patch(this.answered());
      return Promise.resolve();
    }
    // The analysis reads the model this update replaces: it stops now and runs again once the update settles. A turn
    // not yet sent would only be dropped.
    this.analysis?.abort();
    for (const turn of this.turns) turn.abort();
    this.stopPlacing();
    this.stopped = false;
    // A part update that ends without a new model leaves the part and puts its layouts back, as a cancelled load does.
    const { place, mount, choice, fit, spacing, orientation } = this.store.get();
    const before: PlaceBefore | null = kind === 'part' && place ? { place, keepKey: this.keepKey, mount, choice, fit, spacing, orientation } : null;
    const id = this.current; // only a later loadFile supersedes this call
    const seq = ++this.updates;
    const abort = new AbortController();
    this.pending.add(abort);
    if (kind === 'unit') {
      this.unitAbort?.abort();
      this.unitAbort = abort;
    }
    this.reframeBusy = false;
    this.placeBusy = false;
    // The marking card's planes and red solid are in the old scale or body set: a unit or body click closes it (§8.2).
    this.store.set({ busy: { stage: 'update', frac: null }, ...(kind === 'part' ? {} : { removal: null }), ...this.clearPlace() });
    /** Sets `patch`; the latest update also settles busy and the analysis. */
    const finish = (patch: Partial<AppState>): void => (seq === this.updates ? this.settle(patch) : this.patch(patch));
    /** Ends with the model as it was. A part update's layouts are put back, or found again (owner decision 61). */
    const kept = (): void => {
      finish(seq === this.updates ? this.placeBack(before) : {});
      if (kind === 'part') this.resume();
    };
    const superseded = (): boolean => id !== this.current;
    const run = async (previous: Promise<void>): Promise<void> => {
      await previous;
      try {
        if (superseded()) return;
        const state = this.store.get();
        const send = state.phase === 'ready' && state.model && !abort.signal.aborted ? build(state.model) : null;
        if (!send) {
          // Queued behind another update, it found nothing to send, or it was cancelled: the model and its back face
          // stand. Its click aborted the analysis, so settling runs it again on a ready model unless cancel() has
          // stopped it since.
          // The unit already applied answers the unit question, as an applied change does.
          const chosen = kind === 'unit' && state.phase === 'ready' && state.model !== null && !abort.signal.aborted;
          if (chosen) finish(this.answered());
          else kept();
          return;
        }
        let applyTo: (model: ModelData) => ModelData;
        try {
          applyTo = await send({ signal: abort.signal, waitForAnswer: true });
        } catch (e) {
          // A superseded call's failure changes nothing: loadFile owns phase and busy.
          if (superseded()) return;
          // The worker answered cancelled, so its session did not change. A `cancelled` without
          // an abort comes from a respawn caused by another call, and is shown, as for a load. A part update's
          // failure leaves the phase: the chunk that asked for it has the error and says it (§8.2).
          const own = e instanceof AppError && e.code === 'cancelled' && abort.signal.aborted;
          if (own || kind === 'part') kept();
          else this.store.set({ phase: 'error', busy: null, error: toErrorJSON(e) });
          if (!own) this.resync();
          return;
        }
        if (superseded()) {
          this.workerAhead = true;
          return;
        }
        // The worker's session holds the result, so the store follows it, aborted or not; its back face is the old model's.
        const now = this.store.get().model;
        if (now) finish({ model: applyTo(now), back: null, up: null, mount: null, place: null, removal: null, restore: null, ...(kind === 'unit' ? this.answered() : {}) });
      } finally {
        this.pending.delete(abort);
        if (this.unitAbort === abort) this.unitAbort = null;
      }
    };
    this.previous = run(this.previous);
    return this.previous;
  }

  private async load(
    id: number,
    file: Pick<File, 'name' | 'size' | 'arrayBuffer'>,
    signal: AbortSignal,
    previous: Promise<void>,
    before: PlaceBefore | null = null,
  ): Promise<void> {
    // Sent before the previous load settles, this call would queue behind the aborted op and
    // be rejected with it by the respawn of a hard cancel. Afterwards, it follows the replay.
    await previous;
    const superseded = (): boolean => id !== this.current;
    if (superseded()) return;
    try {
      if (file.size > LIMITS.maxFileBytes) {
        throw new AppError('too-large', 'The file is over the size limit.', {
          detail: { bytes: file.size, limit: LIMITS.maxFileBytes },
        });
      }
      let buffer: ArrayBuffer;
      try {
        buffer = await file.arrayBuffer();
      } catch {
        throw new AppError('parse-failed', 'The browser could not read the file.', { detail: { reason: 'read' } });
      }
      if (superseded()) return;
      // waitForAnswer: a superseded load the worker completed settles with its result, which
      // sets workerAhead, even when an earlier call's answer was still on its way.
      const model = await this.geom().call(
        'session.load',
        { file: buffer, name: file.name },
        {
          signal,
          transfer: [buffer],
          waitForAnswer: true,
          onProgress: (busy) => {
            if (!superseded()) this.store.set({ busy });
          },
        },
      );
      if (superseded()) {
        this.workerAhead = true;
        return;
      }
      this.workerAhead = false;
      this.settle({ phase: 'ready', error: null, model, fileName: file.name, dismissed: [], back: null, up: null, mount: null, place: null, restore: null });
    } catch (e) {
      if (superseded()) return;
      // Only cancel() aborts a current load. A `cancelled` without it comes from a respawn
      // caused by another call, and is shown, so the file does not silently vanish.
      if (e instanceof AppError && e.code === 'cancelled' && signal.aborted) {
        // The part before it stays as it was, its layouts too (owner decision 61: cancelling returns to where you
        // were): they were cleared only for the file that did not load. Put back only if nothing they were found or
        // built for changed during the load (a board, fit, spacing or print position set meanwhile left them null
        // too); else they are found again. A placement or build the load stopped starts again (retry), as Find
        // layouts or Build again would; the analysis of a part with no side yet does not.
        this.store.set({ phase: this.store.get().model ? 'ready' : 'empty', busy: null, error: null, ...this.placeBack(before) });
        this.resume();
      } else {
        this.store.set({ phase: 'error', busy: null, error: toErrorJSON(e) });
      }
      this.resync();
    }
  }

  /**
   * `before`'s layouts as a patch, when nothing they were found or built for has changed since they were cleared; else
   * an empty one. The layout kept across a re-placement is put back with them.
   */
  private placeBack(before: PlaceBefore | null): Partial<AppState> {
    const s = this.store.get();
    const same =
      before !== null &&
      s.model !== null &&
      s.place === null &&
      s.mount === before.mount &&
      s.choice === before.choice &&
      s.fit === before.fit &&
      s.spacing === before.spacing &&
      s.orientation === before.orientation;
    if (!same) return {};
    this.keepKey = before.keepKey;
    return { place: before.place };
  }

  /** A confirmed pose whose placement or build was stopped starts it again (retry), as Find layouts or Build again would. */
  private resume(): void {
    const s = this.store.get();
    if (s.phase === 'ready' && s.model && s.back?.confirmed && s.mount) void this.retry();
  }

  /** Puts the store's model and its frame back into the worker's session, if a superseded call replaced it. */
  private resync(): void {
    // Without a model on main no op reads the session; the next current success replaces it.
    const { model, mount } = this.store.get();
    if (!this.workerAhead || !model) return;
    this.workerAhead = false;
    const geom = this.geom();
    geom.call('session.load', { model }).catch(() => {});
    if (mount) geom.call('session.setFrame', { plane: mount.frame.planeM, upM: mount.frame.upM, pad: null }).catch(() => {});
  }

  // ══ Step regions (fable-review §3 L1). Each step's methods go in its own region, so wave B lands without conflicts.
  // A method that serves several steps stays where it is above; each region names the ones it uses.

  // ── region: flow (L1) ──
  /**
   * Reopens a done step from the step strip; the active step closes any reopened one. No effect on a step not reached.
   */
  openStep(id: StepId): void {
    const s = this.store.get();
    if (!reachable(id, s)) return;
    const open = id === activeStepOf(s) ? null : id;
    if (open !== s.flow.open || s.flow.returnTo !== null) this.store.set({ flow: { ...s.flow, open, returnTo: null } });
  }

  /**
   * The primary of a reopened step: back to the active step. A step opened by the review's Change (`returnTo`) comes
   * back to Review the same way, Review being the active step; the mark that it came from there is dropped.
   */
  closeStep(): void {
    const s = this.store.get();
    if (s.flow.open !== null || s.flow.returnTo !== null) this.store.set({ flow: { ...s.flow, open: null, returnTo: null } });
  }

  /** Step `id` answered by its primary, and a reopened step closed. */
  private answerStep(id: StepId): void {
    const s = this.store.get();
    const { flow } = answer(s, id);
    this.store.set({ flow: { ...flow, open: null, returnTo: null } });
  }
  // ── end region: flow ──

  // ── region: settings (what this device stores, app/settings.ts: one home for every step that keeps a value) ──
  /** The settings stored on this device, created on first use; a test passes its own. */
  private settingsStore: SettingsStore | null = null;

  useSettings(settings?: SettingsStore): SettingsStore {
    if (settings) this.settingsStore = settings;
    return (this.settingsStore ??= createSettingsStore());
  }

  /**
   * What is stored may have changed outside this controller: the privacy page's switch or Forget in another tab (a
   * `storage` event), this page shown again from the back-forward cache, or the tips' own "Don't show again". The
   * panels are drawn again, so the saved line names what is stored now. Where a Remembered mark stands and nothing is
   * stored any more (remembering switched off, or forgotten), it is as Forget here: no mark claims a stored value.
   */
  settingsChanged(): void {
    const { remembered } = this.store.get();
    const marked = remembered.board || remembered.use || remembered.fit;
    if (marked && this.useSettings().storedKeys().length === 0) this.forgetSettings();
    else this.store.set({});
  }
  // ── end region: settings ──

  // ── region: board (L1; B1 adds here). Uses setChoice above. ──
  /**
   * A return visit (owner decision 2): the stored board becomes the board in use, marked Remembered. It pre-fills
   * Board and never answers it (owner decision 17): Board still waits for its button. Reads only; called once, before
   * anything is loaded.
   */
  restoreBoard(): void {
    const board = this.useSettings().settings.board;
    if (board === undefined) return;
    const s = this.store.get();
    setEmptyBoard(board);
    this.store.set({
      choice: board === s.choice.system ? s.choice : { system: board, connector: 'auto', attach: 'auto', slotPct: 0 },
      remembered: { ...s.remembered, board: true },
    });
  }

  /**
   * The board whose card is picked: the stored one; else, once Board's own button answered it (a board forgotten since,
   * or one that could not be stored), the board in use; else none, as on a first visit. A dropped file picks none
   * (owner decision 17).
   */
  pickedBoard(): BoardId | null {
    const stored = this.useSettings().settings.board;
    if (stored !== undefined) return stored;
    const s = this.store.get();
    return s.flow.answered.board === true && isBoardId(s.choice.system) ? s.choice.system : null;
  }

  /**
   * A card picked: stored through app/settings.ts (the first write of a visit), and the board in use from now on. The
   * card that is already picked changes nothing, so a remembered board stays Remembered. It does not answer Board.
   * Never rejects.
   */
  pickBoard(id: BoardId): Promise<void> {
    if (this.pickedBoard() === id && this.store.get().choice.system === id) return Promise.resolve();
    this.useSettings().update({ board: id });
    setEmptyBoard(id);
    const s = this.store.get();
    // Always a store update: the cards read the settings, which have no listeners of their own.
    this.store.set({ remembered: { ...s.remembered, board: false } });
    return id === s.choice.system ? Promise.resolve() : this.setChoice({ system: id, connector: 'auto', attach: 'auto', slotPct: 0 });
  }

  /**
   * A card clicked (owner, 2026-12-17: a clicked answer moves on): that board is picked, as `pickBoard` does, and
   * Board is answered by the same press. Never rejects.
   */
  answerBoard(id: BoardId): Promise<void> {
    const picked = this.pickBoard(id);
    this.answerStep('board');
    return picked;
  }

  /**
   * What is stored on this device, by settings.ts's own key names, read from storage: the footer line names these and
   * no others, and nothing that a failed save left only in memory.
   */
  savedKeys(): string[] {
    return this.useSettings().storedKeys();
  }

  /**
   * Forget (owner decision 2), after its one confirmation: empties what is stored and the Remembered marks. Before any
   * model the visit is a first visit again: nothing picked, Board asked, and a Use answer that came from storage gone
   * with its mark. With a model loaded the board and the use in use stay in use for this visit. A later pick is stored
   * again.
   */
  forgetSettings(): void {
    this.useSettings().forget();
    const s = this.store.get();
    const fresh = s.model === null && s.phase !== 'loading';
    if (fresh) setEmptyBoard(null);
    this.store.set({
      remembered: { board: false, use: false, fit: false },
      // B4: the fit shown goes back to Normal, untested (`fitForgotten`, region fit).
      ...(fresh ? { flow: { ...s.flow, answered: {}, open: null }, ...(s.remembered.use ? { use: null } : {}), ...this.fitForgotten(s) } : {}),
    });
  }
  // ── end region: board ──

  // ── region: model (L1; B1 adds here). Uses loadFile, cancel, setUnit, setBodyIncluded, dismissBanner above. ──
  /**
   * A sample model (app/sample.ts; the guided drop card's three buttons), loaded as a dropped file is. The bytes are
   * made here, from the shapes' chunk the page asked for when idle; a click before that asks for it, and a failed
   * request is the error phase. Never rejects.
   */
  async loadSample(id: SampleId): Promise<void> {
    let file: File;
    try {
      file = await sampleFile(id);
    } catch (e) {
      this.store.set({ phase: 'error', busy: null, error: toErrorJSON(e) });
      return;
    }
    await this.loadFile(file);
  }

  /**
   * Model's Continue. No effect while a file is read or the size question is open. A size skadify does not question
   * needs no unit answer: the frame's own unit question, where it has one, is answered with it. So Continue is also the
   * user's word on this model's size: a board picked later does not open the size question on an answered Model.
   */
  confirmModel(): void {
    const s = this.store.get();
    if (s.model === null || s.phase === 'loading' || sizeAsked(s)) return;
    this.dismissBanner('unit');
    this.answerStep('model');
  }

  /**
   * skadify's own answer to Model (the guided flow's `autoStep`): the size is not in question on this board, but the
   * user has not looked at it, so it is not their word on the size. A board picked later that the part is smaller than
   * a hole of opens the size question (TODO GF17). Same conditions as `confirmModel`.
   */
  autoAnswerModel(): void {
    const s = this.store.get();
    if (s.model === null || s.phase === 'loading' || sizeAsked(s)) return;
    this.answerStep('model');
  }
  // ── end region: model ──

  // ── region: side (L1; B2). Uses reframe, ray and retry above. ──
  /** Side's primary: "Use this side". No effect while no side is selected (a cube's analysis selects none). */
  confirmSide(): void {
    const { back } = this.store.get();
    if (back && selectedSide(back)) this.answerStep('side');
  }

  /**
   * What the view and the panels show that is no answer and is not in the store (B2): the row of the side list
   * pointed at, and Hangs' example connectors. Their listeners are called on every change of either.
   */
  private readonly viewListeners = new Set<() => void>();
  private focusedSide: number | null = null;

  /** Calls `listener` when the pointed-at side or the example changes; returns the unsubscribe function. */
  watchView(listener: () => void): () => void {
    this.viewListeners.add(listener);
    return () => void this.viewListeners.delete(listener);
  }

  private viewChanged(): void {
    for (const listener of [...this.viewListeners]) listener();
  }

  /** The row of the side list pointed at (keyboard focus or hover); null for none. */
  sideFocus(): number | null {
    return this.focusedSide;
  }

  /** Points at row `index` of the side list: the view outlines that side thick. View state, not a choice. */
  focusSide(index: number | null): void {
    if (this.focusedSide === index) return;
    this.focusedSide = index;
    this.viewChanged();
  }

  /**
   * The side list's pick: candidate `index` becomes the side against the board, with the up it had (`keptUp`: picking
   * a side never changes which edge is up). No effect on the side already selected: decided when the pick is sent, on
   * the store as the picks queued before it left it, so the last of several quick picks is the one that stands. Never
   * rejects.
   */
  selectSide(index: number): Promise<void> {
    const { back } = this.store.get();
    if (!back?.candidates[index]) return Promise.resolve();
    // Nothing queued that could change the side: the selected row again is no pick at all (and takes no busy).
    if (this.turns.size === 0 && sideChoice(back).selected === index) return Promise.resolve();
    return this.chooseSide(async ({ back }) => back?.candidates[index] ?? null);
  }

  /**
   * A row of the list clicked, or Enter or Space on it (owner, 2026-12-17: a clicked answer moves on): that side is
   * selected as `selectSide` does, and once it stands selected Side is answered. A later click that selected another
   * row, or an analysis that left none selected, answers nothing here. Never rejects.
   */
  async answerSide(index: number): Promise<void> {
    await this.selectSide(index);
    const { back, phase } = this.store.get();
    if (phase === 'ready' && back && this.turns.size === 0 && sideChoice(back).selected === index) this.confirmSide();
  }

  /**
   * A click in the view while Side asks: the face under it becomes the side against the board, as a pick from the list
   * when it is one of the listed sides. A miss changes nothing; a model with no flat side takes no pick (the product
   * cannot add a flat back). Queued as a turn is, on the model the store holds when it is sent. Never rejects.
   */
  pickSideAt(originM: Vec3, dirM: Vec3): Promise<void> {
    const { back } = this.store.get();
    if (!back || back.candidates.length === 0) return Promise.resolve();
    return this.chooseSide(async ({ back }, signal) => {
      if (!back) return null;
      const geom = this.geom();
      const hit = await geom.call('pick.ray', { originM, dirM }, { signal });
      if (!hit) return null;
      const picked = await geom.call('analyze.planeAt', { tri: hit.tri, pointM: hit.pointM }, { signal });
      return back.candidates.find((c) => samePlane(c.plane, picked.plane)) ?? picked;
    });
  }

  /**
   * Makes the face `find` returns the side against the board: analyze.up for it, the old up kept, session.setFrame. The
   * suggested side is stored as the analysis left it (`chosen: 0`); any other as the user's pick. Nothing was selected
   * before (a cube): there is no up to keep, and the analysis's own is used.
   */
  private chooseSide(find: (state: AppState, signal: AbortSignal) => Promise<BackCandidate | null>): Promise<void> {
    this.stopPlacing();
    return this.reframe('candidates', async (state, signal, stage) => {
      const { back, up } = state;
      if (!back) return null;
      const face = await find(state, signal);
      if (!face) return null;
      const before = selectedSide(back);
      if (before && samePlane(before.plane, face.plane)) return null;
      stage('up');
      const found = await this.geom().call('analyze.up', { plane: face.plane }, { signal });
      const next = keptUp(found, before && up ? upOf(up, before.plane.n) : null, face.plane.n, before && up ? up.rollDeg : 0);
      const upM = upOf(next, face.plane.n);
      if (!upM) return null;
      const suggested = back.candidates[suggestedSide(back.candidates)] === face;
      const chosen: Pick<BackState, 'chosen' | 'picked'> = suggested ? { chosen: 0, picked: null } : { chosen: 'picked', picked: face };
      return { plane: face.plane, upM, patch: (mount) => ({ back: { ...back, ...chosen, confirmed: false }, up: next, mount, place: null }) };
    });
  }
  // ── end region: side ──

  // ── region: hangs (L1; B2). Uses turn and confirm above. ──
  private exampleState: HangsExample | null = null;
  /** The number of the latest example asked for; a turn raises it, so an example in flight is dropped. */
  private exampleSeq = 0;
  /** The example in flight: aborted by a turn or a newer example, so the queue behind it is not held by work no one wants. */
  private exampleAbort: AbortController | null = null;

  /** Hangs' example connectors for the mount it was made on; null before any. Compare its `mount` and `key` to the store's. */
  example(): HangsExample | null {
    return this.exampleState;
  }

  private setExample(example: HangsExample | null): void {
    this.exampleState = example;
    this.viewChanged();
  }

  /**
   * The example connectors of the pose shown (B2): place.suggest on the store's unconfirmed mount and choice, the
   * top-row layout of its answer (Skadis' `top` style; a slot board's first), and build.preview of it. Queued like every
   * call, without `busy`: the pose is on screen at once and the connectors are drawn when they arrive. No effect when
   * the mount and choice already have their example, or on a confirmed pose (its real layouts are drawn). An answer for
   * a mount or choice the store has left, or overtaken by a turn, is dropped, and so is its pending entry (a turn or a
   * newer example also cancels its calls, so what is queued behind it does not wait for them): the store
   * may come back to that pose (a load that failed, a turn that failed), which then asks again. The worker's refusal of
   * the frame resyncs and asks once more, as a placement does. Never rejects.
   */
  exampleFor(): Promise<void> {
    const { phase, mount, back, choice } = this.store.get();
    if (phase !== 'ready' || !mount || !back || back.confirmed) return Promise.resolve();
    const key = exampleKey(choice);
    if (this.exampleState?.mount === mount && this.exampleState.key === key) return Promise.resolve();
    const seq = ++this.exampleSeq;
    this.exampleAbort?.abort();
    const abort = new AbortController();
    this.exampleAbort = abort;
    const { signal } = abort;
    const pending: HangsExample = { mount, key, status: 'pending', place: null };
    this.setExample(pending);
    const current = (): boolean => {
      const now = this.store.get();
      return seq === this.exampleSeq && now.phase === 'ready' && now.mount === mount && exampleKey(now.choice) === key;
    };
    /** Dropped: its pending entry goes with it, unless a newer example or a turn has replaced it already. */
    const drop = (): void => {
      if (this.exampleState === pending) this.setExample(null);
    };
    const run = async (previous: Promise<void>, attempt: number): Promise<void> => {
      await previous;
      if (!current()) return drop();
      try {
        const frame = frameOf(mount);
        const geom = this.geom();
        const result = await geom.call('place.suggest', { systemId: choice.system, connectorId: choice.connector, attach: choice.attach, params: choiceParams(choice), frame }, { signal });
        if (!current()) return drop();
        const selected = Math.max(0, result.suggestions.findIndex((sg) => sg.style === EXAMPLE_STYLE));
        const first = result.suggestions[selected];
        let preview: PlaceState['preview'] = null;
        if (first) {
          const { connectors } = await geom.call('build.preview', { frame, placement: first.placement }, { signal });
          preview = { id: first.id, mesh: connectors };
        }
        if (!current()) return drop();
        this.setExample({ mount, key, status: 'ready', place: { result, selected, preview, build: null } });
      } catch (e) {
        if (!current()) return drop();
        if (e instanceof AppError && e.code === 'internal' && e.message === FRAME_CHANGED && attempt === 0) {
          // The worker's session holds another frame: put the store's back, then ask once more.
          this.workerAhead = true;
          this.resync();
          return run(Promise.resolve(), 1);
        }
        // A technical failure (the worker replaced): no example, and Hangs says so.
        this.setExample({ mount, key, status: 'failed', place: null });
      } finally {
        if (attempt === 0 && this.exampleAbort === abort) this.exampleAbort = null;
      }
    };
    this.previous = run(this.previous, 0);
    return this.previous;
  }

  /**
   * Whether the pose shown may be confirmed: its example is on screen (drawn, with a layout), so a pose is never
   * accepted unseen, or the example failed for a technical reason. A pose already confirmed (Hangs reopened) may be.
   */
  canConfirmHangs(): boolean {
    return hangsConfirmable(this.store.get(), this.exampleState);
  }

  /** Hangs' turn buttons: an example in flight is dropped and its calls cancelled (the turn does not wait for them), then the turn. */
  turnHangs(deg: number): Promise<void> {
    if (!this.store.get().mount) return Promise.resolve();
    this.exampleSeq++;
    this.exampleAbort?.abort();
    this.exampleAbort = null;
    // Dropped while pending, it would never arrive: forgotten, so the pose it was for can ask again (a turn that fails).
    if (this.exampleState?.status === 'pending') this.setExample(null);
    return this.turn(deg);
  }

  /**
   * Hangs' primary: "Yes, this way" confirms the pose (starting the layouts) and closes a reopened Hangs. No effect
   * until the pose's example is on screen (`canConfirmHangs`).
   */
  confirmHangs(): Promise<void> {
    if (!this.canConfirmHangs()) return Promise.resolve();
    const done = this.confirm();
    this.closeStep();
    return done;
  }
  // ── end region: hangs ──

  // ── region: use (L1 stub; B3a adds here) ──
  /**
   * A return visit (decisions 2 and 17): the stored answer pre-fills Use, selected and marked Remembered. It does not
   * answer the step: Use still asks, and waits for the use card's answer. Reads only; no effect without a stored
   * answer or once Use has one. Called once at start-up.
   */
  restoreUse(): void {
    const stored = this.useSettings().settings.use;
    const s = this.store.get();
    if (stored === undefined || s.use !== null) return;
    this.store.set({ use: USE_OF_STORED[stored], remembered: { ...s.remembered, use: true } });
  }

  /**
   * Use's answer, the skip link's "Not sure" too: kept and stored on this device, not yet answered (only its Continue
   * answers it, owner decision 17). "Not sure" stores nothing and removes an earlier answer. A changed answer is the
   * user's, no longer Remembered.
   */
  setUse(use: Use): void {
    const s = this.store.get();
    if (s.use === use) return;
    this.store.set({ use, remembered: { ...s.remembered, use: false } });
    this.useSettings().update({ use: use === 'unsure' ? undefined : STORED_OF_USE[use] });
  }

  /** An answer clicked, "Not sure" too (owner, 2026-12-17: a clicked answer moves on): kept as `setUse` does, and Use is answered. */
  answerUse(use: Use): void {
    this.setUse(use);
    this.answerStep('use');
  }
  // ── end region: use ──

  // ── region: hooks (L1; B3a and B3b add here). Uses select, build and retry above. ──
  // ── B3a: the comparison (app/compare.ts). B3b adds below the `end B3a` line. ──
  /** The layouts drawn for the comparison, per result object and by suggestion id; a new result starts empty. */
  private readonly compareCache = new WeakMap<SuggestResult, Map<string, ComparePreview>>();
  /** How often a layout's preview has failed, per result: a third try is not made. */
  private readonly compareTries = new WeakMap<SuggestResult, Map<string, number>>();
  /** The result whose previews are being fetched, one after another; null while none is. */
  private compareRun: SuggestResult | null = null;
  /** The suggestion (by id) to draw on the model as soon as its preview arrives; null for none. */
  private compareWant: string | null = null;
  private compareListeners: ReadonlyArray<() => void> = [];
  /** How many times the user has pointed at a column (previewLayout without `seen`). */
  private comparePoints = 0;

  /** The count of the user's own previews so far: see previewLayout's `seen`. */
  comparePointed(): number {
    return this.comparePoints;
  }

  private compareOf(result: SuggestResult): Map<string, ComparePreview> {
    let cache = this.compareCache.get(result);
    if (!cache) this.compareCache.set(result, (cache = new Map()));
    return cache;
  }

  /**
   * The kept drawing of layout `id` of `result`, when it was drawn at the Spacing now set (owner decision 19: a drawing
   * at another Spacing is not the layout that would be built, so it is drawn again).
   */
  private compareKept(result: SuggestResult, id: string): ComparePreview | undefined {
    const kept = this.compareCache.get(result)?.get(id);
    return kept?.spacing === this.store.get().spacing ? kept : undefined;
  }

  /** Keeps the layout the frame drew itself (place, select, a Spacing redraw), so the comparison never asks for it again. */
  private compareHarvest(): void {
    const { place, mount, spacing } = this.store.get();
    if (!place?.preview || !mount || this.compareKept(place.result, place.preview.id)) return;
    this.compareOf(place.result).set(place.preview.id, { mesh: place.preview.mesh, addedMm3: volumeBehind(place.preview.mesh, mount.frame), spacing });
    for (const listener of this.compareListeners) listener();
  }

  /** The comparison's drawn layouts for the current result and Spacing, by suggestion id; a new map on every call. */
  comparePreviews(): ReadonlyMap<string, ComparePreview> {
    const { place, spacing } = this.store.get();
    return new Map([...(place ? (this.compareCache.get(place.result) ?? []) : [])].filter(([, kept]) => kept.spacing === spacing));
  }

  /** Calls `listener` whenever a layout's preview arrives. Returns the unsubscribe function. */
  onCompare(listener: () => void): () => void {
    this.compareListeners = [...this.compareListeners, listener];
    return () => {
      this.compareListeners = this.compareListeners.filter((l) => l !== listener);
    };
  }

  /**
   * Draws every layout of the comparison that is not drawn yet: build.preview, one after another, each kept and
   * announced as it arrives, at the Spacing set (as the frame's own drawings and the build are). Takes no busy and
   * blocks nothing: the table is up before the first answers. The layout asked for by previewLayout goes first. A
   * failure leaves that layout's filament unknown (tried twice) and the column pickable. Idempotent; never rejects.
   */
  fillCompare(): Promise<void> {
    const result = this.store.get().place?.result;
    if (!result || this.compareRun === result) return Promise.resolve();
    this.compareRun = result;
    const cache = this.compareOf(result);
    let tries = this.compareTries.get(result);
    if (!tries) this.compareTries.set(result, (tries = new Map()));
    const failed = tries;
    // A slot board's comparison is one column: the first layout.
    const targets = result.attach === 'backer' ? result.suggestions.slice(0, 1) : result.suggestions;
    const run = async (): Promise<void> => {
      try {
        for (;;) {
          const { place, mount, spacing } = this.store.get();
          if (!mount || place?.result !== result) return;
          this.compareHarvest();
          const open = targets.filter((sg) => !this.compareKept(result, sg.id) && (failed.get(sg.id) ?? 0) < 2);
          const next = open.find((sg) => sg.id === this.compareWant) ?? open[0];
          if (!next) return;
          try {
            const { connectors } = await this.geom().call('build.preview', { frame: frameOf(mount), placement: withSpacing(next.placement, spacing) });
            cache.set(next.id, { mesh: connectors, addedMm3: volumeBehind(connectors, mount.frame), spacing });
          } catch {
            failed.set(next.id, (failed.get(next.id) ?? 0) + 1);
            continue;
          }
          if (this.store.get().place?.result !== result) return;
          for (const listener of this.compareListeners) listener();
          if (this.compareWant === next.id) this.compareDraw(result.suggestions.indexOf(next));
        }
      } finally {
        if (this.compareRun === result) this.compareRun = null;
      }
    };
    return run();
  }

  /** Puts layout `index` on the model from the kept previews, chosen and not built; false when it is not kept yet. */
  private compareDraw(index: number): boolean {
    this.compareHarvest();
    const { place } = this.store.get();
    const suggestion = place?.result.suggestions[index];
    const kept = place && suggestion && this.compareKept(place.result, suggestion.id);
    if (!place || !suggestion || !kept) return false;
    if (this.compareWant === suggestion.id) this.compareWant = null;
    // Already the one drawn: its build, done or under way, stands.
    if (place.selected === index && place.preview?.id === suggestion.id) return true;
    this.store.set({ place: { result: place.result, selected: index, preview: { id: suggestion.id, mesh: kept.mesh }, build: null } });
    return true;
  }

  /**
   * A column focused, clicked or (phone) swiped into view: layout `index` is drawn on the model, at once when its
   * preview is kept, else as soon as it arrives. Nothing is built and nothing is picked.
   *
   * `seen`: the comparison's own drawing of its first column as it opens, sent from an effect that runs after the
   * paint, with comparePointed() as it was when the comparison was rendered. The call has no effect when the user has
   * pointed at a column since: a column focused in that gap stays drawn.
   */
  previewLayout(index: number, seen?: number): void {
    const { place, comparePreview } = this.store.get();
    const suggestion = place?.result.suggestions[index];
    if (!place || !suggestion) return;
    if (seen === undefined) this.comparePoints++;
    else if (seen !== this.comparePoints) return;
    if (comparePreview !== index) this.store.set({ comparePreview: index });
    this.compareWant = suggestion.id;
    if (!this.compareDraw(index)) void this.fillCompare();
  }

  /**
   * "Pick this one": layout `index` is the user's (`layoutKind`), the comparison closes, and the layout is drawn and
   * built. The only way on from the comparison. Never rejects.
   */
  pickLayout(index: number): Promise<void> {
    const suggestion = this.store.get().place?.result.suggestions[index];
    if (!suggestion) return Promise.resolve();
    this.compareWant = null;
    // B3b: an edit belongs to the layout it was made on. Another layout picked takes neither the edit nor its undo
    // steps; the same layout picked again keeps both.
    const keeps = this.hookEditor?.keeps(this.store.get().place?.result, suggestion.id) ?? false;
    this.store.set({ layoutKind: kindOf(suggestion), comparePreview: null, ...(keeps || this.store.get().hookEdit === null ? {} : { hookEdit: null }) });
    if (!keeps) this.hookEditor?.forgetHookEdits();
    if (this.compareDraw(index)) return this.store.get().place?.build === null ? this.build() : Promise.resolve();
    // Not drawn yet: the frame's own path draws it, then builds it.
    return this.select(index);
  }

  /** "Compare the options again": the comparison opens on the picked layout and Hooks is asked again. */
  compareAgain(): void {
    const s = this.store.get();
    if (!s.place) return;
    this.store.set({ comparePreview: s.place.selected, ...unanswer(s, 'hooks') });
  }

  /** A pick belongs to its model: a new model (HooksStep sees its mesh change) starts with nothing picked. */
  forgetPick(): void {
    this.compareWant = null;
    const { layoutKind, comparePreview } = this.store.get();
    if (layoutKind !== null || comparePreview !== null) this.store.set({ layoutKind: null, comparePreview: null });
  }

  /** Hooks' primary: "These hooks are right"; no effect before a pick. */
  confirmHooks(): void {
    if (pickedSuggestion(this.store.get())) this.answerStep('hooks');
  }
  // ── end B3a ──

  // ── B3b: hand editing of the picked layout, behind a seam (app/hookGround.ts) ──
  // The editing itself (the undo history, the edits, what follows them) is app/hookEditing.ts, which loads with the
  // later steps (DESIGN §3.4) and provides itself through `provideHookEditing`. Here is only what `build`,
  // `exportFile`, `pickLayout` and `redraw` need of it. Without an editor there is no edit: Hooks is a later step.
  private hookEditor: HookEditor | null = null;

  /** This controller's hook editing; null until the later steps' chunk has loaded. */
  hookEditing(): HookEditor | null {
    return (this.hookEditor ??= hookEditingFor({
      store: this.store,
      geom: () => this.geom(),
      build: () => this.build(),
      compareDraw: (index) => this.compareDraw(index),
      compareHarvest: () => this.compareHarvest(),
      workerIsAhead: () => {
        this.workerAhead = true;
        this.resync();
      },
    }));
  }

  /**
   * The placement a build or a download of the chosen `suggestion` reads: the user's edit of it when one stands, else
   * the engine's. Null: the edit is not ready (its check or drawing is on the way, a hook is red, none is left), so
   * nothing is built and nothing can be downloaded.
   */
  private placementToBuild(suggestion: Suggestion): Placement | null {
    return this.hookEditor ? this.hookEditor.placementToBuild(suggestion) : suggestion.placement;
  }
  // ── end B3b ──
  // ── end region: hooks ──

  // ── region: fit (L1; stream A's Spacing; B4). Uses stopPlacing, place and preview above; the constructor calls `watchFit`. ──
  /**
   * Fit's Spacing (owner decision 19), percent: the user's value, never set by the app. The search and its cards stand
   * (Spacing moves only the build), so the chosen card is drawn and built again, as a new pick of it is. No effect when
   * nothing changes. Never rejects.
   */
  setSpacing(pct: number): Promise<void> {
    const spacing = clampSpacingPct(pct);
    if (this.store.get().spacing === spacing) return Promise.resolve();
    this.store.set({ spacing });
    return this.redraw();
  }

  /** The chosen card drawn and built again (Spacing moved): no effect without layouts. */
  private redraw(): Promise<void> {
    const s = this.store.get();
    const { place } = s;
    if (!place) return Promise.resolve();
    // B3b: a hand-edited layout is drawn and built again from the edit, never from the engine's layout under it.
    const editor = this.hookEditor;
    if (editor?.standingEdit(s)) {
      this.store.set({ place: { ...place, build: null } });
      return editor.deriveHooks();
    }
    this.store.set({ place: { result: place.result, selected: place.selected, preview: null, build: null } });
    return this.preview(place.selected, 0);
  }

  // B4. The fit is the board's own number (`app/fitValue.ts`): on Skadis the hook width, sent to place.suggest as
  // `fitXy`; on slot boards the Slot fit, which is `choice.slotPct`, with `fit` kept equal to it. It is stored per board
  // with its test day through the shared settings (`useSettings`), and nothing else is. A stored or default fit
  // pre-fills the step and never answers it (owner decision 17): only `confirmFit` and `keepNormalNoBoard` answer.
  /** The board whose fit the store holds. */
  private fitBoard: string | null = null;

  /** The board's fit as the settings have it. */
  private storedFit(board: string): BoardFit | undefined {
    return storedFit(this.useSettings(), board);
  }

  /** The fit of `value` on `board`: tested when it is the stored, tested value; else untested. */
  private fitFor(board: string, value: number): FitState {
    const fit = fitOfValue(board, value);
    const stored = this.storedFit(board);
    return stored && stored.value === fit.value ? { ...fit, testedOn: stored.testedOn } : fit;
  }

  /**
   * The fit of the board in use, from the settings: that board's stored fit, marked Remembered, or none (Normal,
   * untested). With nothing stored, a Slot fit the update itself carried is the fit. A pre-fill: it answers nothing.
   */
  private loadFit(s: AppState): void {
    const board = s.choice.system;
    const slots = slotFitBoard(board);
    const stored = fitFromStored(board, this.storedFit(board));
    const given = stored === null && slots && s.choice.slotPct !== normalValue(board);
    const fit = given ? fitOfValue(board, s.choice.slotPct) : stored;
    const slotPct = slots ? fitValue(board, fit) : s.choice.slotPct;
    // Remembered only when this board's fit is in storage: a fit set while remembering is off (owner decision 28), or
    // that could not be saved, is kept for this visit and is the user's own, whatever is stored for another board.
    const remembered = stored !== null && fitInStorage(this.useSettings(), board, this.storedFit(board));
    if (fit === null && s.fit === null && s.remembered.fit === remembered && slotPct === s.choice.slotPct) return;
    this.store.set({ fit, remembered: { ...s.remembered, fit: remembered }, ...(slotPct === s.choice.slotPct ? {} : { choice: { ...s.choice, slotPct } }) });
  }

  /**
   * Keeps `fit` the shown board's: a change of board brings that board's stored fit, marked Remembered, or untested,
   * inside the update that changed the board, so the placement that follows it reads the new fit. The frame drops
   * Fit's answer with Hooks' on a change of board (`flow.reconcile`), so Fit asks again for the new board with this
   * value filled in. On a slot board a Slot fit set elsewhere (`setChoice({ slotPct })`) becomes the fit. Reads the
   * settings only once the board changes: a test passes its own settings first.
   */
  private watchFit(): void {
    this.fitBoard = this.store.get().choice.system;
    this.store.subscribe((s) => {
      const board = s.choice.system;
      if (board !== this.fitBoard) {
        this.fitBoard = board;
        this.loadFit(s);
      } else if (slotFitBoard(board) && s.choice.slotPct !== fitValue(board, s.fit)) {
        this.store.set({ fit: this.fitFor(board, s.choice.slotPct), remembered: { ...s.remembered, fit: false } });
      }
    });
  }

  /**
   * A return visit: the stored fit of the board in use pre-fills Fit, marked Remembered. It does not answer the step.
   * Reads only; called once at start-up, after `restoreBoard`.
   */
  restoreFit(): void {
    this.loadFit(this.store.get());
  }

  /**
   * Forget with no model loaded, as a patch (`forgetSettings`): the fit shown is Normal, untested again, and on a slot
   * board the Slot fit with it.
   */
  private fitForgotten(s: AppState): Partial<AppState> {
    const board = s.choice.system;
    const normal = normalValue(board);
    return { fit: null, ...(slotFitBoard(board) && s.choice.slotPct !== normal ? { choice: { ...s.choice, slotPct: normal } } : {}) };
  }

  /**
   * Sets the fit, by the user, and lays the connectors out again when the number the engine builds with changed.
   * `asks`: the change came from outside the Fit step (the fit test opened from Model or Board), so where it moves the
   * number of an answered Fit, Fit asks again with it filled in (owner decision 17).
   */
  private refit(fit: FitState, asks = false): Promise<void> {
    const s = this.store.get();
    const board = s.choice.system;
    const remembered = { ...s.remembered, fit: false };
    const slots = slotFitBoard(board);
    const value = fitValue(board, fit);
    if (value === fitValue(board, s.fit)) {
      this.store.set({ fit, remembered });
      return Promise.resolve();
    }
    this.stopPlacing();
    // A second change while the first re-run is out (place null) keeps the key the first one saved.
    this.keepKey = selectedSuggestion(s.place)?.key ?? this.keepKey;
    this.store.set({ fit, remembered, place: null, ...(slots ? { choice: { ...s.choice, slotPct: value } } : {}), ...(asks && s.flow.answered.fit ? unanswer(s, 'fit') : {}) });
    const { phase, mount, back } = this.store.get();
    return phase === 'ready' && mount && back?.confirmed ? this.place() : Promise.resolve();
  }

  /** A word or Adjust: the fit is `value`, untested unless it is the value the stored test gave. Never rejects. */
  setFitValue(value: number, asks = false): Promise<void> {
    const s = this.store.get();
    const fit = this.fitFor(s.choice.system, value);
    if (s.fit !== null && s.fit.value === fit.value && s.fit.testedOn === fit.testedOn && !s.fit.noBoard) return Promise.resolve();
    return this.refit(fit, asks);
  }

  /**
   * The fit test's answer: the test piece `letter` fits. Sets the fit to that piece's value, tested today, and saves
   * it for the board. Works with no model loaded. It answers no step by itself (`answerFitLetter` does, on Fit). `asks`:
   * as `refit`'s. Returns whether it was saved on this device; null for a letter the board's fit question does not use.
   */
  answerFitTest(letter: string, asks = false): boolean | null {
    const board = this.store.get().choice.system;
    const piece = fitLetters(board).find((l) => l.letter === letter);
    if (!piece) return null;
    const fit = fitOfValue(board, piece.value, today());
    const saved = saveFit(this.useSettings(), board, fit) === 'saved';
    void this.refit(fit, asks);
    return saved;
  }

  /** Saves the store's fit for its board, tested or not; false when it could not be saved. */
  saveFitNow(): boolean {
    const { fit, choice } = this.store.get();
    if (fit === null) return true;
    // Already saved, where this board's record in storage is this fit: the copy in memory also holds a fit that was
    // not saved (remembering off, owner decision 28; or no storage), and that one is tried again so the answer says so.
    if (fit.value !== null && fitInStorage(this.useSettings(), choice.system, { value: fit.value, testedOn: fit.testedOn })) return true;
    return saveFit(this.useSettings(), choice.system, fit) === 'saved';
  }

  /**
   * A letter of the fit test clicked on the Fit step (owner, 2026-12-17: a clicked answer moves on): the fit is that
   * test piece's, tested today and saved for the board as `answerFitTest` does, and Fit is answered by the same press.
   * Returns `answerFitTest`'s; an unknown letter answers nothing.
   */
  answerFitLetter(letter: string): boolean | null {
    const saved = this.answerFitTest(letter);
    if (saved !== null) this.answerStep('fit');
    return saved;
  }

  /** "No board nearby? Keep Normal.": Normal, untested, and the step answered by that press. */
  keepNormalNoBoard(): void {
    const board = this.store.get().choice.system;
    void this.refit({ ...fitOfValue(board, normalValue(board)), noBoard: true });
    this.saveFitNow();
    this.answerStep('fit');
  }

  /** Fit's primary, "Use this fit", and "Use Normal, untested": the fit is saved for the board and the step answered. */
  confirmFit(): void {
    this.saveFitNow();
    this.answerStep('fit');
  }
  // ── end region: fit ──

  // ── region: print (L1; B5 adds here). Uses setOrientation and retry above. ──
  /** The guided flow answers Print by itself (app/guided.ts's `autoStep`): the part as it lies in the file. */
  confirmPrint(): void {
    this.answerStep('print');
  }
  // ── end region: print ──

  // ── region: review (L1; B5 adds here). Uses setExportFormat and exportFile above. ──
  /** A review row's Change: opens that step; its primary then reads "Back to the review" (`flow.returnTo`). */
  changeFromReview(id: StepId): void {
    const s = this.store.get();
    if (id === 'review' || !reachable(id, s)) return;
    this.store.set({ flow: { ...s.flow, open: id, returnTo: 'review' } });
  }

  /** The name of the part's file as it was saved: memory only, never stored (the After screen names it). */
  private savedName: string | null = null;

  /**
   * The part's file was saved under `fileName` (App's save calls it after the download): the After screen shows. The
   * name is the saved file's own, so a format changed while it was encoded cannot rename it.
   */
  markDownloaded(fileName: string): void {
    this.savedName = fileName;
    // A second download under another name is a change the After screen has to draw.
    this.store.set({ downloaded: true });
  }

  /** The file the After screen names; null before any download. */
  downloadedName(): string | null {
    return this.savedName;
  }

  /** After's "Back to the review", and every way of leaving the After screen. */
  backToReview(): void {
    if (this.store.get().downloaded) this.store.set({ downloaded: false });
  }

  /** After's "Hang another part": Model opens for the next file; this part's review stays until one is read. */
  hangAnother(): void {
    this.backToReview();
    this.openStep('model');
  }
  // ── end region: review ──
}

/**
 * The margin a build for `position` is sent with (§6.12, owner decision 32): what supports on the connectors' sides
 * call for there; none for a connector with no print rule (the Multiconnect slot's plate, §7.3).
 */
export function marginFor(placement: { systemId: string; connectorId: string }, mount: MountContext, position: Orientation): number {
  const system = systemOf(placement.systemId);
  const def = system && connectorOf(system, placement.connectorId);
  return def ? supportMargin(def, mount.frame, position) : 0;
}
