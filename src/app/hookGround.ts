// What the flow, the board and the controller read of a hand-edited layout (B3b), apart from the edit view
// (hookEdit.ts) so that the view loads with the later steps (DESIGN §3.4): the choices the undo history records, the
// placement that stands for the picked layout, what the worker derived for it, and the sentence of a hook that needs
// attention. Pure but for the side tables at the foot. Kept small: it is in the first load.
import type { MountContext, Vec2 } from '../geom/types';
import type { PlacementCheck } from '../placement/check';
import type { PlacedItem, Placement, Suggestion } from '../systems/types';
import { emptyLine, issueLine, statusLine } from './copy/hooks';
import { pickedSuggestion } from './layoutPick';
import type { RpcClient } from '../rpc/client';
import type { GeomOps } from '../rpc/protocol';
import type { HookEditor } from './hookEditing';
import type { AppState, Store } from './store';

/**
 * The user's choice at Hooks beyond the pick, as the undo history records it (`app/history.ts`'s contract): plain data,
 * every hook named by its lattice site and never by an index. `t` is the lattice offset the sites count from (the
 * picked layout's when the edit began), so a snapshot means the same holes after the layouts are found again. `null`:
 * the picked layout as the engine made it.
 */
export interface EditChoices {
  hooks: { t: Vec2; items: PlacedItem[] } | null;
}

const plain = (it: PlacedItem): PlacedItem => (it.user ? { site: [it.site[0], it.site[1]], role: it.role, user: true } : { site: [it.site[0], it.site[1]], role: it.role });

/**
 * What skadify did to the user's hooks away from what the user set, for the panel's status line (owner decision 20):
 * `moved`, the nearest-hole fix put the hook in hole `to`; `removed`, the user's edit was taken away because the layout
 * was worked out again (a new fit, board or side).
 */
export type HookNotice = { kind: 'moved'; to: Vec2 } | { kind: 'removed' };

/** `placement`'s hooks as choices. */
export const choicesOf = (placement: Placement): EditChoices => ({ hooks: { t: [placement.t[0], placement.t[1]], items: placement.items.map(plain) } });

/** The placement `choices` mean on the picked layout `base`: its connector, params and standoff, the chosen hooks. */
export function placementOf(base: Placement, choices: NonNullable<EditChoices['hooks']>): Placement {
  return { ...base, t: [choices.t[0], choices.t[1]], items: choices.items.map(plain) };
}

/** The picked layout, and the placement that stands for it: the user's edit when there is one, else the engine's. */
export interface EditGround {
  picked: Suggestion;
  placement: Placement;
  /** The placement is the user's edit of the picked layout. */
  edited: boolean;
}

export type Ground = Pick<AppState, 'place' | 'layoutKind' | 'comparePreview' | 'hookEdit'>;

/** Null before a pick and while the comparison is open. */
export function editGround(s: Ground): EditGround | null {
  const picked = pickedSuggestion(s);
  if (!picked) return null;
  const edit = s.hookEdit;
  const edited = edit !== null && edit.placement !== picked.placement;
  return { picked, placement: edited ? edit.placement : picked.placement, edited };
}

/**
 * The edit view looks at the back of the part, from behind the board: the side the connectors are on. Holes and hooks
 * are numbered from the left as that view shows them (x_W runs to the left there). The view's camera reads the same
 * flag (`HoleMarks.behind`).
 */
export const EDIT_FROM_BEHIND = true;
/** Orders two points of one row from the left of the edit view. */
export const fromLeft = (ax: number, bx: number): number => (EDIT_FROM_BEHIND ? bx - ax : ax - bx);

/**
 * What blocks an edited placement, from its check: the first hook in error in the list's order (by row from the top,
 * then from the left) with its sentence, else the first problem of the whole placement. Null when nothing blocks. The
 * edit view and the flow both read this, so they name the same hook.
 */
