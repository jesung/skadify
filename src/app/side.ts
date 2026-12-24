// Side and Hangs (B2): what the two steps derive from the store's back and up. Pure: the store keeps `back` and `up`
// as they are; which side counts as suggested or selected, and the up a new side keeps, are read from them here.
import { TWIN_DEG } from '../geom/tolerances';
import type { BackCandidate, Plane, UpCandidate, Vec3 } from '../geom/types';
import { cross, dot } from '../geom/vec';
import type { MountContext } from '../geom/types';
import { SIDE_REASON_CUT, SIDE_REASON_LARGEST, SIDE_REASON_OPENING, sideReasonHolds } from './copy/side';
import { chosenBack, type AppState, type BackState, type ConnectorChoice, type PlaceState, type UpState } from './store';

/** Two planes are one side: normals within TWIN_DEG and offsets within this, mm. */
const SAME_OFFSET = 0.05;
/** An old up further than this from the new side's plane (its in-plane share under this) cannot be kept. */
const KEEP_MIN = 0.5;
/** A kept up this close to a candidate, in degrees, is that candidate. */
const ROLL_EPS = 0.01;

const COS_TWIN = Math.cos((TWIN_DEG * Math.PI) / 180);

export function samePlane(a: Plane, b: Plane): boolean {
  return dot(a.n, b.n) >= COS_TWIN && Math.abs(a.d - b.d) <= SAME_OFFSET;
}

/** A side this much larger than the first, as a share, is larger: under it the two areas are one number (a twin's float noise). */
const LARGER = 1e-4;

/**
 * The candidate skadify suggests: 0, the top-ranked side, or −1 when nothing can hang (an empty list, or a first
 * candidate with no contact area: a part with no flat side). Owner decision 40: "We make best efforts to reduce work
 * for the user but if we're wrong, that's an extra click for the user"; so a tie (a cube's equal sides, a larger
 * opposite face, an opening whose `seat.sure` is false, a marked-down bed face) no longer withholds the suggestion.
 */
export function suggestedSide(candidates: readonly BackCandidate[]): number {
  const best = candidates[0];
  return best && best.contactArea > 0 ? 0 : -1;
}

/** The suggested side's reason (B2's mark), from what the analysis knows of the first candidate; `slots`: a slot board.
 *  A side that is first because old connectors were cut off it (`cut`, §6.6) says that, before any other reason. */
export function sideReason(candidates: readonly BackCandidate[], slots = false): string {
  const best = candidates[0];
  if (best?.cut !== undefined) return SIDE_REASON_CUT;
  if (best?.seat?.wall) return SIDE_REASON_OPENING;
  return candidates.some((c) => best && c.contactArea > best.contactArea * (1 + LARGER)) ? sideReasonHolds(slots) : SIDE_REASON_LARGEST;
}

/**
 * The sides as the analysis itself ordered them (§6.6): undoes the worker's `preferCut`. The first candidate, when it
 * carries `cut`, goes back to the place that names, `twinOf` is renumbered and the mark goes; with `cut: 0` only the
 * mark goes. Anything else of `back` is kept; without a mark, `back` itself. Asked by the analysis when no hook of the
 * chosen board fits the cut side (`controller.analyse`).
 */
export function withoutCut<T extends { candidates: BackCandidate[] }>(back: T): T {
  const [first, ...rest] = back.candidates;
  if (first?.cut === undefined) return back;
  const { cut: place, ...side } = first;
  const order = [...rest.keys()].map((k) => k + 1);
  order.splice(place, 0, 0);
  const candidates = order.map((k): BackCandidate => {
    const c = k === 0 ? side : (back.candidates[k] as BackCandidate);
    return { ...c, twinOf: c.twinOf === null ? null : order.indexOf(c.twinOf) };
  });
  return { ...back, candidates };
}

export interface SideChoice {
  /** The suggested candidate's index; −1 when skadify cannot tell. */
  suggested: number;
  /** The selected candidate's index; 'other' for a side picked in the view that is not in the list; null for none. */
  selected: number | 'other' | null;
}

/**
 * Which side is suggested and which is selected. The analysis always leaves `chosen: 0`: that counts as selected only
 * when candidate 0 is the suggestion. A side the user selected is `chosen: 'picked'` with `picked` set.
 */
export function sideChoice(back: BackState): SideChoice {
  const suggested = suggestedSide(back.candidates);
  if (back.chosen === 'picked') {
    const picked = back.picked;
    if (!picked) return { suggested, selected: null };
    const i = back.candidates.findIndex((c) => c === picked || samePlane(c.plane, picked.plane));
    return { suggested, selected: i >= 0 ? i : 'other' };
  }
  return { suggested, selected: suggested >= 0 && back.chosen === suggested ? suggested : null };
}

/** The side in use as the user sees it: the selected one; null while nothing is selected. */
export function selectedSide(back: BackState): BackCandidate | null {
  return sideChoice(back).selected === null ? null : chosenBack(back);
}

/**
 * The up of a new side with normal `n` that keeps the old up `prev` (picking a side never changes which edge is up),
 * and with it the user's turn `turned` (the old `rollDeg`): the pose still reads as turned, flipped or untouched, as
 * the user left it. The up is kept as the candidate that the turn started from (`prev` turned back by `turned`, the
 * nearest candidate to it) and the turn from there to `prev`: `turned` itself, or what is left when no candidate lies
 * just there. When there is no old up, or it points into or out of the new side (no edge can be kept), the analysis's
 * own first candidate, unturned.
 */
