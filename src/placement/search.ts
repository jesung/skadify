// Placement search for point lattices (DESIGN §6.8): offsets, valid sites, exact pattern fill, S_place, structural
// keys, the top suggestions and their warnings. Everything system-specific arrives through the registry's RoleDef,
// PatternDef and PlacementRules; this module names no system.
import {
  BELOW_BODY,
  BOARD_MAX_W,
  FIT_FILL,
  COM_DECAY,
  LEVER_GAP_MIN,
  LEVER_HIGH,
  MARGIN_SAT,
  PLACE_TIE,
  PLACE_WEIGHTS,
  PRIMARY_ROWS,
  TOP_BAND,
  SECONDARY_ROWS,
  SPAN_X_CAP,
  SPAN_Z_CAP,
  SUGGESTIONS,
} from '../geom/tolerances';
import type { Pace } from '../geom/pace';
import { countIn, perimeterMin, rectFill, summedArea } from '../geom/raster';
import { transformPoint } from '../geom/mat4';
import type { Mask2D, MountContext, Rect, Vec2, Vec3, Warning } from '../geom/types';
import { dot } from '../geom/vec';
import { recommendOrientation } from '../build/printOrient';
import { indicesOf, offsets, type Points, rowsIn, siteAt, sitesIn } from '../systems/lattice';
import { connectorOf, effectiveParams, firstConnector, systemOf } from '../systems/registry';
import type {
  AttachMode,
  ConnectorDef,
  MountSystem,
  PatternDef,
  Placement,
  PlaceRequest,
  PlaceTerm,
  Params,
  Role,
  RoleDef,
  Side,
  SiteCheck,
  SiteCtx,
  StyleDef,
  Suggestion,
  SuggestResult,
} from '../systems/types';
import { AppError } from '../rpc/protocol';

/** What the search reads of a mount: the context, and its contact mask's summed-area table and distance field. */
export interface SearchInput {
  mount: MountContext;
  sat: Uint32Array;
  dt: Float32Array;
}

/** From (x, z) along each side to the first unset cell of `mask` (cell centres; 0 when the cell itself is unset). */
function walk(mask: Mask2D, [x, z]: Vec2): Record<Side, number> {
  const { x0, z0, cell, w, h, data } = mask;
  const i = Math.floor((x - x0) / cell);
  const j = Math.floor((z - z0) / cell);
  const set = (a: number, b: number): boolean => a >= 0 && b >= 0 && a < w && b < h && data[b * w + a] === 1;
  const steps = (di: number, dj: number): number => {
    let k = 0;
    while (set(i + di * k, j + dj * k)) k++;
    return k * cell;
  };
  return { down: steps(0, -1), up: steps(0, 1), left: steps(-1, 0), right: steps(1, 0) };
}

/** §7.1's SiteCtx; edgeDist and silhouetteDist are walked on first read (no v1 hook reads them). */
class LazySite implements SiteCtx {
  private edge: Record<Side, number> | null = null;
  private silhouette: Record<Side, number> | null = null;
  constructor(
    private readonly mount: MountContext,
    readonly sW: Vec2,
    readonly standoff = 0,
  ) {}
  get edgeDist(): Record<Side, number> {
    return (this.edge ??= walk(this.mount.contact, this.sW));
  }
  get silhouetteDist(): Record<Side, number> {
    return (this.silhouette ??= walk(this.mount.silhouette, this.sW));
  }
  thickness(): number {
    return Number.NaN;
  }
}

export function siteCtxOf(mount: MountContext, sW: Vec2, standoff = 0): SiteCtx {
  return new LazySite(mount, sW, standoff);
}

/** The y_W of the board front for a placement of `def` in `attach` (§5 T_WS): 0 unless the connector says otherwise. */
export function standoffOf(def: ConnectorDef, p: Params, attach: AttachMode): number {
  return def.standoff?.(p, attach) ?? 0;
}

const shifted = (r: Rect, [x, z]: Vec2): Rect => ({ x0: r.x0 + x, z0: r.z0 + z, x1: r.x1 + x, z1: r.z1 + z });

/** The footprint of `role` at site sW in W, and the same inflated by edgeMargin on every side not declared open. */
export function footprintAt(role: RoleDef, p: Params, attach: AttachMode, mount: MountContext, sW: Vec2, standoff = 0): { rect: Rect; inflated: Rect } {
  const fp = role.footprint(p, attach, siteCtxOf(mount, sW, standoff));
  const m = p.edgeMargin ?? 0;
  const open = new Set(fp.open ?? []);
  const rect = shifted(fp.rect, sW);
  const inflated = {
    x0: rect.x0 - (open.has('left') ? 0 : m),
    x1: rect.x1 + (open.has('right') ? 0 : m),
    z0: rect.z0 - (open.has('down') ? 0 : m),
    z1: rect.z1 + (open.has('up') ? 0 : m),
  };
  return { rect, inflated };
}

/** §6.8 step 2's contact test: at least FIT_FILL of the cells whose centres lie in the rectangle are set. */
export function inContact(input: SearchInput, r: Rect): boolean {
  const { set, total } = rectFill(input.mount.contact, input.sat, r);
  return total > 0 && set >= Math.ceil(FIT_FILL * total - 1e-9);
}

/** A role's hull points for one params object and attach mode, memoised: the search asks for them at every site. */
const hullMemo = new WeakMap<RoleDef, { p: Params; attach: AttachMode; points: Vec3[] }>();
function hullPointsOf(role: RoleDef, p: Params, attach: AttachMode): Vec3[] {
  const was = hullMemo.get(role);
  if (was && was.p === p && was.attach === attach) return was.points;
  const points = role.hullPoints(p, attach);
  hullMemo.set(role, { p, attach, points });
  return points;
}

/**
 * §6.8 step 2's bed test: with the file's print bed (`mount.bed`, the back not the bed face), every hull point of the
 * piece at sW (in S, so W's y is the point's plus the standoff), in M, lies at most BELOW_BODY beyond the bed along its
 * `down`. True without a bed.
 */
export function aboveBed(role: RoleDef, p: Params, attach: AttachMode, mount: MountContext, sW: Vec2, standoff = 0): boolean {
  const { bed } = mount;
  if (!bed) return true;
  // The test is affine in the site: the farthest hull point along `down` at sW is the farthest at the origin, moved by
  // the site's own step along `down`. Memoised per role, params, attach, standoff and mount.
  const along = (v: Vec3): number => dot(bed.down, transformPoint(mount.frame.T_MW, v));
  let memo = bedMemo.get(role);
  if (!memo || memo.p !== p || memo.attach !== attach || memo.standoff !== standoff || memo.mount !== mount) {
    let far = -Infinity;
    for (const [x, y, z] of hullPointsOf(role, p, attach)) far = Math.max(far, along([x, y + standoff, z]));
    memo = { p, attach, standoff, mount, far, origin: along([0, 0, 0]) };
    bedMemo.set(role, memo);
  }
  return memo.far + along([sW[0], 0, sW[1]]) - memo.origin <= bed.level + BELOW_BODY;
}
const bedMemo = new WeakMap<RoleDef, { p: Params; attach: AttachMode; standoff: number; mount: MountContext; far: number; origin: number }>();

/** Step 2's contact test for one site; L4a2 adds the depth test. */
function siteInContact(role: RoleDef, p: Params, attach: AttachMode, input: SearchInput, sW: Vec2, standoff = 0): boolean {
  return inContact(input, footprintAt(role, p, attach, input.mount, sW, standoff).inflated);
}

