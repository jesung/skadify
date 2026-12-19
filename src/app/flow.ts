// The nine-step flow (fable-review §3 L1): which step is active, which is shown, each step's value and mark, and the
// answers that a change drops. Pure: the store keeps `flow`, App draws `flowView(state)`.
import { hasSlotFit } from './slotFit';
import { chosenBack, modelBanners, resolvedOrientation, upOf, type AppState, type BackState, type KeptNote, type StepId } from './store';
import { EXPORT_FORMAT_LABEL, modelSize, NO_LAYOUT, BUILD_FAILURE, EXPORT_FAILED_SHORT } from './strings';
import { systemOf } from '../systems/registry';
import { spacingValue } from './copy/spacing';
import { boardName } from './copy/board';
import { MODEL_UNIT, modelValue, notSolidText } from './copy/model';
import { sizeAsked } from './sizeRule';
import { SIDE_NONE, SIDE_OTHER, SIDE_VALUE_SUGGESTED, sideLabel } from './copy/side';
import { hangsReason, hangsValue } from './copy/hangs';
import { selectedSide, sideChoice, sideReason, upAsInFile, upIsOpening } from './side';
import { USE_VALUE } from './copy/use';
import { layoutName, pickedSuggestion } from './layoutPick';
import { FIT_DEFAULT_REASON, FIT_REMEMBERED_UNTESTED, fitNarrower, fitStepValue, mm, testedReason } from './copy/fit';
import { dayText, fitWord, wordOfValue } from './fitValue';
import { PRINT_AUTO_REASON, PRINT_POSITION } from './copy/print';
import { editedName } from './copy/hooks';
import { editGround, hookAttention } from './hookGround';
import { builtNarrower } from './printSupports';
import { stepName } from './copy/frame';
import { askedAgain, changedNote, editsRemovedBy, fitOfBoard, keptAnswer, keptRerun, keptCause, LAYOUT_NOT_KEPT, TOP_NOT_KEPT } from './copy/kept';

export type { StepId } from './store';

/** Every step, in order. */
export const STEP_IDS: readonly StepId[] = ['board', 'model', 'side', 'hangs', 'use', 'hooks', 'fit', 'print', 'review'];

/** Where a value came from (combined spec §1; change 7). */
export type Mark = 'suggested' | 'chosen-for-you' | 'you-chose' | 'you-confirmed' | 'remembered';

export type StepStatus = 'done' | 'active' | 'todo';

export interface StepView {
  id: StepId;
  /** Done: before the active step, reopenable. Active: the first step not done. Todo: after it. */
  status: StepStatus;
  /**
   * The step's value in a few words; null when it has none yet. A todo step can show a kept value: a pre-fill, the step
   * still asks.
   */
  value: string | null;
  mark: Mark | null;
  /** The mark's reason, shown with it; null for none. */
  reason: string | null;
  /** The red dot's reason: something here needs a look; null for none. */
  attention: string | null;
  /**
   * B6: the value came through a change of an earlier answer as it was, and a step that change asks again still waits
   * (`AppState.kept`). Since GF1 no screen shows it.
   */
  kept: boolean;
  /**
   * B6: the step asks again because an earlier answer changed, said in its panel until it is answered: the cause, then
   * that the value is kept, or what became of it. Null otherwise.
   */
  asked: string | null;
  /** B6: what a change of an earlier answer did to this step's value away from what the user set (decision 20), for Review. */
  changed: readonly string[];
}

export interface FlowView {
  steps: StepView[];
  /** The first step not done. */
  active: StepId;
  /** The step whose panel is shown: the reopened one while it can be reached, else the active one. */
  shown: StepId;
  /** The board's connectors are slots (Multiboard, openGrid): Use is skipped and "hooks" reads "slots" (change 8). */
  slots: boolean;
}

/** The board's connectors are slots: the system has a Slot fit (Multiboard, openGrid). */
export const slotBoard = (systemId: string): boolean => hasSlotFit(systemId);

/** The steps of a board: Use is skipped on slot boards (change 8), so they have eight. */
export function stepsFor(systemId: string): StepId[] {
  return slotBoard(systemId) ? STEP_IDS.filter((id) => id !== 'use') : [...STEP_IDS];
}

