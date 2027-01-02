// The 3D view (DESIGN §9.4, §9.10): an imperative three.js scene that draws the store's model.
// It lives in the lazily loaded `viewer` chunk; nothing outside src/viewer imports it statically.
import { AmbientLight, DirectionalLight, Frustum, Group, Matrix4, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { BoardSpec } from '../app/board';
import type { AppState, Store } from '../app/store';
import type { HoleMarks } from '../app/hookEdit';
import type { Body, Frame, ModelData, Plane, TriMesh, Vec2, Vec3 } from '../geom/types';
import type { PickHit } from '../rpc/protocol';
import { BoardLayer } from './boardLayer';
import { ConnectorLayer, ExampleLayer } from './connectorLayer';
import { HoleLayer } from './holeLayer';
import { ModelLayer } from './modelLayer';
import { ArrowLayer, FillLayer, OutlineLayer } from './mountLayer';
import { attachPicking } from './picking';
import { RemovalLayer } from './removalLayer';
import { seatedInUsed } from './seat';
import { inchBox, SizeLayer } from './sizeLayer';

/**
 * What the view needs from outside src/viewer, injected by its host (the architecture test lets viewer modules import
 * only three and each other at run time): the contact rule of geom/contact.ts and the worker's rays.
 */
export interface ViewerServices {
  contactTriangles(mesh: Pick<TriMesh, 'positions' | 'indices'>, bodies: readonly Body[], plane: Plane): Uint32Array;
  supportPlane(mesh: Pick<TriMesh, 'positions' | 'indices'>, bodies: readonly Body[], n: Vec3): Plane;
  triNormal(mesh: Pick<TriMesh, 'positions' | 'indices'>, tri: number): Vec3 | null;
  /** pick.ray for hover; null for a miss or a failure. */
  ray(originM: Vec3, dirM: Vec3): Promise<PickHit | null>;
  /** A click: the controller's pick. */
  pickAt(originM: Vec3, dirM: Vec3): void;
  /** A click on the part while the marking card is open (`mark`): the surface under it is marked (§8.2). */
  markAt?(originM: Vec3, dirM: Vec3): void;
  /** The board to draw for a state (app/board.ts, from the registry); the same object while nothing it reads changes. */
  boardOf(state: Pick<AppState, 'mount' | 'place' | 'choice'> & Partial<Pick<AppState, 'model' | 'dismissed' | 'hookEdit' | 'layoutKind' | 'comparePreview'>>): BoardSpec | null;
  /** B3b: the holes to mark while the picked layout is edited at Hooks (app/hookEdit.ts); null outside that view. */
  holes(state: AppState): HoleMarks | null;
  /** A click or tap on a marked hole, by its lattice site. */
  tapHole(site: Vec2): void;
  /** The hook under the mouse in the edit view, by its lattice site (null: none); its row in the list is lit (GF2). */
  hoverHook?(site: Vec2 | null): void;
  /** The frame shows a step that picks a side in the view (Side; `app/flow.ts`). */
  sidePicking(state: AppState): boolean;
  /**
   * The step the frame shows, as far as the view draws it differently (B2): Side, Hangs, or any other. B1 adds two:
   * `size` while Model's size question is open (`app/sizeRule.ts`), and `start` while Board or Model is shown before
   * Side is answered. B3b adds `edit`: Hooks with a picked layout, edited by hand.
   */
  step(state: AppState): ViewStep;
  /** The sides Side outlines (`app/side.ts`): the candidates' planes, the selected one and the one the list points at. */
  sides(state: AppState): { planes: readonly Plane[]; selected: number; focused: number };
  /** Hangs' example connectors for the state's mount and choice, shaped as a chosen layout; null without one. */
  example(state: AppState): { place: AppState['place'] } | null;
  /** Calls `listener` when `sides` or `example` may answer differently without a store change. */
  watch(listener: () => void): () => void;
  /**
   * The share of the view's height, from its bottom edge up, that the frame lays something over (its legend); 0 for
   * none. Hangs frames the part's top edge and its example connectors above it (`clearOf`).
   */
  coveredBottom(view: HTMLElement): number;
  /**
   * The guided flow: the share of the view's height the card's heading covers from the top; 0 or absent for none. Read
   * on the marking card's frame only, which keeps the part between the heading's foot and the bar's top (`clearOf`'s
   * `top`): the card that asks comes with the red already on the part, and the red must be in sight.
   */
  coveredTop?(view: HTMLElement): number;
  /**
   * The guided flow: the share of the view's height a phone's bottom sheet covers (the hooks placed by hand, and their
   * comparison); 0 or absent for none. While it covers the view outside the edit view, the whole part and its
   * connectors are kept above it, as Hangs keeps its top edge (GF18).
   */
  sheetBottom?(view: HTMLElement): number;
  /** The guided flow: the side to fill (the one against the board), while its card shows it; null or absent for none. */
  fill?(state: AppState): Plane | null;
  /** The guided flow: how much farther than a step's own framing the camera stands (1: as it is), so its card hides less. */
  back?(step: ViewStep): number;
  /** The guided flow: the example hooks drawn as plain bodies, with no frames or dashes round them. */
  quiet?(): boolean;
}

/**
 * `mark`: the card that removes the connectors a part already has is open (§8.2). The view decides it itself, from
 * `state.removal`, whatever `ViewerServices.step` says; it draws the part alone, with what would come off in red.
 */
export type ViewStep = 'side' | 'hangs' | 'size' | 'start' | 'edit' | 'mark' | 'other';

// ── What a step's view shows (B2). Each condition is decided here and nowhere else: a step that draws its view another
// way changes these, and `cameraFor` in createViewer for the camera. ──
/** Outlines on: the candidate sides are outlined while Side asks, and in no other step. */
export const outlinesOn = (step: ViewStep): boolean => step === 'side';
/**
 * Arrow on: the up arrow is drawn once a side is the user's. Not in Side, which asks about the side only; not before
 * Side is answered, when no side and no up is the user's yet; not while the size question shows the part and the board.
 */
export const arrowOn = (step: ViewStep): boolean => step === 'hangs' || step === 'other' || step === 'edit';
/** Board on: the board is drawn behind the part in every step but Side and the marking card. */
export const boardOn = (step: ViewStep): boolean => step !== 'side' && step !== 'mark';
/** Marks on: the holes under the part are marked, and a tap on one edits, while the picked layout is edited (B3b). */
export const marksOn = (step: ViewStep): boolean => step === 'edit';
/** Example on: the pose's connectors are drawn dashed while Hangs asks. */
export const exampleOn = (step: ViewStep): boolean => step === 'hangs';
/**
 * Heading on: the card's heading is counted as a covered top on the marking card's frame only (`clearOf`'s `top`).
 * Hangs and the holes are framed as without one.
 */
export const headingOn = (step: ViewStep): boolean => step === 'mark';
/**
 * Model view on: without a mount the camera goes back to the model frame's view whenever nothing is in flight. Not on
 * the marking card, whose list and previews take no `busy`: it would turn the camera back at every change of its
 * status line.
 */
export const modelViewOn = (step: ViewStep, mount: AppState['mount']): boolean => step !== 'mark' && mount === null;
/**
 * A part smaller than one hole of the board it is drawn on (B1's size rule, as the view sees it): its board is what the
 * camera frames, in every step that draws the board.
 */
export const smallOn = (bbox: { min: Vec3; max: Vec3 }, board: Pick<BoardSpec, 'holeW' | 'holeH'>): boolean =>
  Math.max(bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]) < Math.max(board.holeW, board.holeH);
