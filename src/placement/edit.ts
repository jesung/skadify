// Hand edits of a point placement (owner decision 4, 2026-12-16: "Click a slot to add, remove or move a hook; undo is
// included"; review 2026-12-17 §3 A3): add, move and remove pieces at lattice sites, and the user-owned flag that
// automatic re-runs keep. Pure, no geometry: the main thread runs them; placement/check.ts (the worker's place.check)
// says how each item sits on the part. Names no system.
import type { Vec2 } from '../geom/types';
import { indicesOf, type Points, siteAt } from '../systems/lattice';
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';
import type { ConnectorDef, Params, PlacedItem, Placement, Role } from '../systems/types';
import { AppError } from '../rpc/protocol';

// ---------------------------------------------------------------------------------------------------------------------
// Edits (pure)

/** Why an edit was refused. */
export type EditRefusal = 'occupied' | 'too-many' | 'no-role' | 'no-item';
export type EditOutcome = { ok: true; placement: Placement } | { ok: false; reason: EditRefusal };

/** One edit as data (an undo log can record it); applyEdit applies it. */
export type Edit =
  | { op: 'add'; site: Vec2; role?: Role }
  | { op: 'move'; item: number; site: Vec2 }
  | { op: 'remove'; item: number }
  | { op: 'remove-all' };

/** The connector, lattice and effective params (as the build takes them) of a placement. */
export function resolve(placement: Placement): { def: ConnectorDef; L: Points; params: Params } {
  const system = systemOf(placement.systemId);
  if (!system) throw new AppError('internal', `Unknown system ${placement.systemId}.`);
  const def = connectorOf(system, placement.connectorId);
  if (!def) throw new AppError('internal', `Unknown connector ${placement.connectorId}.`);
  if (system.lattice.kind !== 'points') throw new AppError('internal', `System ${system.id} has no point lattice.`);
  return { def, L: system.lattice, params: effectiveParams(system, def, placement.params).params };
}

const sameSite = (a: Vec2, b: Vec2): boolean => a[0] === b[0] && a[1] === b[1];
/** The index of the item at `site` other than `except`, or −1. */
export const itemAt = (placement: Placement, site: Vec2, except = -1): number => placement.items.findIndex((it, k) => k !== except && sameSite(it.site, site));
const site2 = (site: Vec2): Vec2 => [site[0] + 0, site[1] + 0];

/** Adds a `role` piece at lattice site `site`, owned by the user. */
export function addItem(placement: Placement, site: Vec2, role: Role = 'primary'): EditOutcome {
  const { def } = resolve(placement);
  if (!def.roles.some((r) => r.role === role)) return { ok: false, reason: 'no-role' };
  if (itemAt(placement, site) >= 0) return { ok: false, reason: 'occupied' };
  if (placement.items.length >= def.rules.max) return { ok: false, reason: 'too-many' };
  return { ok: true, placement: { ...placement, items: [...placement.items, { site: site2(site), role, user: true }] } };
}

/** Moves item `index` to `site`; it becomes the user's. The same site leaves the placement as it is. */
export function moveItem(placement: Placement, index: number, site: Vec2): EditOutcome {
  const item = placement.items[index];
  if (!item) return { ok: false, reason: 'no-item' };
  if (sameSite(item.site, site)) return { ok: true, placement };
  if (itemAt(placement, site, index) >= 0) return { ok: false, reason: 'occupied' };
  const items = placement.items.map((it, k): PlacedItem => (k === index ? { site: site2(site), role: it.role, user: true } : it));
  return { ok: true, placement: { ...placement, items } };
}

/** Removes item `index`. */
export function removeItem(placement: Placement, index: number): EditOutcome {
  if (!placement.items[index]) return { ok: false, reason: 'no-item' };
  return { ok: true, placement: { ...placement, items: placement.items.filter((_, k) => k !== index) } };
}

/** Removes every item. Not a build input (a backer plate needs a slot): checkPlacement reports it `empty`, not buildable. */
export function removeAll(placement: Placement): EditOutcome {
  return { ok: true, placement: { ...placement, items: [] } };
}

export function applyEdit(placement: Placement, edit: Edit): EditOutcome {
  switch (edit.op) {
    case 'add':
      return addItem(placement, edit.site, edit.role);
    case 'move':
      return moveItem(placement, edit.item, edit.site);
    case 'remove':
      return removeItem(placement, edit.item);
    case 'remove-all':
      return removeAll(placement);
  }
}

/** The lattice site of `placement` nearest the point (x, z) in W (hole picking). */
export function siteNear(placement: Placement, xz: Vec2): Vec2 {
  return indicesOf(resolve(placement).L, placement.t, xz);
}

/** Where lattice site `site` of `placement` lies in W, mm. */
export function siteW(placement: Placement, site: Vec2): Vec2 {
  return siteAt(resolve(placement).L, placement.t, site);
}

/** What afterRerun kept. */
export interface Rerun {
  placement: Placement;
  /** True: `fresh` was taken. False: the previous layout stays because the user owns some of it. */
  fresh: boolean;
}

/**
 * The rule for automatic re-runs (a refit, a new search after a settings change): a placement with any user-owned item
 * is never replaced, so no user item is moved or removed; on the same connector and attach it takes `fresh`'s params
 * (and the standoff they give), and the caller checks it again to report each item's status. Without user items,
 * `fresh`. Replacing a layout the user edited (a style pick) is the user's own action, not a re-run.
 */
export function afterRerun(previous: Placement, fresh: Placement): Rerun {
  if (!previous.items.some((it) => it.user)) return { placement: fresh, fresh: true };
  const same = previous.systemId === fresh.systemId && previous.connectorId === fresh.connectorId && previous.attach === fresh.attach;
  return { placement: same ? { ...previous, params: fresh.params, standoff: fresh.standoff } : previous, fresh: false };
}
