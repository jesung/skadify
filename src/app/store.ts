// App state (DESIGN §4.7). Later landings add fields and reshape none.
import type { BackCandidate, MarkedSurface, ModelData, MountContext, Plane, TriMesh, UpCandidate, Vec2, Vec3 } from '../geom/types';
import { rolled } from '../geom/vec';
import type { AppErrorJSON, FoundMount, FoundRecess, RemovalPreview, StageName } from '../rpc/protocol';
import type { AttachMode, Placement, Suggestion, SuggestResult } from '../systems/types';
import type { BuildSummary } from '../build/apply';
import type { Orientation } from '../export/orient';

export type Phase = 'empty' | 'loading' | 'ready' | 'error';

/** The Model step's dismissible banners (§9.2 C). L10 adds 'software-rendering'. */
export type ModelBanner = 'unit' | 'not-solid' | 'proxy';

/**
 * The Model step's banners shown for `model`, in order: the unit question when the file declares no unit, mm is
 * applied and a unit is suggested; not-solid when an included body is not solid; proxy when the view draws a
 * proxy. A banner in `dismissed` is not shown.
 */
export function modelBanners(model: ModelData, dismissed: readonly ModelBanner[]): ModelBanner[] {
  const { unit, bodies, proxy } = model;
  const shown: ModelBanner[] = [];
  if (unit.suggestion !== null && unit.declared === null && unit.applied === 'mm') shown.push('unit');
  if (bodies.some((b) => b.included && !b.solid)) shown.push('not-solid');
  if (proxy !== null) shown.push('proxy');
  return shown.filter((banner) => !dismissed.includes(banner));
}

/**
 * The back face of the store's model (§6.6): analyze.back's answer and which candidate is used: the first, or the
 * face the user clicked (MVP2's pick, analyze.planeAt's answer). `confirmed`: the user answered Looks right for it and
 * the current up; every new analysis, pick and turn sets it back to false.
 */
export interface BackState {
  candidates: BackCandidate[];
  confidence: number;
  chosen: number | 'picked';
  picked: BackCandidate | null;
  confirmed: boolean;
}

/** The candidate in use: the user's pick, or the chosen one of the list; null for an empty list. */
export function chosenBack({ candidates, chosen, picked }: BackState): BackCandidate | null {
  return chosen === 'picked' ? picked : (candidates[chosen] ?? null);
}

/**
 * The up of the store's model (§6.7): analyze.up's answer, the candidate used and the turn applied to it (§5's roll,
 * degrees in (−180, 180], positive counter-clockwise seen from the front). MVP1 always uses the first candidate.
 */
export interface UpState {
  candidates: UpCandidate[];
  confidence: number;
  chosen: number;
  rollDeg: number;
  /** The analysis's own (`UpResult.opening`, §6.7): candidate 0 is the opening's projection on the side. */
  opening?: true;
}

/** The up in use, for back normal `n`: the chosen candidate turned by rollDeg; null for an empty list. */
export function upOf({ candidates, chosen, rollDeg }: UpState, n: Vec3): Vec3 | null {
  const u = candidates[chosen]?.u;
  return u ? rolled(u, n, rollDeg) : null;
}

/**
 * The wall system and connector the user has (step 1, chosen before any model; owner, 2026-12-16): the subset of
 * §9.7's Settings this landing reads. 'auto' lets the search choose (§6.8 step 6).
 */
export interface ConnectorChoice {
  system: string;
  connector: string | 'auto';
  attach: AttachMode | 'auto';
  /** Step 1's Slot fit, percent of nominal (Multiboard / openGrid; `app/slotFit.ts`); 0 is the default. */
  slotPct: number;
}

/** The chosen card's build (§6.11, step 5): build.apply's summary, or why it failed. */
export type BuildState = { ok: true; summary: BuildSummary } | { ok: false; error: AppErrorJSON };

/**
 * The layouts suggested for the store's mount (§6.8, step 4): place.suggest's answer, the card chosen, the
 * connectors of that card as build.preview drew them (null until its answer arrives), and its build (null until
 * build.apply answers). Every change of the layouts or the chosen card makes a new object with `build` null.
 */
