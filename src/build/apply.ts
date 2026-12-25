// The build (DESIGN §6.11): the fused pieces of a placement unioned with the bodies they sit on, verified, and kept as
// meshes in M. Every handle is recorded in one arena, freed as soon as it has been read, and the rest in `finally`
// (§6.2: no handle outlives the op). Each manifold call is one WASM call; the paces fall between them, so a cancel
// inside one is the hard cancel (§4.4).
import type { Manifold } from 'manifold-3d';
import type { BodyProps } from '../geom/massprops';
import { Arena, bodyMesh, checkStatus, meshOfManifold, NOT_SOLID_MESSAGE, toManifold } from '../geom/manifoldBridge';
import type { Pace } from '../geom/pace';
import type { ModelData, MountContext, TriMesh, Warning } from '../geom/types';
import { AppError } from '../rpc/protocol';
import { PACE_EVERY } from '../geom/pace';
import { BEHIND_BACK, SUPPORT_MARGIN, VOLUME_TOL } from '../geom/tolerances';
import type { Orientation } from '../export/orient';
import { supportMargin } from './margin';
import { builtSites } from '../systems/spacing';
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';
import type { ConnectorDef, ManifoldApi, MountSystem, Placement } from '../systems/types';
import { defaultOrientation, layoutClear, plateSupports, printability, recommendOrientation, supportsIn, supportsWiden, type Clear, type PlateSupports, type Recommended, type Supports } from './printOrient';
import { standoffOf } from '../placement/search';
import { placedSolids, type PlacedSolid } from './preview';
import type { SpreadCheck } from './spreadCheck';

/** §6.11. `removal` stays null: the connectors a part already has are removed by a session op that replaces the
 *  model before a frame is set (§8.3, session.removeMount), never at build time. `pad` is L7's. */
export interface BuildRequest {
  placement: Placement;
  removal: null;
  pad: null;
  /**
   * mm off the connectors' whole width (§6.12): 0 or SUPPORT_MARGIN (owner decision 32).
   */
  margin: number;
  /**
   * The export orientation the build is for, resolved (not Auto: an Auto caller builds, reads
   * `summary.orientation.auto`, and builds again when `widthAt` there differs). When present, `margin` must be
   * `supportMargin(def, frame, orientation)`, so hooks narrowed for supports never go to an upright print.
   */
  orientation?: Orientation;
}

export interface OrientationAdvice {
  /** What export orientation 'auto' resolves to, and why when it is not 'original'. */
  auto: 'original' | 'on-side';
  autoReason: string | null;
  /** Why auto turned the part: the hooks reach below it; null when it did not. */
  autoWhy: 'below' | null;
  printability: number;
  recommend: Recommended | null;
  recommendReason: string | null;
  /** The supports the connectors need in each export orientation (P2); null when the connector has no print rule. */
  supports: Record<'original' | 'on-side' | 'as-hung', Supports | null>;
  /** The layout has secondaries (tabs). */
  tabs: boolean;
  /** Whether supports touch the connectors' width faces, and can widen them, in each export orientation (§6.12). */
  widens: Record<'original' | 'on-side' | 'as-hung', boolean>;
  /** The connectors' set width (mm): the primary's extent along its profile normal; null without one. */
  width: number | null;
  /**
   * The width a build *for* each export orientation gets (owner decision 32): `width − supportMargin(o)`, 4.2 on its
   * side and 4.6 as hung at the default; null without a width. Not this build's meshes, which are
   * `width − widthMargin` whatever the orientation chosen.
   */
  widthAt: Record<'original' | 'on-side' | 'as-hung', number | null>;
  /** How a backer plate prints in each export orientation (§7.3, §6.12); null without a plate. */
  plate: Record<'original' | 'on-side' | 'as-hung', PlateSupports> | null;
}

