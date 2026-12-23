// The board the 3D view draws behind the part (DESIGN §9.5), from the systems registry: the chosen system's slab
// and holes at the chosen layout's lattice offset `t`, so every connector sits in a drawn slot, and its used slots.
// It lives in main, beside the registry, and reaches the viewer through ViewerServices (the viewer imports only three).
import { fromBasis } from '../geom/mat4';
import type { Mat4, MountContext, Rect, Vec3 } from '../geom/types';
import { siteAt, sitesIn, type Points, type Site } from '../systems/lattice';
import { systemOf } from '../systems/registry';
import type { BoardOpening, BoardVisual } from '../systems/types';
import { setBoardT } from './boardThickness';
import { INCH, sizeAsked } from './sizeRule';
import { editGround } from './hookGround';
import { selectedSuggestion, type AppState } from './store';

/** Board beyond the part's silhouette, per side, mm (MVP2's margin). */
export const BOARD_MARGIN = 40;
/** More holes than this: the slab is drawn without them. */
export const MAX_HOLES = 4000;

export interface BoardSpec {
  /** W → M: the group matrix. */
  T_MW: Mat4;
  /** The slab's extent in (x_W, z_W), mm. */
  rect: Rect;
  /** y_W of the board's front face: the chosen layout's standoff (§5; 6.5 behind a Multiconnect backer), else 0. */
  front: number;
  thickness: number;
  holeW: number;
  holeH: number;
  /** The board's own opening, drawn in place of the hole (owner decision 43); null: the hole is drawn. */
  opening: BoardOpening | null;
  /** Hole centres as (x_W, z_W) pairs; empty past MAX_HOLES. */
  holes: Float32Array;
  /** The opening's small holes, each at the middle of four drawn sites, as (x_W, z_W) pairs; empty without them. */
  small: Float32Array;
  /** The chosen layout's sites as (x_W, z_W) pairs; empty without one. */
  used: Float32Array;
  /** Every used site is one of the drawn holes; null when no hole is drawn. */
  usedInHoles: boolean | null;
}


/** The hand-edited placement of the picked layout (app/hookGround.ts); null without an edit or while the comparison is open. */
function editedOf({ place, hookEdit, layoutKind, comparePreview }: BoardInput): { placement: NonNullable<AppState['hookEdit']>['placement'] } | null {
  if (!hookEdit) return null;
  const ground = editGround({ place, hookEdit, layoutKind: layoutKind ?? null, comparePreview: comparePreview ?? null });
  return ground?.edited ? { placement: ground.placement } : null;
}

/** The slab's rectangle for a mount: the silhouette's extents plus the margin. */
export function boardRect({ silhouette: s }: Pick<MountContext, 'silhouette'>): Rect {
  const m = BOARD_MARGIN;
  return { x0: s.x0 - m, z0: s.z0 - m, x1: s.x0 + s.w * s.cell + m, z1: s.z0 + s.h * s.cell + m };
}

/**
 * The slab while Model's size question is open (B1; combined spec §3): grown about the part's middle to hold the part
 * as it would be in inches, plus the margin, so the dashed inch outline in the view is measured in this board's holes.
 */
export function sizeBoardRect({ silhouette: s }: Pick<MountContext, 'silhouette'>): Rect {
  const m = BOARD_MARGIN;
  const [w, h] = [s.w * s.cell, s.h * s.cell];
  const [cx, cz] = [s.x0 + w / 2, s.z0 + h / 2];
  const [hw, hh] = [(w * INCH) / 2 + m, (h * INCH) / 2 + m];
  return { x0: cx - hw, z0: cz - hh, x1: cx + hw, z1: cz + hh };
}

/**
 * The empty board (B1): its half width and half height in mm, a piece of board that fills the first view, and how far
 * behind the view's target its front stands. The first camera looks at the model frame's origin along (1, 1, −0.8)
 * (viewer/Viewer.ts's MODEL_VIEW); the board faces it squarely, so it is seen from the front, as it hangs, at true
 * proportions.
 */
export const EMPTY_BOARD = { halfW: 140, halfH: 100, behind: 150 } as const;

/** W → M for the empty board: X_W to the camera's right, Y_W along its line of sight, Z_W its up, the origin behind the target. */
function emptyBoardFrame(): Mat4 {
  const n = Math.hypot(1, 1, 0.8);
  const f: Vec3 = [1 / n, 1 / n, -0.8 / n];
  const r: Vec3 = [Math.SQRT1_2, -Math.SQRT1_2, 0];
  // u = r × f.
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const d = EMPTY_BOARD.behind;
  return fromBasis(r, f, u, [d * f[0], d * f[1], d * f[2]]);
}

/**
 * The board drawn before any model (B1; combined spec §2): the board picked or remembered, with nothing on it. Null
 * draws none (a first visit before any board is picked). View state, kept here beside the spec it feeds; the controller
 * sets it and then touches the store, so the view draws again.
 */
let emptyBoard: string | null = null;
export function setEmptyBoard(systemId: string | null): void {
  emptyBoard = systemId;
}

/** Half the drawn hole's extent along x and z: the hole's, or the opening's where it is larger. */
function drawnHalf({ holeW, holeH, opening }: BoardVisual): [number, number] {
  const o = opening?.size ?? 0;
  return [Math.max(holeW, o) / 2, Math.max(holeH, o) / 2];
}

/** The small holes of `opening` among `sites`: the middle of each site and its (i + 1, j + 1) neighbour, both drawn. */
function smallHoles(sites: readonly Site[], opening: BoardOpening | undefined, drawn: boolean): Float32Array {
  if (!opening?.small || !drawn) return new Float32Array(0);
  const at = new Map(sites.map((s) => [`${s.i},${s.j}`, s]));
  const out: number[] = [];
  for (const s of sites) {
    const n = at.get(`${s.i + 1},${s.j + 1}`);
    if (n) out.push((s.x + n.x) / 2, (s.z + n.z) / 2);
  }
  return Float32Array.from(out);
}