export function blockOf(placement: Placement, check: PlacementCheck): { item: number | null; line: string } | null {
  const slots = placement.attach === 'backer';
  const mm = (v: number): number => Math.round(v * 1000);
  const red = check.items.filter((c) => c.severity === 'error').sort((a, b) => mm(b.w[1]) - mm(a.w[1]) || fromLeft(a.w[0], b.w[0]))[0];
  if (red && red.status !== 'ok') return { item: red.item, line: statusLine(red.status, slots) };
  const issue = check.issues[0];
  return issue ? { item: null, line: issue === 'empty' ? emptyLine(slots) : issueLine(issue, slots) } : null;
}

/**
 * Why Hooks needs a look, for `flow.ts`: the red hook's sentence, or the sentence of a placement that cannot be built
 * (no hooks left); null when nothing is wrong or nothing is known yet. While it is not null Hooks is not done and the
 * download is blocked.
 */
export function hookAttention(s: Ground & Pick<AppState, 'mount'>): string | null {
  // Nothing edited is the common case.
  if (s.hookEdit === null || !s.mount) return null;
  const ground = editGround(s);
  if (!ground?.edited) return null;
  const check = checkFor(ground.placement, s.mount);
  return check ? (blockOf(ground.placement, check)?.line ?? null) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// What the worker derived for an edited placement. The store has no field for it (store.ts is frozen for the revamp),
// so it is kept by the placement object: the controller records it and sets `hookEdit` again, and everything that reads
// the state reads it here. A placement object is checked on one mount only; an answer for another mount is not given.

const checks = new WeakMap<Placement, { mount: MountContext; check: PlacementCheck }>();
const drawings = new WeakMap<Placement, Drawn>();

/** The drawing of an edited placement: `place.preview`'s id, the connectors' volume (mm³), the Spacing drawn at. */
export interface Drawn {
  id: string;
  addedMm3: number;
  spacing: number;
}

export function recordCheck(placement: Placement, mount: MountContext, check: PlacementCheck): void {
  checks.set(placement, { mount, check });
}

/** `place.check`'s answer for `placement` on `mount`; null until it has arrived. */
export function checkFor(placement: Placement, mount: MountContext): PlacementCheck | null {
  const kept = checks.get(placement);
  return kept && kept.mount === mount ? kept.check : null;
}

export function recordDrawn(placement: Placement, drawn: Drawn): void {
  drawings.set(placement, drawn);
}

export function drawnFor(placement: Placement): Drawn | null {
  return drawings.get(placement) ?? null;
}

/**
 * The edit stands checked, buildable and drawn at the Spacing set (owner decision 19): the build may read it. False
 * while its check or its drawing is on the way, and for a placement with a red hook or none.
 */
export function editReady(s: Pick<AppState, 'place' | 'mount' | 'hookEdit' | 'spacing'>): boolean {
  const edit = s.hookEdit;
  if (!edit || !s.mount || !s.place) return false;
  const drawn = drawnFor(edit.placement);
  return checkFor(edit.placement, s.mount)?.buildable === true && drawn !== null && drawn.spacing === s.spacing && s.place.preview?.id === drawn.id;
}

// ---------------------------------------------------------------------------------------------------------------------
// The seam to the editing itself (app/hookEditing.ts: the undo history, the edits and what follows them), which loads
// with the later steps (DESIGN §3.4). The chunk provides it when it loads; the controller asks here, and until then
// has none, which is right: an edit can only be made at Hooks, a later step.

/** What the editing needs of the controller that owns it. */
export interface HookHost {
  store: Store;
  geom(): Pick<RpcClient<GeomOps>, 'call'>;
  /** The frame's build of the chosen layout. */
  build(): Promise<void>;
  /** Draws layout `index` from the comparison's drawings; false when it is not drawn yet. */
  compareDraw(index: number): boolean;
  /** Keeps the drawing on screen for the comparison. */
  compareHarvest(): void;
  /** The worker's session holds another frame: it is brought back in step. */
  workerIsAhead(): void;
}

let makeEditing: ((host: HookHost) => HookEditor) | null = null;

/** Called once by app/hookEditing.ts as it loads. */
export function provideHookEditing(make: (host: HookHost) => HookEditor): void {
  makeEditing = make;
}

/** A controller's hook editing; null while the later steps' chunk has not loaded. */
export const hookEditingFor = (host: HookHost): HookEditor | null => makeEditing?.(host) ?? null;