export interface PlaceState {
  result: SuggestResult;
  selected: number;
  preview: { id: string; mesh: TriMesh } | null;
  build: BuildState | null;
}

/** What export orientation 'auto' resolves to for a build (§5, §6.12); an explicit choice is itself. */
export function resolvedOrientation(orientation: 'auto' | Orientation, summary: BuildSummary): Orientation {
  return orientation === 'auto' ? summary.orientation.auto : orientation;
}

/** The chosen card's suggestion; null without one. */
export function selectedSuggestion(place: PlaceState | null): Suggestion | null {
  return place?.result.suggestions[place.selected] ?? null;
}

/** The nine steps of the flow (fable-review §3 L1; `app/flow.ts`). */
export type StepId = 'board' | 'model' | 'side' | 'hangs' | 'use' | 'hooks' | 'fit' | 'print' | 'review';

/**
 * Where the flow stands beyond what the geometry state says (`app/flow.ts`). `answered`: the steps the user answered
 * with their primary button, kept until what the answer rests on changes (`flow.reconcile`). `open`: a done step
 * reopened from the step strip, shown in place of the active step; null shows the active step. `returnTo`: the step a
 * reopened step's primary goes back to (B5's "Back to the review"); L1 never sets it.
 */
export interface FlowState {
  answered: Readonly<Partial<Record<StepId, true>>>;
  open: StepId | null;
  returnTo: StepId | null;
}

/** The Use step's answer (combined spec §6; change 1): it sets the one Suggested mark at Hooks (B3a). */
export type Use = 'often' | 'rarely' | 'light' | 'unsure';

/** Where a remembered value came from (decision 2; A1 writes, B1 and B4 read). */
export interface Remembered {
  board: boolean;
  use: boolean;
  /** Fit per board: true when the shown board's fit was read from storage. */
  fit: boolean;
}

/** Fit words (change 1): Skadis 4.7 / 4.6 / 4.5 mm, slot −1 / 0 / +1 %; custom is a value between them (B4). */
export type FitWord = 'snug' | 'normal' | 'loose' | 'custom';

/** The Fit step's answer (B4). `testedOn`: the date of the fit test that set it (ISO day), null when untested. */
export interface FitState {
  word: FitWord;
  /** Hook width in mm (Skadis) or slot fit in percent (slot boards); null: the board's Normal. */
  value: number | null;
  testedOn: string | null;
  /** No board nearby (combined spec §8a). */
  noBoard: boolean;
}

/**
 * Hand edits of the chosen layout (decision 4; A3's engine, B3b's UI). The edited placement itself is the user's choice
 * (its items carry A3's `user` flag), so an undo snapshot names hooks by lattice site, never by an index into a derived
 * list (`app/history.ts`'s contract).
 */
export interface HookEditState {
  /** The chosen layout as the user edited it; the build uses it in place of the suggestion's placement. */
  placement: Placement;
  /** The hook picked in the view or the list, by its lattice site; null for none. View state, not a choice. */
  selected: Vec2 | null;
  /** Move: the next hole picked receives the selected hook. View state, not a choice. */
  moving: boolean;
}

/**
 * B6's note after a change of an earlier answer (change 9; owner decisions 17 and 20). `flow.reconcile` writes it
 * (`flow.ts`'s `keptAfter` has the rules), and the hook editor adds an edit it took away through `flow.ts`'s
 * `editsRemoved`; `flowView` reads it for the steps' `kept`, `asked` (the panels' line) and `changed`. Memory
 * only.
 */
export interface KeptNote {
  /** The step whose change produced it. */
  after: StepId;
  /** The later steps (their ids) whose value came through the change as it was, asked again or not. */
  kept: readonly string[];
  /** The later steps (their ids) asked again whose value could not be kept. */
  checked: readonly string[];
  /** The hand edit the change removed (change 9): its hand-placed hooks, at least 1 for an edit that only took hooks away; 0 for none. */
  removedHooks: number;
}