/**
 * System `systemId`'s board with nothing on it, at true proportions: its own hole size and lattice on a slab that
 * faces the first camera (`emptyBoardFrame`). Null for a system without a point lattice.
 */
export function emptyBoardSpec(systemId: string): BoardSpec | null {
  const system = systemOf(systemId);
  if (!system || system.lattice.kind !== 'points') return null;
  const { thickness, holeW, holeH, opening } = system.board;
  const [hw, hh] = drawnHalf(system.board);
  const { halfW, halfH } = EMPTY_BOARD;
  const rect: Rect = { x0: -halfW, z0: -halfH, x1: halfW, z1: halfH };
  // Whole holes only, with a rim: centres at least a hole and a half inside the slab (the opening, where larger).
  const inner = { x0: rect.x0 + 3 * hw, z0: rect.z0 + 2 * hh, x1: rect.x1 - 3 * hw, z1: rect.z1 - 2 * hh };
  const sites = sitesIn(system.lattice, [0, 0], inner);
  const holes = new Float32Array(2 * sites.length);
  sites.forEach((s, k) => holes.set([s.x, s.z], 2 * k));
  const small = smallHoles(sites, opening, true);
  return { T_MW: emptyBoardFrame(), rect, front: 0, thickness, holeW, holeH, opening: opening ?? null, holes, small, used: new Float32Array(0), usedInHoles: null };
}

/** What boardSpec reads: the mount, the layouts and the choice; `model`, where given, tells "no model yet" apart. */
type BoardInput = Pick<AppState, 'mount' | 'place' | 'choice'> & Partial<Pick<AppState, 'model' | 'dismissed' | 'hookEdit' | 'layoutKind' | 'comparePreview' | 'boardT'>>;

/** Model's size question is open for `state` (`dismissed` given: the view's state; without it, never). */
const asksSize = ({ model, dismissed, choice }: BoardInput): boolean => !!model && !!dismissed && sizeAsked({ model, dismissed, choice });

/**
 * The board of `state`: null without a mount or a point-lattice system. The lattice offset is the chosen layout's `t`,
 * or 0 at the W origin (the contact's centre) before one exists. Before any model (`model` given and null) it is the
 * empty board set by `setEmptyBoard`. While the size question is open the slab is `sizeBoardRect`'s.
 */
export function boardSpec(state: BoardInput): BoardSpec | null {
  const { mount, place, choice, model } = state;
  if (!mount && model === null) return emptyBoard === null ? null : emptyBoardSpec(emptyBoard);
  const system = systemOf(choice.system);
  if (!mount || !system || system.lattice.kind !== 'points') return null;
  const L: Points = system.lattice;
  const { thickness, holeW, holeH, opening } = system.board;
  const [hw, hh] = drawnHalf(system.board);
  const rect = asksSize(state) ? sizeBoardRect(mount) : boardRect(mount);
  // Whole holes only: centres at least half a hole (or the opening, where larger) inside the slab.
  const inner = { x0: rect.x0 + hw, z0: rect.z0 + hh, x1: rect.x1 - hw, z1: rect.z1 - hh };
  // B3b: a picked layout edited by hand is the one on the board, so the used holes are the user's.
  const chosen = editedOf(state) ?? selectedSuggestion(place);
  const t = chosen?.placement.t ?? [0, 0];
  const sites = inner.x1 >= inner.x0 && inner.z1 >= inner.z0 ? sitesIn(L, t, inner) : [];
  const holes = new Float32Array(sites.length <= MAX_HOLES ? 2 * sites.length : 0);
  if (holes.length > 0) sites.forEach((s, k) => holes.set([s.x, s.z], 2 * k));
  const items = chosen?.placement.items ?? [];
  const used = new Float32Array(2 * items.length);
  items.forEach((item, k) => used.set(siteAt(L, t, item.site), 2 * k));
  const usedInHoles =
    holes.length === 0
      ? null
      : items.every((item) => sites.some((s) => s.i === item.site[0] && s.j === item.site[1]));
  const small = smallHoles(sites, opening, holes.length > 0);
  return { T_MW: mount.frame.T_MW, rect, front: chosen?.placement.standoff ?? 0, thickness: chosen?.placement.params.boardT ?? setBoardT(choice.system, state.boardT ?? null) ?? thickness, holeW, holeH, opening: opening ?? null, holes, small, used, usedInHoles };
}

/**
 * boardSpec memoised on what it reads: an update that changes none of the mount, the layouts, the chosen card and the
 * system returns the same object, so the view rebuilds nothing.
 */
export function boardMemo(): (state: BoardInput) => BoardSpec | null {
  let last: { mount: AppState['mount']; result: unknown; selected: number; system: string; empty: string | null | undefined; asks: boolean; edit: unknown; boardT: number | null | undefined; spec: BoardSpec | null } | null = null;
  return (state) => {
    const { mount, place, choice } = state;
    const result = place?.result ?? null;
    const selected = place?.selected ?? -1;
    // The empty board's key: which board it shows while no model is loaded; undefined once one is.
    const empty = !mount && state.model === null ? emptyBoard : undefined;
    const asks = asksSize(state);
    const edit = editedOf(state)?.placement ?? null;
    if (last && last.edit === edit && last.boardT === state.boardT && last.mount === mount && last.result === result && last.selected === selected && last.system === choice.system && last.empty === empty && last.asks === asks) return last.spec;
    const spec = boardSpec(state);
    last = { mount, result, selected, system: choice.system, empty, asks, edit, boardT: state.boardT, spec };
    return spec;
  };
}
