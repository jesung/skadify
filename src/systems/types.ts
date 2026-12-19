// The registry's types (DESIGN §7.1) and the placement types (§6.8). Systems are plain data and pure functions; the
// manifold API is passed in, never imported here, so the main thread can import the registry without the WASM chunk.
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Mat4, MountContext, Rect, Vec2, Vec3, Warning } from '../geom/types';

export type ManifoldApi = ManifoldToplevel;

/** Sites t + i·a + j·b, t in [0, domain.x) × [0, domain.z); or no sites (strips, L7). */
export type Lattice = { kind: 'points'; a: Vec2; b: Vec2; domain: Vec2 } | { kind: 'rail' };
export type Evidence = 'a' | 'b' | 'c' | 'd' | 'original';

export interface ParamDef {
  key: string;
  label: string;
  unit: 'mm' | 'deg' | 'x';
  default: number;
  min: number;
  max: number;
  step: number;
  evidence: Evidence;
  cite: string;
  group: 'main' | 'fit' | 'advanced';
  /** A per-side clearance used as clearance + fitXy (§7.1 "Printer fit"). */
  fitScaled?: boolean;
  /** 'model': derived from the current model, never persisted or shared. */
  scope: 'shareable' | 'model';
}

export type Params = Record<string, number>;
export type AttachMode = 'fused' | 'insert' | 'cut' | 'backer';
export type Side = 'down' | 'up' | 'left' | 'right';
export type Role = 'primary' | 'secondary';

/** Everything a connector may know about where it sits. */
export interface SiteCtx {
  /** The site (x, z) in W. */
  sW: Vec2;
  /** From sW along ∓z / ∓x to the first unset contact cell; computed on first read. */
  readonly edgeDist: Record<Side, number>;
  /** The same on the silhouette mask; computed on first read. */
  readonly silhouetteDist: Record<Side, number>;
  /** §6.7, W coordinates; NaN until L4a2 builds it. */
  thickness(x: number, z: number): number;
  /** y_W of the board front for this placement (0, or the backer thickness). */
  standoff: number;
}

export interface Footprint {
  /** In S, on the back plane. */
  rect: Rect;
  /** Edges allowed to end on the contact edge. */
  open?: Side[];
}

export interface RoleDef {
  role: Role;
  /** The piece's name: 'hook', 'tab'. */
  id: string;
  label: string;
  footprint(p: Params, attach: AttachMode, site: SiteCtx): Footprint;
  requiredDepth(p: Params, attach: AttachMode, site: SiteCtx): number;
  /**
   * Points in S whose convex hull holds the piece's printed-on (`add`) material, empty when the attach adds none: the
   * search keeps them above the print bed (§6.8 step 2).
   */
  hullPoints(p: Params, attach: AttachMode): Vec3[];
}

export interface PatternDef {
  id: string;
  label: string;
  primary: 1 | 2 | 3;
  secondary: 0 | 1 | 2;
  stability: 1 | 2 | 3;
  minWidth: number;
  /** Offered only when no other pattern fills; with styles, only when no other pattern of its style does. */
  lastResort?: boolean;
  /** The connector's style this pattern belongs to (§6.8 step 5: one card per style). */
  style?: string;
  /**
   * Primaries in a lower row under the `primary` top ones (§6.8 step 3, styles; `secondary` is then 0): 1 or 2 in one
   * row, nested with the top row; 'all', the top ones' own columns in every row that holds them within `maxRowSpan`
   * (at least 3 rows).
   */
  below?: 1 | 2 | 'all';
}

/** A layout style (§6.8 step 5): the cards show the best placement of each, in the order the connector lists them. */
export interface StyleDef {
  id: string;
  label: string;
  /** One line on what the style is good for. */
  line: string;
}

export interface PlacementRules {
  min: number;
  max: number;
  recommended: { min: number; max: number };
  minRowGap: number;
  maxSpacing: number;
  maxSecondaryOffset: number;
  /** How far below the top row a lower row of primaries may lie (pitch tolerance, §6.8 step 3). */
  maxRowSpan?: number;
  /** Every item shares one row (§7.3's backer plate); the hand-edit check marks the others `off-row`. */
  oneRow?: boolean;
}

/** A pose of the rigid part relative to its seated pose: tilt about X through pivot (y, z), then translate (0, dy, dz). */
export interface InstallPose {
  dy: number;
  dz: number;
  tiltDeg: number;
  pivot: Vec2;
}

export interface DetectTemplate {
  kind: 'protrusion' | 'recess';
  measures: { key: string; lo: number; hi: number; sigma: number }[];
}

export interface ConnectorSolids {
  add?: Manifold;
  cut?: Manifold;
  loose?: { name: string; solid: Manifold; printRotation: Mat4 }[];
}