/** Whether step `id` is answered, read from the state alone (earlier steps are not consulted). */
export function stepDone(id: StepId, s: AppState): boolean {
  const { answered } = s.flow;
  switch (id) {
    // Every step is done by its own primary only (owner decision 17): a drop, a search or a build answers none.
    case 'board':
      return answered.board === true;
    case 'model':
      // The size question blocks Continue's answer over the whole range of B1's rule (smaller than one hole of the
      // chosen board, app/sizeRule.ts), and so does the engine's own unit question; every model waits for Continue.
      if (!s.model || s.phase === 'loading' || sizeAsked(s) || modelBanners(s.model, s.dismissed).includes('unit')) return false;
      return answered.model === true;
    case 'side':
      // A side has to be selected (B2): a cube's analysis selects none.
      return s.back !== null && selectedSide(s.back) !== null && answered.side === true;
    case 'hangs':
      return s.back?.confirmed === true && s.mount !== null;
    case 'use':
      // An answer picked waits for Continue, and so does a remembered one: it pre-fills the step, no more (decision 17).
      return s.use !== null && answered.use === true;
    case 'hooks':
      // B3b: not done while a hand-placed hook is red or none is left: the flow comes back here, so Review is not reached.
      return answered.hooks === true && !(s.place !== null && s.place.result.suggestions.length === 0) && hookAttention(s) === null;
    case 'fit':
      return answered.fit === true;
    case 'print':
      return answered.print === true;
    case 'review':
      return false;
  }
}

/** The first step not done of the board's steps. */
export function activeStepOf(s: AppState): StepId {
  return stepsFor(s.choice.system).find((id) => !stepDone(id, s)) ?? 'review';
}

/** Whether `id` can be shown: a step of this board, at or before the active one. */
export function reachable(id: StepId, s: AppState): boolean {
  const ids = stepsFor(s.choice.system);
  const i = ids.indexOf(id);
  return i >= 0 && i <= ids.indexOf(activeStepOf(s));
}

/** `answer`: the part of `value` that is the user's own answer, where the value also names what skadify did (Fit). */
type Described = Pick<StepView, 'value' | 'mark' | 'reason' | 'attention'> & { answer?: string };
const NONE: Described = { value: null, mark: null, reason: null, attention: null };