/** The step-2 tests for one site: contact and, when `bedRule`, the bed test. */
function siteValid(role: RoleDef, p: Params, attach: AttachMode, input: SearchInput, sW: Vec2, bedRule = true, standoff = 0): boolean {
  return siteInContact(role, p, attach, input, sW, standoff) && (!bedRule || aboveBed(role, p, attach, input.mount, sW, standoff));
}

const overlaps = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

function roleOf(def: ConnectorDef, role: Role): RoleDef {
  const r = def.roles.find((x) => x.role === role);
  if (!r) throw new AppError('internal', `Connector ${def.id} has no ${role} piece.`);
  return r;
}

function pointsOf(system: MountSystem): Points {
  if (system.lattice.kind !== 'points') throw new AppError('internal', `System ${system.id} has no point lattice.`);
  return system.lattice;
}

/** Each item's step-2 test and the overlap test, for a placement (L4b's place.validate). */
export function checkItems(def: ConnectorDef, p: Params, placement: Placement, input: SearchInput): SiteCheck[] {
  const system = systemOf(placement.systemId);
  if (!system) throw new AppError('internal', `Unknown system ${placement.systemId}.`);
  const L = pointsOf(system);
  const at = placement.items.map((item) => {
    const sW = siteAt(L, placement.t, item.site);
    const role = roleOf(def, item.role);
    return {
      contact: siteInContact(role, p, placement.attach, input, sW, placement.standoff),
      bed: aboveBed(role, p, placement.attach, input.mount, sW, placement.standoff),
      rect: footprintAt(role, p, placement.attach, input.mount, sW, placement.standoff).rect,
    };
  });
  return at.map(({ contact, bed, rect }, item) => {
    if (!contact) return { item, ok: false, reason: 'outside-contact' };
    if (!bed) return { item, ok: false, reason: 'below-bed' };
    if (at.some((o, k) => k !== item && overlaps(rect, o.rect))) return { item, ok: false, reason: 'overlap' };
    return { item, ok: true, reason: null };
  });
}

/** §6.8 step 5: the pattern and the sorted (role, Δi, Δj) of every item relative to the leftmost primary (by x). */
export function structuralKey(patternId: string, items: readonly { role: Role; i: number; j: number; x: number }[]): string {
  const ref = items.filter((it) => it.role === 'primary').reduce<(typeof items)[number] | null>((a, b) => (!a || b.x < a.x ? b : a), null);
  if (!ref) return patternId;
  const rel = items.map((it) => `${it.role === 'primary' ? 'p' : 's'}${it.i - ref.i},${it.j - ref.j}`).sort();
  return `${patternId}:${rel.join(';')}`;
}

interface Item {
  role: Role;
  x: number;
  z: number;
  rect: Rect;
}

interface Candidate {
  pattern: PatternDef;
  t: Vec2;
  items: Item[];
  zTop: number;
  zBot: number | null;
  score: number;
  terms: Record<PlaceTerm, number>;
  key: string;
  meanX: number;
  meanZ: number;
}

/** D8's "two or more primaries": two or more top hooks, or two lower ones under one (the triangle; tabs do not count). */
const multi = (pt: PatternDef): boolean => pt.primary >= 2 || pt.below === 2;

/** Step 4's order: higher score, then smaller |mean z|, smaller |mean x|, smaller t (x, then z), then the key. */
function better(a: Candidate, b: Candidate): number {
  if (Math.abs(a.score - b.score) >= PLACE_TIE) return b.score - a.score;
  return (
    Math.abs(a.meanZ) - Math.abs(b.meanZ) ||
    Math.abs(a.meanX) - Math.abs(b.meanX) ||
    a.t[0] - b.t[0] ||
    a.t[1] - b.t[1] ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
}

/** The x nearest `target` (ties: smaller |x|, then smaller x), or null. */
function nearest(xs: readonly number[], target: number): number | null {
  let best: number | null = null;
  for (const x of xs) {
    if (best === null) {
      best = x;
      continue;
    }
    const d = Math.abs(x - target) - Math.abs(best - target);
    if (d < -1e-9 || (Math.abs(d) <= 1e-9 && (Math.abs(x) < Math.abs(best) || (Math.abs(x) === Math.abs(best) && x < best)))) best = x;
  }
  return best;
}

/** Step 3's primaries in one row: their x, or null when the row cannot take them. */
function fillPrimaries(xs: readonly number[], n: number, maxSpan: number, comX: number): number[] | null {
  if (xs.length < n) return null;
  if (n === 1) {
    const x = nearest(xs, comX);
    return x === null ? null : [x];
  }
  let pair: [number, number] | null = null;
  for (let a = 0; a < xs.length; a++) {
    for (let b = a + 1; b < xs.length; b++) {
      const xL = xs[a] as number;
      const xR = xs[b] as number;
      if (xR - xL > maxSpan + 1e-9) break;
      if (!pair) {
        pair = [xL, xR];
        continue;
      }
      const span = xR - xL - (pair[1] - pair[0]);
      const mid = Math.abs((xL + xR) / 2 - comX) - Math.abs((pair[0] + pair[1]) / 2 - comX);
      if (span > 1e-9 || (Math.abs(span) <= 1e-9 && (mid < -1e-9 || (Math.abs(mid) <= 1e-9 && xL < pair[0])))) pair = [xL, xR];
    }
  }
  return pair ? withMiddles(xs, n, pair) : null;
}

/** The n − 2 middle primaries of the pair (xL, xR): the valid sites nearest the even subdivision; null on a collision. */
function withMiddles(xs: readonly number[], n: number, [xL, xR]: readonly [number, number]): number[] | null {
  const chosen = [xL, xR];
  for (let k = 1; k < n - 1; k++) {
    const x = nearest(xs, xL + ((xR - xL) * k) / (n - 1));
    if (x === null || chosen.some((c) => Math.abs(c - x) < 1e-9)) return null;
    chosen.push(x);
  }
  return chosen.sort((a, b) => a - b);
}

/** Step 3's secondaries in one row: their x, or null. */
function fillSecondaries(xs: readonly number[], n: number, primaries: readonly number[], maxOffset: number): number[] | null {
  const targets = n === 2 ? [primaries[0] as number, primaries[primaries.length - 1] as number] : [primaries.reduce((s, x) => s + x, 0) / primaries.length];
  const out: number[] = [];
  for (const target of targets) {
    const x = nearest(xs, target);
    if (x === null || Math.abs(x - target) > maxOffset + 1e-9) return null;
    if (out.some((o) => Math.abs(o - x) < 1e-9)) return null;
    out.push(x);
  }
  return out;
}

/**
 * The free length of a lock zone (§6.8 step 2): from the top of the highest set silhouette cell whose centre lies in
 * it to its top; the whole zone when none is set. `sat` is the silhouette's summed-area table: a binary search on rows.
 */
export function lockFreeIn(mask: Mask2D, sat: Uint32Array, zone: Rect): number {
  const { x0, z0, cell, w, h } = mask;
  const i0 = Math.max(0, Math.ceil((zone.x0 - x0) / cell - 0.5));
  const i1 = Math.min(w, Math.floor((zone.x1 - x0) / cell - 0.5) + 1);
  const j0 = Math.max(0, Math.ceil((zone.z0 - z0) / cell - 0.5));
  const j1 = Math.min(h, Math.floor((zone.z1 - z0) / cell - 0.5) + 1);
  if (i1 <= i0 || j1 <= j0 || countIn(sat, w, i0, j0, i1, j1) === 0) return zone.z1 - zone.z0;
  // The highest row j in [j0, j1) with a set cell: the smallest lo such that rows [lo, j1) hold none.
  let lo = j0;
  let hi = j1 - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countIn(sat, w, i0, mid, i1, j1) > 0) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, zone.z1 - (z0 + (lo + 1) * cell));
}

