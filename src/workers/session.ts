// The geometry worker's session: the model main holds, what its ops need to change it, the
// ops that set it and the analysis that reads it (DESIGN §4.2). A module of its own so that
// Node can import it; geom.worker.ts serves it.
import { backFaces, cutPlaneOf, planeAt, preferCut, type BackBasis } from '../analysis/backFace';
import { detectMounts } from '../analysis/detectMount';
import { detectExisting } from '../analysis/existing';
import { detectRecesses, type SlotTemplate } from '../analysis/recess';
import { cutRead, sameBack } from '../analysis/standsOn';
import { surfaceAt, surfaceCache, surfaces, type SurfaceCache } from '../analysis/surface';
import { cavityOf } from '../analysis/cavity';
import { seating, type SeatKept } from '../analysis/seat';
import { buildBvh, rayFirstHit, type Bvh } from '../geom/bvh';
import { mountContext } from '../analysis/mountFrame';
import { previewMesh } from '../build/preview';
import { applyBuild, buildKey, type BuildSummary, type BuiltPart } from '../build/apply';
import { couponParts } from '../build/coupon';
import { cutAt } from '../build/removeMount';
import { namedForRemoval } from '../export/changes';
import { exportTransform } from '../export/orient';
import { couponName, exportName } from '../export/naming';
import { writeStl } from '../export/stl';
import { write3mf } from '../io/threemf/write';
import { identity } from '../geom/mat4';
import { preferUp, upCandidates } from '../analysis/up';
import { adjacency, OPEN } from '../geom/adjacency';
import { isSolid, manifold } from '../geom/manifoldBridge';
import { bodyProps, combine, type BodyProps } from '../geom/massprops';
import { NO_PACE, PACE_EVERY, pacer, type Pace, type Tick } from '../geom/pace';
import { PROXY_ABOVE, renderProxy } from '../geom/proxy';
import { distanceToEdge, summedArea } from '../geom/raster';
import { repairMesh } from '../geom/repair';
import { extentOf, maxExtent, TWIN_DEG, UP_PRIOR_MIN } from '../geom/tolerances';
import { cross, dot } from '../geom/vec';
import type { Body, ModelData, MountContext, Plane, Proxy, TriMesh, Vec3 } from '../geom/types';
import { LIMITS } from '../io/limits';
import { loadModel } from '../io/load';
import { suggestUnit, UNIT_SCALE } from '../io/units';
import { suggest, type SearchInput } from '../placement/search';
import { spreadCheck } from '../build/spreadCheck';
import { namedForSpacing, spacingOf, spacingSuffix } from '../systems/spacing';
import { checkInput, checkPlacement } from '../placement/check';
import { AppError, type BackResult, type FoundRecess, type FrameRef, type GeomOps } from '../rpc/protocol';
import type { BuildRequest } from '../build/apply';
import { systemOf } from '../systems/registry';
import { MULTICONNECT_PITCHES, SLOT_HALF, SLOT_PARAMS } from '../systems/multiconnect';
import { SKADIS } from '../systems/skadis';
import type { Handlers, OpContext } from '../rpc/server';

export interface SessionState {
  /** The model main holds (structured-clone equal to the store's). */
  model: ModelData;
  /** Per body, in the order of model.bodies. */
  bodyProps: BodyProps[];
  /**
   * The positions this session was loaded with (the same array as model.mesh.positions until a
   * unit change) and their scale. A unit change rescales from these, never from the last result,
   * so within one worker session changing back restores them bit for bit. A replay or resync
   * loads the store's current model, so its positions become the base.
   */
  basePositions: Float32Array;
  baseScale: number;
  /** The proxy as loaded, scaled from as basePositions is; null when the model has none. */
  baseProxy: Proxy | null;
  /** The offset of the last removal's plane (`model.removed.plane.d`) as loaded, scaled from as basePositions is. */
  baseCutD: number | null;
  /** The last setFrame's mount context; null after every change of the model, which it was built on. */
  mount: MountContext | null;
}

export interface Session {
  load: Handlers<GeomOps>['session.load'];
  setUnit: Handlers<GeomOps>['session.setUnit'];
  setBodies: Handlers<GeomOps>['session.setBodies'];
  back: Handlers<GeomOps>['analyze.back'];
  up: Handlers<GeomOps>['analyze.up'];
  setFrame: Handlers<GeomOps>['session.setFrame'];
  suggest: Handlers<GeomOps>['place.suggest'];
  check: Handlers<GeomOps>['place.check'];
  preview: Handlers<GeomOps>['build.preview'];
  apply: Handlers<GeomOps>['build.apply'];
  encode: Handlers<GeomOps>['export.encode'];
  coupon: Handlers<GeomOps>['coupon.build'];
  ray: Handlers<GeomOps>['pick.ray'];
  planeAt: Handlers<GeomOps>['analyze.planeAt'];
  surfaces: Handlers<GeomOps>['analyze.surfaces'];
  surfaceAt: Handlers<GeomOps>['analyze.surfaceAt'];
  mounts: Handlers<GeomOps>['analyze.mounts'];
  recesses: Handlers<GeomOps>['analyze.recesses'];
  existing: Handlers<GeomOps>['analyze.existing'];
  removal: Handlers<GeomOps>['build.removal'];
  removeMount: Handlers<GeomOps>['session.removeMount'];
  /** The model main holds: state()?.model ?? null. */
  current(): ModelData | null;
  state(): Readonly<SessionState> | null;
}