/**
 * The card that removes the connectors a part already has (§8.2), while it is open. Written by the later steps' chunk
 * (`app/oldMount.ts`), and only over its own last write; the controller only sets it to null.
 */
export interface RemovalState {
  /** analyze.surfaces' answer; null until it has answered. */
  surfaces: readonly MarkedSurface[] | null;
  /** The surface marked in the view when it is none of `surfaces`; kept when another chip is chosen. */
  picked: MarkedSurface | null;
  /** The chip selected: an index into `surfaces`, or 'picked'; null for none. */
  selected: number | 'picked' | null;
  /** The selected surface's plane: what the camera faces and the preview is of. */
  plane: Plane | null;
  /** build.removal's answer for `plane`; null until it has answered, and after a failure. */
  preview: RemovalPreview | null;
  /** The last click hit the part where it is not flat. */
  notFlat: boolean;
  /** The clicks that hit the part since the card opened: the card's `data-marks`, a test hook as the canvas has its own. */
  marks: number;
  /**
   * The scan opened the card (§8.4): it asks ("Remove the old connectors first?"), has "Keep them" beside "Remove
   * them", and its Back is the file. Absent when the seat card's button or the pick-side card's opened it.
   */
  asked?: true;
  working: 'list' | 'preview' | 'remove' | null;
  /** A call of the card that failed; choosing a surface clears it. */
  failed: AppErrorJSON | null;
}

/** The one find that leads (§8.4): what the card that asks is about, and what the button's card opens on. */
export interface FoundLead {
  kind: 'mount' | 'recess';
  /**
   * What the marking card opens on: the wall the connectors stand on, or the surface the slotted plate stands on. The
   * find's own object (`mount.surface` or `recess.standsOn`), so the card's chip can tell it by identity.
   */
  surface: MarkedSurface;
  /** How sure the scan is. It decides only which find leads (`leadOf`): nothing on screen reads it since R1h2. */
  tier: 'sure' | 'maybe';
  /**
   * The way down on the board (§6.7): the hooks' lips', or for a plate that leads the way its slots hung; null where
   * they say none.
   */
  down: Vec3 | null;
}

/**
 * The scan for the connectors a part already has (§8.1), once it has ended for `model`. Written by the later steps'
 * chunk (`app/foundMount.ts`). It means something only while `model` is the store's model.
 */
export interface FoundState {
  /** The model the scan read. */
  model: ModelData;
  /** As answered; null when nothing, or when the scan could not finish. */
  mount: FoundMount | null;
  /** As answered. Nothing on screen reads it but through `lead`. */
  recess: FoundRecess | null;
  /** Which of the two leads: `leadOf` (app/foundMount.ts). Null when nothing does. */
  lead: FoundLead | null;
  /**
   * The connectors of this part are kept as it stands, so its find is not asked about (app/guided.ts's `asksFirst`):
   * the user said so ("Keep them", or "Put them back"), or the part could not be asked (nothing can be cut from it, or
   * the card could not be worked out; app/oldMount.ts).
   */
  kept?: true;
}

