// Core types (DESIGN §4.3). The placement types are in src/systems/types.ts.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** Length 16, column-major (m[12..14] = translation), acting on column vectors: p' = M · [p; 1] (§5). */
export type Mat4 = Float64Array;
export type Unit = 'mm' | 'cm' | 'm' | 'inch' | 'micron' | 'foot';

export interface TriMesh {
  positions: Float32Array; // xyz per vertex, mm, model frame
  indices: Uint32Array; // 3 per triangle, CCW seen from outside
  bodyOfTri?: Uint16Array; // index into ModelData.bodies
  faceOfTri?: Uint32Array; // B-rep face id (STEP/IGES/BREP only)
}

export interface Body {
  name: string;
  triStart: number;
  triCount: number;
  solid: boolean;
  included: boolean;
}

export interface RepairReport {
  welded: number;
  degenerate: number;
  duplicate: number;
  flipped: number;
  openEdges: number;
  nonManifoldEdges: number;
  holesFilled: number;
  nanDropped: number;
}

export interface UnitSuggestion {
  unit: Unit;
  scaleToMm: number;
  resultingMaxExtent: number;
  alternatives: Unit[];
}

/** The render proxy of a model over PROXY_ABOVE triangles (§6.3): drawn in place of the mesh. */
export interface Proxy {
  positions: Float32Array; // model frame, mm, as the mesh's
  indices: Uint32Array; // into positions; no full-mesh triangle id survives
  /** One per body of the model, in body order: its run of proxy triangles, possibly empty. */
  ranges: { triStart: number; triCount: number }[];
}

export interface ModelData {
  mesh: TriMesh;
  bodies: Body[];
  format: 'stl' | 'obj' | 'ply' | 'glb' | '3mf' | 'step' | 'iges' | 'brep';
  unit: { declared: Unit | null; applied: Unit; scaleToMm: number; suggestion: UnitSuggestion | null };
  bbox: { min: Vec3; max: Vec3 };
  volume: number | null; // null when no body is solid
  comM: Vec3;
  report: RepairReport;
  /** Null at or below PROXY_ABOVE triangles. */
  proxy: Proxy | null;
  /** Set once session.removeMount has cut old connectors off (§8.3): the indices of the bodies that were cut, and
   *  the plane of the last cut, at the positions' unit (session.setUnit scales its `d` with them). It is on the model
   *  so that a worker replayed from the model gives the same first side (§6.6). `down`: the way the removed connectors'
   *  lips hung, unit, in the plane; absent when the cut carried none. A direction: `session.setUnit` leaves it. */
  removed?: { bodies: number[]; plane: Plane; down?: Vec3 };
}

/** n unit, outward from the part; points on the plane satisfy n·p = d. */
export interface Plane {
  n: Vec3;
  d: number;
}

/**
 * A flat surface the user marks as carrying the part's old connectors (§8.3): its plane through the wall's highest
 * point, the wall's area (mm²) and how far the included bodies stand out of it (mm).
 */
export interface MarkedSurface {
  plane: Plane;
  area: number;
  depth: number;
}

/** The mount frame W and the model frame M of §5: p_W = T_WM · p_M. */
export interface Frame {
  T_WM: Mat4;
  T_MW: Mat4;
  planeM: Plane;
  upM: Vec3;
  originM: Vec3;
}

/** An axis-aligned rectangle in the mount frame's XZ plane, mm. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** w × h cells of side `cell`, row-major; cell (i, j) covers [x0 + i·cell, x0 + (i + 1)·cell) × [z0 + j·cell, z0 + (j + 1)·cell). */
export interface Mask2D {
  x0: number;
  z0: number;
  cell: number;
  w: number;
  h: number;
  data: Uint8Array;
}

/** The terms of S_back (§6.6). */
export type BackTerm = 'a' | 'h' | 'dth' | 'c' | 'f' | 'bed' | 'openMul' | 'bedMul';

/** A back-face candidate (§6.6). L3a's candidates are hull support planes; plane groups (L3b) and a picked face (L3c) follow. */
export interface BackCandidate {
  source: 'region' | 'hull' | 'picked';
  groupId: number | null;
  plane: Plane;
  score: number;
  terms: Record<BackTerm, number>;
  fit: 0 | 1 | 2 | 3;
  /** mm², at the applied unit. */
  contactArea: number;
  /** The index in the returned list of the equally scored opposite face, if any. */
  twinOf: number | null;
  /** fit == 0: the contact cannot take one support (§6.13). */
  padSuggested: boolean;
  /** The two terms with the largest weighted contributions, the larger first. */
  reasons: BackTerm[];
  /** The opening this row's reading keeps up (§6.6); absent on every row when the part has no opening. */
  seat?: Seat;
  /** Only on the first row, and only after a removal (§6.6): this side lies on the plane the old connectors were cut
   *  at and was moved first for it; the number is the place the analysis itself gave it (0: it was first anyway). */
  cut?: number;
}

/**
 * What the opening analysis says of a back candidate (§6.6). `opening` is the unit direction, model frame, the cavity
 * opens along and this row keeps up: the part's first opening on its walls and on its bottom, another opening on that
 * opening's row. `sure` is the list's, the same on every row: false when skadify cannot tell (two openings, a deep box
 * lying down, a dish whose walls take no connector), and then nothing is suggested. `wall` is true on a wall of
 * `opening`: hung by it, the opening faces up.
 */
export interface Seat {
  opening: Vec3;
  sure: boolean;
  wall: boolean;
}

/** The terms of S_up (§6.7). */
export type UpTerm = 'gOpen' | 'gPrior' | 'gLow' | 'gWide';

/** An up candidate (§6.7): a unit vector in the back plane, model frame. */
export interface UpCandidate {
  u: Vec3;
  score: number;
  terms: Record<UpTerm, number>;
}

/** The mount context session.setFrame builds (§6.7). Masks and rectangles are in the mount frame's XZ plane. */
export interface MountContext {
  frame: Frame;
  /** 1 where the part touches the back plane. */
  contact: Mask2D;
  /** The projection of everything in front of the board (y_W ≤ behindDist), on the contact's grid. */
  silhouette: Mask2D;
  /** Closed loops of (x, z) pairs, display only. MVP1: the contact rectangle. */
  contactOutline: Float32Array[];
  comW: Vec3;
  volume: number | null;
  /** The included vertices' extents in W: x, z, and depth along −y. */
  size: { w: number; h: number; depth: number };
  contactRect: Rect;
  /** planeM.n within BED_DEG of −Z_M. */
  backIsBedFace: boolean;
  /**
   * The print bed as the file stands (§6.8 step 2): every included vertex v has down · v ≤ level, so `level` is the
   * included bodies' lowest point along `down` (−Z_M). Null when the back is the bed face: Auto turns that part (§6.12).
   */
  bed: { down: Vec3; level: number } | null;
  /** False until L7's pad. */
  padApplied: boolean;
}

/** A warning attached to a result (§4.3): a code the UI words, and its numbers. */
export interface Warning {
  code: string;
  severity: 'info' | 'warn';
  detail?: Record<string, number | string>;
}