/** analyze.up's plane is one of analyze.back's rows: normals within TWIN_DEG and offsets within 0.05 mm (app/side.ts's
 *  `samePlane`, which main compares sides by). */
const SAME_SIDE_COS = Math.cos((TWIN_DEG * Math.PI) / 180);
const SAME_SIDE_OFFSET = 0.05;
/** §8.3: a cut's normal is unit when its length is within this of 1. */
const UNIT_EPS = 1e-6;

const noModel = (): AppError => new AppError('internal', 'No model is loaded.');
/** The picked triangle must be one the analysis reads (§6.3): a full-mesh id, a whole number, in an included body. */
function includedTri(bodies: readonly Body[], tri: number): void {
  if (!Number.isInteger(tri) || !bodies.some((b) => b.included && tri >= b.triStart && tri < b.triStart + b.triCount)) {
    throw new AppError('internal', 'The picked triangle is not in an included body.', { detail: { tri } });
  }
}
/** §8.3: the plane of a cut is one analyze.surfaces or analyze.surfaceAt answered, n unit and d finite. A longer n
 *  would scale every length the cut compares along it, and a NaN reads as nothing standing out. */
function cutPlane({ n, d }: Plane): void {
  if (!(Math.abs(Math.hypot(n[0], n[1], n[2]) - 1) <= UNIT_EPS) || !Number.isFinite(d)) {
    throw new AppError('internal', 'The plane of a cut has no unit normal or no offset.', { detail: { n: String(n), d } });
  }
}

/** §6.7: the lips a cut at `plane` carries, as the model keeps them: `down`'s part in the plane, unit. Null when it is
 *  not three finite numbers of unit length, or has no part in the plane longer than UP_PRIOR_MIN: such a `down` is
 *  ignored, and the cut is what was asked. */
function lipsOn({ n }: Plane, down: Vec3 | null | undefined): Vec3 | null {
  if (!Array.isArray(down) || down.length !== 3 || !down.every((x) => Number.isFinite(x)) || !(Math.abs(Math.hypot(...down) - 1) <= UNIT_EPS)) return null;
  const k = dot(down, n);
  const p: Vec3 = [down[0] - k * n[0], down[1] - k * n[1], down[2] - k * n[2]];
  const len = Math.hypot(...p);
  return len > UP_PRIOR_MIN ? [p[0] / len + 0, p[1] / len + 0, p[2] / len + 0] : null;
}

const sameVec = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, k) => Object.is(x, b[k]));

/** The session's mount when it is the one `frame` names: a structured clone keeps every number bit-exact. */
function mountFor(state: SessionState | null, frame: FrameRef): MountContext {
  if (!state) throw noModel();
  const mount = state.mount;
  if (!mount) throw new AppError('internal', 'No mount frame is set.');
  const { planeM, upM } = mount.frame;
  if (!sameVec(planeM.n, frame.plane.n) || !Object.is(planeM.d, frame.plane.d) || !sameVec(upM, frame.upM)) {
    throw new AppError('internal', 'The mount frame has changed.');
  }
  return mount;
}
/** extentOf's diag, from the bbox it gave. */
const diagOf = ({ min, max }: ModelData['bbox']): number => Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
const loadedState = (model: ModelData, bodyProps: BodyProps[]): SessionState => ({
  model,
  bodyProps,
  basePositions: model.mesh.positions,
  baseScale: model.unit.scaleToMm,
  baseProxy: model.proxy,
  baseCutD: model.removed?.plane.d ?? null,
  mount: null,
});

/** The triangles of the included bodies, in body order: what the analysis reads (§6.3). */
function includedTris(bodies: readonly Body[]): Uint32Array {
  const ids = new Uint32Array(bodies.reduce((n, b) => n + (b.included ? b.triCount : 0), 0));
  let at = 0;
  for (const { included, triStart, triCount } of bodies) if (included) for (let t = triStart; t < triStart + triCount; t++) ids[at++] = t;
  return ids;
}

/** `base` × r, rounded to float32 on store; `base` itself when r is 1. */
async function scaledFrom(base: Float32Array, r: number, pace: Pace): Promise<Float32Array> {
  if (r === 1) return base;
  const out = new Float32Array(base.length);
  for (let i = 0; i < base.length; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    out[i] = (base[i] ?? 0) * r;
  }
  return out;
}

/**
 * state() is null until a load succeeds. Each op builds its new state completely, calls
 * ctx.check() and only then assigns it, so a failed or cancelled op leaves the state as it was.
 * `pacer` is injectable so that a test can make every pace point a check (session.test's cancel sweep).
 */