export function keptUp(found: Pick<UpState, 'candidates' | 'confidence' | 'opening'>, prev: Vec3 | null, n: Vec3, turned = 0): UpState {
  const first: UpState = { ...found, chosen: 0, rollDeg: 0 };
  if (!prev || found.candidates.length === 0) return first;
  const k = dot(prev, n);
  const p: Vec3 = [prev[0] - k * n[0], prev[1] - k * n[1], prev[2] - k * n[2]];
  const l = Math.hypot(...p);
  if (l < KEEP_MIN) return first;
  const q: Vec3 = [p[0] / l, p[1] / l, p[2] / l];
  // rolled(u, n, θ) = cos θ · u + sin θ · (n × u). Where the turn started: q turned by −turned.
  const t = (turned * Math.PI) / 180;
  const nq = cross(n, q);
  const from: Vec3 = [Math.cos(t) * q[0] - Math.sin(t) * nq[0], Math.cos(t) * q[1] - Math.sin(t) * nq[1], Math.cos(t) * q[2] - Math.sin(t) * nq[2]];
  let chosen = 0;
  let best = -Infinity;
  found.candidates.forEach((c, i) => {
    const d = dot(c.u, from);
    if (d > best + 1e-9) [best, chosen] = [d, i];
  });
  const u = found.candidates[chosen]?.u;
  if (!u) return first;
  // The θ that turns u onto q: the user's own turn when a candidate lies where it started, to the degree.
  const deg = (Math.atan2(dot(cross(n, u), q), dot(u, q)) * 180) / Math.PI;
  const off = ((((deg - turned) % 360) + 540) % 360) - 180;
  return { ...found, chosen, rollDeg: Math.abs(off) < ROLL_EPS ? turned : Math.abs(deg) < ROLL_EPS ? 0 : deg };
}

/** The up is the file's own: +Z of the model within a degree ("as it stands in your file"). */
export function upAsInFile(upM: Vec3): boolean {
  return upM[2] >= COS_TWIN;
}

/** The up shown is the analysis's own: its first candidate, unturned. An up kept from another side (`keptUp`) is not. */
const upIsOwn = (up: UpState): boolean => up.chosen === 0 && up.rollDeg === 0;

/** The up shown is the opening's (§6.7): the analysis's own first candidate on a wall of the opening, unturned. */
export function upIsOpening(up: UpState | null): boolean {
  return up !== null && up.opening === true && upIsOwn(up);
}

/**
 * The seat shown is skadify's own, side and way up (the guided seat card's claim): the suggested side, not one the
 * user picked, with the analysis's own up. A suggested side picked again after another keeps that side's up
 * (`keptUp`): the side is skadify's, the way up is the user's.
 */
export function seatIsOwn(back: BackState, up: UpState | null): boolean {
  return back.chosen !== 'picked' && (up === null || upIsOwn(up));
}

/** The sides the view outlines in Side: every candidate's plane, then a picked side that is not one of them. */
export interface SideOutlines {
  planes: Plane[];
  /** Index into `planes`; −1 for none. */
  selected: number;
  /** The row the list points at (keyboard focus or hover); −1 for none. */
  focused: number;
}

export function sideOutlines(back: BackState | null, focused: number | null): SideOutlines {
  if (!back) return { planes: [], selected: -1, focused: -1 };
  const planes = back.candidates.map((c) => c.plane);
  const { selected } = sideChoice(back);
  if (selected === 'other' && back.picked) planes.push(back.picked.plane);
  const at = selected === 'other' ? planes.length - 1 : (selected ?? -1);
  return { planes, selected: at, focused: focused !== null && focused < planes.length ? focused : -1 };
}

/** The layout style Hangs' example shows where the connector has styles: hooks in the top row only (B2). */
export const EXAMPLE_STYLE = 'top';

/**
 * Hangs' example connectors (B2): where the part would hold on in the pose shown, before any layout is chosen. Kept on
 * the controller, not in the store: it is no answer, and every change of the mount or the choice makes it stale.
 */
export interface HangsExample {
  /** The mount it was made on: it is the shown pose's only while this is the store's mount. */
  mount: MountContext;
  /** The choice it was made for (`exampleKey`). */
  key: string;
  /** pending: asked for; ready: `place` holds the search's answer; failed: the call failed for a technical reason. */
  status: 'pending' | 'ready' | 'failed';
  /** The answer shaped as a chosen layout, so the board is drawn at its lattice offset; no suggestion: `result.failure` says why. */
  place: PlaceState | null;
}

/** What of the choice an example depends on. */
export const exampleKey = (choice: ConnectorChoice): string => [choice.system, choice.connector, choice.attach, choice.slotPct].join('|');

/** `example` when it is the example of the state's mount and choice; null otherwise. */
export function exampleOf(state: Pick<AppState, 'mount' | 'choice'>, example: HangsExample | null): HangsExample | null {
  return example && state.mount !== null && example.mount === state.mount && example.key === exampleKey(state.choice) ? example : null;
}

/** No hook fits the pose shown: the example of the state's mount and choice is ready and has no suggestion. The seat
 *  card then asks for another side (its dead end), and the view takes the click (`guided.takesSideClick`). */
export function noHookFits(state: Pick<AppState, 'mount' | 'choice'>, example: HangsExample | null): boolean {
  const mine = exampleOf(state, example);
  return mine?.status === 'ready' && (mine.place?.result.suggestions.length ?? 0) === 0;
}

/** Whether Hangs' pose may be confirmed (`Controller.canConfirmHangs`). */
export function hangsConfirmable(state: Pick<AppState, 'phase' | 'busy' | 'back' | 'mount' | 'choice'>, example: HangsExample | null): boolean {
  const { phase, busy, back, mount } = state;
  if (phase !== 'ready' || busy !== null || !back || !mount) return false;
  if (back.confirmed) return true;
  const mine = exampleOf(state, example);
  if (!mine) return false;
  return mine.status === 'failed' || (mine.status === 'ready' && mine.place !== null && mine.place.preview !== null);
}