/**
 * The free length of the lock zone above each top primary of `placement` (§6.8 step 2; GF14): the primaries whose z_W
 * is the highest primary's (within 1e-9), each measured with `lockFreeIn`; undefined for every other item, and for all
 * of them when the connector has no `lock`. The search reads it for every card it offers (Suggestion.lockFree) and the
 * hand-edit check for an edited layout with room (placement/check.ts), so the two figures cannot disagree.
 */
export function topLockFree(
  def: ConnectorDef,
  p: Params,
  L: Points,
  placement: Pick<Placement, 't' | 'items'>,
  silhouette: Mask2D,
  silSat: Uint32Array,
): (number | undefined)[] {
  const { lock } = def;
  const ws = placement.items.map((it) => siteAt(L, placement.t, it.site));
  const zs = placement.items.flatMap((it, k) => (it.role === 'primary' ? [(ws[k] as Vec2)[1]] : []));
  if (!lock || zs.length === 0) return placement.items.map(() => undefined);
  const top = Math.max(...zs);
  const zone = lock.zone(p);
  return placement.items.map((it, k) => {
    const w = ws[k] as Vec2;
    return it.role === 'primary' && Math.abs(w[1] - top) < 1e-9 ? lockFreeIn(silhouette, silSat, shifted(zone, w)) : undefined;
  });
}

/** A card's placed items as (role, x_W, z_W), sorted by role, then z, then x: what the dedupe compares (GF14). */
export type SitesKey = readonly (readonly [role: Role, x: number, z: number])[];
export function sitesKey(L: Points, s: Pick<Suggestion, 'placement'>): SitesKey {
  const { t, items } = s.placement;
  return items
    .map((it): [Role, number, number] => {
      const [x, z] = siteAt(L, t, it.site);
      return [it.role, x, z];
    })
    .sort((a, b) => (a[0] === b[0] ? 0 : a[0] < b[0] ? -1 : 1) || by(a[2] - b[2]) || a[1] - b[1]);
}

/**
 * Two cards are alike (owner decision 63; GF14): the same multiset of (role, x_W, z_W), the same count and, sorted, the
 * same role at each place with x and z within 1e-6 mm. A card alike an earlier one is not offered.
 */
export function alike(a: SitesKey, b: SitesKey): boolean {
  return (
    a.length === b.length &&
    a.every(([role, x, z], k) => {
      const [r, xb, zb] = b[k] as SitesKey[number];
      return role === r && Math.abs(x - xb) < 1e-6 && Math.abs(z - zb) < 1e-6;
    })
  );
}

/** §6.8 step 5's label for a styled connector: the style and the count of each piece ("Balanced · 4 hooks"). */
function styleLabelOf(style: StyleDef, def: ConnectorDef, items: readonly Item[]): string {
  const counts = def.roles
    .map((r) => {
      const n = items.filter((it) => it.role === r.role).length;
      const noun = r.label.toLowerCase();
      return n === 0 ? '' : `${n} ${noun}${n === 1 ? '' : 's'}`;
    })
    .filter((c) => c !== '');
  return `${style.label} · ${counts.join(', ')}`;
}

const round = (v: number): number => Math.round(v);

/** §6.8 step 5's label, with a zero span left out (D15). */
function labelOf(pattern: PatternDef, items: readonly Item[]): string {
  const xs = items.map((it) => it.x);
  const zs = items.map((it) => it.z);
  const spans = [round(Math.max(...xs) - Math.min(...xs)), round(Math.max(...zs) - Math.min(...zs))].filter((s) => s > 0);
  return spans.length === 0 ? pattern.label : `${pattern.label} · ${spans.join(' × ')} mm`;
}

interface ModeResult {
  suggestions: Suggestion[];
  /** Any non-lastResort pattern filled. */
  filled: boolean;
  failure: SuggestResult['failure'];
}

