// What Spacing does to a layout's fit on the part (owner decisions 19 and 20): the search placed every connector on the
// lattice with the edge margin around it; Spacing then moves the outer ones outward, by up to 1.5 % of their distance
// from the centre. The build is not refused for it (the user chose the value), but each connector whose moved footprint
// no longer has the edge margin on the flat area is counted, so the screen can say so.
import type { Vec2 } from '../geom/types';
import { footprintAt, inContact, type SearchInput } from '../placement/search';
import { builtSites, spacingOf } from '../systems/spacing';
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';
import type { Placement } from '../systems/types';

export interface SpreadCheck {
  /** The Spacing built, percent (not 0). */
  pct: number;
  /** The farthest a connector moved, mm. */
  moved: number;
  /** Connectors whose moved footprint, with the edge margin, is no longer on the flat area. */
  nearEdge: number;
  /** The edge margin they were placed with, mm. */
  margin: number;
}

/** The check of `placement`'s spread sites on the mount of `input`; null at Spacing 0 or for a lattice it cannot read. */
export function spreadCheck(placement: Placement, input: SearchInput): SpreadCheck | null {
  const pct = spacingOf(placement.params);
  const system = systemOf(placement.systemId);
  const def = system && connectorOf(system, placement.connectorId);
  if (pct === 0 || !system || !def || system.lattice.kind !== 'points') return null;
  const L = system.lattice;
  const p = effectiveParams(system, def, placement.params).params;
  const nominal = builtSites(L, { ...placement, params: {} });
  const spread = builtSites(L, placement);
  let moved = 0;
  let nearEdge = 0;
  placement.items.forEach((item, k) => {
    const sW = spread[k] as Vec2;
    moved = Math.max(moved, Math.abs(sW[0] - (nominal[k] as Vec2)[0]));
    const role = def.roles.find((r) => r.role === item.role);
    if (!role) return;
    if (!inContact(input, footprintAt(role, p, placement.attach, input.mount, sW, placement.standoff).inflated)) nearEdge++;
  });
  return { pct, moved, nearEdge, margin: p.edgeMargin ?? 0 };
}
