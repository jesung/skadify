// How each item of a point placement sits on the part (review 2026-12-17 §3 A3, for hand edits): ok, over a hollow, off
// the part, and the search's other tests (edge clearance, the bed, overlap, the shared lift, one row); the lock-room
// recheck of a layout whose top hooks left room for a lock plug; and the nearest good site for a failing item. The tests are checkItems' own
// (contact, bed, overlap), each asked on its own, so a placement the search returns checks clean. Names no system.
import { FIT_FILL } from '../geom/tolerances';
import type { Pace } from '../geom/pace';
import { rectFill, summedArea } from '../geom/raster';
import type { Mask2D, Rect, Vec2 } from '../geom/types';
import { siteAt, sitesIn } from '../systems/lattice';
import type { ConnectorDef, Placement, Role, RoleDef } from '../systems/types';
import { AppError } from '../rpc/protocol';
import { itemAt, resolve } from './edit';
import { aboveBed, footprintAt, inContact, topLockFree, type SearchInput } from './search';

/** What the checks read of a mount: the search's input, the silhouette's table and the part's outline. */
export interface CheckInput extends SearchInput {
  silSat: Uint32Array;
  /** The silhouette (and contact) with every enclosed hole filled: inside it, a missing back is a hollow. */
  outline: Mask2D;
  outlineSat: Uint32Array;
}

const extras = new WeakMap<SearchInput['mount'], Omit<CheckInput, keyof SearchInput>>();

/** The checks' input for a mount, built once per mount. */
export async function checkInput(input: SearchInput, pace: Pace): Promise<CheckInput> {
  let more = extras.get(input.mount);
  if (!more) {
    const outline = await filledOutline(input.mount.silhouette, input.mount.contact, pace);
    more = { silSat: await summedArea(input.mount.silhouette, pace), outline, outlineSat: await summedArea(outline, pace) };
    extras.set(input.mount, more);
  }
  return { ...input, ...more };
}

/** silhouette ∪ contact (same grid), then every unset cell not reachable from the border through unset cells set. */
async function filledOutline(sil: Mask2D, contact: Mask2D, pace: Pace): Promise<Mask2D> {
  const { w, h } = sil;
  const same = contact.w === w && contact.h === h && contact.x0 === sil.x0 && contact.z0 === sil.z0 && contact.cell === sil.cell;
  const data = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) data[k] = sil.data[k] || (same && contact.data[k]) ? 1 : 0;
  // Flood the outside from the border: 2 marks outside.
  const stack: number[] = [];
  const push = (k: number): void => {
    if (data[k] === 0) {
      data[k] = 2;
      stack.push(k);
    }
  };
  for (let i = 0; i < w; i++) {
    push(i);
    push((h - 1) * w + i);
  }
  for (let j = 0; j < h; j++) {
    push(j * w);
    push(j * w + w - 1);
  }
  let n = 0;
  while (stack.length > 0) {
    if ((++n & 0xffff) === 0) await pace();
    const k = stack.pop() as number;
    const i = k % w;
    const j = (k - i) / w;
    if (i > 0) push(k - 1);
    if (i < w - 1) push(k + 1);
    if (j > 0) push(k - w);
    if (j < h - 1) push(k + w);
  }
  for (let k = 0; k < w * h; k++) data[k] = data[k] === 2 ? 0 : 1;
  return { ...sil, data };
}

/** An item's status: `ok`, or the first reason by this order. */
export type ItemStatus = 'ok' | 'off-part' | 'hollow' | 'edge' | 'below-bed' | 'overlap' | 'off-row' | 'lift-room' | 'no-lock-room';
export type ItemReason = Exclude<ItemStatus, 'ok'>;
const ORDER: readonly ItemReason[] = ['off-part', 'hollow', 'edge', 'below-bed', 'overlap', 'off-row', 'lift-room', 'no-lock-room'];
/** Warnings: the layout builds, but loses a promise (the lock plug). Everything else blocks the download. */
const WARN: ReadonlySet<ItemReason> = new Set(['no-lock-room']);

export interface ItemCheck {
  item: number;
  role: Role;
  /** Lattice indices, and the site in W (mm). */
  site: Vec2;
  w: Vec2;
  /** The user placed or moved it. */
  user: boolean;
  status: ItemStatus;
  /** Every reason that applies, in ORDER; empty when ok. */
  reasons: ItemReason[];
  severity: 'error' | 'warn' | null;
  /** With `lock`, a primary in the top row: the free length of its lock zone, mm. */
  lockFree?: number;
  /** With `nearest`, an item in error: the nearest site where it would be fine, or null when none is. */
  nearest?: { site: Vec2; w: Vec2 } | null;
}

/** Of the whole placement: no items (nothing to build); no primary (tabs alone cannot hang it); more than `rules.max`. */
export type PlacementIssue = 'empty' | 'no-primary' | 'too-many';

export interface PlacementCheck {
  items: ItemCheck[];
  issues: PlacementIssue[];
  /** No item in error and no issue: the download may go ahead. */
  buildable: boolean;
  /** Buildable and no warning. */
  ok: boolean;
}

export interface CheckOptions {
  /** The placement came from a layout with room for a lock plug (`Suggestion.lockFree`): recheck the top hooks' room. */
  lock?: boolean;
  /** Find the nearest good site for every item in error. */
  nearest?: boolean;
}

const overlaps = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

function roleOf(def: ConnectorDef, role: Role): RoleDef {
  const r = def.roles.find((x) => x.role === role);
  if (!r) throw new AppError('internal', `Connector ${def.id} has no ${role} piece.`);
  return r;
}