/** How much nearer than the fit the camera stands in this step (1: the fit itself). */
export const zoomOf = (step: ViewStep): number => (step === 'hangs' ? HANGS_ZOOM : 1);

/** Above this many included triangles hover previews nothing (two passes over them per new normal); a click still picks. */
export const HOVER_MAX_TRIS = 1_000_000;

/**
 * A back face exists and nothing is in flight. Hover and click pick only then, and only where the app says a click
 * picks a side (`ViewerServices.sidePicking`, L1): on Side, a reopened one too, and on Hangs only on the seat card's
 * detour and on the seat card that no hook fits (`guided.takesSideClick`). Any other tap on Hangs changes no side.
 */
export const pickable = ({ phase, busy, back }: Pick<AppState, 'phase' | 'busy' | 'back'>): boolean =>
  phase === 'ready' && busy === null && back !== null;

export interface Viewer {
  dispose(): void;
  /**
   * Step 4's view toggle (§9.2 F): from in front of the board (the part as it hangs) or from behind it (the default).
   * It refits even when the side is the one shown, so it undoes an orbit; it is ignored before Looks right, and a new
   * mount or a step-3 question sets it back to behind.
   */
  setFront(front: boolean): void;
}

/** Thrown by createViewer when the browser gives no WebGL 2 context; any other error is a bug. */
export class WebGLUnavailable extends Error {}

const FOV_DEG = 35;

/** The camera's up and the direction from the target toward it, in M (§5, §9.4). */
export interface ViewAxes {
  up: Vec3;
  from: Vec3;
}

/** Before a frame exists: +Z_M up, seen from front-left and above. */
export const MODEL_VIEW: ViewAxes = { up: [0, 0, 1], from: [-1, -1, 0.8] };

/**
 * With a frame: Z_W up, and §5's iso view (−1, −1, 0.8) taken in W, so the part is seen from in front of the board as
 * it hangs, whatever side of it is the back. `behind` (the Mount step and, by default, Placement, §9.2 D, F):
 * (+1, +1, 0.8) in W, from behind the board, looking at the back face, the connectors and their slots through it.
 */
export function viewOf(frame: Frame | null, behind = false): ViewAxes {
  if (!frame) return MODEL_VIEW;
  const { planeM, upM } = frame;
  const [n, u] = [planeM.n, upM];
  const x: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const k = behind ? 1 : -1;
  return { up: u, from: [k * (x[0] + n[0]) + 0.8 * u[0], k * (x[1] + n[1]) + 0.8 * u[1], k * (x[2] + n[2]) + 0.8 * u[2]] };
}

/** The marking card's view: the surface's normal turned this far toward up and sideways, degrees. */
export const MARK_VIEW = { up: 25, side: 20 } as const;
/** A surface whose normal is within this of ±Z_M is looked at with +Y_M up, degrees. */
export const MARK_FLAT_DEG = 30;

/**
 * The marking card's view of a surface (§8.2): from the surface's side, a little from above and from the side, so the
 * neighbouring faces stay in sight and can be clicked. Up is +Z_M, or +Y_M for a surface that faces up or down.
 */
export function markView({ n }: Pick<Plane, 'n'>): ViewAxes {
  const up: Vec3 = Math.abs(n[2]) > Math.cos((MARK_FLAT_DEG * Math.PI) / 180) ? [0, 1, 0] : [0, 0, 1];
  // The up across the surface, and the direction to its side.
  const along = up[0] * n[0] + up[1] * n[1] + up[2] * n[2];
  const a: Vec3 = [up[0] - along * n[0], up[1] - along * n[1], up[2] - along * n[2]];
  const len = Math.hypot(...a);
  const u: Vec3 = [a[0] / len, a[1] / len, a[2] / len];
  const x: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const [p, q] = [Math.tan((MARK_VIEW.up * Math.PI) / 180), Math.tan((MARK_VIEW.side * Math.PI) / 180)];
  return { up, from: [n[0] + p * u[0] + q * x[0], n[1] + p * u[1] + q * x[1], n[2] + p * u[2] + q * x[2]] };
}

/** Hangs' view in W: mostly from the front (−Y_W), a little from the left and from above. */
export const FRONT_VIEW = { x: -0.3, y: -1, z: 0.4 } as const;

/**
 * Hangs (B2; combined spec §5): from the front of the board, the part as it hangs, Z_W up. Nearly square on, so the
 * hole grid reads at one scale with the part, and a little from above and the side, so the part keeps its depth: a bin
 * hung upside down shows its floor where its opening should be.
 */
export function frontOf({ planeM, upM }: Frame): ViewAxes {
  const [n, u] = [planeM.n, upM];
  const x: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const { x: a, y: b, z: c } = FRONT_VIEW;
  return { up: u, from: [a * x[0] + b * n[0] + c * u[0] + 0, a * x[1] + b * n[1] + c * u[1] + 0, a * x[2] + b * n[2] + c * u[2] + 0] };
}

/**
 * How much nearer than the bounding-sphere fit Hangs' camera stands: the part fills more of the view, so the example
 * connectors at its top edge are plain, and the top edge, its connectors and the arrow keep a margin inside the view.
 */
export const HANGS_ZOOM = 0.87;

/** The margin Hangs keeps between what it must show and the covered band or the view's top, in NDC (2 = the height). */
export const CLEAR_MARGIN = 0.05;
/** A covered band is counted up to this share of the height: past it the view is no view. */
export const MAX_BAND = 0.6;
/** The least room, in NDC y, a covered top must leave above the covered bottom to be counted: under it the view's top is the ceiling, as without one. */
export const MIN_ROOM = 0.12;
/** The most one step back multiplies the camera's distance by under a counted top. */
export const MAX_BACK = 8;