export function createSession(options: { pacer?: (tick: Tick) => Pace; proxyAbove?: number } = {}): Session {
  const paceOf = options.pacer ?? ((tick: Tick) => pacer(tick));
  const proxyAbove = options.proxyAbove ?? PROXY_ABOVE;
  let state: SessionState | null = null;
  // Per mount: the contact's summed-area table and distance field. A new frame or model replaces state.mount, so its
  // entry becomes unreachable.
  const searchCache = new WeakMap<MountContext, SearchInput>();
  const searchInput = async (mount: MountContext, pace: Pace): Promise<SearchInput> => {
    let input = searchCache.get(mount);
    if (!input) {
      input = { mount, sat: await summedArea(mount.contact, pace), dt: await distanceToEdge(mount.contact, pace) };
      searchCache.set(mount, input);
    }
    return input;
  };
  // The last build (§6.11), as meshes: valid while the session's mount is the one it was built on. Every op that
  // changes the model or the frame replaces state.mount, so none of them has to clear it.
  let built: { mount: MountContext; key: string; summary: BuildSummary; parts: BuiltPart[] } | null = null;
  const build = async (frame: FrameRef, req: BuildRequest, ctx: OpContext) => {
    const mount = mountFor(state, frame);
    const key = buildKey(req);
    if (built && built.mount === mount && built.key === key) return built;
    const { model, bodyProps: props } = state as SessionState;
    const pace = paceOf(tickOf(ctx));
    const result = await applyBuild(await manifold(), model, props, mount, req, pace, (stage) => ctx.progress(stage, null));
    // Spacing moved the connectors off the lattice the search checked: say how far, and which lost their edge margin.
    const spread = spacingOf(req.placement.params) === 0 ? null : spreadCheck(req.placement, await searchInput(mount, pace));
    ctx.check();
    built = { mount, key, ...result, ...(spread ? { summary: { ...result.summary, spread } } : {}) };
    return built;
  };
  // Kept per model object, so every load, setUnit, setBodies and removal (each a new model) drops them; not part of
  // the state, so a replay needs nothing. An op that changes the model must make a new model object: all four read by
  // it. The BVH is over the included triangles (§6.4); the basis is analyze.back's (planeAt); the seat is its opening
  // analysis (§6.6), which analyze.up reads: the cavity, the openings and, per row, the opening that row keeps up.
  let bvh: { model: ModelData; bvh: Bvh } | null = null;
  let basis: { model: ModelData; basis: BackBasis } | null = null;
  let seat: { model: ModelData; kept: SeatKept | null; rows: { plane: Plane; opening: Vec3 }[] } | null = null;
  // §8.3's fits of a model, worked out once (analysis/surface.ts's cache): by the model object, as the three above,
  // dropped where the model is replaced (33 bytes a triangle would else ride on the old model through the next
  // analysis), and weakly, so that nothing is held for a model the session has let go of.
  const surfaceCaches = new WeakMap<ModelData, SurfaceCache>();
  const fitsOf = (model: ModelData): SurfaceCache => {
    let cache = surfaceCaches.get(model);
    if (!cache) surfaceCaches.set(model, (cache = surfaceCache()));
    return cache;
  };
  // §8.3 rule 5: the back of the plate the slots of a model were found on (`standsOn`'s plane, §8.1; a copy, so that
  // nothing done to an answer changes it), or null when the find answered none: what this session's own find said, by
  // the model object, as the fits above. The cut asks it, so that no word of the page is taken for it; where the model
  // was never scanned here (a replay into a new worker, or a scan that did not finish), the find is made once for the
  // asking. A cancelled scan keeps nothing. `waived` is whether the gate answered that back only by leaving the cap
  // rule out (`cutRead`: capped there, and nothing of the part passes through): read once, at the first asking that
  // needs it. A back the cap rule lets through keeps the cap rule beside it, as before R1i.
  const plateBacks = new WeakMap<ModelData, { plane: Plane; waived?: boolean } | null>();
  const backOf = (found: FoundRecess | null): { plane: Plane } | null => {
    const plane = found?.standsOn?.plane;
    return plane ? { plane: { n: [plane.n[0], plane.n[1], plane.n[2]], d: plane.d } } : null;
  };
  const slotsOf = async (model: ModelData, pace: Pace): Promise<FoundRecess | null> => {
    const tolerance = SLOT_PARAMS[0];
    if (!tolerance) throw new AppError('internal', 'The Multiconnect slot has no tolerance.');
    const template: SlotTemplate = { half: SLOT_HALF, scale: [tolerance.min, tolerance.max], pitches: MULTICONNECT_PITCHES };
    return detectRecesses(model.mesh, includedTris(model.bodies), template, pace, { cut: { volume: model.volume, bodies: model.bodies } });
  };
  /** Whether the cap rule is left out at `plane`: it is the back of the plate this model's slots were found on, and
   *  the gate answered that back only by leaving the cap rule out. A find or a read that fails answers no, and nothing
   *  is kept of it: the cap rule then stands, as for a model with no slots, and the next asking tries again. Only a
   *  cancel passes through. */
  const atPlateBack = async (model: ModelData, plane: Plane, pace: Pace): Promise<boolean> => {
    try {
      let back = plateBacks.get(model);
      if (back === undefined) {
        back = backOf(await slotsOf(model, pace));
        plateBacks.set(model, back);
      }
      if (back === null || !sameBack(back.plane, plane, model.bbox)) return false;
      if (back.waived === undefined) {
        const read = await cutRead(model.mesh, back.plane, { volume: model.volume, bodies: model.bodies }, pace);
        back.waived = read.blocked === null && read.capped && !read.through;
      }
      return back.waived;
    } catch (e) {
      if (e instanceof AppError && e.code === 'cancelled') throw e;
      return false;
    }
  };
  const bvhOf = async (model: ModelData, pace: Pace): Promise<Bvh> => {
    if (bvh?.model !== model) bvh = { model, bvh: await buildBvh(model.mesh, pace, includedTris(model.bodies)) };
    return bvh.bvh;
  };
  const tickOf = (ctx: OpContext): Tick => async () => {
    await ctx.yield();
    ctx.check(); // a cancel that arrived before or during the work wins
  };
  // §6.6 for the session's model: the hull planes and their measures (stage 'candidates' is the caller's), then, under
  // stage 'cavity', the BVH (the build setFrame paid before the opening analysis; its cache serves setFrame and the
  // pick rays after) and the opening analysis. `keep` stores the BVH, the basis and the seat: the op calls it once its
  // last check has passed, so a cancelled op leaves the session as it was.
  const analysed = async (model: ModelData, ctx: OpContext): Promise<{ result: BackResult; seat: NonNullable<typeof seat>; keep: () => void }> => {
    const { mesh, bodies, comM } = model;
    const tris = includedTris(bodies);
    const pace = paceOf(tickOf(ctx));
    let keptBasis: BackBasis | null = null;
    let keptSeat: SeatKept | null = null;
    let tree: Bvh | null = null;
    const cavity = async (normals: Vec3[], data: Parameters<typeof cavityOf>[4]) => {
      ctx.progress('cavity', null);
      tree = bvh?.model === model ? bvh.bvh : await buildBvh(mesh, pace, tris);
      return cavityOf(mesh, tris, tree, normals, data, pace);
    };
    const result = await backFaces(mesh, tris, comM, pace, undefined, (b) => (keptBasis = b), seating(cavity, undefined, (k) => (keptSeat = k)));
    const found = { model, kept: keptSeat as SeatKept | null, rows: result.candidates.flatMap((c) => (c.seat ? [{ plane: c.plane, opening: c.seat.opening }] : [])) };
    const keep = (): void => {
      if (keptBasis) basis = { model, basis: keptBasis };
      if (tree) bvh = { model, bvh: tree };
      seat = found;
    };
    return { result, seat: found, keep };
  };
  return {
    load: async (args, ctx) => {
      if ('model' in args) {
        // Replay or resync: the solid flags and the report are taken as given.
        const { model } = args;
        const props: BodyProps[] = [];
        for (const body of model.bodies) props.push(await bodyProps(model.mesh, body, NO_PACE));
        if (state) surfaceCaches.delete(state.model);
        state = loadedState(model, props);
        return model;
      }
      ctx.progress('parse', null);
      const tick = tickOf(ctx);
      const parsed = await loadModel(new Uint8Array(args.file), args.name, tick, LIMITS, paceOf(tick));
      const { model, props } = await repaired(parsed, ctx, tick, paceOf, proxyAbove);
      // The model is complete before this check and assigned in one step after it, so a
      // cancelled load leaves the session as it was.
      ctx.check();
      if (state) surfaceCaches.delete(state.model);
      state = loadedState(model, props);
      return model;
    },

    setUnit: async ({ unit }, ctx) => {
      const before = state;
      if (!before) throw noModel();
      const { model, basePositions: base, baseScale, baseProxy, baseCutD } = before;
      if (unit === model.unit.applied) return model;
      const pace = paceOf(tickOf(ctx));
      const r = UNIT_SCALE[unit] / baseScale;
      const positions = await scaledFrom(base, r, pace);
      // The proxy's vertices are cluster means: scaled with the mesh, they are the means of the scaled vertices.
      const proxy = baseProxy && { ...baseProxy, positions: await scaledFrom(baseProxy.positions, r, pace) };
      // A uniform scale changes neither topology nor orientation: the solid flags and the report stay.
      const mesh = { ...model.mesh, positions };
      const { min, max, diag } = await extentOf(mesh, pace);
      const props: BodyProps[] = [];
      for (const body of model.bodies) props.push(await bodyProps(mesh, body, pace));
      const next: ModelData = {
        ...model,
        mesh,
        unit: { ...model.unit, applied: unit, scaleToMm: UNIT_SCALE[unit] },
        bbox: { min, max },
        ...combine(model.bodies, props, diag),
        proxy,
        // The cut plane moves with the positions (§8.3): from the base value, so changing back restores it exactly.
        ...(model.removed && baseCutD !== null ? { removed: { ...model.removed, plane: { n: model.removed.plane.n, d: baseCutD * r } } } : {}),
      };
      ctx.check();
      surfaceCaches.delete(model);
      state = { ...before, model: next, bodyProps: props, mount: null };
      return next;
    },

    setBodies: ({ included }, ctx) => {
      const before = state;
      if (!before) throw noModel();
      const { model } = before;
      // combine divides by the included bodies' weight: with none included, comM would be NaN.
      if (included.length !== model.bodies.length || !included.includes(true)) {
        throw new AppError('internal', 'Every body needs a flag, and at least one body must be included.', {
          detail: { flags: included.length, bodies: model.bodies.length },
        });
      }
      const bodies = model.bodies.map((body, i) => ({ ...body, included: included[i] === true }));
      const patch = { bodies, ...combine(bodies, before.bodyProps, diagOf(model.bbox)) };
      ctx.check();
      surfaceCaches.delete(model);
      state = { ...before, model: { ...model, ...patch }, mount: null };
      return patch;
    },

    // Reads the model main holds: its positions at the applied unit, its included bodies, their COM. Changes nothing.
    // After a removal the side on the cut plane goes first (§6.6, `preferCut`): the one switch of that preference. It
    // is asked only while a body that was cut is included and lies on that plane (`cutPlaneOf`): session.setBodies
    // keeps `removed`, and another body's side on the same plane is not where connectors were. The seat's rows were
    // taken from the analysis's own order and are matched by plane, so the new order moves nothing there.
    back: async (_args, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      ctx.progress('candidates', null);
      const { result, keep } = await analysed(model, ctx);
      ctx.check();
      keep();
      return preferCut(result, cutPlaneOf(model.mesh, model.bodies, model.removed));
    },

    // Reads the model as analyze.back does, for the back plane main chose. Changes nothing. The opening it keeps up
    // (§6.7) is the row's own when the plane is one of analyze.back's rows, else (a picked face) the first of the
    // part's openings with a projection on the plane. A respawned worker has no seat (a replay is load + setFrame): it
    // is analysed again here, under stage 'cavity', so the same click gives the same up before and after.
    up: async ({ plane }, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      const { mesh, bodies, comM } = model;
      ctx.progress('up', null);
      const again = seat?.model === model ? null : await analysed(model, ctx);
      const { kept, rows } = again?.seat ?? (seat as NonNullable<typeof seat>);
      const row = rows.find((r) => dot(r.plane.n, plane.n) >= SAME_SIDE_COS && Math.abs(r.plane.d - plane.d) <= SAME_SIDE_OFFSET);
      const opening = row?.opening ?? kept?.openings.find((o) => Math.hypot(...cross(plane.n, o)) > UP_PRIOR_MIN);
      const open = kept && opening ? { opening, openAt: kept.cavity.openAt } : undefined;
      const result = await upCandidates(mesh, includedTris(bodies), plane, comM, paceOf(tickOf(ctx)), undefined, open);
      ctx.check();
      again?.keep();
      // On the plane of a cut that carried lips, their top goes first, before an opening's (§6.7): while that plane
      // is the cut side as analyze.back reads it (`cutPlaneOf`), so with the body that was cut left out another body's
      // side on the plane gets neither the first place nor the lips.
      const { removed } = model;
      const cutPlane = removed?.down !== undefined ? cutPlaneOf(mesh, bodies, removed) : undefined;
      const onCut = cutPlane !== undefined && dot(cutPlane.n, plane.n) >= SAME_SIDE_COS && Math.abs(cutPlane.d - plane.d) <= SAME_SIDE_OFFSET;
      return preferUp(result, plane.n, onCut ? removed?.down : undefined);
    },

    // The mount context of the plane and up main chose, kept for the placement ops (L4a) until the model changes.
    setFrame: async ({ plane, upM }, ctx) => {
      const before = state;
      if (!before) throw noModel();
      const { mesh, bodies, comM, volume } = before.model;
      ctx.progress('frame', null);
      const pace = paceOf(tickOf(ctx));
      const mount = await mountContext(mesh, includedTris(bodies), plane, upM, comM, volume, pace);
      // The pick rays' BVH, built here under the analysis's busy, so a hover or click never waits for it.
      await bvhOf(before.model, pace);
      ctx.check();
      state = { ...before, mount };
      return mount;
    },

    // §6.8 on the session's mount, which must be the frame main names. Changes nothing (the cache is not state).
    suggest: async ({ frame, ...req }, ctx) => {
      const mount = mountFor(state, frame);
      const system = systemOf(req.systemId);
      if (!system) throw new AppError('internal', `Unknown system ${req.systemId}.`);
      // §6.8 dispatches on the lattice kind; only point lattices until L7.
      if (system.lattice.kind !== 'points') throw new AppError('internal', `${system.id} placement arrives in L7.`);
      ctx.progress('place', null);
      const pace = paceOf(tickOf(ctx));
      const result = await suggest(req, await searchInput(mount, pace), pace);
      ctx.check();
      return result;
    },

    // How each item of a (hand-edited) placement sits on the session's mount (placement/check.ts). Changes nothing.
    check: async ({ frame, placement, lock, nearest }, ctx) => {
      const mount = mountFor(state, frame);
      if (placement.kind !== 'points') throw new AppError('internal', 'Only point placements are checked.');
      ctx.progress('place', null);
      const pace = paceOf(tickOf(ctx));
      const result = checkPlacement(placement, await checkInput(await searchInput(mount, pace), pace), { lock, nearest });
      ctx.check();
      return result;
    },

    // The pieces of a placement on the session's mount, in M. Changes nothing.
    preview: async ({ frame, placement }, ctx) => {
      const mount = mountFor(state, frame);
      ctx.progress('connectors', null);
      const result = { connectors: previewMesh(await manifold(), placement, mount), removed: null };
      ctx.check();
      return result;
    },

    apply: async ({ frame, build: req }, ctx) => (await build(frame, req, ctx)).summary,

    // The file of a build: the kept one when the request names it, else built first (a respawn keeps no build).
    encode: async ({ frame, build: req, format, orientation, baseName }, ctx) => {
      const { summary, parts } = await build(frame, req, ctx);
      const mount = mountFor(state, frame);
      ctx.progress('encode', null);
      const pace = paceOf(tickOf(ctx));
      const meshes = parts.map((p) => p.mesh);
      const resolved = orientation === 'auto' ? summary.orientation.auto : orientation;
      // Owner decision 32: a build made for one orientation (its margin bound to it) is never written in another.
      if (req.orientation !== undefined && req.orientation !== resolved) {
        throw new AppError('internal', `A build for ${req.orientation} cannot be written ${resolved}.`);
      }
      const T = await exportTransform(resolved, mount.frame, meshes, pace);
      const { systemId, connectorId } = req.placement;
      // Spacing is named on every object of the 3MF (owner decision 20); an STL has no names.
      const suffix = spacingSuffix(spacingOf(req.placement.params));
      // A file skadify spread before, loaded back, keeps one suffix: the old one goes first. A body whose old
      // connectors were cut off says so first (§8.3; the parts are in body order).
      const named = namedForSpacing(namedForRemoval(parts, state?.model.removed?.bodies ?? []), suffix);
      const bytes = format === 'stl' ? await writeStl(meshes, T, pace) : await write3mf(named, T, pace);
      ctx.check();
      return {
        bytes,
        fileName: exportName(baseName, systemId, connectorId, format === 'stl' ? 'stl' : '3mf'),
        mime: format === 'stl' ? 'model/stl' : 'model/3mf',
      };
    },

    // §7.7: needs no model.
    coupon: async (req, ctx) => {
      ctx.progress('connectors', null);
      const pace = paceOf(tickOf(ctx));
      const parts = await couponParts(await manifold(), req, pace);
      ctx.progress('encode', null);
      const bytes = await write3mf(parts, identity(), pace);
      ctx.check();
      return { bytes, fileName: couponName(req.systemId), mime: 'model/3mf' };
    },

    // The first included triangle along the ray. Changes nothing.
    ray: async ({ originM, dirM }, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      const tree = await bvhOf(model, paceOf(tickOf(ctx)));
      const hit = rayFirstHit(tree, model.mesh, originM, dirM);
      if (!hit) return null;
      const pointM: Vec3 = [originM[0] + hit.t * dirM[0], originM[1] + hit.t * dirM[1], originM[2] + hit.t * dirM[2]];
      return { tri: hit.tri, pointM, groupId: null };
    },

    // The candidate of a picked triangle of an included body, scored against analyze.back's basis. Changes nothing.
    planeAt: async ({ tri }, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      const { mesh, bodies, comM } = model;
      includedTri(bodies, tri);
      ctx.progress('candidates', null);
      const found = await planeAt(mesh, includedTris(bodies), comM, tri, paceOf(tickOf(ctx)), basis?.model === model ? basis.basis : null);
      if (!found) throw new AppError('no-back-face', 'The picked face has no area.', { detail: { tri } });
      ctx.check();
      return found;
    },

    // The card's list (§8.3): the flat surfaces of the included bodies with something sticking out. Changes nothing.
    surfaces: async (_args, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      const { mesh, bodies } = model;
      ctx.progress('detect', null);
      const found = await surfaces(mesh, includedTris(bodies), paceOf(tickOf(ctx)), fitsOf(model));
      ctx.check();
      return found;
    },

    // The flat surface a picked triangle of an included body lies on (§8.3); null is main's "not flat". Changes nothing.
    surfaceAt: async ({ tri }, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      const { mesh, bodies } = model;
      includedTri(bodies, tri);
      ctx.progress('detect', null);
      const found = await surfaceAt(mesh, includedTris(bodies), tri, paceOf(tickOf(ctx)), fitsOf(model));
      ctx.check();
      return found;
    },

    // The wall the included bodies' own Skadis-style connectors stand on, found without being shown (§8.1); null when
    // none is found. Paced, with no manifold call, so it can be stopped softly. Changes nothing.
    mounts: async (_args, ctx) => {
      if (!state) throw noModel();
      const { mesh, bodies } = state.model;
      // §8.1 fits the board's point lattice; a rail has none.
      const { lattice } = SKADIS;
      if (lattice.kind !== 'points') throw new AppError('internal', 'Skadis has no point lattice.');
      ctx.progress('detect', null);
      // How far the scan is, posted when the pace yields, not at each of its pace points.
      let frac = 0;
      const tick = tickOf(ctx);
      const pace = paceOf(async () => {
        ctx.progress('detect', frac);
        await tick();
      });
      const found = await detectMounts(mesh, includedTris(bodies), lattice, pace, (to) => void (frac = to));
      ctx.check();
      return found;
    },

    // The wall the included bodies have Multiconnect slots cut into, found without being shown (§8.1); null when none
    // is found. The template is the slot skadify itself cuts, over the scales it offers. Paced, with no manifold call,
    // so it can be stopped softly. Changes nothing.
    recesses: async (_args, ctx) => {
      if (!state) throw noModel();
      const { model } = state;
      ctx.progress('detect', null);
      const found = await slotsOf(model, paceOf(tickOf(ctx)));
      ctx.check();
      plateBacks.set(model, backOf(found));
      return found;
    },

    // Both of those finds from one pass over the part (§8.1): what `mounts` answers and what `recesses` answers, with
    // the lattice and the template they take. Its walls are fitted through the model's cache of fits (§8.3), which
    // keeps them and the levels for the card's list and clicks; not state. Paced, with no manifold call, so it can be
    // stopped softly. Changes nothing.
    existing: async (_args, ctx) => {
      if (!state) throw noModel();
      const { mesh, bodies } = state.model;
      const { lattice } = SKADIS;
      if (lattice.kind !== 'points') throw new AppError('internal', 'Skadis has no point lattice.');
      const tolerance = SLOT_PARAMS[0];
      if (!tolerance) throw new AppError('internal', 'The Multiconnect slot has no tolerance.');
      ctx.progress('detect', null);
      // How far the finds are, posted when the pace yields, not at each of its pace points.
      let frac = 0;
      const tick = tickOf(ctx);
      const pace = paceOf(async () => {
        ctx.progress('detect', frac);
        await tick();
      });
      const template: SlotTemplate = { half: SLOT_HALF, scale: [tolerance.min, tolerance.max], pitches: MULTICONNECT_PITCHES };
      const { model } = state;
      const found = await detectExisting(mesh, includedTris(bodies), lattice, template, pace, (to) => void (frac = to), { volume: model.volume, bodies }, fitsOf(model));
      ctx.check();
      // The recess find's back, whichever find leads on the page (§8.3 rule 5).
      plateBacks.set(model, backOf(found.recess));
      return found;
    },

    // What a cut at `plane` would take off, or why it is refused (§8.3). Changes nothing: the cut is a pure function of
    // the model and the plane, and session.removeMount runs it again, with the same asking of the found plate's back.
    removal: async ({ plane }, ctx) => {
      if (!state) throw noModel();
      cutPlane(plane);
      const { model } = state;
      const pace = paceOf(tickOf(ctx));
      const cut = await cutAt(await manifold(), model, plane, pace, (stage) => ctx.progress(stage, null), () => atPlateBack(model, plane, pace));
      ctx.check();
      if (cut.blocked) return { plane, removed: null, pieces: 0, depth: cut.depth, blocked: cut.blocked };
      return { plane, removed: cut.removed, pieces: cut.pieces, depth: cut.depth, blocked: null };
    },

    // §8.3: the model without what stood past `plane`, as a new session around a new model (loadedState, not a patch
    // of the old state: setUnit rescales from basePositions, and the uncut base against the new indices would be a
    // corrupt mesh). The cut bodies come out of manifold welded and closed and the others were repaired at load, so the
    // result is measured, not repaired: no weld quantum of the smaller extent, no seam between a fresh cap and a
    // neighbouring body. `unit` and `report` stay the model's own: the size question and the repair list are about
    // the file. Built completely before the last check, so a failed or cancelled op leaves the session as it was.
    removeMount: async ({ plane, down }, ctx) => {
      const before = state;
      if (!before) throw noModel();
      const { model } = before;
      cutPlane(plane);
      const tick = tickOf(ctx);
      const pace = paceOf(tick);
      const cut = await cutAt(await manifold(), model, plane, pace, (stage) => ctx.progress(stage, null), () => atPlateBack(model, plane, pace));
      // Main previews every plane it sends (build.removal), so a refusal here is the caller's error; gaps keep their code.
      if (cut.blocked === 'not-solid') throw new AppError('not-solid', 'This part has gaps in its surface, so nothing can be cut from it.');
      if (cut.blocked) throw new AppError('internal', `A cut that is refused (${cut.blocked}) cannot be applied.`, { detail: { blocked: cut.blocked } });
      const { mesh } = cut;
      const { neighbors } = await adjacency(mesh.indices, mesh.positions.length / 3, mesh.bodyOfTri ?? null, pace);
      // The solid check runs on the cut bodies only; a body that was not cut carries its flag. The bodies are the
      // model's, one for one and in order (cutAt and measured() each map them), so only the flags can have changed.
      const { bodies, props, bbox, volume, comM, proxy } = await measured(mesh, cut.bodies, neighbors, (i) => cut.cut.includes(i), ctx, tick, paceOf, proxyAbove);
      const gappy = cut.cut.find((i) => !bodies[i]?.solid);
      if (gappy !== undefined) throw new AppError('removal-failed', 'The old connectors could not be removed.', { detail: { status: 'not-solid', body: gappy } });
      const cutBefore = model.removed?.bodies ?? [];
      // The plane of this cut replaces an earlier one's: the first side is where the part hung last (§6.6). So do its
      // lips: a cut that carries none leaves none.
      const lips = lipsOn(plane, down);
      const removed = { bodies: [...new Set([...cutBefore, ...cut.cut])].sort((a, b) => a - b), plane: { n: [plane.n[0], plane.n[1], plane.n[2]] as Vec3, d: plane.d }, ...(lips ? { down: lips } : {}) };
      const next: ModelData = { ...model, mesh, bodies, bbox, volume, comM, proxy, removed };
      ctx.check();
      surfaceCaches.delete(model);
      state = loadedState(next, props);
      return next;
    },

    current: () => state?.model ?? null,
    state: () => state,
  };
}

