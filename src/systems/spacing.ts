// Spacing (owner decision 19, 2026-12-17): a print that shrinks pulls the outer connectors closer together, and a
// Skadis hook has only 0.4 mm of side play in its hole (5.0 against 4.6). Spacing spreads the built connectors sideways about the
// layout's centre by a percent the user chooses (never changed automatically). It reaches the build as the internal key
// `spacing` of the placement's params (percent). It is not a ParamDef: effectiveParams drops it, so the search,
// place.check, the hull points and the layout keys stay on the nominal lattice. Only the build moves.
//
// Only x (along the board, across the bed for a part printed as hung or on its side) is spread. A layout's rows lie
// along z, which is the printer's Z when printed as hung, where shrinkage differs and slicers do not scale. And Skadis
// rows have 0.9 mm of pitch tolerance (ROW_PLAY), so a correction there could do more harm than good.
import type { Vec2 } from '../geom/types';
import { siteAt, type Points } from './lattice';
import type { Params, Placement } from './types';

/** The setting's range and step, percent. */
export const SPACING_PCT = { min: -0.5, max: 1.5, step: 0.1 } as const;

/** A percent clamped to the range and rounded to its step; a non-finite value is 0. */
export function clampSpacingPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const stepped = Math.round(v / SPACING_PCT.step) * SPACING_PCT.step;
  const clamped = Math.min(SPACING_PCT.max, Math.max(SPACING_PCT.min, stepped));
  return Math.round(clamped * 10) / 10 + 0;
}

/** A typed percent ("0.3", "+0.3", "−0.2", "0,3 %"), clamped; null when it is not a number. */
export function parseSpacingPct(text: string): number | null {
  const t = text.trim().replace(/[\u2212\u2013]/g, '-').replace(',', '.').replace(/\s*%$/, '');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  return clampSpacingPct(Number(t));
}

/** A percent as shown: "0%", "+0.3%", "−0.2%" (a true minus sign). */
export const spacingLabel = (pct: number): string => (pct === 0 ? '0%' : `${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`);

/** What an object's name in a download gains when it is built spread (owner decision 20): " · Spacing +0.3%". */
export const spacingSuffix = (pct: number): string => (pct === 0 ? '' : ` · Spacing ${spacingLabel(pct)}`);
/** That suffix at the end of a name, whatever its value. */
export const SPACING_SUFFIX = / · Spacing [+−]\d+\.\d%$/;

/** The Spacing a placement's params carry, percent: the internal key `spacing`, clamped; 0 when absent or not finite. */
export function spacingOf(params: Readonly<Params>): number {
  const v = params.spacing;
  return v === undefined ? 0 : clampSpacingPct(v);
}

/**
 * The points spread along x about the centre of their x extent by (1 + pct / 100). At 0 the input itself is returned:
 * c + (x − c) is not always x in floating point, and 0 must build exactly what it built before the setting existed.
 */
export function spreadX(points: readonly Vec2[], pct: number): readonly Vec2[] {
  if (pct === 0 || points.length === 0) return points;
  const xs = points.map((p) => p[0]);
  const c = (Math.min(...xs) + Math.max(...xs)) / 2;
  const k = 1 + pct / 100;
  return points.map(([x, z]): Vec2 => [c + (x - c) * k, z]);
}

/** The sites the build puts the items of `placement` at: the lattice's, spread by the placement's Spacing. */
export function builtSites(L: Points, placement: Pick<Placement, 't' | 'items' | 'params'>): readonly Vec2[] {
  return spreadX(
    placement.items.map((item) => siteAt(L, placement.t, item.site)),
    spacingOf(placement.params),
  );
}

/**
 * The 3MF's object names for a build at a Spacing whose suffix is `suffix` (owner decision 20): any old suffix (a file
 * skadify spread before, loaded back) goes first, then this build's, which is empty at 0 %. So a name never states a
 * Spacing the file was not built with; a name without one is returned as it is.
 */
export function namedForSpacing<T extends { name: string }>(parts: readonly T[], suffix: string): T[] {
  return parts.map((p, k) => (SPACING_SUFFIX.test(p.name) || suffix !== '' ? { ...p, name: `${p.name.replace(SPACING_SUFFIX, '').trim() || `Body ${k + 1}`}${suffix}` } : p));
}