/**
 * Hangs' framing over a covered bottom (the frame's legend, two lines high on a phone): how the camera moves so that
 * what spans `lo`..`hi` on screen (NDC y: −1 the bottom, 1 the top) stands above a band covering `band` of the height
 * from the bottom. `back`: the factor on the camera's distance, over 1 when the span is taller than the free room;
 * `up`: how far the content then moves up, in NDC. Null when it is clear already, which is the usual case: the top
 * edge is in the upper half of a fitted view.
 *
 * `top` (the marking card's frame only): the share of the height a heading covers from the top. The span then has to
 * lie under it too, with the same margin: a step back when it is taller than the room between the two, else a move up
 * (off the bar) or down (`up` negative: from under the heading). A top that leaves less than `MIN_ROOM` above the floor
 * is not counted. With `top` 0 every answer is as without it.
 */
export function clearOf(lo: number, hi: number, band: number, top = 0): { back: number; up: number } | null {
  if (!(band > 0) && !(top > 0)) return null;
  const floor = band > 0 ? -1 + 2 * Math.min(band, MAX_BAND) + CLEAR_MARGIN : -1;
  // A covered top (the marking card's heading) counts only while it leaves room under it.
  const under = 1 - 2 * top - CLEAR_MARGIN;
  const ceil = top > 0 && under - floor >= MIN_ROOM ? under : 1 - CLEAR_MARGIN;
  const counted = top > 0 && ceil === under;
  const over = counted && hi > ceil;
  if (lo >= floor && !over) return null;
  const room = ceil - floor;
  const span = hi - lo;
  // Between a heading and a bar the room can be a small share of the view (`MIN_ROOM`), so one step back may be far:
  // up to MAX_BACK there, where `keepClear`'s passes would run out at 2. Without a counted top, 2 as ever.
  if (span > room) return { back: Math.min(span / room, counted ? MAX_BACK : 2) * 1.02, up: 0 };
  return { back: 1, up: lo < floor ? floor - lo : ceil - hi };
}

/**
 * B3b's edit view: Z_W up, straight at the back plane, so the holes lie in a regular grid. `behind`: from behind the
 * board, the back of the part and its connectors facing the user; else from the front, as it hangs.
 */
export function editOf(frame: Frame, behind: boolean): ViewAxes {
  const n = frame.planeM.n;
  const k = behind ? 1 : -1;
  return { up: frame.upM, from: [k * n[0] + 0, k * n[1] + 0, k * n[2] + 0] };
}

/**
 * How far from the back plane a camera looking straight at it stands to hold a w × h rectangle of that plane in the
 * top `usable` fraction of the view's height (the rest is covered). `depth`: how far the part reaches toward the
 * camera (0 when the camera is behind the board): it is drawn larger there, and fits without the margin.
 */
export function fitDistance(w: number, h: number, depth: number, fovDeg: number, aspect: number, usable = 1, margin = 0): number {
  const tv = Math.tan((fovDeg * Math.PI) / 360) * Math.min(Math.max(usable, 0.5), 1);
  const th = Math.tan((fovDeg * Math.PI) / 360) * Math.max(aspect, 1e-6);
  const back = Math.max(h / 2 / tv, w / 2 / th);
  const front = Math.max(depth, 0) / Math.min(Math.max(usable, 0.5), 1) + Math.max((h - 2 * margin) / 2 / tv, (w - 2 * margin) / 2 / th, 0);
  return Math.max(back, front, 1.5 * Math.max(depth, 0) + 10);
}

/**
 * The farthest a camera looking straight at the back plane may stand so that two points of it `gap` mm apart are at
 * least `px` CSS px apart in a view `heightPx` high: the edit view's hole marks keep touch targets that do not overlap.
 * Infinity when nothing is asked (`px` or `gap` 0).
 */
export function reachDistance(gap: number, px: number, heightPx: number, fovDeg: number): number {
  if (!(gap > 0) || !(px > 0) || !(heightPx > 0)) return Infinity;
  return (gap * heightPx) / (2 * px * Math.tan((fovDeg * Math.PI) / 360));
}

/**
 * The camera that frames a box from `from` (default front-left and above in M), with the box's bounding sphere inside
 * the narrower of the two view angles.
 */
/**
 * The view while the size question is open (B1; combined spec §3): from in front of the board and nearly square to it,
 * a little from the left and above, so the board's holes read as a grid and the part as a speck on it.
 */
export function sizeView({ planeM, upM }: Pick<Frame, 'planeM' | 'upM'>): ViewAxes {
  const [n, u] = [planeM.n, upM];
  const x: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { up: u, from: [-n[0] - 0.3 * x[0] + 0.25 * u[0], -n[1] - 0.3 * x[1] + 0.25 * u[1], -n[2] - 0.3 * x[2] + 0.25 * u[2]] };
}

/** With no board to frame yet, the size question's view takes in this far round the part, mm: about a board's piece. */
export const SIZE_VIEW_RADIUS = 60;

/** A point of the mount frame in M. */
const toM = (T: ArrayLike<number>, [x, y, z]: Vec3): Vec3 => [
  (T[0] ?? 0) * x + (T[4] ?? 0) * y + (T[8] ?? 0) * z + (T[12] ?? 0),
  (T[1] ?? 0) * x + (T[5] ?? 0) * y + (T[9] ?? 0) * z + (T[13] ?? 0),
  (T[2] ?? 0) * x + (T[6] ?? 0) * y + (T[10] ?? 0) * z + (T[14] ?? 0),
];

/**
 * What the camera frames while the size question is open: the board (its slab's front face), grown to take in
 * `others` (the inch outline's corners); without a board, SIZE_VIEW_RADIUS round the part. A cube whose bounding
 * sphere is the one to fit, for `fitView`.
 */