/**
 * The parsed model with its mesh repaired (weld, seam, hole fill: `repairMesh`), then measured: each body checked as a
 * solid, its mass properties, the repaired bbox, the unit suggestion and, over `proxyAbove` triangles, its render
 * proxy; and each body's properties.
 */
async function repaired(
  parsed: ModelData,
  ctx: OpContext,
  tick: Tick,
  paceOf: (tick: Tick) => Pace,
  proxyAbove: number,
): Promise<{ model: ModelData; props: BodyProps[] }> {
  const pace = paceOf(tick);
  const { mesh, bodies: found, neighbors, report } = await repairMesh(parsed.mesh, parsed.bodies, pace, (stage) => ctx.progress(stage, null));
  if (mesh.indices.length === 0) {
    throw new AppError('empty-model', 'Every triangle in the file is degenerate: zero area, too thin, or a repeat of another.', {
      detail: { degenerate: report.degenerate },
    });
  }
  const { bodies, props, bbox, volume, comM, proxy } = await measured(mesh, found, neighbors, () => true, ctx, tick, paceOf, proxyAbove);
  // Repair drops degenerate triangles and their vertices: the size shown, and the unit suggested
  // from it, are the repaired mesh's.
  const model: ModelData = {
    ...parsed,
    mesh,
    bodies,
    unit: { ...parsed.unit, suggestion: suggestUnit(maxExtent(bbox), parsed.unit.declared) },
    bbox,
    volume,
    comM,
    report: { ...report, nanDropped: parsed.report.nanDropped },
    proxy,
  };
  return { model, props };
}