export interface BuildSummary {
  /** 'separate' arrives with L5c. */
  mode: 'merged';
  bodies: number;
  /** Insert pieces arrive with L4a2. */
  looseParts: { name: string; count: number }[];
  /** mm³ over every body written; null when one is not solid. */
  volumeBefore: number | null;
  volumeAfter: number | null;
  triangles: number;
  warnings: Warning[];
  orientation: OrientationAdvice;
  /** The request's margin: the meshes are `orientation.width − widthMargin` wide (§6.12). */
  widthMargin: number;
  /** Spacing (owner decision 19): present only when the placement is built spread; the worker's session fills it. */
  spread?: SpreadCheck;
}

/** One object of the export: a body of the model, with its connectors when it received any. M, float32. */
export interface BuiltPart {
  name: string;
  mesh: TriMesh;
}

/** An item that overlaps a body by no more than this (mm³) does not touch it. */
const TOUCH = 1e-6;

/** JSON with the keys sorted at every depth: equal requests give equal keys. */
export function buildKey(req: BuildRequest): string {
  const sorted = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]));
    }
    return v;
  };
  return JSON.stringify(sorted(req));
}

/** §6.12, P2: whether supports from the bed alone reach every piece, as hung and on its side (`Clear`). */
async function supportsClear(system: MountSystem, def: ConnectorDef, placement: Placement, model: ModelData, mount: MountContext, pace: Pace): Promise<Clear> {
  const L = system.lattice;
  const none = { x: false, z: false };
  if (L.kind !== 'points') return none;
  const { params } = effectiveParams(system, def, placement.params);
  const sites = builtSites(L, placement);
  const pieces = placement.items.map((item, index) => {
    const [sx, sz] = sites[index] ?? [0, 0];
    const pts = def.roles.find((r) => r.role === item.role)?.hullPoints(params, placement.attach) ?? [];
    return {
      role: item.role,
      x0: sx + Math.min(...pts.map((q) => q[0])),
      x1: sx + Math.max(...pts.map((q) => q[0])),
      z0: sz + Math.min(...pts.map((q) => q[2])),
      z1: sz + Math.max(...pts.map((q) => q[2])),
    };
  });
  const clear = { x: layoutClear(pieces, 'x'), z: layoutClear(pieces, 'z') };
  if (!clear.x && !clear.z) return none;
  // y_W of every vertex of the model (every body is printed): row 1 of T_WM.
  const T = mount.frame.T_WM;
  const P = model.mesh.positions;
  for (let v = 0; v < P.length / 3; v++) {
    if ((v & (PACE_EVERY - 1)) === 0) await pace();
    const y = (T[1] ?? 0) * (P[3 * v] ?? 0) + (T[5] ?? 0) * (P[3 * v + 1] ?? 0) + (T[9] ?? 0) * (P[3 * v + 2] ?? 0) + (T[13] ?? 0);
    if (y > BEHIND_BACK) return none;
  }
  return clear;
}

const detached = (item: number): AppError =>
  new AppError('connector-detached', 'A connector does not touch the part.', { detail: { item } });

/** The number of components of `solid`; the copies decompose makes are freed at once. */
function componentCount(arena: Arena, solid: Manifold): number {
  const parts = solid.decompose().map((p) => arena.add(p));
  for (const p of parts) arena.free(p);
  return parts.length;
}

function overlap(arena: Arena, a: Manifold, b: Manifold): number {
  const both = arena.add(a.intersect(b));
  try {
    return both.volume();
  } finally {
    arena.free(both);
  }
}

/**
 * Builds `req` on the model's bodies (§6.11, fused only): each item goes to the solid included body it overlaps most
 * (with one included body, to it), each receiving body is unioned with its items and verified, and every body of the
 * model is returned in body order, built or as it is (§10.4).
 */