async function searchMode(
  system: MountSystem,
  def: ConnectorDef,
  attach: AttachMode,
  p: Params,
  input: SearchInput,
  pace: Pace,
  bedRule = true,
): Promise<ModeResult> {
  const { mount, sat, dt } = input;
  const { contact } = mount;
  const L = pointsOf(system);
  const primary = roleOf(def, 'primary');
  const secondary = def.roles.find((r) => r.role === 'secondary') ?? null;
  const { contactRect: cr, comW } = mount;
  const Wc = cr.x1 - cr.x0;
  const Hc = cr.z1 - cr.z0;
  const m = p.edgeMargin ?? 0;
  const half = contact.cell / 2;
  const { rules } = def;
  const standoff = standoffOf(def, p, attach);
  // The part hangs `standoff` further out than its back (§7.3's backer): the lever arm from the board grows by it.
  const comOut = Math.abs(comW[1]) + standoff;

  if (countIn(sat, contact.w, 0, 0, contact.w, contact.h) === 0) {
    return { suggestions: [], filled: false, failure: { reason: 'no-contact', detail: {}, try: null } };
  }

  // D9: clearance of one footprint, memoised by role and exact position (numeric keys: no string per call).
  const clearance: Record<Role, Map<number, Map<number, number>>> = { primary: new Map(), secondary: new Map() };
  const clearOf = (it: Item): number => {
    const byX = clearance[it.role];
    let byZ = byX.get(it.x);
    if (!byZ) byX.set(it.x, (byZ = new Map()));
    let c = byZ.get(it.z);
    if (c === undefined) byZ.set(it.z, (c = perimeterMin(dt, contact, it.rect) - half));
    return c;
  };
  const itemOf = (role: RoleDef, x: number, z: number): Item => ({ role: role.role, x, z, rect: footprintAt(role, p, attach, mount, [x, z], standoff).rect });

  const patterns = def.patterns.filter((pt) => pt.minWidth <= Wc);
  // D8: on a part wide enough for a two-primary pattern, suggestions with one primary rank after those with more.
  const multiMin = Math.min(...def.patterns.filter(multi).map((pt) => pt.minWidth));
  const suggestions: Suggestion[] = [];
  // GF14: a card alike an earlier one (`alike`) is not offered; the kept cards' items, in the order they were offered.
  const offered: SitesKey[] = [];
  const fresh = (s: Suggestion): boolean => {
    const key = sitesKey(L, s);
    if (offered.some((o) => alike(o, key))) return false;
    offered.push(key);
    return true;
  };
  // The silhouette's summed-area table for the room above each card's top hooks (`topLockFree`), whenever the
  // connector has a lock zone.
  const silSat = def.lock ? await summedArea(mount.silhouette, pace) : null;
  let filled: boolean;
  if (def.styles) {
    // Step 3 with styles: each style's best layout by the rank (owner, 2026-12-17), scored for the card; then D8 on the
    // cards: on a part wide enough for two primaries a card with one top primary goes after every card with two or more.
    const picks = await selectStyled({ L, def, p, attach, input, pace, bedRule, standoff }, patterns.filter((pt) => pt.style !== undefined));
    const cards: { c: Candidate; style: StyleDef }[] = [];
    for (const style of def.styles) {
      const pick = picks.get(style.id);
      if (!pick) continue;
      const items = [...pick.xs.map((x) => itemOf(primary, x, pick.zTop)), ...pick.lower.map(([role, x, z]) => itemOf(roleOf(def, role), x, z))];
      const zBot = pick.lower.length > 0 ? Math.min(...pick.lower.map(([, , z]) => z)) : null;
      cards.push({ c: candidateOf(pick.pattern, pick.t, items, pick.zTop, zBot), style });
    }
    const wide = Wc >= multiMin;
    const order = wide && cards.some(({ c }) => multi(c.pattern)) ? [...cards.filter(({ c }) => multi(c.pattern)), ...cards.filter(({ c }) => !multi(c.pattern))] : cards;
    // After D8, so "earlier" is earlier in the order the user sees.
    for (const { c, style } of order) {
      const s = suggestionOf(system, def, attach, p, c, styleLabelOf(style, def, c.items), style.id);
      if (fresh(s)) suggestions.push(s);
    }
    filled = cards.some(({ c }) => !c.pattern.lastResort);
  } else {
    const best = new Map<string, Candidate>();
    const lastResort = new Map<string, Candidate>();
    const keep = (pattern: PatternDef, t: Vec2, items: Item[], zTop: number, zBot: number | null): void => {
      const c = candidateOf(pattern, t, items, zTop, zBot);
      const into = pattern.lastResort ? lastResort : best;
      const was = into.get(c.key);
      if (!was || better(c, was) < 0) into.set(c.key, c);
    };
    for (const t of offsets(L, [0, comW[0]])) {
      await pace();
      const rows = rowsIn(L, t, cr);
      // The valid sites of a role in one row, ascending in x; rows are validated only when the fill reaches them (the
      // primaries read the top rows, the secondaries the bottom ones).
      const valid = new Map<string, number[]>();
      const validIn = (role: RoleDef, z: number): number[] => {
        const k = `${role.role}${z}`;
        let xs = valid.get(k);
        if (!xs) {
          xs = sitesIn(L, t, { x0: cr.x0, x1: cr.x1, z0: z, z1: z })
            .filter((site) => siteValid(role, p, attach, input, [site.x, site.z], bedRule, standoff))
            .map((site) => site.x);
          valid.set(k, xs);
        }
        return xs;
      };
      for (const pattern of patterns) {
        let primaryRows = 0;
        for (const zTop of rows) {
          if (primaryRows >= PRIMARY_ROWS) break;
          const xs = fillPrimaries(validIn(primary, zTop), pattern.primary, (pattern.primary - 1) * rules.maxSpacing, comW[0]);
          if (!xs) continue;
          const prim = xs.map((x) => itemOf(primary, x, zTop));
          if (!disjoint(prim)) continue;
          primaryRows++;
          // Step 3's tabs, or the top row alone.
          if (pattern.secondary === 0) {
            keep(pattern, t, prim, zTop, null);
            continue;
          }
          if (!secondary) continue;
          let secondaryRows = 0;
          for (let r = rows.length - 1; r >= 0 && secondaryRows < SECONDARY_ROWS; r--) {
            const zBot = rows[r] as number;
            if (zBot > zTop - rules.minRowGap + 1e-9) break;
            const sx = fillSecondaries(validIn(secondary, zBot), pattern.secondary, xs, rules.maxSecondaryOffset);
            if (!sx) continue;
            const all = [...prim, ...sx.map((x) => itemOf(secondary, x, zBot))];
            if (!disjoint(all)) continue;
            secondaryRows++;
            keep(pattern, t, all, zTop, zBot);
          }
        }
      }
    }
    filled = best.size > 0;
    const pool = [...(filled ? best : lastResort).values()].sort(better);
    const ranked = Wc >= multiMin && pool.some((c) => multi(c.pattern)) ? [...pool.filter((c) => multi(c.pattern)), ...pool.filter((c) => !multi(c.pattern))] : pool;
    const labels = new Set<string>();
    for (const c of ranked) {
      if (suggestions.length >= SUGGESTIONS) break;
      const label = labelOf(c.pattern, c.items);
      if (labels.has(label)) continue;
      // The label is claimed first, so a duplicate uses it up (one card per label, as before); a skipped duplicate
      // does not take one of the SUGGESTIONS places.
      labels.add(label);
      const s = suggestionOf(system, def, attach, p, c, label);
      if (fresh(s)) suggestions.push(s);
    }
  }
  if (suggestions.length > 0) return { suggestions, filled, failure: null };
  // Nothing left: when the bed rule took the last sites (a layout fits without it), say so.
  if (bedRule && mount.bed && (await searchMode(system, def, attach, p, input, pace, false)).suggestions.length > 0) {
    return { suggestions, filled, failure: { reason: 'too-low', detail: {}, try: null } };
  }
  const need = footprintAt(primary, p, attach, mount, [0, 0], standoff).inflated;
  return {
    suggestions,
    filled,
    failure: { reason: 'too-small', detail: { contactW: Wc, contactH: Hc, needW: need.x1 - need.x0, needH: need.z1 - need.z0 }, try: null },
  };

  function disjoint(items: readonly Item[]): boolean {
    for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) if (overlaps((items[a] as Item).rect, (items[b] as Item).rect)) return false;
    return true;
  }

  /** Step 4's score and terms of a layout, its structural key and means. */
  function candidateOf(pattern: PatternDef, t: Vec2, items: Item[], zTop: number, zBot: number | null): Candidate {
    const xs = items.map((it) => it.x);
    const zs = items.map((it) => it.z);
    const px = items.filter((it) => it.role === 'primary').map((it) => it.x);
    const n = items.length;
    const rowGap = zBot === null ? LEVER_GAP_MIN : zTop - zBot;
    const spanPart = (s: number, cap: number): number => (cap > 0 ? Math.min(1, s / cap) : 0);
    const pMin = Math.min(...px);
    const pMax = Math.max(...px);
    const out = comW[0] < pMin ? pMin - comW[0] : comW[0] > pMax ? comW[0] - pMax : 0;
    const terms: Record<PlaceTerm, number> = {
      span:
        0.5 * spanPart(Math.max(...xs) - Math.min(...xs), Math.min(Wc - 2 * m, SPAN_X_CAP)) +
        0.5 * spanPart(Math.max(...zs) - Math.min(...zs), Math.min(Hc - 2 * m, SPAN_Z_CAP)),
      lever: 1 / (1 + comOut / Math.max(rowGap, LEVER_GAP_MIN)),
      com: 0.5 * (out === 0 ? 1 : Math.exp(-out / COM_DECAY)) + 0.5 * Math.min(1, Math.max(0, (zTop - comW[2]) / (0.25 * Hc) + 0.5)),
      margin: Math.min(1, Math.max(0, Math.min(...items.map(clearOf)) / MARGIN_SAT)),
      sym: 1 - Math.min(1, Math.abs(xs.reduce((s, x) => s + x, 0) / n) / (Wc / 4)),
      count: Math.min(1, n / rules.recommended.max) * (n > rules.recommended.max ? 0.5 : 1),
    };
    const score = (Object.keys(PLACE_WEIGHTS) as PlaceTerm[]).reduce((s, k) => s + PLACE_WEIGHTS[k] * terms[k], 0);
    const key = structuralKey(
      pattern.id,
      items.map((it) => {
        const [i, j] = indicesOf(L, t, [it.x, it.z]);
        return { role: it.role, i, j, x: it.x };
      }),
    );
    return { pattern, t, items, zTop, zBot, score, terms, key, meanX: xs.reduce((s, x) => s + x, 0) / n, meanZ: zs.reduce((s, z) => s + z, 0) / n };
  }

  function suggestionOf(sys: MountSystem, d: ConnectorDef, mode: AttachMode, q: Params, c: Candidate, label: string, style?: string): Suggestion {
    const warnings: Warning[] = [];
    const rowGap = c.zBot === null ? LEVER_GAP_MIN : c.zTop - c.zBot;
    if (c.items.length === 1) warnings.push({ code: 'single-pivot', severity: 'warn' });
    if (comOut / rowGap > LEVER_HIGH) warnings.push({ code: 'lever-high', severity: 'warn', detail: { ratio: comOut / rowGap } });
    if (c.zTop < comW[2]) warnings.push({ code: 'com-above-hooks', severity: 'warn' });
    const behind = d.rearDepth(q) - (q.boardT ?? 0);
    if (q.rearSpace !== undefined && behind > q.rearSpace) warnings.push({ code: 'rear-space', severity: 'warn', detail: { needed: behind, rearSpace: q.rearSpace } });
    if (mount.size.w > BOARD_MAX_W) warnings.push({ code: 'wider-than-board', severity: 'info', detail: { width: mount.size.w } });
    // The same on every card of a mount: the Export step says it once, from the build's print advice (§6.12).
    if (recommendOrientation(d, mount.frame)) warnings.push({ code: 'needs-side-print', severity: 'info' });
    const items = c.items.map((it) => ({ site: indicesOf(L, c.t, [it.x, it.z]), role: it.role }));
    // GF14: the room above the top hooks, on every card whose top hooks leave a lock plug its minFree (1e-9 under).
    const lockFree = roomOf(d, q, { t: c.t, items });
    return {
      id: `${c.key}@${c.t[0]},${c.t[1]}`,
      label,
      patternId: c.pattern.id,
      key: c.key,
      placement: { kind: 'points', systemId: sys.id, connectorId: d.id, attach: mode, params: q, standoff, t: c.t, items },
      score: c.score,
      terms: c.terms,
      stability: c.pattern.stability,
      warnings,
      ...(style !== undefined ? { style } : {}),
      ...(lockFree !== null ? { lockFree } : {}),
    };
  }

  /** The smallest free length above the top hooks of a card, when it is at least `lock.minFree`; else null. */
  function roomOf(d: ConnectorDef, q: Params, placement: Pick<Placement, 't' | 'items'>): number | null {
    if (!d.lock || !silSat) return null;
    const frees = topLockFree(d, q, L, placement, mount.silhouette, silSat).filter((f): f is number => f !== undefined);
    if (frees.length === 0) return null;
    const free = Math.min(...frees);
    return free >= d.lock.minFree(q) - 1e-9 ? free : null;
  }
}