/** A step's value, mark, reason and red dot; `done`: the step counts as answered here. */
function describe(id: StepId, s: AppState, done: boolean): Described {
  switch (id) {
    case 'board': {
      const name = boardName(s.choice.system);
      if (s.remembered.board) return { ...NONE, value: name, mark: 'remembered' };
      // Nothing is picked for the user (B1; owner decision 17): Board has a value once its own button answered it. A
      // dropped file picks no board.
      return s.flow.answered.board ? { ...NONE, value: name, mark: 'you-chose' } : NONE;
    }
    case 'model': {
      if (!s.model) return NONE;
      const notSolid = notSolidText(s.model.bodies);
      // The value is the width only (B1); the red dot follows the size rule measured against the board.
      return { ...NONE, value: modelValue(s.model.bbox.max[0] - s.model.bbox.min[0]), attention: sizeAsked(s) ? MODEL_UNIT : notSolid };
    }
    case 'side': {
      if (!s.back) return NONE;
      if (!chosenBack(s.back)) return { ...NONE, attention: SIDE_NONE };
      // Unsure (B2): nothing is selected, so there is no value and no mark yet.
      const { suggested, selected } = sideChoice(s.back);
      if (selected === null) return NONE;
      // The side by the name the list gives it, never by its axis (the primary level shows no axis names).
      const value = selected === 'other' ? SIDE_OTHER : selected === suggested ? SIDE_VALUE_SUGGESTED : sideLabel(selected);
      if (s.back.chosen === 'picked') return { ...NONE, value, mark: 'you-chose' };
      return done ? { ...NONE, value, mark: 'you-confirmed' } : { ...NONE, value, mark: 'suggested', reason: sideReason(s.back.candidates, slotBoard(s.choice.system)) };
    }
    case 'hangs': {
      // No side selected yet (B2's unsure Side): the analysis's own first side is not the user's, so there is no pose.
      const upM = s.back && selectedSide(s.back) ? upIn(s.back, s) : null;
      if (!upM) return NONE;
      // What the user did to the pose, never the axis that points up.
      const value = hangsValue(s.up?.rollDeg ?? 0, upAsInFile(upM));
      if (s.up && s.up.rollDeg !== 0) return { ...NONE, value, mark: 'you-chose' };
      if (done) return { ...NONE, value, mark: 'you-confirmed' };
      // Change 7: the reason is what the engine knows. An up it cannot account for gets no mark (B2's unsure case).
      const reason = hangsReason(upIsOpening(s.up), upAsInFile(upM));
      return reason ? { ...NONE, value, mark: 'chosen-for-you', reason } : { ...NONE, value };
    }
    case 'use':
      return s.use ? { ...NONE, value: USE_VALUE[s.use], mark: s.remembered.use ? 'remembered' : 'you-chose' } : NONE;
    case 'hooks': {
      if (!s.place) return NONE;
      if (s.place.result.suggestions.length === 0) return { ...NONE, attention: NO_LAYOUT };
      // Nothing is chosen before the user's pick (B3a): the comparison preselects no layout.
      const picked = pickedSuggestion(s);
      if (!picked) return NONE;
      const name = layoutName(s.place.result, s.choice.system, picked);
      // B3b: a hand edit shows in the name; a red hook (or none left) is the step's red dot, with its sentence.
      return { ...NONE, value: editGround(s)?.edited ? editedName(name) : name, mark: 'you-chose', attention: hookAttention(s) };
    }
    case 'fit': {
      // B4: the word, read from the value; untested in words until a test result is in; where it came from. Then what
      // else the connectors are built with away from the fit as set (owner decision 20: named wherever it applies):
      // the hooks narrowed for the print position (owner decision 32; the shown build's own number) and Spacing.
      const board = s.choice.system;
      const tested = s.fit?.testedOn ?? null;
      const narrowed = s.place?.build?.ok && !slotBoard(board) ? builtNarrower(s.place.build.summary, s.orientation) : null;
      const narrower = narrowed ? fitNarrower(mm(narrowed.set - narrowed.built)) : null;
      const spaced = s.spacing === 0 ? null : spacingValue(s.spacing);
      // On a slot board the number is the Slot fit the build uses; the controller keeps `fit` equal to it.
      const word = slotBoard(board) ? wordOfValue(board, s.choice.slotPct) : fitWord(board, s.fit);
      const value = fitStepValue(word, tested !== null, s.fit?.noBoard === true, [narrower, spaced]);
      // The narrowing is skadify's, not an answer: a line that says the answer is kept (B6) leaves it out.
      const own = narrower === null ? {} : { answer: fitStepValue(word, tested !== null, s.fit?.noBoard === true, [spaced]) };
      const reason = tested !== null ? testedReason(dayText(tested), board) : null;
      // Normal with nothing set is chosen for the user; with a Spacing the value holds a choice of theirs (stream A).
      if (s.fit === null && word === 'normal') return spaced === null ? { ...NONE, ...own, value, mark: 'chosen-for-you', reason: FIT_DEFAULT_REASON } : { ...NONE, ...own, value, mark: 'you-chose' };
      if (s.remembered.fit) return { ...NONE, ...own, value, mark: 'remembered', reason: reason ?? FIT_REMEMBERED_UNTESTED };
      return { ...NONE, ...own, value, mark: 'you-chose', reason };
    }
    case 'print': {
      // The position the file is written in: the user's, or what the build's own default resolves to (the file's own,
      // unless the hooks reach below the part: then the engine's reason).
      const build = s.place?.build;
      const summary = build?.ok === true ? build.summary : null;
      if (s.orientation !== 'auto') return { ...NONE, value: PRINT_POSITION[s.orientation], mark: 'you-chose' };
      if (!summary) return { ...NONE, mark: 'chosen-for-you', reason: PRINT_AUTO_REASON };
      const resolved = resolvedOrientation(s.orientation, summary);
      return { ...NONE, value: PRINT_POSITION[resolved], mark: 'chosen-for-you', reason: resolved === 'original' ? PRINT_AUTO_REASON : summary.orientation.autoReason };
    }
    case 'review': {
      const build = s.place?.build;
      const failed = build && !build.ok ? (BUILD_FAILURE[build.error.code] ?? EXPORT_FAILED_SHORT) : null;
      return { ...NONE, value: EXPORT_FORMAT_LABEL[s.exportFormat], attention: failed };
    }
  }
}