/**
 * What the session reads off a mesh it does not repair: each body `check` names checked as a solid (any other carries
 * its flag), every body's mass properties, the bbox, the combined mass fields and, over `proxyAbove` triangles, the
 * render proxy. `neighbors` are the mesh's edge neighbours (adjacency): the solid check's open-edge test. A load runs
 * it after the repair, on every body; session.removeMount runs it alone, on the bodies it cut (§8.3).
 */
async function measured(
  mesh: TriMesh,
  found: readonly Body[],
  neighbors: Int32Array,
  check: (body: number) => boolean,
  ctx: OpContext,
  tick: Tick,
  paceOf: (tick: Tick) => Pace,
  proxyAbove: number,
): Promise<{ bodies: Body[]; props: BodyProps[]; proxy: Proxy | null } & Pick<ModelData, 'bbox' | 'volume' | 'comM'>> {
  const pace = paceOf(tick);
  ctx.progress('solid', null);
  // A model may have up to 65 535 bodies: progress is posted when the pace yields, not per body.
  let checked = 0;
  const solidPace = paceOf(async () => {
    if (found.length > 1) ctx.progress('solid', checked / found.length);
    await tick();
  });
  const bodies: Body[] = [];
  for (const [i, body] of found.entries()) {
    await solidPace();
    // manifold-3d refuses every open edge, so a body with one is not solid without the call. The call
    // itself is one WASM call and is not paced: a cancel during it is the hard cancel (§4.5).
    const open = (): boolean => neighbors.subarray(3 * body.triStart, 3 * (body.triStart + body.triCount)).includes(OPEN);
    bodies.push(check(i) ? { ...body, solid: !open() && (await isSolid(mesh, body)) } : body);
    checked++;
  }

  const props: BodyProps[] = [];
  for (const body of bodies) props.push(await bodyProps(mesh, body, pace));
  const { min, max, diag } = await extentOf(mesh, pace);
  const bbox = { min, max };
  let proxy: Proxy | null = null;
  if (mesh.indices.length / 3 > proxyAbove) {
    ctx.progress('proxy', null);
    proxy = await renderProxy(mesh, bodies, bbox, pace);
    // Every body under about one cell: the mesh is drawn, not a proxy of no triangle under a banner.
    if (proxy.indices.length === 0) proxy = null;
  }
  return { bodies, props, bbox, ...combine(bodies, props, diag), proxy };
}