/**
 * §6.8 step 3 with styles: tier 2 needs the COM's x at least this fraction of the hooks' x interval inside either end
 * hook, so neither end hook carries more than 1 − STRADDLE of the weight (a beam on two supports). A straddle by a hair
 * is tier 1: print and slot tolerance undo it, and it must not buy a lower top row (review, 2026-12-17: a rotated
 * rectangle's trio with the COM 1 mm inside its right hook).
 */
export const STRADDLE = 0.25;
/** §6.8 step 3 with styles: the fraction of the contact cells that may miss their mirror image on a symmetric part. */
export const SYM_TOL = 0.02;

/** The mask is mirror-symmetric about the vertical line x = axis: at most SYM_TOL of its set cells miss their image. */
export function mirrorSymmetric(m: Mask2D, axis: number): boolean {
  let filled = 0;
  let miss = 0;
  const hit = (j: number, q: number): boolean => q >= 0 && q < m.w && m.data[j * m.w + q] === 1;
  for (let j = 0; j < m.h; j++) {
    for (let i = 0; i < m.w; i++) {
      if (!m.data[j * m.w + i]) continue;
      filled++;
      const x = m.x0 + (i + 0.5) * m.cell;
      const k = Math.round((2 * axis - x - m.x0) / m.cell - 0.5);
      // One cell of slack: when the axis is off the half-cell grid, rounding moves an edge cell by one.
      if (!hit(j, k) && !hit(j, k - 1) && !hit(j, k + 1)) miss++;
    }
  }
  return filled > 0 && miss <= SYM_TOL * filled;
}

/** A piece of a layout below its top row, in W. */
type Piece = [role: Role, x: number, z: number];

/** One layout of a styled pattern and the keys it is ranked by (§6.8 step 3). */
interface Layout {
  pattern: PatternDef;
  t: Vec2;
  /** The top row's primaries, ascending. */
  xs: readonly number[];
  zTop: number;
  lower: Piece[];
  /** The hull area of all pieces, mm² (two rows: height · mean width; All rows: width · height). */
  area: number;
  /** The x extent of all pieces. */
  stance: number;
  pieces: number;
  meanX: number;
  /** The COM's x from the nearer end of the hooks' x interval; negative outside. */
  comMarginX: number;
  /** 2: the COM's x inside the hooks' interval by STRADDLE of it; 1: any sideways stance; 0: one column. */
  tier: number;
  /** The tier, raised by 3 for a pattern with two or more primaries (D8) on a part wide enough for one. */
  level: number;
  /** Every row centred on one vertical line. */
  sym: boolean;
  /** Mirror-symmetric about the COM's x. */
  mirror: boolean;
}

/** What the styled selector reads. */
interface StyledEnv {
  L: Points;
  def: ConnectorDef;
  p: Params;
  attach: AttachMode;
  input: SearchInput;
  pace: Pace;
  bedRule: boolean;
  standoff: number;
}

const by = (d: number, eps = 1e-6): number => (Math.abs(d) > eps ? d : 0);

/**
 * §6.8 step 3 with styles: per style, the best layout of its patterns over every offset, by the rank below; a style
 * with no layout is absent. On a part whose contact mirrors about the COM's x (`mirrorSymmetric`) a style takes its best
 * mirror-symmetric layout, and the unrestricted one only when it has none (owner, 2026-12-17: "Yes, always
 * symmetric"). Last-resort patterns are searched only for a style none of whose other patterns has a layout.
 */
async function selectStyled(env: StyledEnv, patterns: readonly PatternDef[]): Promise<Map<string, Layout>> {
  const { mount } = env.input;
  const symmetric = mirrorSymmetric(mount.contact, mount.comW[0]);
  const out = new Map<string, Layout>();
  const run = async (pts: readonly PatternDef[]): Promise<void> => {
    let todo = pts.filter((pt) => !out.has(pt.style as string));
    if (symmetric && todo.length > 0) for (const [s, l] of await selectOnce(env, todo, true)) out.set(s, l);
    todo = todo.filter((pt) => !out.has(pt.style as string));
    if (todo.length > 0) for (const [s, l] of await selectOnce(env, todo, false)) out.set(s, l);
  };
  await run(patterns.filter((pt) => !pt.lastResort));
  await run(patterns.filter((pt) => pt.lastResort));
  return out;
}