export interface ConnectorDef {
  id: string;
  name: string;
  status: 'stable' | 'beta' | 'planned';
  /** Modes this connector supports. */
  attach: AttachMode[];
  /** Preference order for attach 'auto' (§6.8 step 6), only modes in `attach`. */
  autoAttach(ctx: MountContext): AttachMode[];
  roles: RoleDef[];
  patterns: PatternDef[];
  /** Layout styles, in card order (§6.8 step 5); without them the cards are the top suggestions by score. */
  styles?: StyleDef[];
  /**
   * The slot above a seated primary that a lock plug fills (§6.8 step 2): `zone`, in S about the site, is read on the
   * silhouette, and at least `minFree` of its height must be free below its top. Every card's top hooks are measured
   * (`Suggestion.lockFree`), and a hand edit of a card with room is rechecked (placement/check.ts).
   */
  lock?: { zone(p: Params): Rect; minFree(p: Params): number };
  rules: PlacementRules;
  params: ParamDef[];
  printRule: 'profile-flat' | 'any';
  printAdvice: string;
  /** Needed behind the board front. */
  rearDepth(p: Params): number;
  /**
   * The y_W of the board front for a placement in `attach` (§5's T_WS, §6.8 `standoff`): the backer plate's thickness
   * (§7.3); 0 when absent.
   */
  standoff?(p: Params, attach: AttachMode): number;
  /** 'profile-flat' only: the W axis vertical on the bed (§6.12). */
  profileNormal?: 'x' | 'z';
  /** The params with every constraint applied, and the keys it changed (§7.2.1 "values clamp; the tip says why"). */
  constrain(p: Params): { params: Params; clamped: string[] };
  /** In S. */
  build(m: ManifoldApi, p: Params, role: Role, attach: AttachMode, site: SiteCtx): ConnectorSolids;
  /** In W: per-placement solids (§7.3's backer plate, its slots cut); `build` then adds nothing per item. */
  buildShared?(m: ManifoldApi, p: Params, placement: Placement, ctx: MountContext): ConnectorSolids;
  /** Last pose = seated. */
  install(p: Params): InstallPose[];
  /** Pieces that must deflect on the install path (the clip's plug, L5b). */
  flexRoles?: Role[];
  detect?: DetectTemplate[];
}

export interface BoardVisual {
  thickness: number;
  hole: 'stadium' | 'round' | 'head' | 'none';
  /** The connector's hole: the size rule (app/sizeRule.ts), the seat (viewer/seat.ts) and the view's hole read these. */
  holeW: number;
  holeH: number;
  sizes: { label: string; w: number; h: number }[];
  /**
   * The board's own opening as the 3D view draws it, centred on each lattice site, where it is not the connector's
   * hole (owner decision 43): drawing only. `size` is across flats (octagon) or the side (square), `round` the
   * square's corner radius, `small` the diameter of a small hole at the middle of every four sites.
   */
  opening?: BoardOpening;
}

export interface BoardOpening {
  shape: 'octagon' | 'square';
  size: number;
  round?: number;
  small?: number;
}

export interface MountSystem {
  id: string;
  name: string;
  status: 'stable' | 'beta' | 'planned';
  attribution: string;
  lattice: Lattice;
  board: BoardVisual;
  params: ParamDef[];
  connectors: ConnectorDef[];
}

// §6.8. Only point placements until L7's rails.

export interface PlacedItem {
  /** Lattice indices (i, j). */
  site: Vec2;
  role: Role;
  /** The user placed or moved it (placement/edit.ts): an automatic search or re-run never moves or removes it. */
  user?: true;
}

export interface PointPlacement {
  kind: 'points';
  systemId: string;
  connectorId: string;
  attach: AttachMode;
  params: Params;
  standoff: number;
  /** The lattice offset in W, mm. */
  t: Vec2;
  items: PlacedItem[];
}

export type Placement = PointPlacement;

export interface PlaceRequest {
  systemId: string;
  connectorId: string | 'auto';
  attach: AttachMode | 'auto';
  params: Params;
}

export type PlaceTerm = 'span' | 'lever' | 'com' | 'margin' | 'sym' | 'count';

export interface Suggestion {
  id: string;
  label: string;
  patternId: string;
  /** The structural key (§6.8 step 5). */
  key: string;
  placement: Placement;
  score: number;
  terms: Record<PlaceTerm, number>;
  stability: 1 | 2 | 3;
  warnings: Warning[];
  /** The pattern's style, when the connector has styles. */
  style?: string;
  /**
   * Set on any card whose top hooks leave room for a lock plug (GF14): the smallest free length of the top primaries'
   * lock zones, mm, at least the connector's `lock.minFree`. Absent when they leave none, or without `lock`.
   */
  lockFree?: number;
}

export interface SuggestResult {
  connectorId: string;
  attach: AttachMode;
  suggestions: Suggestion[];
  failure: {
    reason: 'too-small' | 'too-thin' | 'no-contact' | 'too-low';
    detail: Record<string, number>;
    try: { connectorId?: string; attach?: AttachMode } | null;
  } | null;
}

/** One item's check (L4b's place.validate). L4a2 adds 'too-thin' and the thin-wall mark. */
export interface SiteCheck {
  item: number;
  ok: boolean;
  reason: 'outside-contact' | 'below-bed' | 'overlap' | null;
}