export interface AppState {
  phase: Phase;
  busy: { stage: StageName; frac: number | null } | null;
  error: AppErrorJSON | null;
  /**
   * The last model loaded successfully and its file's name: the model the worker's session
   * holds. They stay through loading and error, so the last good state stays on screen (§9.3).
   */
  fileName: string | null;
  model: ModelData | null;
  /** Model-step banners answered or dismissed for the current model; [] after each successful file load. */
  dismissed: readonly ModelBanner[];
  /** Null until the analysis of `model` answers; every change of `model` sets it back to null in the same update. */
  back: BackState | null;
  /** Set with `back` when the analysis answers and its back face has a candidate; null whenever `back` is. */
  up: UpState | null;
  /** The worker session's mount context (§6.7), set with `up`; null whenever `up` is. */
  mount: MountContext | null;
  /** Step 1's choice; kept across models. */
  choice: ConnectorChoice;
  /** Non-null only while `mount` is set and `back.confirmed`; every update that sets `mount` or un-confirms clears it. */
  place: PlaceState | null;
  /** Step 5's format and orientation; kept across models (an explicit choice wins, §5). Persisted with L9. */
  exportFormat: '3mf-merged' | 'stl';
  orientation: 'auto' | Orientation;
  /**
   * Fit's Spacing (owner decision 19), percent, default 0: the built connectors spread sideways by it, to undo print
   * shrinkage (systems/spacing.ts). Only the user changes it; kept across models and boards.
   */
  spacing: number;
  // ── The revamp's fields (L1 adds every planned field at once; fable-review §3). Only `flow` and `use` are read in L1.
  /** The flow's answers and the reopened step (L1). */
  flow: FlowState;
  /** The Use step's answer (L1 stub; B3a reads it for the Suggested mark). Kept across models. */
  use: Use | null;
  /** The Fit step's answer (B4). Null: Normal, untested, chosen for you. Kept across models. */
  fit: FitState | null;
  /** What came from browser storage (A1, B1, B4). */
  remembered: Remembered;
  /** Hand edits of the chosen layout (A3, B3b); null before any. */
  hookEdit: HookEditState | null;
  /**
   * The hook the hand-placement list points at (the mouse over its row, or the keyboard in it), lit in the view
   * (owner, 2026-12-18; TODO GF2). View state: no undo step, nothing built. Absent or null for none; set only by the
   * later steps' chunk, so the first load carries nothing for it.
   */
  hookPointed?: Vec2 | null;
  /**
   * The hook under the mouse in the 3D view, whose row in the hand-placement list is lit (owner, 2026-12-18; TODO GF2's
   * other half). View state, apart from `hookPointed`, so neither ends the other. Absent or null for none.
   */
  hookHovered?: Vec2 | null;
  /** The marking card's state (§8.2); set only while the card is open. Absent or null otherwise. */
  removal?: RemovalState | null;
  /** The model before the first removal, while it can be put back (§8.4). Absent or null otherwise. */
  restore?: ModelData | null;
  /**
   * The scan of `model` for its own connectors has ended (§8.4) while `found.model` is `model`: the seat card's
   * "Looks good!" waits for it. Absent or null otherwise; set only by the later steps' chunk.
   */
  found?: FoundState | null;
  /** The comparison column pointed at or focused, previewed on the model (B3a); null for none. */
  comparePreview: number | null;
  /** The layout kind (style id) the user picked at Hooks (B3a, B6); null before a pick. */
  layoutKind: string | null;
  /** The 3MF was downloaded: the After screen shows (B5). */
  downloaded: boolean;
  /** The Kept / Checked again note (B6); null for none. */
  kept: KeptNote | null;
}

export const initialState: AppState = {
  phase: 'empty',
  busy: null,
  error: null,
  fileName: null,
  model: null,
  dismissed: [],
  back: null,
  up: null,
  mount: null,
  choice: { system: 'skadis', connector: 'auto', attach: 'auto', slotPct: 0 },
  place: null,
  exportFormat: '3mf-merged',
  orientation: 'auto',
  spacing: 0,
  flow: { answered: {}, open: null, returnTo: null },
  use: null,
  fit: null,
  remembered: { board: false, use: false, fit: false },
  hookEdit: null,
  comparePreview: null,
  layoutKind: null,
  downloaded: false,
  kept: null,
};

export interface Store {
  get(): AppState;
  /** Replaces the state with a new object and calls the listeners synchronously, in subscription order. */
  set(patch: Partial<AppState>): void;
  /** Returns the unsubscribe function. */
  subscribe(listener: (state: AppState) => void): () => void;
}

/**
 * `normalise` runs on every set with the state before and the state patched: App passes `flow.reconcile`, which drops
 * answers whose ground changed. Without it the patch is applied as given.
 */
export function createStore(initial: AppState = initialState, normalise?: (prev: AppState, next: AppState) => AppState): Store {
  let state = initial;
  let listeners: ReadonlyArray<(state: AppState) => void> = [];
  return {
    get: () => state,
    set(patch) {
      const next = { ...state, ...patch };
      state = normalise ? normalise(state, next) : next;
      for (const listener of listeners) listener(state);
    },
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  };
}
