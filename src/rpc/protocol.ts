// Messages between the main thread and a worker, the ops each worker serves, and the error
// type that crosses between them (DESIGN §4.4, §4.5).
import type { BackCandidate, MarkedSurface, ModelData, MountContext, Plane, TriMesh, Unit, UpCandidate, Vec3 } from '../geom/types';
import type { Placement, PlaceRequest, SuggestResult } from '../systems/types';
import type { BuildRequest, BuildSummary } from '../build/apply';
import type { CouponRequest } from '../build/coupon';
import type { Orientation } from '../export/orient';
import type { CheckOptions, PlacementCheck } from '../placement/check';

export type StageName =
  | 'read' | 'parse' | 'tessellate' | 'weld' | 'repair' | 'solid' | 'proxy' | 'segment' | 'cavity' | 'candidates'
  | 'up' | 'frame' | 'detect' | 'place' | 'connectors' | 'boolean' | 'verify' | 'encode'
  | 'update'; // a session op that changes the model main holds

export type ErrorCode =
  | 'cancelled' | 'unsupported-format' | 'f3d-archive' | 'compressed-glb' | 'parse-failed' | 'empty-model'
  | 'too-large' | 'out-of-memory' | 'cad-import-failed' | 'threemf-required-extension'
  | 'not-solid' | 'boolean-failed' | 'connector-detached' | 'no-back-face' | 'no-valid-placement'
  | 'removal-failed' | 'wasm-init-failed' | 'internal';

export interface AppErrorJSON {
  code: ErrorCode;
  message: string;
  detail?: Record<string, number | string>;
  recoverable: boolean;
  /** The worker's WASM instance is unusable; the client replaces the worker. Never reaches the UI. */
  fatal?: boolean;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail: Record<string, number | string> | undefined;
  readonly recoverable: boolean;

  constructor(code: ErrorCode, message: string, options: { detail?: Record<string, number | string>; recoverable?: boolean } = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.detail = options.detail;
    this.recoverable = options.recoverable ?? true;
  }

  static fromJSON({ code, message, detail, recoverable }: AppErrorJSON): AppError {
    return new AppError(code, message, { detail, recoverable });
  }

  toJSON(): AppErrorJSON {
    return { code: this.code, message: this.message, detail: this.detail, recoverable: this.recoverable };
  }
}

export type Req = { id: number; op: string; args: unknown } | { id: number; cancel: true };

export type Res =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: AppErrorJSON }
  | { id: number; progress: { stage: StageName; frac: number | null } };

export type OpName<Ops> = keyof Ops & string;
export type OpArgs<Ops, K extends keyof Ops> = Ops[K] extends (args: infer A) => unknown ? A : never;
export type OpResult<Ops, K extends keyof Ops> = Ops[K] extends (args: never) => infer R ? R : never;

/** What session.setBodies returns: the fields a body toggle changes. The mesh stays in main, unsent. */
export type BodiesPatch = Pick<ModelData, 'bodies' | 'volume' | 'comM'>;

/**
 * What analyze.back returns (§6.6): the top candidates, best first, and the confidence in the first. With an opening
 * every candidate carries `seat`, the order is the seat's (walls of the opening, then the other readings) and the
 * confidence is 1 when `seat.sure`, else 0.
 */
export interface BackResult {
  /** Empty when the included bodies span no volume: not an error (§4.5). */
  candidates: BackCandidate[];
  confidence: number;
}

/** What analyze.up returns (§6.7): the four candidates, best first, and the confidence in the first. */
export interface UpResult {
  candidates: UpCandidate[];
  confidence: number;
  /** True when candidate 0 is the opening's projection on the plane (§6.7): first by construction, confidence 1. */
  opening?: true;
}

/** The frame a place op means: the plane and up of main's mount. The session refuses an op whose frame is not its own. */
export interface FrameRef {
  plane: Plane;
  upM: Vec3;
}

/**
 * What build.preview returns: every piece of the placement, seated, in M. `removed` stays null: removing the
 * connectors a part already has is a session op (build.removal previews it, session.removeMount does it; §8.3).
 */
export interface PreviewResult {
  connectors: TriMesh;
  removed: null;
}

/**
 * Why a cut is refused (§8.3): nothing sticks out of the surface; a body the cut crosses has gaps; the cut would go
 * through the part itself; it would leave a body in separate pieces; it would take a whole body.
 */
export type RemovalBlock = 'nothing' | 'not-solid' | 'too-much' | 'splits' | 'removes-body';