/**
 * One pass of the selector over `patterns` (each with a style): every offset, every top row, every top choice and every
 * lower choice the placement rule admits (nested rows; §6.8 step 3), ranked per style, lexicographic:
 *   (mirrorOnly: only layouts mirror-symmetric about the COM's x;)
 *   on a part wide enough for a two-primary pattern, the patterns with two or more primaries (D8); the tier (level:
 *   D8's 3 plus the tier); the highest top row (TOP_BAND of the best level's highest); every row centred on one line;
 *   the larger hull area; the wider stance; more top hooks; fewer pieces (All rows: more); the higher top row; the mean
 *   x nearer the COM's; the larger COM margin; the smaller t; the smaller mean x; then the pieces' (z, x), smaller
 *   first.
 * Pruned, sound while rows are further apart than TOP_BAND: a row under the band of the style's best level so far
 * (found at any offset) is searched only for a higher level, and none once that level is the style's highest. A level
 * is bounded before it is enumerated: tier 2 needs some hook interval, at least a row's pitch wide when two hooks share
 * a row, within the lower hooks' reach of the top row and inside the offset's outermost valid sites, to straddle (per
 * row, then per top choice). A lower row (lowest first), and a lower pair too narrow, is skipped when its hull could
 * not reach the area of a centred layout of at least the cap's level: the row's best, or one pooled at this row or
 * higher (whatever band drops that one drops this row too). Each skip holds only layouts the rank puts after another.
 */