export function sizeFrame(bbox: { min: Vec3; max: Vec3 }, board: Pick<BoardSpec, 'T_MW' | 'rect' | 'front'> | null, others: Vec3[]): { min: Vec3; max: Vec3 } {
  let c: Vec3 = [(bbox.min[0] + bbox.max[0]) / 2, (bbox.min[1] + bbox.max[1]) / 2, (bbox.min[2] + bbox.max[2]) / 2];
  let r = SIZE_VIEW_RADIUS;
  if (board) {
    const { rect, front, T_MW } = board;
    c = toM(T_MW, [(rect.x0 + rect.x1) / 2, front, (rect.z0 + rect.z1) / 2]);
    // A little more than the slab: the legend and the status strip lie over the view's lower edge.
    r = (1.12 * Math.hypot(rect.x1 - rect.x0, rect.z1 - rect.z0)) / 2;
    for (const p of others) r = Math.max(r, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
  }
  const h = r / Math.sqrt(3);
  return { min: [c[0] - h, c[1] - h, c[2] - h], max: [c[0] + h, c[1] + h, c[2] + h] };
}

export function fitView(
  bbox: { min: Vec3; max: Vec3 },
  fovDeg: number,
  aspect: number,
  from: Vec3 = MODEL_VIEW.from,
): { target: Vec3; position: Vec3; near: number; far: number } {
  const { min, max } = bbox;
  const target: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const r = Math.max(Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2, 1);
  const v = (fovDeg * Math.PI) / 180;
  const h = 2 * Math.atan(Math.tan(v / 2) * aspect);
  const d = (1.1 * r) / Math.sin(Math.min(v, h) / 2);
  const k = d / Math.hypot(...from);
  const position: Vec3 = [target[0] + k * from[0], target[1] + k * from[1], target[2] + k * from[2]];
  return { target, position, near: d / 100, far: d * 10 };
}

function createRenderer(): WebGLRenderer {
  try {
    return new WebGLRenderer({ antialias: true, alpha: true });
  } catch (e) {
    throw new WebGLUnavailable(e instanceof Error ? e.message : String(e));
  }
}

/** A light that follows the view: a child of the camera, aimed along the camera's -Z. */
function addCameraLight(camera: PerspectiveCamera, light: DirectionalLight, [x, y, z]: Vec3): void {
  light.position.set(x, y, z);
  light.target.position.set(0, 0, -1);
  camera.add(light, light.target);
}

export function createViewer(host: HTMLElement, store: Pick<Store, 'get' | 'subscribe'>, services: ViewerServices): Viewer {
  /** The marking card is open (§8.2): the view's own test. The card's unmount clears `removal`, which ends it. */
  const marking = (state: AppState): boolean => !!state.removal && state.phase === 'ready';
  const canPick = (state: AppState): boolean => pickable(state) && (marking(state) || services.sidePicking(state));
  // First, so a missing WebGL 2 throws before anything else exists.
  const renderer = createRenderer();
  const canvas = renderer.domElement;
  // What dispose() undoes, in reverse; on a failure below, the same steps leave nothing behind.
  const undo: Array<() => void> = [
    () => {
      renderer.dispose();
      canvas.remove();
    },
  ];
  const dispose = (): void => {
    for (const step of undo.splice(0).reverse()) step();
  };
  try {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    // Transparent: the stage's CSS background is the 3D background, and follows the theme.
    renderer.setClearColor(0x000000, 0);
    canvas.dataset.testid = 'viewer-canvas';
    host.append(canvas);

    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV_DEG, 1, 0.1, 10000);
    // +Z_M before a frame exists, Z_W after (§9.4). OrbitControls reads `up` when it is constructed, so a new up
    // gets new controls.
    let view = MODEL_VIEW;
    camera.up.set(...view.up);
    camera.position.set(-200, -200, 160);
    scene.add(camera);
    let controls = new OrbitControls(camera, canvas);
    undo.push(() => controls.dispose());
    controls.enableDamping = false;

    scene.add(new AmbientLight(0xffffff, 0.45));
    addCameraLight(camera, new DirectionalLight(0xffffff, 1.1), [-1, 1.5, 1]);
    addCameraLight(camera, new DirectionalLight(0x9fc4ff, 0.35), [1.5, -1, 0.5]);

    const group = new Group();
    scene.add(group);
    const layer = new ModelLayer(group);
    undo.push(() => layer.dispose());
    const board = new BoardLayer(group);
    const outline = new OutlineLayer(group);
    const arrow = new ArrowLayer(group);
    const fill = new FillLayer(group);
    const connectors = new ConnectorLayer(group);
    const example = new ExampleLayer(group, services.quiet?.() ?? false);
    const sizeMark = new SizeLayer(group);
    const removal = new RemovalLayer(group);
    const holes = new HoleLayer(host, canvas, camera, (site) => services.tapHole(site), (site) => services.hoverHook?.(site));
    undo.push(() => {
      holes.dispose();
      example.dispose();
      sizeMark.dispose();
      removal.dispose();
      connectors.dispose();
      board.dispose();
      outline.dispose();
      arrow.dispose();
      fill.dispose();
    });

    /** seatedInUsed of what is drawn, recomputed only when the board or the preview changes. */
    let seated: { spec: BoardSpec | null; preview: ConnectorLayer['shown']; value: string } = { spec: null, preview: null, value: '-' };
    // Rendering on demand only: requests coalesce into one animation frame.
    let frame = 0;
    const draw = (): void => {
      frame = 0;
      if (clearPending) {
        clearPending = false;
        keepClear();
      }
      if (sheetPending) {
        sheetPending = false;
        if (underSheet()) keepClear();
      }
      if (holesPending) {
        holesPending = false;
        // Fitted again once the page is laid out: what opened the holes (a guided flag) tells the view before the page
        // draws the phone's hand-placement sheet they are framed above (owner decision 60). Not after a gesture.
        if (holes.shown && holesFitted) fitHoles(holes.shown);
      }
      layer.drawnTriangles = 0;
      renderer.render(scene, camera);
      // Test hooks: counts of the model layer only, on our own element.
      canvas.dataset.modelTriangles = String(layer.drawnTriangles);
      canvas.dataset.modelGeometries = String(layer.liveGeometries);
      canvas.dataset.modelExcluded = String(layer.excludedTriangles);
      canvas.dataset.modelUploads = String(uploads);
      // The selected side's and the hover's contact triangles: outlined, never filled (B2); the names are L3's.
      canvas.dataset.backTint = String(outline.selectedTris);
      canvas.dataset.hoverTint = String(outline.hoverTris);
      canvas.dataset.sideOutlines = String(outline.sides);
      canvas.dataset.sideThick = outline.thick.join(',');
      canvas.dataset.arrow = arrowFor ? '1' : '0';
      canvas.dataset.exampleTriangles = String(example.triangles);
      canvas.dataset.exampleFrames = String(example.frames);
      canvas.dataset.examplePlacement = example.shown?.id ?? '';
      // The centre of the dashed example in the model frame, to 0.1 mm: a flip moves it to the part's other end.
      canvas.dataset.exampleAt = example.centre()?.map((x) => Math.round(x * 10) / 10 + 0).join(',') ?? '';
      // How far down the view the lowest of what Hangs must show is drawn (the part's top edge, the example), as a
      // share of the view's height to three decimals; empty in every other step.
      // And how far down the view the highest of it is drawn, which the marking card keeps under its heading.
      const seen = exampleOn(framed) || framed === 'mark' || underSheet() ? mustSee() : [];
      const span = seen.length > 0 ? screenSpan(seen) : null;
      canvas.dataset.mustSeeBottom = span ? String(Math.round(((1 - span.lo) / 2) * 1000) / 1000) : '';
      canvas.dataset.mustSeeTop = span ? String(Math.round(((1 - span.hi) / 2) * 1000) / 1000) : '';
      canvas.dataset.board = board.shown ? '1' : '0';
      canvas.dataset.boardSlots = String(board.slots);
      canvas.dataset.boardSmall = String(board.small);
      canvas.dataset.boardUsed = String(board.used);
      const inHoles = board.spec?.usedInHoles;
      canvas.dataset.boardUsedInHoles = inHoles === undefined || inHoles === null ? '-' : inHoles ? '1' : '0';
      canvas.dataset.sizeMark = sizeMark.shown ? (sizeMark.outlined ? 'outline' : 'ring') : '';
      // What the camera was last fitted to: the board (the size question, a part smaller than a hole) or the part.
      canvas.dataset.framedOn = onBoard ? 'board' : 'part';
      canvas.dataset.connectorTriangles = String(connectors.triangles);
      canvas.dataset.connectorPlacement = connectors.shown?.id ?? '';
      // What the marking card shows in red: the triangles of the solid that would come off; 0 for none.
      canvas.dataset.removalTriangles = String(removal.triangles);
      // The hole marks follow the camera: placed after the scene is drawn, from the matrices it was drawn with.
      holes.project();
      canvas.dataset.holeMarks = String(holes.count);
      if (seated.spec !== board.spec || seated.preview !== connectors.shown) {
        const value = seatedInUsed(board.spec, connectors.shown?.mesh ?? null);
        seated = { spec: board.spec, preview: connectors.shown, value: value === null ? '-' : value ? '1' : '0' };
      }
      canvas.dataset.connectorsInUsed = seated.value;
      // The direction from the target to the camera, to two decimals: what the view was fitted along.
      const from = camera.position.clone().sub(controls.target).normalize();
      canvas.dataset.cameraFrom = [from.x, from.y, from.z].map((x) => Math.round(x * 100) / 100 + 0).join(',');
      // Which side of the board the camera is on, after any orbit: behind it along the back normal (+Y_W), or not.
      const n = store.get().mount?.frame.planeM.n;
      canvas.dataset.cameraSide = n ? (from.x * n[0] + from.y * n[1] + from.z * n[2] > 0 ? 'behind' : 'front') : 'model';
    };
    const request = (): void => {
      if (frame === 0) frame = requestAnimationFrame(draw);
    };
    undo.push(() => cancelAnimationFrame(frame));
    controls.addEventListener('change', request);
    /** B3b: the camera stands as the edit view's fit left it (no orbit or zoom since), so a resize fits it again. */
    let holesFitted = false;
    /** A gesture on the view is on the way: a change of the camera inside it is the user's (a plain tap changes nothing). */
    let gesture = false;
    const onOrbit = (): void => {
      gesture = true;
    };
    const onOrbitEnd = (): void => {
      gesture = false;
    };
    const onOrbitChange = (): void => {
      if (gesture) holesFitted = false;
    };
    const listenOrbit = (): void => {
      controls.addEventListener('start', onOrbit);
      controls.addEventListener('end', onOrbitEnd);
      controls.addEventListener('change', onOrbitChange);
    };
    listenOrbit();
    const newControls = (): void => {
      const target = controls.target.clone();
      controls.dispose();
      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = false;
      controls.target.copy(target);
      // The constructor updated against a target of 0: look at the real one again.
      controls.update();
      controls.addEventListener('change', request);
      listenOrbit();
    };

    // three reads `aspect` only in updateProjectionMatrix(); without it a resize stretches the model.
    /**
     * Set in `update` outside the edit view and on a resize (a phone turned); `draw` keeps the part clear of a phone's
     * sheet if one covers the view (`underSheet`). Declared before the first `resize` below.
     */
    let sheetPending = false;
    const resize = (width: number, height: number): void => {
      renderer.setSize(width, height);
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
      // The panel beside the view changes width when the comparison gives way to the edit view: fitted again.
      if (holes.shown && holesFitted) fitHoles(holes.shown);
      else sheetPending = true;
      request();
    };
    const observer = new ResizeObserver(() => resize(host.clientWidth, host.clientHeight));
    observer.observe(host);
    undo.push(() => observer.disconnect());
    // The observer's first callback comes after this returns: size now, so a model dropped
    // before the chunk arrived is fitted at the stage's aspect.
    resize(host.clientWidth, host.clientHeight);

    // The mesh and the bodies are tracked apart: a load or a unit change brings a new mesh (re-set
    // and refit), a body toggle new bodies on the same mesh (new groups, no upload, no refit).
    let shown: ModelData | null = null;
    /** Models given to the layer, each an upload and a refit. A test hook: only it tells the two paths apart. */
    let uploads = 0;
    /** The model's box, grown by the up arrow's ends, so the arrow is never clipped. */
    let extra: Vec3[] = [];
    /** The step drawn last: its zoom frames the part (`zoomOf`). */
    let framed: ViewStep = 'other';
    /** The inch outline's corners in M while it is drawn: the size question's view takes them in. */
    let inchCorners: Vec3[] = [];
    /** The last fit framed the board, not the part. */
    let onBoard = false;
    const fit = (model: ModelData): void => {
      let min: Vec3 = [...model.bbox.min];
      let max: Vec3 = [...model.bbox.max];
      const others = framed === 'size' ? inchCorners : [...extra, ...connectors.corners(), ...example.corners()];
      onBoard = framed === 'size' || (board.spec !== null && smallOn(model.bbox, board.spec));
      if (onBoard) {
        // The size question (B1), and a part smaller than a hole wherever its board is drawn: the camera frames the
        // board, not a speck.
        ({ min, max } = sizeFrame(model.bbox, board.spec, others));
      } else {
        for (const p of others) {
          for (let k = 0; k < 3; k++) [min[k], max[k]] = [Math.min(min[k] ?? 0, p[k] ?? 0), Math.max(max[k] ?? 0, p[k] ?? 0)];
        }
      }
      const fitted = fitView({ min, max }, FOV_DEG, camera.aspect, view.from);
      const zoom = zoomOf(framed) * (services.back?.(framed) ?? 1);
      if (zoom !== 1) fitted.position = fitted.position.map((x, k) => (fitted.target[k] ?? 0) + zoom * (x - (fitted.target[k] ?? 0))) as Vec3;
      controls.target.set(...fitted.target);
      camera.position.set(...fitted.position);
      camera.near = fitted.near;
      camera.far = fitted.far;
      camera.updateProjectionMatrix();
      controls.update();
    };
    /**
     * What Hangs must keep in sight: the part's top edge (the corners of its box furthest along the up) and the
     * example connectors' corners. The marking card keeps the part's whole box in sight.
     */
    const mustSee = (): Vec3[] => {
      const mount = store.get().mount;
      if (!shown) return [];
      const { min, max } = shown.bbox;
      const corners: Vec3[] = [];
      for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) corners.push([x, y, z]);
      // The marking card: the whole part, above the card's bar. It needs no mount.
      if (framed === 'mark') return corners;
      if (!mount) return [];
      const u = mount.frame.upM;
      // Under a phone's sheet the whole part and its connectors: what the layouts compared differ in (GF18).
      if (!exampleOn(framed)) return [...corners, ...connectors.corners()];
      const along = (p: Vec3): number => p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
      const top = Math.max(...corners.map(along));
      const eps = 1e-6 * Math.max(1, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]));
      return [...corners.filter((p) => along(p) >= top - eps), ...example.corners()];
    };
    /** The lowest and highest of `points` on screen, in NDC y. */
    const screenSpan = (points: Vec3[]): { lo: number; hi: number } => {
      camera.updateMatrixWorld();
      const ys = points.map((p) => new Vector3(...p).project(camera).y);
      return { lo: Math.min(...ys), hi: Math.max(...ys) };
    };
    /**
     * Set after a fit or a new example while the example is on, and on the marking card at each framing and each time
     * its work ends (its status line has its sentence and its bar its height by then); `draw` then moves the camera so that `mustSee` is above
     * what the frame lays over the view's bottom, and on the marking card under its heading (`clearOf`). In `draw`, not in `fit`: the legend's own row for the
     * example is laid out by then. Never after an orbit alone, so the user's own view is left as it is.
     */
    let clearPending = false;
    /** Set where the holes are fitted in `update`; `draw` fits them again, against the page as laid out by then. */
    let holesPending = false;
    const underSheet = (): boolean => framed === 'other' && (services.sheetBottom?.(canvas) ?? 0) > 0;
    const keepClear = (): void => {
      const points = mustSee();
      if (points.length === 0) return;
      const band = services.coveredBottom(canvas);
      // A move at the target's depth moves nearer and farther points a little differently: a few passes settle it.
      for (let pass = 0; pass < 4; pass++) {
        const { lo, hi } = screenSpan(points);
        const move = clearOf(lo, hi, band, headingOn(framed) ? (services.coveredTop?.(canvas) ?? 0) : 0);
        if (!move) return;
        const offset = camera.position.clone().sub(controls.target);
        if (move.back !== 1) {
          camera.position.copy(controls.target).addScaledVector(offset, move.back);
          camera.far = Math.max(camera.far, offset.length() * move.back * 10);
          camera.updateProjectionMatrix();
        } else {
          // The content moves up by `move.up`: the camera and its target move down by that share of the view's height.
          const down = new Vector3(0, -1, 0).applyQuaternion(camera.quaternion);
          const by = move.up * offset.length() * Math.tan((FOV_DEG * Math.PI) / 360);
          controls.target.addScaledVector(down, by);
          camera.position.addScaledVector(down, by);
        }
        controls.update();
      }
    };
    const show = (model: ModelData | null): void => {
      if (model === shown) return;
      const before = shown;
      shown = model;
      if (model && before && model.mesh === before.mesh) {
        if (model.bodies !== before.bodies) layer.setIncluded(model.bodies);
        request();
        return;
      }
      layer.set(model);
      if (model) {
        uploads += 1;
        fit(model);
      }
      request();
    };
    /** Sets the camera's up and view direction; false when they are the ones in use. */
    const turnTo = (next: ViewAxes): boolean => {
      if (next.up.every((x, k) => x === view.up[k]) && next.from.every((x, k) => x === view.from[k])) return false;
      view = next;
      camera.up.set(...view.up);
      newControls();
      canvas.dataset.cameraUp = view.up.map((x) => Math.round(x * 1000) / 1000 + 0).join(',');
      return true;
    };
    /**
     * The view follows the frame: Z_W up, from in front of the board (§9.4). A new mesh without a frame (a load, a unit
     * change) is shown as the model frame has it until its analysis answers; a body toggle keeps the mesh, and the view
     * stays as it was while the analysis runs, so it does not swing. With nothing in flight and no frame (no back face,
     * the analysis cancelled or failed) it is the model frame's.
     */
    /** The outlines' inputs: the planes are compared by value, so a turn or a new focus rebuilds nothing. */
    let outlined: { mesh: TriMesh; bodies: Body[]; planes: readonly Plane[] } | null = null;
    const samePlanes = (a: readonly Plane[], b: readonly Plane[]): boolean =>
      a.length === b.length && a.every((p, i) => p.d === b[i]?.d && p.n.every((x, k) => x === b[i]?.n[k]));
    /** The mount the arrow is drawn for (null in Side, which asks about the side only), and the one the hover was for. */
    let arrowFor: AppState['mount'] = null;
    let hoverFor: AppState['mount'] = null;
    /** The side selected in Side, as last drawn: the camera looks at it; −1 for none. */
    let selectedSide = -1;
    /** The side filled, with what it was built from: compared by value, so a re-render rebuilds nothing. */
    let filled: { mesh: TriMesh; bodies: Body[]; plane: Plane } | null = null;
    /** What the size mark was drawn for: the model's box and the mount, while the question is open. */
    let marked: { model: ModelData; mount: AppState['mount'] } | null = null;
    /**
     * Side draws the candidates' outlines and neither board, arrow nor connectors; Hangs draws the board at the example's lattice
     * offset, the arrow, and the pose's connectors dashed (its example, or the chosen layout once confirmed); every other
     * step the board, the arrow and the chosen layout's connectors. The hover goes whenever the model or mount changes.
     */
    const decorate = (state: AppState, step: ViewStep): void => {
      const { model, mount } = state;
      const shownExample = exampleOn(step) && state.place === null ? (services.example(state)?.place ?? null) : null;
      board.set(!boardOn(step) ? null : services.boardOf(shownExample ? { ...state, place: shownExample } : state));
      const preview = state.place?.preview ?? null;
      // Side asks about the side alone: opened again with a layout chosen, it draws the part and its outlines, as it
      // did the first time, and no connectors. The marking card draws the part alone.
      const drawn = outlinesOn(step) || step === 'mark' ? null : preview;
      if (drawn !== connectors.shown) {
        connectors.set(drawn);
        newPreview = drawn !== null;
      }
      const dashed = exampleOn(step) ? (preview ?? shownExample?.preview ?? null) : null;
      if (dashed !== example.shown) {
        example.set(dashed, mount ? { n: mount.frame.planeM.n, u: mount.frame.upM } : null);
        newPreview ||= dashed !== null;
      }
      const sides = outlinesOn(step) && model ? services.sides(state) : null;
      if (!sides || !model || sides.planes.length === 0) {
        if (outlined) outline.set(null, []);
        outlined = null;
        selectedSide = -1;
      } else {
        if (!outlined || outlined.mesh !== model.mesh || outlined.bodies !== model.bodies || !samePlanes(outlined.planes, sides.planes)) {
          outlined = { mesh: model.mesh, bodies: model.bodies, planes: sides.planes };
          outline.set(model.mesh, sides.planes.map((plane) => ({ tris: services.contactTriangles(model.mesh, model.bodies, plane), n: plane.n })));
        }
        outline.mark(sides.selected, sides.focused);
        selectedSide = sides.selected;
      }
      const fillPlane = model && step !== 'mark' ? (services.fill?.(state) ?? null) : null;
      if (!fillPlane || !model) {
        if (filled) fill.set(null, null);
        filled = null;
      } else if (!filled || filled.mesh !== model.mesh || filled.bodies !== model.bodies || !samePlanes([filled.plane], [fillPlane])) {
        filled = { mesh: model.mesh, bodies: model.bodies, plane: fillPlane };
        fill.set(model.mesh, services.contactTriangles(model.mesh, model.bodies, fillPlane));
        canvas.dataset.filled = String(fill.count);
      }
      if (!filled) canvas.dataset.filled = '0';
      const arrowMount = arrowOn(step) ? mount : null;
      if (arrowMount !== arrowFor) {
        arrowFor = arrowMount;
        arrow.set(arrowMount);
        extra = arrow.ends(arrowMount);
      }
      if (mount !== hoverFor) {
        hoverFor = mount;
        hovered = null;
        outline.setHover(null, null);
      }
      // What would come off, in red, while the marking card previews it: the worker's mesh, by reference.
      removal.set(step === 'mark' ? (state.removal?.preview?.removed ?? null) : null, !!model?.proxy);
      const mark = step === 'size' && model ? { model, mount } : null;
      if (mark?.model.bbox !== marked?.model.bbox || mark?.mount !== marked?.mount) {
        marked = mark;
        inchCorners = [];
        if (!mark) sizeMark.set(null);
        else {
          // With a board: the ring lies parallel to it, and the inch outline stands on it. Before one, it faces the first camera.
          const n = mark.mount?.frame.planeM.n ?? null;
          sizeMark.set({ bbox: mark.model.bbox, facing: n ?? MODEL_VIEW.from, toward: n });
          if (n) {
            const b = inchBox(mark.model.bbox, n);
            for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) inchCorners.push([x, y, z]);
          }
        }
      }
    };
    /** A preview drawn since the last update's end: the camera refits only if it is not all in view. */
    let newPreview = false;
    /** Step 4's toggle: from in front of the board. Any other mount, or the step-3 question, sets it back. */
    let front = false;
    let frontFor: AppState['mount'] = null;
    /** Every one of `points` is inside the camera's view. */
    const inView = (points: Vec3[]): boolean => {
      camera.updateMatrixWorld();
      const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      return points.every((p) => f.containsPoint(new Vector3(...p)));
    };
    const behindOf = ({ mount, back }: Pick<AppState, 'mount' | 'back'>): boolean => {
      if (mount !== frontFor || !back?.confirmed) front = false;
      return !front;
    };
    /**
     * B3b's edit view: the camera straight at the back plane, fitted to the part plus one hole of margin (change 4);
     * nearer than that where the marks' touch targets would overlap (`reachDistance`): the part then reaches past the
     * view, a drag turns it and two fingers move it, and the panel's list has every hole.
     */
    function fitHoles(marks: HoleMarks): void {
      const { rect, T_MW: m, margin } = marks;
      // What the frame lays over the foot of the view (the phone's legend) hides holes: the part is fitted into the
      // height above it.
      const usable = 1 - Math.min(services.coveredBottom(canvas), 0.5);
      // From behind the board nothing of the part stands between the camera and the back plane.
      const depth = marks.behind ? 0 : marks.depth;
      const fitted = fitDistance(rect.x1 - rect.x0, rect.z1 - rect.z0, depth, FOV_DEG, camera.aspect, usable, margin);
      const d = Math.max(Math.min(fitted, reachDistance(marks.gap, marks.targetPx, canvas.clientHeight, FOV_DEG)), 1.5 * depth + 10);
      canvas.dataset.editZoomed = d < fitted ? '1' : '0';
      // The rectangle's centre sits in the middle of the usable height: the camera aims below it by half the cover.
      // Where the view stands too near to hold the rectangle's height, its top is at the view's top instead: the top
      // row, which carries the part, is whole, and what is cut off is at the foot.
      const half = d * Math.tan((FOV_DEG * Math.PI) / 360);
      const drop = (1 - usable) * half;
      const tall = rect.z1 - rect.z0 > 2 * half * usable + 1e-6;
      const [x, z] = [(rect.x0 + rect.x1) / 2, tall ? rect.z1 - half : (rect.z0 + rect.z1) / 2 - drop];
      const target: Vec3 = [(m[0] ?? 0) * x + (m[8] ?? 0) * z + (m[12] ?? 0), (m[1] ?? 0) * x + (m[9] ?? 0) * z + (m[13] ?? 0), (m[2] ?? 0) * x + (m[10] ?? 0) * z + (m[14] ?? 0)];
      const k = d / Math.max(Math.hypot(...view.from), 1e-9);
      controls.target.set(...target);
      camera.position.set(target[0] + k * view.from[0], target[1] + k * view.from[1], target[2] + k * view.from[2]);
      camera.near = d / 100;
      camera.far = d * 10;
      camera.updateProjectionMatrix();
      controls.update();
      // The marks stand where the camera now puts them at once, not a frame later: a tap in between finds its hole.
      camera.updateMatrixWorld();
      holes.project();
      holesFitted = true;
    };
    /**
     * The surface the marking view faces: the chosen one once its preview takes something off; else the view stays. So
     * the view turns when the preview answers, with the red, not at the click; a surface that is refused, not flat or
     * still being worked out leaves the camera where it is, an orbit included.
     */
    const faced = (state: AppState): Plane | null => (state.removal?.preview?.removed ? state.removal.plane : null);
    /**
     * Which camera: the size question from in front of the board, nearly square to it (B1); Board and Model before Side
     * is answered from in front, the part on its board; Side looks at the selected side from behind the board, or at the
     * model as the file has it while none is selected; Hangs from in front, as it hangs (B2); every later step from behind unless the toggle says front
     * (§9.2 F). Null without a mount: the view stays, or is the model frame's (`update`). Call after `decorate`, which
     * sets the selected side. The marking card (§8.2) faces the surface chosen on it once something comes off there.
     */
    const cameraFor = (state: AppState, step: ViewStep): ViewAxes | null => {
      const { mount } = state;
      // The marking card faces the surface chosen on it once something comes off there (`faced`), on a part with no way
      // up too (no mount); else the camera stays. The axes are the same for the same plane, so a store update that
      // leaves the plane keeps an orbit.
      if (step === 'mark') {
        const plane = faced(state);
        return plane ? markView(plane) : null;
      }
      if (mount === null) return null;
      if (step === 'size') return sizeView(mount.frame);
      if (step === 'side') return selectedSide >= 0 ? viewOf(mount.frame, true) : MODEL_VIEW;
      if (step === 'hangs' || step === 'start') return frontOf(mount.frame);
      // B3b: straight at the back plane, from the side the marks say (the back of the part faces the user).
      if (step === 'edit') return editOf(mount.frame, holes.shown?.behind ?? true);
      return viewOf(mount.frame, behindOf(state));
    };
    /** The marking card was working at the last update, and the plane it faced then. */
    let markWorking = false;
    let markPlane: Plane | null = null;
    const update = (state: AppState): void => {
      const { model, mount, busy } = state;
      const step = marking(state) ? 'mark' : services.step(state);
      // B3b: the hole marks, and the connectors at full orange over the board, while the picked layout is edited.
      const marks = marksOn(step) && mount ? services.holes(state) : null;
      const opened = holes.set(marks);
      connectors.setOnTop(marks !== null);
      const was = framed;
      framed = step;
      const fresh = model !== shown && (model === null || model.mesh !== shown?.mesh); // show() refits it
      const turned = modelViewOn(step, mount) && model !== null && (model.mesh !== shown?.mesh || busy === null) && turnTo(MODEL_VIEW);
      // A new model, or the step closed (Use this side, a busy state) without a pointer event: the hover goes. The
      // marking card shows none: one on screen as it opens (the pointer resting on the part) goes too.
      if (model !== shown || (hovered && (step === 'mark' || !canPick(store.get())))) {
        hovered = null;
        outline.setHover(null, null);
      }
      decorate(state, step);
      show(model);
      const want = cameraFor(state, step);
      // The marking card is framed again for another plane it faces, by value: one with the same normal has the same
      // axes. The plane framed last is kept while the card faces none, so a preview asked again for the same surface
      // is not a new framing.
      const plane = step === 'mark' ? faced(state) : null;
      const moved = plane !== null && !(plane.d === markPlane?.d && plane.n.every((x, k) => x === markPlane?.n[k]));
      if (plane || step !== 'mark') markPlane = plane;
      const refit = turned || (want !== null && turnTo(want)) || moved;
      if (marks && (refit || opened || fresh)) {
        // The edit view has its own fit: the part plus one hole of margin, or nearer where touch targets need it.
        fitHoles(marks);
        holesPending = true;
      } else if (refit || (opened && !marks)) {
        if (shown && !(turned && fresh)) fit(shown);
      } else if ((step === 'size') !== (was === 'size') && shown && !fresh) {
        // The size question opened or was answered with the view's axes unchanged (no frame yet): framed again.
        fit(shown);
      } else if (newPreview && shown && !marks && !inView([...connectors.corners(), ...example.corners()])) {
        // Another card, or a pose's example, keeps the camera, unless its connectors would be out of the view.
        fit(shown);
      }
      // Hangs, newly framed or with a new example: clear of the legend before it is drawn. Under a phone's sheet, the
      // comparison's part and the card in view's connectors at every update: the sheet is laid out only after it.
      if (exampleOn(step) && (refit || fresh || newPreview)) clearPending = true;
      // The marking card: clear of its bar at each framing, and each time its work ends.
      const working = step === 'mark' && state.removal?.working != null;
      if (step === 'mark' && (refit || (markWorking && !working))) clearPending = true;
      markWorking = working;
      if (step === 'other' && !marks) sheetPending = true;
      newPreview = false;
      request();
    };
    const setFront = (next: boolean): void => {
      const state = store.get();
      // Side and Hangs have their own views and no toggle.
      if (!state.mount || !state.back?.confirmed || services.step(state) !== 'other') return;
      front = next;
      frontFor = state.mount;
      turnTo(viewOf(state.mount.frame, !front));
      if (shown) fit(shown);
      // The comparison under a phone's sheet: the part kept clear of it again after the fit (GF18).
      sheetPending = true;
      request();
    };

    // Hover previews what a click would choose: the support plane of the hit face's normal and its contact (MVP2).
    let hovered: Vec3 | null = null;
    const hover = (hit: PickHit | null): void => {
      // The marking card shows nothing on hover.
      if (framed === 'mark') return;
      const model = shown;
      const n = hit && model ? services.triNormal(model.mesh, hit.tri) : null;
      const included = model ? model.bodies.reduce((sum, b) => sum + (b.included ? b.triCount : 0), 0) : 0;
      if (!model || !n || included > HOVER_MAX_TRIS) {
        if (hovered) outline.setHover(null, null);
        hovered = null;
        return request();
      }
      if (hovered && n.every((x, k) => x === hovered?.[k])) return;
      hovered = n;
      outline.setHover(model.mesh, { tris: services.contactTriangles(model.mesh, model.bodies, services.supportPlane(model.mesh, model.bodies, n)), n });
      request();
    };
    undo.push(
      attachPicking(canvas, camera, {
        enabled: () => canPick(store.get()),
        ray: (o, d) => {
          // The marking card's hover asks no ray.
          if (framed === 'mark') return Promise.resolve(null);
          // An answer for a model no longer shown is dropped.
          const asked = shown;
          return services.ray(o, d).then((hit) => (shown === asked ? hit : null));
        },
        pick: (o, d) => (framed === 'mark' ? services.markAt?.(o, d) : services.pickAt(o, d)),
        hover,
      }),
    );
    canvas.dataset.cameraUp = view.up.join(',');
    update(store.get());
    undo.push(store.subscribe(update));
    // The pointed-at side and Hangs' example change without a store update.
    undo.push(services.watch(() => update(store.get())));
    return { dispose, setFront };
  } catch (e) {
    dispose();
    throw e;
  }
}