function upIn(back: BackState | null, s: AppState) {
  const face = back && chosenBack(back);
  return face && s.up ? upOf(s.up, face.plane.n) : null;
}

/** What the frame draws: the board's steps with their status, values and marks, the active and the shown step. */
export function flowView(s: AppState): FlowView {
  const ids = stepsFor(s.choice.system);
  const active = activeStepOf(s);
  const ai = ids.indexOf(active);
  const note = s.kept;
  const slots = slotBoard(s.choice.system);
  const tracked = (id: StepId): boolean => note !== null && (note.kept.includes(id) || note.checked.includes(id));
  // The Kept marks show while a step the change asks again still waits; then the list reads as it always does.
  const waiting = ids.some((id) => tracked(id) && !stepDone(id, s));
  const steps = ids.map((id, i): StepView => {
    const status: StepStatus = i < ai ? 'done' : i === ai ? 'active' : 'todo';
    const { answer, ...d } = describe(id, s, status === 'done');
    if (note === null) return { id, status, ...d, kept: false, asked: null, changed: [] };
    const cause = keptCause(note.after, slots);
    const kept = note.kept.includes(id) && d.value !== null;
    const lost = note.checked.includes(id);
    // What became of a value that was not kept: the new side's top, a layout that is gone, the new board's own fit.
    const what = !lost ? null : id === 'hangs' ? (note.after === 'side' ? TOP_NOT_KEPT : null) : id === 'hooks' ? LAYOUT_NOT_KEPT : id === 'fit' ? fitOfBoard(boardName(s.choice.system)) : null;
    // At the step the note is about, the cause is skadify's own work (the layouts found again), not the user's change.
    const own = id === note.after ? keptRerun(slots) : cause;
    const asked = tracked(id) && !stepDone(id, s) ? askedAgain(own, kept ? keptAnswer(answer ?? d.value ?? '') : what) : null;
    const changed = [...(what !== null ? [changedNote(own, what)] : []), ...(id === 'hooks' && note.removedHooks > 0 ? [editsRemovedBy(own, slots)] : [])];
    return { id, status, ...d, kept: kept && waiting, asked, changed };
  });
  const open = s.flow.open;
  const shown = open !== null && reachable(open, s) ? open : active;
  return { steps, active, shown, slots };
}

/** The back's side as a key: a turn keeps it; a new analysis or a pick changes it. */
const sameSide = (a: BackState | null, b: BackState | null): boolean =>
  a === b || (a !== null && b !== null && a.candidates === b.candidates && a.chosen === b.chosen && a.picked === b.picked);

/**
 * The state after an update, with the answers whose ground changed dropped (fable-review change 9), each with every
 * answer after it (owner decision 17: no step counts as answered past one the user must answer again, so the flow never
 * jumps ahead; the later steps ask again with their values kept):
 * - side, when the back's candidates, chosen or picked side change (a turn keeps it);
 * - hangs (no answer of its own: the confirmed pose), when the pose is unconfirmed;
 * - hooks, when the board's system or connector changes;
 * - model, when the model's mesh changes (a new file or a unit change);
 * - any answer the update itself took away (the controller's Hooks when a re-run loses the chosen layout);
 * - the reopened step, when it can no longer be reached.
 * Returns `next` itself when nothing is dropped.
 */