/** Each item's status and the placement's issues (review §3 A3). Reads the same tests as the search. */
export function checkPlacement(placement: Placement, input: CheckInput, opts: CheckOptions = {}): PlacementCheck {
  const { def, L, params } = resolve(placement);
  const ws = placement.items.map((it) => siteAt(L, placement.t, it.site));
  const primZ = placement.items.flatMap((it, k) => (it.role === 'primary' ? [(ws[k] as Vec2)[1]] : []));
  const top = primZ.length > 0 ? Math.max(...primZ) : null;
  const span = def.rules.maxRowSpan ?? Infinity;
  const lock = opts.lock ? def.lock : undefined;
  // `rules.oneRow` (a backer plate): the row holding the most items (ties: the higher) is the plate's.
  let row: number | null = null;
  if (def.rules.oneRow && ws.length > 0) {
    const count = new Map<number, number>();
    for (const [, z] of ws) count.set(z, (count.get(z) ?? 0) + 1);
    row = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
  }
  // The search's own measurement (`topLockFree`), so a card's figure and its recheck cannot disagree.
  const frees = lock ? topLockFree(def, params, L, placement, input.mount.silhouette, input.silSat) : null;
  const fps = placement.items.map((it, k) => footprintAt(roleOf(def, it.role), params, placement.attach, input.mount, ws[k] as Vec2, placement.standoff));
  const rects = fps.map((f) => f.rect);
  const inflated = fps.map((f) => f.inflated);
  const out = placement.items.map((it, k): ItemCheck => {
    const w = ws[k] as Vec2;
    const rect = rects[k] as Rect;
    const found = new Set<ItemReason>();
    // checkItems' tests, each asked on its own (it names an item's first reason only), the contact one split.
    const role = roleOf(def, it.role);
    if (!inContact(input, inflated[k] as Rect)) {
      if (inContact(input, rect)) found.add('edge');
      else {
        const { set, total } = rectFill(input.outline, input.outlineSat, rect);
        found.add(total > 0 && set >= Math.ceil(FIT_FILL * total - 1e-9) ? 'hollow' : 'off-part');
      }
    }
    if (!aboveBed(role, params, placement.attach, input.mount, w, placement.standoff)) found.add('below-bed');
    if (rects.some((o, m) => m !== k && overlaps(rect, o))) found.add('overlap');
    if (row !== null && Math.abs(w[1] - row) > 1e-6) found.add('off-row');
    if (it.role === 'primary' && top !== null && w[1] < top - span - 1e-9) found.add('lift-room');
    const lockFree = frees?.[k];
    if (lock && lockFree !== undefined && lockFree < lock.minFree(params) - 1e-9) found.add('no-lock-room');
    const reasons = ORDER.filter((r) => found.has(r));
    const severity = reasons.length === 0 ? null : reasons.some((r) => !WARN.has(r)) ? 'error' : 'warn';
    return { item: k, role: it.role, site: it.site, w, user: it.user === true, status: reasons[0] ?? 'ok', reasons, severity, ...(lockFree !== undefined ? { lockFree } : {}) };
  });
  const issues: PlacementIssue[] = [];
  if (placement.items.length === 0) issues.push('empty');
  else if (!placement.items.some((it) => it.role === 'primary')) issues.push('no-primary');
  if (placement.items.length > def.rules.max) issues.push('too-many');
  const buildable = issues.length === 0 && out.every((c) => c.severity !== 'error');
  const result: PlacementCheck = { items: out, issues, buildable, ok: buildable && out.every((c) => c.severity === null) };
  if (opts.nearest) for (const c of result.items) if (c.severity === 'error') c.nearest = nearestGood(placement, c.item, input, opts, result);
  return result;
}

/**
 * The lattice site nearest item `index` (distance in W; ties: higher z, then smaller x) at which, moved there, the item
 * has no error (with `lock`, no lock warning either) and no other item gains an error. Occupied sites are skipped. The
 * sites tried lie in the contact rectangle (a site outside it cannot pass the contact test). Null when none.
 */
export function nearestGood(placement: Placement, index: number, input: CheckInput, opts: CheckOptions = {}, now?: PlacementCheck): { site: Vec2; w: Vec2 } | null {
  const item = placement.items[index];
  if (!item) return null;
  const { L } = resolve(placement);
  const before = now ?? checkPlacement(placement, input, { lock: opts.lock });
  const bad = new Set(before.items.filter((c) => c.severity === 'error' && c.item !== index).map((c) => c.item));
  const from = siteAt(L, placement.t, item.site);
  const sites = sitesIn(L, placement.t, input.mount.contactRect)
    .map((s) => ({ site: [s.i, s.j] as Vec2, w: [s.x, s.z] as Vec2, d: Math.hypot(s.x - from[0], s.z - from[1]) }))
    .filter((s) => itemAt(placement, s.site) < 0)
    .sort((a, b) => (Math.abs(a.d - b.d) > 1e-9 ? a.d - b.d : Math.abs(a.w[1] - b.w[1]) > 1e-9 ? b.w[1] - a.w[1] : a.w[0] - b.w[0]));
  for (const s of sites) {
    const moved = { ...placement, items: placement.items.map((it, k) => (k === index ? { ...it, site: s.site } : it)) };
    const check = checkPlacement(moved, input, { lock: opts.lock });
    const mine = check.items[index] as ItemCheck;
    if (mine.severity === 'error' || (opts.lock && mine.severity === 'warn')) continue;
    if (check.items.some((c) => c.item !== index && c.severity === 'error' && !bad.has(c.item))) continue;
    return { site: s.site, w: s.w };
  }
  return null;
}