/**
 * What build.removal returns (§8.3): the solid a cut at `plane` would take off, in M, the number of pieces it is in
 * and how far they stand out of the plane (mm); or why the cut is refused, with `removed` null and `pieces` 0.
 */
export interface RemovalPreview {
  plane: Plane;
  removed: TriMesh | null;
  pieces: number;
  depth: number;
  blocked: RemovalBlock | null;
}

/**
 * What analyze.mounts returns (§8.1): the wall a part's own Skadis-style connectors stand on, found without being
 * shown. Only a finding: nothing is cut or selected by it, and the preview (build.removal) stays the cut's own count.
 */
export interface FoundMount {
  /** The wall, as analyze.surfaceAt fits it: the plane the card previews and cuts at. */
  surface: MarkedSurface;
  /** §8.1's evidence table. Both are shown and asked about the same way (§8.4); the tier decides which find leads. */
  tier: 'sure' | 'maybe';
  /** The evidence table's value: 0.90, 0.80, 0.75 or 0.60; 0.70 for hooks by themselves, a `maybe` (§8.1 step 7b). */
  confidence: number;
  /** Pieces of slot width that sit together on one Skadis lattice, with them the tabs skadify builds under the plain
   *  band beside its own hook (§8.1 step 5b); or, where no such set is sure on any wall, the hooks that stand on one
   *  wall by themselves, one or more. */
  matched: number;
  /** Other pieces standing on the same wall. A cut there takes them too. */
  others: number;
  /** The way down on the board as the matched pieces' lips hang: unit, in M, in `surface.plane`. Null when no
   *  matched piece has a lip to one side, or when two of them disagree. Null on a `maybe` set on the lattice; a `maybe`
   *  of hooks by themselves always has one. */
  down: Vec3 | null;
}

/** One Multiconnect slot found cut into a wall (§8.1). */
export interface RecessSlot {
  /** On the wall plane: the round top's centre (the seat) when `up`, else the floor's centre. M, mm. */
  at: Vec3;
  /** Unit, in the wall plane, along the slot; towards the round top when `up`. The way up of the part as it hung, when `up`. */
  axis: Vec3;
  /** One end is the round top and the other is not: the slot has a way up. */
  up: boolean;
  /** The floor's width over the template's. */
  scale: number;
  /** The floor's length (mm). */
  length: number;
  /** The slot runs out of the part's edge at its lower end. */
  open: boolean;
}

/**
 * What analyze.recesses returns (§8.1): the wall Multiconnect slots are cut into, found without being shown. Only a
 * finding: nothing is filled, cut or selected by it.
 */
export interface FoundRecess {
  kind: 'slot';
  /** The wall, as analyze.surfaceAt fits it. */
  surface: MarkedSurface;
  tier: 'sure';
  confidence: 0.9;
  slots: RecessSlot[];
  /** The board pitch every pair of parallel slots fits (mm); null with one slot, or when none or both fit. */
  pitch: number | null;
  /** Floors at a slot's depth on this wall that are not slots. */
  others: number;
  /** The surface behind `surface`, as analyze.surfaceAt fits it, at which the existing cut (build.removal) would take
   *  off what stands in front of it, the slotted wall with it: the nearest flat level more than a slot's depth behind,
   *  kept only where the cut takes it: none of the cut's rules that can be read of the raw mesh refuses there, its cap
   *  rule not counted where what stands in front stands wholly on the level (the back of a found plate, where the cut
   *  does not ask it; §8.3 rule 5). Null when there is no such level or the cut would refuse (§8.1). It does not say
   *  the slots are in a plate added to the part: a thick section of the part itself in front of a larger face answers
   *  one too. `surface.plane.d − standsOn.plane.d` is how thick what comes off is at the slots; `standsOn.depth` is
   *  how far anything stands out of it. */
  standsOn: MarkedSurface | null;
}

/** What analyze.existing returns (§8.1): each find's own answer, from one pass over the part. */
export interface FoundExisting {
  mount: FoundMount | null;
  recess: FoundRecess | null;
}

/** What export.encode makes of the build `build` describes, on the session's mount, which must be `frame`'s (§10). */
export interface ExportRequest {
  frame: FrameRef;
  build: BuildRequest;
  format: '3mf-merged' | 'stl';
  /** 'auto' resolves to the build's default (§6.12). */
  orientation: 'auto' | Orientation;
  /** The input's file name; the download is named from it (§10.2). */
  baseName: string;
}

/** One download: one click never triggers two (§10.1). */
export interface ExportFile {
  bytes: Uint8Array<ArrayBuffer>;
  fileName: string;
  mime: string;
}

