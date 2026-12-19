// The connector preview (DESIGN §4.6 build.preview): every piece of a placement, seated, in the model frame M, as one
// mesh for the viewer. Nothing is unioned with the part (build.apply does that, from the same placedSolids).
import type { Manifold } from 'manifold-3d';
import { multiply, translate } from '../geom/mat4';
import { Arena, meshOfManifold } from '../geom/manifoldBridge';
import type { MountContext, TriMesh, Vec2 } from '../geom/types';
import { siteCtxOf } from '../placement/search';
import { AppError } from '../rpc/protocol';
import type { Points } from '../systems/lattice';
import { builtSites } from '../systems/spacing';
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';
import type { ManifoldApi, Placement, Role } from '../systems/types';

export interface PlacedSolid {
  /** The item's index in placement.items. */
  item: number;
  role: Role;
  /** Fused material, in M. */
  add: Manifold;
}

/**
 * The fused pieces of `placement` in M: each built in its site frame S and moved by T_MS = T_MW · T_WS, every handle
 * recorded in `arena`, built `margin` (mm) narrower than the set width (§6.12), at the sites Spacing spreads them to
 * (systems/spacing.ts). Insert pieces and cuts arrive with L4a2.
 */
export function placedSolids(m: ManifoldApi, placement: Placement, mount: MountContext, arena: Arena, margin = 0): PlacedSolid[] {
  const system = systemOf(placement.systemId);
  const def = system && connectorOf(system, placement.connectorId);
  if (!system || !def || system.lattice.kind !== 'points') {
    throw new AppError('internal', `Unknown connector ${placement.systemId}/${placement.connectorId}.`);
  }
  if (!def.attach.includes(placement.attach)) throw new AppError('internal', `${def.id} cannot be attached as ${placement.attach}.`);
  // Inserts and cuts into the part arrive with L4a2; a backer's slots are cut into its own plate (§7.3).
  if (placement.attach !== 'fused' && placement.attach !== 'backer') throw new AppError('internal', `${placement.attach} is built from L4a2.`);
  const L: Points = system.lattice;
  // printMargin after effectiveParams, which drops keys that are not params (§6.12).
  const params = { ...effectiveParams(system, def, placement.params).params, printMargin: margin };
  const placed: PlacedSolid[] = [];
  if (def.buildShared) {
    // §7.3's backer: one plate in W with every slot already cut, its only material; per item, build adds nothing. A
    // backer's cuts stay behind the back plane (y_W ≥ 2), where no included body is, so cutting them from the plate
    // first equals cutting them from the part and plate: the build's union stays add-only. Reported as item 0.
    const shared = def.buildShared(m, params, placement, mount);
    for (const h of [shared.add, shared.cut, ...(shared.loose ?? []).map((l) => l.solid)]) if (h) arena.add(h);
    if (shared.cut || shared.loose) throw new AppError('internal', `${def.id}: shared cuts and loose pieces arrive with L4a2.`);
    if (shared.add) {
      placed.push({ item: 0, role: 'primary', add: arena.add(shared.add.transform(Array.from(mount.frame.T_MW) as Parameters<Manifold['transform']>[0])) });
      arena.free(shared.add);
    }
  }
  // Spacing (owner decision 19) moves the built sites only; the search and the checks used the lattice's.
  const sites = builtSites(L, placement);
  placement.items.forEach((item, index) => {
    const sW = sites[index] as Vec2;
    const solids = def.build(m, params, item.role, placement.attach, siteCtxOf(mount, sW, placement.standoff));
    for (const h of [solids.add, solids.cut, ...(solids.loose ?? []).map((l) => l.solid)]) if (h) arena.add(h);
    if (solids.cut || solids.loose) throw new AppError('internal', `${def.id}: cuts and loose pieces arrive with L4a2.`);
    if (!solids.add) return;
    const add = solids.add;
    const T_MS = multiply(mount.frame.T_MW, translate(sW[0], placement.standoff, sW[1]));
    placed.push({ item: index, role: item.role, add: arena.add(add.transform(Array.from(T_MS) as Parameters<Manifold['transform']>[0])) });
    arena.free(add);
  });
  return placed;
}

/** The pieces of `placement` in M, as one mesh. */
export function previewMesh(m: ManifoldApi, placement: Placement, mount: MountContext): TriMesh {
  const arena = new Arena();
  let parts: TriMesh[];
  try {
    parts = placedSolids(m, placement, mount, arena).map(({ add }) => meshOfManifold(add));
  } finally {
    arena.dispose();
  }
  const positions = new Float32Array(parts.reduce((n, p) => n + p.positions.length, 0));
  const indices = new Uint32Array(parts.reduce((n, p) => n + p.indices.length, 0));
  let [pa, ia] = [0, 0];
  for (const p of parts) {
    positions.set(p.positions, pa);
    for (let k = 0; k < p.indices.length; k++) indices[ia + k] = (p.indices[k] ?? 0) + pa / 3;
    pa += p.positions.length;
    ia += p.indices.length;
  }
  return { positions, indices };
}

/**
 * The connectors' volume (mm³) before a build, for build/filament's grams: every placed solid (a backer's plate
 * included), moved back to W and trimmed to y_W ≥ 0, behind the back plane: the EMBED in front of it lies inside the
 * part. It equals the build's added volume wherever no part material lies behind the back plane under a piece.
 */
export function connectorVolume(m: ManifoldApi, placement: Placement, mount: MountContext): number {
  const arena = new Arena();
  try {
    const T_WM = Array.from(mount.frame.T_WM) as Parameters<Manifold['transform']>[0];
    const behind = placedSolids(m, placement, mount, arena).map(({ add }) => arena.add(arena.add(add.transform(T_WM)).trimByPlane([0, 1, 0], 0)));
    if (behind.length === 0) return 0;
    return arena.add(m.Manifold.union(behind)).volume();
  } finally {
    arena.dispose();
  }
}