async function selectOnce(env: StyledEnv, patterns: readonly PatternDef[], mirrorOnly: boolean): Promise<Map<string, Layout>> {
  const { L, def, p, attach, input, bedRule, standoff } = env;
  const { mount } = input;
  const cr = mount.contactRect;
  // D8 within a style: on a part wide enough for a two-primary pattern, a one-primary layout only when the style has
  // no other (checker, 2026-12-17: the tier alone lets a lone hook a row higher beat a pair that does not straddle).
  const wide = cr.x1 - cr.x0 >= Math.min(...def.patterns.filter(multi).map((pt) => pt.minWidth));
  const d8 = (pt: PatternDef): number => (wide && multi(pt) ? 3 : 0);
  /** A, B: the ends of the hooks' x interval; the COM's x inside it by STRADDLE of it (tier 2's test). */
  const straddles = (A: number, B: number, eps = 1e-6): boolean => {
    const margin = Math.min(comX - A, B - comX);
    return margin > eps && margin >= STRADDLE * (B - A) - 1e-9;
  };
  /**
   * Whether some hook interval [A, B] with A in [lo, a0], B in [a1, hi] and B − A at least minW straddles (a necessary
   * condition, loosened by a tolerance). For a given A the feasible B form [max(a1, (4c − A)/3, A + minW), min(hi,
   * 4c − 3A)]; its length is concave in A, so it is largest at an end of [lo, a0] or where one of its bounds changes slope.
   */
  const canStraddle = (lo: number, a0: number, a1: number, hi: number, minW = 0): boolean => {
    const c = comX;
    if (hi - lo < minW - 1e-6 || hi - lo < 1e-6 || c <= lo || c >= hi) return false;
    const room = (A: number): number =>
      A < lo || A > a0 || A >= c ? -Infinity : Math.min(hi, 4 * c - 3 * A) - Math.max(a1, (4 * c - A) / 3, c + 1e-9, A + minW);
    const at = [lo, a0, (4 * c - hi) / 3, 4 * c - 3 * a1, Math.min(a0, c - 1e-9), c - (3 * minW) / 4, c - minW / 4, hi - minW, a1 - minW];
    return Math.max(...at.map(room)) >= -1e-6;
  };
  /** The narrowest hook interval of `pattern`: two hooks in one row lie a row's pitch apart or more. */
  const minWidthOf = (pattern: PatternDef): number => (pattern.primary >= 2 || pattern.below === 2 ? L.a[0] - 1e-6 : 0);
  /** The highest level any layout of `pattern` with top row xs can reach. */
  const capOf = (pattern: PatternDef, xs: readonly number[], extent: () => readonly [number, number]): number => {
    const a0 = xs[0] as number;
    const a1 = xs[xs.length - 1] as number;
    let tier: number;
    if (typeof pattern.below === 'number') {
      // Lower hooks may widen the hooks' interval: within the top span, or nested around it within lowerSpan (under a
      // lone hook, a lone lower hook within maxSecondaryOffset).
      const reachOut = pattern.below === 1 ? (xs.length > 1 ? 0 : rules.maxSecondaryOffset) : lowerSpan(a1 - a0) - (a1 - a0);
      const reaches = (lo: number, hi: number): boolean => canStraddle(lo, a0, a1, hi, minWidthOf(pattern));
      const [eLo, eHi] = reachOut > 0 && reaches(a0 - reachOut, a1 + reachOut) ? extent() : [-Infinity, Infinity];
      tier = reaches(Math.max(a0 - reachOut, eLo), Math.min(a1 + reachOut, eHi)) ? 2 : 1;
    } else {
      // The hooks are the top row's (All rows: its columns); tabs only widen the stance.
      tier = straddles(a0, a1) ? 2 : xs.length > 1 || pattern.secondary > 0 ? 1 : 0;
    }
    return d8(pattern) + tier;
  };
  const comX = mount.comW[0];
  const { rules } = def;
  const maxRowSpan = rules.maxRowSpan ?? Infinity;
  const reach = rules.maxSecondaryOffset + 1e-9;
  const styles = [...new Set(patterns.map((pt) => pt.style as string))];
  const pools = new Map<string, { level: number; H: number; cands: Layout[] }>(styles.map((s) => [s, { level: -1, H: -Infinity, cands: [] }]));

  /** A sorted row is mirror-symmetric about x = comX. */
  const mirrored = (xs: readonly number[]): boolean => xs.every((x, i) => Math.abs(x + (xs[xs.length - 1 - i] as number) - 2 * comX) < 1e-6);
  /** The widest lower pair: maxSpacing, or wider when each end stays within maxSecondaryOffset of the top row's end. */
  const lowerSpan = (topSpan: number): number => Math.max(rules.maxSpacing, topSpan + 2 * rules.maxSecondaryOffset);
  const rankOf = (a: Layout, b: Layout): number => {
    const allRows = a.pattern.below === 'all';
    return (
      Number(b.sym) - Number(a.sym) ||
      by(b.area - a.area) ||
      by(b.stance - a.stance) ||
      b.xs.length - a.xs.length ||
      (allRows ? b.pieces - a.pieces : a.pieces - b.pieces) ||
      by(b.zTop - a.zTop) ||
      by(Math.abs(a.meanX - comX) - Math.abs(b.meanX - comX)) ||
      by(b.comMarginX - a.comMarginX) ||
      a.t[0] - b.t[0] ||
      a.t[1] - b.t[1] ||
      by(a.meanX - b.meanX) ||
      piecesOrder(a, b)
    );
  };
  const layoutOf = (pattern: PatternDef, xs: readonly number[], lower: Piece[], zTop: number, t: Vec2): Layout => {
    const x0 = xs[0] as number;
    const x1 = xs[xs.length - 1] as number;
    let lo = x0;
    let hi = x1;
    let hLo = x0;
    let hHi = x1;
    let sum = 0;
    for (const x of xs) sum += x;
    let lLo = Infinity;
    let lHi = -Infinity;
    let zMin = zTop;
    for (const [role, x, z] of lower) {
      sum += x;
      lLo = Math.min(lLo, x);
      lHi = Math.max(lHi, x);
      zMin = Math.min(zMin, z);
      if (role === 'primary') {
        hLo = Math.min(hLo, x);
        hHi = Math.max(hHi, x);
      }
    }
    const columns = pattern.below === 'all';
    const lowSpan = lower.length > 0 ? lHi - lLo : 0;
    if (lower.length > 0) {
      lo = Math.min(lo, lLo);
      hi = Math.max(hi, lHi);
    }
    // The hull of two nested rows is a trapezoid (a triangle under one point): height · mean width.
    const area = columns ? (x1 - x0) * (zTop - zMin) : ((x1 - x0 + lowSpan) * (zTop - zMin)) / 2;
    const comMarginX = Math.min(comX - hLo, hHi - comX);
    const axis = (x0 + x1) / 2;
    const sym = columns || ((xs.length < 3 || Math.abs((xs[1] as number) - axis) < 1e-6) && (lower.length === 0 || Math.abs((lLo + lHi) / 2 - axis) < 1e-6));
    const stance = hi - lo;
    // Read only by a mirror-only pass; a lower row holds at most two pieces, ascending.
    const mirror = mirrorOnly && mirrored(xs) && (columns || mirrored(lower.map((q) => q[1])));
    const straddle = straddles(hLo, hHi);
    const n = xs.length + lower.length;
    const tier = straddle ? 2 : stance > 1e-6 ? 1 : 0;
    return { pattern, t, xs, zTop, lower, area, stance, pieces: n, meanX: sum / n, comMarginX, tier, level: tier + d8(pattern), sym, mirror };
  };
  const rectOf = (role: Role, x: number, z: number): Rect => footprintAt(roleOf(def, role), p, attach, mount, [x, z], standoff).rect;
  const disjoint = (c: Layout): boolean => {
    const rects = [...c.xs.map((x) => rectOf('primary', x, c.zTop)), ...c.lower.map(([role, x, z]) => rectOf(role, x, z))];
    for (let a = 0; a < rects.length; a++) for (let b = a + 1; b < rects.length; b++) if (overlaps(rects[a] as Rect, rects[b] as Rect)) return false;
    return true;
  };

  for (const t of offsets(L, [0, comX])) {
    await env.pace();
    const rows = rowsIn(L, t, cr);
    // An offset none of whose rows maps onto itself about the COM's x holds no mirror layout. Two rows cover a lattice
    // whose rows alternate between two column phases (Skadis); another stagger would need each phase checked.
    if (mirrorOnly && !rows.slice(0, 2).some((z) => rowMirrors(t, z))) continue;
    // The valid sites of a role in row r (rows[r]), ascending in x, validated whole on first read.
    const valid: Record<Role, (number[] | undefined)[]> = { primary: [], secondary: [] };
    const validIn = (role: Role, r: number): number[] => {
      let xs = valid[role][r];
      if (!xs) {
        const piece = roleOf(def, role);
        const z = rows[r] as number;
        xs = sitesIn(L, t, { x0: cr.x0, x1: cr.x1, z0: z, z1: z })
          .filter((s) => siteValid(piece, p, attach, input, [s.x, s.z], bedRule, standoff))
          .map((s) => s.x);
        valid[role][r] = xs;
      }
      return xs;
    };
    // The extreme valid primary sites over the offset's rows: no hook of a layout lies outside them. Each row is read
    // from its ends inward, so only its outermost valid sites are tested.
    let ext: readonly [number, number] | null = null;
    const extent = (): readonly [number, number] => {
      if (!ext) {
        const piece = roleOf(def, 'primary');
        let lo = Infinity;
        let hi = -Infinity;
        for (let r = 0; r < rows.length; r++) {
          const z = rows[r] as number;
          const known = valid.primary[r];
          const xs = known ?? sitesIn(L, t, { x0: cr.x0, x1: cr.x1, z0: z, z1: z }).map((s) => s.x);
          const ok = (x: number): boolean => known !== undefined || siteValid(piece, p, attach, input, [x, z], bedRule, standoff);
          for (let i = 0; i < xs.length && (xs[i] as number) < lo; i++) {
            if (ok(xs[i] as number)) {
              lo = xs[i] as number;
              break;
            }
          }
          for (let i = xs.length - 1; i >= 0 && (xs[i] as number) > hi; i--) {
            if (ok(xs[i] as number)) {
              hi = xs[i] as number;
              break;
            }
          }
        }
        ext = [lo, hi];
      }
      return ext;
    };
    for (const style of styles) {
      const pool = pools.get(style) as { level: number; H: number; cands: Layout[] };
      const mine = patterns.filter((pt) => pt.style === style);
      const styleTop = Math.max(...mine.map((pt) => d8(pt) + 2));
      for (let rTop = 0; rTop < rows.length; rTop++) {
        const zTop = rows[rTop] as number;
        // Under the band of the style's highest layout so far (rows are 20 apart, more than TOP_BAND) only a higher level
        // can still be picked; once the style holds its highest possible level, nothing further down.
        const minLevel = zTop < pool.H - TOP_BAND - 1e-9 ? pool.level + 1 : Math.max(0, pool.level);
        if (minLevel > styleTop) break;
        // The row's sites before the validity tests, then valid ones once a pattern may still reach minLevel.
        const sites = sitesIn(L, t, { x0: cr.x0, x1: cr.x1, z0: zTop, z1: zTop });
        if (sites.length === 0) continue;
        const s0 = (sites[0] as { x: number }).x;
        const s1 = (sites[sites.length - 1] as { x: number }).x;
        let best: Layout | null = null;
        // The largest area of a centred layout already pooled at this row or higher: the band that would drop it drops
        // this row too, so a layout here that cannot beat it never ranks first.
        let pooledArea: number | null = null;
        const pooled = (): number => {
          if (pooledArea === null) {
            pooledArea = -Infinity;
            for (const c of pool.cands) if (c.sym && c.zTop >= zTop - 1e-9) pooledArea = Math.max(pooledArea, c.area);
          }
          return pooledArea;
        };
        for (const pattern of mine) {
          if (d8(pattern) + 2 < minLevel) continue;
          // The row's bound: the hooks' interval cannot reach past its sites by more than the lower hooks' reach, nor
          // past the offset's outermost valid sites; and two hooks in a row lie its pitch apart.
          if (minLevel === d8(pattern) + 2) {
            const R = pattern.below === 2 ? Math.max(rules.maxSpacing, 2 * rules.maxSecondaryOffset) : pattern.below === 1 ? rules.maxSecondaryOffset : 0;
            const w = minWidthOf(pattern);
            if (!canStraddle(s0 - R, s1, s0, s1 + R, w)) continue;
            const [eLo, eHi] = extent();
            if (!canStraddle(Math.max(s0 - R, eLo), s1, s0, Math.min(s1 + R, eHi), w)) continue;
          }
          const top = validIn('primary', rTop);
          if (top.length === 0) break;
          for (const xs of topChoices(top, pattern.primary)) {
            const cap = capOf(pattern, xs, extent);
            if (cap < minLevel) continue;
            const topSpan = (xs[xs.length - 1] as number) - (xs[0] as number);
            const wideLower = (pattern.below === 2 || pattern.secondary === 2 ? lowerSpan(topSpan) : 0) + topSpan;
            // No layout under this top row can outrank a centred best of at least its level with a larger area.
            const bar = Math.max(best !== null && best.level >= cap && best.sym ? best.area : -Infinity, pool.level >= cap ? pooled() : -Infinity);
            // The narrowest lower row (hull width less the top row's) that could still reach `bar` at height h.
            const need = (h: number): number => (bar === -Infinity ? -Infinity : (2 * (bar - 1e-6)) / h - topSpan);
            const skip = (h: number): boolean => wideLower - topSpan < need(h);
            for (const lower of lowerChoices(pattern, xs, rTop, skip, need)) {
              const c = layoutOf(pattern, xs, lower, zTop, t);
              if (mirrorOnly && !c.mirror) continue;
              if (c.level < minLevel) continue;
              if (best && (c.level < best.level || (c.level === best.level && rankOf(c, best) >= 0))) continue;
              if (disjoint(c)) best = c;
            }
          }
        }
        if (!best) continue;
        if (best.level > pool.level) {
          pool.level = best.level;
          pool.H = zTop;
          pool.cands = [best];
        } else if (zTop >= pool.H - TOP_BAND - 1e-9) {
          pool.H = Math.max(pool.H, zTop);
          pool.cands.push(best);
        }
      }
    }

    /** The top row's choices of n primaries from its valid sites `all`: a third at the valid site nearest the midpoint. */
    function* topChoices(all: readonly number[], n: number): Generator<number[]> {
      if (n === 1) {
        for (const x of all) yield [x];
        return;
      }
      for (let a = 0; a < all.length; a++) {
        for (let b = a + 1; b < all.length; b++) {
          const xL = all[a] as number;
          const xR = all[b] as number;
          if (xR - xL > (n - 1) * rules.maxSpacing + 1e-9) break;
          if (n === 2) yield [xL, xR];
          else if (n === 3) {
            const m = nearest(all, (xL + xR) / 2) as number;
            if (m > xL + 1e-9 && m < xR - 1e-9 && xR - m <= rules.maxSpacing + 1e-9 && m - xL <= rules.maxSpacing + 1e-9) yield [xL, m, xR];
          }
        }
      }
    }

    /** Every lower part the placement rule admits under the top row xs at zTop (§6.8 step 3, nested rows). */
    function* lowerChoices(
      pattern: PatternDef,
      xs: readonly number[],
      rTop: number,
      skip: (h: number) => boolean,
      need: (h: number) => number,
    ): Generator<Piece[]> {
      const zTop = rows[rTop] as number;
      if (pattern.below === 'all') {
        const all: Piece[] = [];
        let n = 1;
        for (let r = rTop + 1; r < rows.length; r++) {
          const z = rows[r] as number;
          if (z > zTop - rules.minRowGap + 1e-9) continue;
          if (z < zTop - maxRowSpan - 1e-9) break;
          const v = validIn('primary', r);
          let every = true;
          for (const x of xs) if (!v.some((o) => Math.abs(o - x) < 1e-9)) every = false;
          if (every) {
            for (const x of xs) all.push(['primary', x, z]);
            n++;
          }
        }
        if (n >= 3 && all.length + xs.length <= rules.max) yield all;
        return;
      }
      const count = pattern.secondary > 0 ? pattern.secondary : (pattern.below ?? 0);
      if (count === 0) {
        yield [];
        return;
      }
      const role: Role = pattern.secondary > 0 ? 'secondary' : 'primary';
      const a0 = xs[0] as number;
      const a1 = xs[xs.length - 1] as number;
      // Lowest row first: the tallest hull, so the bound prunes the rest.
      for (let r = rows.length - 1; r > rTop; r--) {
        const z = rows[r] as number;
        if (z > zTop - rules.minRowGap + 1e-9) break;
        if (role === 'primary' && z < zTop - maxRowSpan - 1e-9) continue;
        if (skip(zTop - z)) break;
        const v = validIn(role, r);
        const least = need(zTop - z) - 1e-9;
        if (count === 1) {
          if (least > 0) continue;
          // Within the top row's span; under a lone top hook a hook within maxSecondaryOffset, a tab within maxSpacing.
          const side = role === 'primary' ? reach : rules.maxSpacing + 1e-9;
          for (const x of v) if (xs.length > 1 ? x >= a0 - 1e-9 && x <= a1 + 1e-9 : Math.abs(x - a0) <= side) yield [[role, x, z]];
          continue;
        }
        const span = lowerSpan(a1 - a0);
        for (let a = 0; a < v.length; a++) {
          for (let b = a + 1; b < v.length; b++) {
            const xL = v[a] as number;
            const xR = v[b] as number;
            if (xR - xL > span + 1e-9) break;
            if (xR - xL < least) continue;
            if (xR - xL > rules.maxSpacing + 1e-9 && (Math.abs(xL - a0) > reach || Math.abs(xR - a1) > reach)) continue;
            // Nested: one row's span contains the other's.
            if (!((xL <= a0 + 1e-9 && xR >= a1 - 1e-9) || (a0 <= xL + 1e-9 && a1 >= xR - 1e-9))) continue;
            yield [
              [role, xL, z],
              [role, xR, z],
            ];
          }
        }
      }
    }
  }

  /** The lattice row at z, over the contact rectangle widened to be symmetric about comX, maps onto itself. */
  function rowMirrors(t: Vec2, z: number): boolean {
    const h = Math.max(comX - cr.x0, cr.x1 - comX);
    const xs = sitesIn(L, t, { x0: comX - h, x1: comX + h, z0: z, z1: z }).map((s) => s.x);
    return xs.some((x) => xs.some((y) => Math.abs(x + y - 2 * comX) < 1e-6));
  }

  const picks = new Map<string, Layout>();
  for (const style of styles) {
    const pool = pools.get(style) as { level: number; H: number; cands: Layout[] };
    const best = pool.cands.filter((c) => c.zTop >= pool.H - TOP_BAND - 1e-9).sort(rankOf)[0];
    if (best) picks.set(style, best);
  }
  return picks;
}