/** What pick.ray answers (§4.4, §9.4): the first included triangle the ray hits, a full-mesh id, and the hit point. */
export interface PickHit {
  tri: number;
  pointM: Vec3;
  /** L3b's plane group; null until then. */
  groupId: number | null;
}

/** Ops of the geometry worker. Later landings add the other session ops and the analysis and build ops. */
export interface GeomOps {
  /** Reads a file (transferred in), or takes a model main holds (replay, resync), as the session. */
  'session.load': (a: { file: ArrayBuffer; name: string } | { model: ModelData }) => ModelData;
  /** Applies a unit: the positions rescaled from those the session was loaded with. */
  'session.setUnit': (a: { unit: Unit }) => ModelData;
  /** Sets each body's `included` flag; at least one must be true. */
  'session.setBodies': (a: { included: boolean[] }) => BodiesPatch;
  /** The back-face candidates of the session's model, at its applied unit, over its included bodies. Changes nothing. */
  'analyze.back': (a: Record<string, never>) => BackResult;
  /** The up candidates for back plane `plane` (§6.7), over the session's included bodies. Changes nothing. */
  'analyze.up': (a: { plane: Plane }) => UpResult;
  /** Builds the mount context of `plane` and `upM` and keeps it in the session; `pad` is null until L7. */
  'session.setFrame': (a: { plane: Plane; upM: Vec3; pad: null }) => MountContext;
  /** §6.8's suggestions on the session's mount, which must be `frame`'s. Changes nothing. */
  'place.suggest': (a: PlaceRequest & { frame: FrameRef }) => SuggestResult;
  /** How each item of `placement` sits on the session's mount, which must be `frame`'s (placement/check.ts). Changes nothing. */
  'place.check': (a: { frame: FrameRef; placement: Placement } & CheckOptions) => PlacementCheck;
  /** The pieces of `placement` on the session's mount, which must be `frame`'s, as one mesh in M. Changes nothing. */
  'build.preview': (a: { frame: FrameRef; placement: Placement }) => PreviewResult;
  /** Builds `build` on the session's mount, which must be `frame`'s, and keeps the result for export.encode (§6.11). */
  'build.apply': (a: { frame: FrameRef; build: BuildRequest }) => BuildSummary;
  /** The file of the build `a.build` names: the kept one when it is, else built first. */
  'export.encode': (a: ExportRequest) => ExportFile;
  /** A fit-test coupon set as a 3MF in print orientation (§7.7). Reads no session state. */
  'coupon.build': (a: CouponRequest) => ExportFile;
  /** The first included triangle along the ray, in the model frame; null for a miss. Changes nothing. */
  'pick.ray': (a: { originM: Vec3; dirM: Vec3 }) => PickHit | null;
  /** The back-face candidate of picked triangle `tri` (§6.6): its normal's support plane, scored. Changes nothing. */
  'analyze.planeAt': (a: { tri: number; pointM: Vec3 }) => BackCandidate;
  /** The flat surfaces of the included bodies with something sticking out of them, likeliest first (§8.3). Changes nothing. */
  'analyze.surfaces': (a: Record<string, never>) => MarkedSurface[];
  /** The flat surface picked triangle `tri` lies on (§8.3); null when it lies on none. Changes nothing. */
  'analyze.surfaceAt': (a: { tri: number }) => MarkedSurface | null;
  /** The wall the included bodies' own Skadis-style connectors stand on (§8.1); null when none is found. Changes nothing. */
  'analyze.mounts': (a: Record<string, never>) => FoundMount | null;
  /** The wall the included bodies have Multiconnect slots cut into (§8.1); null when none is found. Changes nothing. */
  'analyze.recesses': (a: Record<string, never>) => FoundRecess | null;
  /** Both of those finds in one call (§8.1): analyze.mounts' answer and analyze.recesses'. Changes nothing. */
  'analyze.existing': (a: Record<string, never>) => FoundExisting;
  /** What a cut at `plane` would take off the included bodies, or why it is refused (§8.3). Changes nothing. */
  'build.removal': (a: { plane: Plane }) => RemovalPreview;
  /** Cuts off what stands past `plane` and replaces the session's model with the result (§8.3). */
  'session.removeMount': (a: { plane: Plane; down?: Vec3 | null }) => ModelData;
  'probe.network': (a: Record<string, never>) => { fetchBlocked: boolean };
  'smoke.manifold': (a: Record<string, never>) => { volume: number };
}