export async function applyBuild(
  m: ManifoldApi,
  model: ModelData,
  props: readonly BodyProps[],
  mount: MountContext,
  req: BuildRequest,
  pace: Pace,
  stage: (name: 'boolean' | 'verify') => void = () => {},
): Promise<{ summary: BuildSummary; parts: BuiltPart[] }> {
  const { placement, margin } = req;
  const system = systemOf(placement.systemId);
  const def = system && connectorOf(system, placement.connectorId);
  if (!def) throw new AppError('internal', `Unknown connector ${placement.systemId}/${placement.connectorId}.`);
  // §6.12, owner decision 32: the support narrowing, only for a connector whose width the build narrows; with the
  // orientation named, exactly the one supports in it call for.
  if (margin !== 0 && (margin !== SUPPORT_MARGIN || def.printRule === 'any')) throw new AppError('internal', `${def.id} cannot be built ${margin} mm narrower.`);
  if (req.orientation !== undefined && margin !== supportMargin(def, mount.frame, req.orientation)) {
    throw new AppError('internal', `${def.id} printed ${req.orientation} is built ${supportMargin(def, mount.frame, req.orientation)} mm narrower, not ${margin}.`);
  }
  const { mesh, bodies } = model;
  const arena = new Arena();
  try {
    stage('boolean');
    const placed = placedSolids(m, placement, mount, arena, margin);
    const included = bodies.flatMap((b, i) => (b.included ? [i] : []));
    /** Body index → its manifold, for the solid included bodies that may receive. */
    const solids = new Map<number, Manifold>();
    const itemsOf = new Map<number, PlacedSolid[]>();
    const assign = (body: number, p: PlacedSolid): void => void itemsOf.set(body, [...(itemsOf.get(body) ?? []), p]);

    if (placed.length > 0 && included.length === 1) {
      const only = included[0] as number;
      const body = bodies[only];
      if (!body?.solid) throw new AppError('not-solid', NOT_SOLID_MESSAGE, { detail: { body: only } });
      solids.set(only, toManifold(arena, m, bodyMesh(mesh, body)));
      for (const p of placed) assign(only, p);
    } else if (placed.length > 0) {
      for (const i of included) {
        const body = bodies[i];
        if (body?.solid) solids.set(i, toManifold(arena, m, bodyMesh(mesh, body)));
        await pace();
      }
      const someOpen = included.some((i) => !bodies[i]?.solid);
      for (const p of placed) {
        let best = -1;
        let most = TOUCH;
        for (const [i, B] of solids) {
          const v = overlap(arena, p.add, B);
          if (v > most) [best, most] = [i, v];
          await pace();
        }
        if (best < 0) {
          if (someOpen) throw new AppError('not-solid', NOT_SOLID_MESSAGE, { detail: { item: p.item } });
          throw detached(p.item);
        }
        assign(best, p);
      }
    }
    for (const [i, B] of solids) if (!itemsOf.has(i)) arena.free(B);

    const warnings: Warning[] = [];
    const built = new Map<number, TriMesh>();
    const volumes = new Map<number, { before: number; after: number }>();
    let belowBy = 0;
    for (const [i, items] of [...itemsOf].sort((a, b) => a[0] - b[0])) {
      let B = solids.get(i) as Manifold;
      // D5: overlapping closed shells of one body would make the boolean count their overlap twice.
      const shells = B.decompose().map((s) => arena.add(s));
      let shellCount = shells.length;
      if (shells.length > 1) {
        const joined = arena.add(m.Manifold.union(shells));
        checkStatus(joined, 'shells');
        if (Math.abs(joined.volume() - B.volume()) > VOLUME_TOL * Math.abs(B.volume())) {
          warnings.push({ code: 'shells-merged', severity: 'info', detail: { body: i } });
        }
        arena.free(B);
        B = joined;
        shellCount = componentCount(arena, B);
      }
      for (const s of shells) arena.free(s);
      await pace();

      const adds = items.length === 1 ? (items[0] as PlacedSolid).add : arena.add(m.Manifold.union(items.map((p) => p.add)));
      const R = arena.add(B.add(adds));
      checkStatus(R, 'add');
      await pace();
      stage('verify');
      const vB = B.volume();
      const vR = R.volume();
      const eps = VOLUME_TOL * vB;
      if (componentCount(arena, R) > shellCount) {
        // The item of least overlap with its body is the one that does not touch it.
        let least = items[0] as PlacedSolid;
        let leastV = Infinity;
        for (const p of items) {
          const v = overlap(arena, p.add, B);
          if (v < leastV) [least, leastV] = [p, v];
        }
        throw detached(least.item);
      }
      if (vR < vB - eps || vR > vB + adds.volume() + eps) {
        throw new AppError('boolean-failed', 'The connectors could not be joined to the part.', {
          detail: { status: 'volume', body: i, before: vB, after: vR },
        });
      }
      // Below what: the file's print bed when the mount has one (the search's own level, §6.8 step 2; the session builds
      // the mount with down −Z_M, so the bed is z_M = −level), else this body's own lowest point (a bed-face back).
      const floor = mount.bed ? -mount.bed.level : B.boundingBox().min[2];
      belowBy = Math.max(belowBy, floor - R.boundingBox().min[2]);
      volumes.set(i, { before: vB, after: vR });
      built.set(i, meshOfManifold(R));
      for (const h of [R, B, adds, ...items.map((p) => p.add)]) arena.free(h);
      await pace();
    }

    const parts: BuiltPart[] = bodies.map((body, i) => ({ name: body.name, mesh: built.get(i) ?? bodyMesh(mesh, body) }));
    const total = (key: 'before' | 'after'): number | null => {
      let sum = 0;
      for (let i = 0; i < bodies.length; i++) {
        const v = volumes.get(i)?.[key] ?? props[i]?.volume;
        if (v === null || v === undefined || !bodies[i]?.solid) return null;
        sum += v;
      }
      return sum;
    };
    const recommend = recommendOrientation(def, mount.frame);
    const widens = (o: 'original' | 'on-side' | 'as-hung'): boolean => supportsWiden(def, mount.frame, o);
    const primary = def.roles.find((r) => r.role === 'primary');
    const axis = def.profileNormal === 'z' ? 2 : 0;
    const across = system && primary && def.profileNormal ? primary.hullPoints(effectiveParams(system, def, placement.params).params, placement.attach).map((q) => q[axis]) : [];
    // A backer plate (standoff > 0) is never turned: on an upright back the search kept it above the bed; on a bed-face
    // back it covers the back, so the part prints standing on it as it stood on the bed (§7.3).
    const hasPlate = system ? standoffOf(def, effectiveParams(system, def, placement.params).params, placement.attach) > 0 : false;
    const auto = hasPlate ? defaultOrientation(0) : defaultOrientation(belowBy);
    const plate = (o: 'original' | 'on-side' | 'as-hung'): PlateSupports => plateSupports(mount.frame, o, mount.backIsBedFace);
    const clear = system ? await supportsClear(system, def, placement, model, mount, pace) : { x: false, z: false };
    const supports = (o: 'original' | 'on-side' | 'as-hung'): Supports | null => supportsIn(def, mount.frame, o, clear);
    const width = across.length > 0 ? Math.max(...across) - Math.min(...across) : null;
    const at = (o: Orientation): number | null => (width === null ? null : width - supportMargin(def, mount.frame, o));
    return {
      summary: {
        mode: 'merged',
        bodies: bodies.length,
        looseParts: [],
        volumeBefore: total('before'),
        volumeAfter: total('after'),
        triangles: parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0),
        warnings,
        orientation: {
          auto: auto.option,
          autoReason: auto.reason,
          autoWhy: auto.why,
          printability: printability(def, mount.frame),
          recommend: recommend?.option ?? null,
          recommendReason: recommend?.reason ?? null,
          supports: { original: supports('original'), 'on-side': supports('on-side'), 'as-hung': supports('as-hung') },
          tabs: placement.items.some((it) => it.role === 'secondary'),
          widens: { original: widens('original'), 'on-side': widens('on-side'), 'as-hung': widens('as-hung') },
          width,
          widthAt: { original: at('original'), 'on-side': at('on-side'), 'as-hung': at('as-hung') },
          plate: hasPlate ? { original: plate('original'), 'on-side': plate('on-side'), 'as-hung': plate('as-hung') } : null,
        },
        widthMargin: margin,
      },
      parts,
    };
  } finally {
    arena.dispose();
  }
}
