// Spacing and the wide-spread warning (owner decision 19, 2026-12-17). Pure: no manifold, no search module, safe on
// the main thread. The geometry side is systems/spacing.ts.
//
// A print that shrinks by a fraction f pulls two connectors D apart closer by f · D. They still go in while that stays
// within the side play their holes leave them, so a layout tolerates shrinkage up to play / D. The warning shows when
// that is under WARN_BELOW_PCT on either axis.
import { builtSites, spacingOf } from '../systems/spacing';
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';
import { HEAD_R, SLOT_R } from '../systems/multiconnect';
import { builtWidth, ROW_PLAY } from '../systems/skadis';
import type { Placement } from '../systems/types';

/** The warning shows when the layout tolerates less shrinkage than this, percent (owner decision 19). */
export const WARN_BELOW_PCT = 0.3;
/** Plays and spreads are rounded to this (mm), so 5.0 − 4.6 is 0.4 and not 0.40000000000000036. */
const ROUND = 1e-6;
const round = (v: number): number => Number((Math.round(v / ROUND) * ROUND).toFixed(6));

export interface SpreadWarning {
  axis: 'x' | 'z';
  /** The outermost connectors' distance along the axis, mm, as built. */
  spread: number;
  /** The side play along the axis, mm. */
  play: number;
  /** The shrinkage the layout tolerates, percent: 100 · play / spread. */
  tolerated: number;
  /** The Spacing the layout is built with, percent. */
  spacing: number;
  /** Slots (Multiconnect) or hooks (Skadis). */
  noun: 'hooks' | 'slots';
}

/**
 * The play (mm) a placement's connectors have in their holes, across (x) and along the rows (z):
 * - Skadis: the hole's width less the hook's built width, `slotW − builtWidth` at the build's `margin` (0.4 at the
 *   defaults: 5.0 against 4.6); along the rows, the 0.9 mm row tolerance (ROW_PLAY).
 * - Multiconnect: the slot's widest radius at the Slot fit less the head's, both sides: 2 · (SLOT_R · s − HEAD_R).
 */
export function playOf(placement: Placement, margin = 0): { x: number; z: number } | null {
  const system = systemOf(placement.systemId);
  const def = system && connectorOf(system, placement.connectorId);
  if (!system || !def) return null;
  const params = effectiveParams(system, def, placement.params).params;
  if (placement.attach === 'backer') {
    const s = params.slotTolerance ?? 1;
    const play = round(2 * (SLOT_R * s - HEAD_R));
    return { x: play, z: play };
  }
  if (placement.systemId === 'skadis') {
    const slotW = params.slotW ?? 5;
    return { x: round(slotW - builtWidth({ ...params, printMargin: margin })), z: ROW_PLAY };
  }
  return null;
}

/**
 * The warning for a placement as built (Spacing applied, `margin` the build's narrowing), or null when its outer
 * connectors tolerate at least WARN_BELOW_PCT of shrinkage on both axes. The tighter axis is reported.
 */
export function spreadWarning(placement: Placement, margin = 0): SpreadWarning | null {
  const system = systemOf(placement.systemId);
  if (!system || system.lattice.kind !== 'points' || placement.items.length < 2) return null;
  const play = playOf(placement, margin);
  if (!play) return null;
  const sites = builtSites(system.lattice, placement);
  const extent = (k: 0 | 1): number => round(Math.max(...sites.map((p) => p[k])) - Math.min(...sites.map((p) => p[k])));
  const noun = placement.attach === 'backer' ? 'slots' : 'hooks';
  const spacing = spacingOf(placement.params);
  let worst: SpreadWarning | null = null;
  for (const [axis, spread, p] of [
    ['x', extent(0), play.x],
    ['z', extent(1), play.z],
  ] as const) {
    if (spread <= 0) continue;
    const tolerated = (100 * p) / spread;
    // 1e-9: a layout exactly at the threshold (0.3 mm of play over 100 mm) does not warn.
    if (tolerated < WARN_BELOW_PCT - 1e-9 && (worst === null || tolerated < worst.tolerated)) worst = { axis, spread, play: p, tolerated, spacing, noun };
  }
  return worst;
}

/** The placement as the build gets it: Spacing added to its params when it is not 0, else the same object. */
export function withSpacing(placement: Placement, pct: number): Placement {
  return pct === 0 ? placement : { ...placement, params: { ...placement.params, spacing: pct } };
}