/** The last tie-break: the pieces' (z, x) in order, smaller first. */
function piecesOrder(a: Layout, b: Layout): number {
  const flat = (c: Layout): number[] => [...c.xs.flatMap((x) => [c.zTop, x]), ...c.lower.flatMap(([, x, z]) => [z, x])];
  const fa = flat(a);
  const fb = flat(b);
  for (let i = 0; i < Math.min(fa.length, fb.length); i++) {
    const d = by((fa[i] as number) - (fb[i] as number), 1e-9);
    if (d !== 0) return d;
  }
  return fa.length - fb.length;
}

/**
 * §6.8: the suggestions for a request, best first. Connector 'auto' takes the system's first connector that is not
 * planned; attach 'auto' tries the connector's autoAttach list in order and takes the first mode with a suggestion that
 * is not a last resort, else the first with any.
 */
export async function suggest(req: PlaceRequest, input: SearchInput, pace: Pace): Promise<SuggestResult> {
  const system = systemOf(req.systemId);
  if (!system) throw new AppError('internal', `Unknown system ${req.systemId}.`);
  const def = req.connectorId === 'auto' ? firstConnector(system) : connectorOf(system, req.connectorId);
  if (!def) throw new AppError('internal', `Unknown connector ${req.connectorId}.`);
  if (req.attach !== 'auto' && !def.attach.includes(req.attach)) throw new AppError('internal', `${def.id} cannot be attached as ${req.attach}.`);
  const modes = req.attach === 'auto' ? def.autoAttach(input.mount) : [req.attach];
  const { params } = effectiveParams(system, def, req.params);
  let first: (ModeResult & { attach: AttachMode }) | null = null;
  let any: (ModeResult & { attach: AttachMode }) | null = null;
  for (const attach of modes) {
    const r = { ...(await searchMode(system, def, attach, params, input, pace)), attach };
    first ??= r;
    if (r.filled) return { connectorId: def.id, attach, suggestions: r.suggestions, failure: null };
    if (!any && r.suggestions.length > 0) any = r;
  }
  const r = any ?? first;
  if (!r) throw new AppError('internal', `${def.id} has no attach mode.`);
  return { connectorId: def.id, attach: r.attach, suggestions: r.suggestions, failure: r.failure };
}