export function reconcile(prev: AppState, next: AppState): AppState {
  const drop = new Set<StepId>(STEP_IDS.filter((id) => prev.flow.answered[id] === true && next.flow.answered[id] !== true));
  if (!sameSide(prev.back, next.back)) drop.add('side');
  if (prev.back?.confirmed === true && next.back?.confirmed !== true) drop.add('hangs');
  if (prev.choice.system !== next.choice.system || prev.choice.connector !== next.choice.connector) drop.add('hooks');
  if (prev.model !== null && next.model !== null && prev.model.mesh !== next.model.mesh) drop.add('model');
  const { answered } = next.flow;
  const first = Math.min(...[...drop].map((id) => STEP_IDS.indexOf(id)));
  const hit = STEP_IDS.slice(first).filter((id) => answered[id]);
  let flow = next.flow;
  if (hit.length > 0) {
    const kept = { ...answered };
    for (const id of hit) delete kept[id];
    flow = { ...flow, answered: kept };
  }
  // A file read from a reopened Model: its answer went with the mesh, so Model is the active step; the reopened step
  // closes (a unit change or a body toggle keeps it).
  if (flow.open === 'model' && prev.phase === 'loading' && next.phase !== 'loading' && next.model !== prev.model) flow = { ...flow, open: null, returnTo: null };
  const kept = keptAfter(
    prev,
    next,
    STEP_IDS.filter((id) => prev.flow.answered[id] === true && flow.answered[id] !== true),
  );
  const withFlow = flow === next.flow && kept === next.kept ? next : { ...next, flow, kept };
  // A reopened step closed here takes the review's mark with it (`returnTo`, B5): nothing leads back from a closed step.
  if (flow.open !== null && !reachable(flow.open, withFlow)) return { ...withFlow, flow: { ...flow, open: null, returnTo: null } };
  return withFlow;
}

const KEEP_MIN = 0.49;

/** The top is still the old one, laid onto the new side (`side.keptUp`): not the analysis's own, which lies across it. */
function upKept(prev: AppState, next: AppState): boolean {
  const a = upIn(prev.back, prev);
  const b = upIn(next.back, next);
  return a !== null && b !== null && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > KEEP_MIN;
}

/**
 * B6's note (`AppState.kept`) after an update. `hit`: the answers that went with this update, in the flow's order. A change that asks answered
 * steps again makes a new note: `after`, the step that changed (the board, the model, the side, the pose; else the
 * first step dropped); `kept`, the later steps whose value came through as it was, asked again or not; `checked`, the
 * later steps asked again whose value did not; `removedHooks`, the hand-placed hooks of an edit the change removes.
 * Model is left out: it asks its own questions. Steps of a note still waiting are carried into the next one. Without such a change the note stands, less the `kept`
 * steps whose value the user has changed since, and with Hooks moved to `checked` once the layouts are found again
 * without the picked kind. Returns `next.kept` itself when nothing changes.
 */
function keptAfter(prev: AppState, next: AppState, hit: readonly StepId[]): KeptNote | null {
  const old = next.kept;
  const mesh = prev.model?.mesh === next.model?.mesh;
  const unposed = prev.back?.confirmed === true && next.back?.confirmed !== true;
  // Another side picked while Side itself still waits drops no answer, and may still take the top.
  const sided = prev.back !== null && next.back !== null && prev.back.candidates === next.back.candidates && !sameSide(prev.back, next.back);
  const board = prev.choice.system !== next.choice.system || prev.choice.connector !== next.choice.connector;
  // Another board or another mesh is a change of its own even while every later answer already waits (a change made
  // before the one before it was answered through): its cause and what it did to the values are said, not the older one's.
  if (hit.length === 0 && !unposed && !sided && !board && mesh) {
    if (old === null) return old;
    const gone = old.kept.includes('hooks') && prev.place !== next.place && next.place !== null && next.comparePreview === null && pickedSuggestion(next) === null;
    const mine = (id: string): boolean =>
      id === 'hangs'
        ? prev.up !== next.up
        : id === 'use'
          ? prev.use !== next.use
          : id === 'hooks'
            ? // Another pick, or the hooks edited by hand (an edit taken away is said by `removedHooks`).
              gone || prev.layoutKind !== next.layoutKind || (next.hookEdit !== null && prev.hookEdit?.placement !== next.hookEdit.placement)
            : id === 'fit'
              ? // The fit and the Spacing are the user's own: a change of either is a new value of theirs.
                prev.fit !== next.fit || prev.choice.slotPct !== next.choice.slotPct || prev.spacing !== next.spacing
              : id === 'print' && prev.orientation !== next.orientation;
    const kept = old.kept.filter((id) => !mine(id));
    return kept.length === old.kept.length ? old : { ...old, kept, checked: gone ? [...old.checked, 'hooks'] : old.checked };
  }
  const after: StepId = board ? 'board' : !mesh || prev.back?.candidates !== next.back?.candidates ? 'model' : !sameSide(prev.back, next.back) ? 'side' : unposed ? 'hangs' : (hit[0] ?? 'hangs');
  // Another file: its side, pose and layout are new, not asked again.
  const file = !mesh && prev.phase === 'loading';
  // The layouts found again without the layout the user confirmed: Hooks itself asks again.
  const rerun = after === 'hooks' && prev.place === null && next.place !== null;
  const carried = mesh ? old : null;
  const ids = stepsFor(next.choice.system);
  const kept: StepId[] = [];
  const checked: StepId[] = [];
  for (const id of ids.slice(ids.indexOf(after) + (rerun ? 0 : 1))) {
    const dropped = id === 'hangs' ? unposed : hit.includes(id);
    const waits = carried !== null && !stepDone(id, prev) && (carried.kept.includes(id) || carried.checked.includes(id));
    if (!(dropped || waits || (id === 'hangs' ? prev.back?.confirmed === true : prev.flow.answered[id] === true))) continue;
    // Model has its own questions (its size against the board), and says them itself.
    if (id === 'model' || (file && (id === 'side' || id === 'hangs' || id === 'hooks'))) continue;
    const stays =
      !(waits && carried.checked.includes(id)) &&
      (id === 'hangs'
        ? after === 'side'
          ? upKept(prev, next)
          : after !== 'model'
        : id === 'hooks'
          ? mesh && (rerun ? pickedSuggestion(next) !== null : next.layoutKind !== null)
          : id === 'fit'
            ? !board
            : !dropped || id !== 'side');
    (stays ? kept : checked).push(id);
  }
  // The hook editor's own word, set with this update (`editsRemoved`): an edit it took away on the same mount.
  const said = old !== null && old !== prev.kept ? old.removedHooks : 0;
  const removedHooks = mesh ? Math.max(said, prev.mount !== next.mount || board ? editOf(prev) : 0) || (carried !== null && !stepDone('hooks', prev) ? carried.removedHooks : 0) : 0;
  return kept.length + checked.length + removedHooks === 0 ? (mesh ? old : null) : { after, kept, checked, removedHooks };
}

/**
 * The size of the hand edit `s` holds, for `KeptNote.removedHooks`: its hand-placed hooks, and at least 1 for an edit
 * that only took hooks away; 0 with no edit (a hook merely selected is none).
 */
function editOf(s: AppState): number {
  const edit = s.hookEdit;
  if (edit === null) return 0;
  const placed = edit.placement.items.filter((it) => it.user).length;
  const ground = editGround(s);
  return (ground ? ground.edited : placed > 0) ? Math.max(1, placed) : 0;
}

/**
 * B6: the hook editor took the user's hand edit away where no earlier answer's ground changed in the same update (the
 * layouts found again on the same mount without a layout the edit fits): the note carries it, so Review names it
 * (owner decision 20). A patch for the update that removes the edit; `reconcile` keeps the count.
 */
export function editsRemoved(s: AppState): Pick<AppState, 'kept'> {
  const n = Math.max(1, editOf(s));
  // A note whose steps have all been answered again is about an older change: this removal is not that change's doing.
  const note = s.kept !== null && [...s.kept.kept, ...s.kept.checked].some((id) => !stepDone(id as StepId, s)) ? s.kept : null;
  return { kept: note ? { ...note, removedHooks: Math.max(note.removedHooks, n) } : { after: 'hooks', kept: [], checked: [], removedHooks: n } };
}

/** `flow.answered` with `id` set, as a patch. */
export const answer = (s: AppState, id: StepId): Pick<AppState, 'flow'> => ({ flow: { ...s.flow, answered: { ...s.flow.answered, [id]: true } } });

/** `flow.answered` without `id`, as a patch. */
export function unanswer(s: AppState, id: StepId): Pick<AppState, 'flow'> {
  const answered = { ...s.flow.answered };
  delete answered[id];
  return { flow: { ...s.flow, answered } };
}
