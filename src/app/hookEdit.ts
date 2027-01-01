// Hand editing of the picked layout (B3b; owner decision 4; combined spec §7b): what the panel's hook list and the
// view's hole marks show. Pure. It loads with the later steps (DESIGN §3.4); what the flow, the board and the
// controller read of an edit is in hookGround.ts, which the first load holds.
import type { Mat4, MountContext, Rect, Vec2 } from '../geom/types';
import type { ItemReason, ItemStatus, PlacementIssue } from '../placement/check';
import { siteAt, sitesIn, type Points } from '../systems/lattice';
import { connectorOf, systemOf } from '../systems/registry';
import type { PlacedItem, Placement, Role } from '../systems/types';
import { addedVolume } from '../build/filament';
import { layoutName, spreadOf } from './compare';
import { editedName, emptyLine, issueLine, statusLine } from './copy/hooks';
import { fixFirst } from './copy/hooksEdit';
import { blockOf, checkFor, drawnFor, EDIT_FROM_BEHIND, editGround, editReady, fromLeft, type EditGround, type Ground } from './hookGround';
import { beyondPrinted, layoutFacts, lockRoomLine, type FactRow } from './layoutFacts';
import { pickedSuggestion } from './layoutPick';
import type { AppState } from './store';

export { blockOf, checkFor, choicesOf, EDIT_FROM_BEHIND, drawnFor, editGround, editReady, hookAttention, placementOf, recordCheck, recordDrawn, type EditChoices, type EditGround } from './hookGround';

/**
 * More empty holes than this under one part: the view marks the first of them only (each mark is an element of the
 * page), and every nearest-hole target. The panel's lists offer every hole, so none is out of reach.
 */
export const MAX_EDIT_HOLES = 400;

const same = (a: Vec2, b: Vec2): boolean => a[0] === b[0] && a[1] === b[1];

function latticeOf(placement: Placement): Points | null {
  const L = systemOf(placement.systemId)?.lattice;
  return L && L.kind === 'points' ? L : null;
}

/** A hole of the board under the part. */
export interface Hole {
  /** Lattice indices. */
  site: Vec2;
  /** Where it lies in W, mm. */
  w: Vec2;
  /** 1 is the top row. */
  row: number;
  /** 1 is the leftmost hole of its row under the part, as the edit view shows it (`EDIT_FROM_BEHIND`). */
  hole: number;
  /** The index of the item in it; null when it is empty. */
  item: number | null;
}

/**
 * The holes under the part: every lattice site in `rect` (the contact's rectangle, as the check's nearest-site search
 * reads it) and every site an item sits in, numbered by row from the top and by hole from the left. Rows and holes are
 * counted over this set, so a name is stable while the mount and the lattice offset are.
 */
export function holesOf(placement: Placement, rect: Rect): Hole[] {
  const L = latticeOf(placement);
  if (!L) return [];
  const at = new Map<string, { site: Vec2; w: Vec2 }>();
  for (const s of sitesIn(L, placement.t, rect)) at.set(`${s.i},${s.j}`, { site: [s.i, s.j], w: [s.x, s.z] });
  for (const it of placement.items) {
    const key = `${it.site[0]},${it.site[1]}`;
    if (!at.has(key)) at.set(key, { site: [it.site[0], it.site[1]], w: siteAt(L, placement.t, it.site) });
  }
  const all = [...at.values()];
  const mm = (x: number): number => Math.round(x * 1000);
  const rows = [...new Set(all.map((h) => mm(h.w[1])))].sort((a, b) => b - a);
  const out: Hole[] = [];
  rows.forEach((z, r) => {
    all
      .filter((h) => mm(h.w[1]) === z)
      .sort((a, b) => fromLeft(a.w[0], b.w[0]))
      .forEach((h, k) => {
        const item = placement.items.findIndex((it) => same(it.site, h.site));
        out.push({ ...h, row: r + 1, hole: k + 1, item: item < 0 ? null : item });
      });
  });
  return out;
}

/** One hook (or slot, or foot) of the edited layout, as the list and the view show it. */
export interface HookRow {
  /** Its number in the list: by row from the top, then from the left. */
  n: number;
  /** Its index in the placement's items. */
  item: number;
  site: Vec2;
  w: Vec2;
  role: Role;
  row: number;
  hole: number;
  /** The user placed or moved it. */
  user: boolean;
  /** `ok` until the check has answered. */
  status: ItemStatus;
  severity: 'error' | 'warn' | null;
  /** The status in a sentence; null when ok. */
  line: string | null;
  /** The nearest hole where it would be fine; null when there is none or it needs none. */
  nearest: Hole | null;
  selected: boolean;
}

export interface EditView {
  /** The board's connectors are slots (change 8). */
  slots: boolean;
  /** The picked layout's id. */
  id: string;
  edited: boolean;
  hooks: HookRow[];
  /** The empty holes under the part, by row then hole. */
  free: Hole[];
  /** The whole placement's problems; empty until the check has answered. */
  issues: PlacementIssue[];
  /** One sentence per issue. */
  issueLines: string[];
  /** The check of this placement has answered (always true for the layout as the engine made it). */
  checked: boolean;
  /** A red hook, by its number; null for none. */
  red: number | null;
  /** The download cannot go ahead: a red hook, or an issue. */
  blocked: boolean;
  /** Why, in one sentence, for the Hooks step's red dot (`flow.ts`); null when not blocked. */
  reason: string | null;
  /** No more can be added (the connector's `rules.max`). */
  full: boolean;
  /** The selected hook is being moved: the next hole picked receives it. */
  moving: boolean;
  placement: Placement;
}

type ViewState = Ground & Pick<AppState, 'mount'>;

/** What the edit view shows for `s`; null before a pick, while the comparison is open, and without a mount. */
export function editView(s: ViewState): EditView | null {
  const ground = editGround(s);
  const { mount } = s;
  if (!ground || !mount) return null;
  const { placement, edited, picked } = ground;
  const system = systemOf(placement.systemId);
  const def = system && connectorOf(system, placement.connectorId);
  if (!latticeOf(placement) || !def) return null;
  const slots = placement.attach === 'backer';
  const holes = holesOf(placement, mount.contactRect);
  const check = edited ? checkFor(placement, mount) : null;
  const selected = s.hookEdit?.selected ?? null;
  const hooks = holes
    .filter((h) => h.item !== null)
    .map((h, k): HookRow => {
      const item = h.item as number;
      const it = placement.items[item] as PlacedItem;
      const c = check?.items[item];
      const reason: ItemReason | null = c && c.status !== 'ok' ? c.status : null;
      const near = c?.nearest ? (holes.find((o) => same(o.site, c.nearest?.site as Vec2)) ?? null) : null;
      return {
        n: k + 1,
        item,
        site: h.site,
        w: h.w,
        role: it.role,
        row: h.row,
        hole: h.hole,
        user: it.user === true,
        status: c?.status ?? 'ok',
        severity: c?.severity ?? null,
        line: reason ? statusLine(reason, slots) : null,
        nearest: c?.severity === 'error' ? near : null,
        selected: selected !== null && same(selected, h.site),
      };
    });
  const issues = check?.issues ?? [];
  const block = check ? blockOf(placement, check) : null;
  const red = block?.item === null || !block ? null : (hooks.find((h) => h.item === block.item) ?? null);
  const blocked = block !== null;
  const issueLines = issues.map((i) => (i === 'empty' ? emptyLine(slots) : issueLine(i, slots)));
  return {
    slots,
    id: picked.id,
    edited,
    hooks,
    free: holes.filter((h) => h.item === null),
    issues,
    issueLines,
    checked: !edited || check !== null,
    red: red?.n ?? null,
    blocked,
    reason: block?.line ?? null,
    full: placement.items.length >= def.rules.max,
    moving: s.hookEdit?.moving === true && hooks.some((h) => h.selected),
    placement,
  };
}

/**
 * The summary's five rows for the layout as it stands (the same `layoutFacts` as the comparison): after an edit they
 * are read from the edited items, so removing the lower hooks changes "Swings or tips?". The filament is the build's
 * once it has answered, else the drawn connectors' volume.
 */
export function editFacts(s: ViewState & Pick<AppState, 'spacing'>, view: EditView, previewMm3: number | undefined): FactRow[] {
  const ground = editGround(s);
  const { place } = s;
  if (!ground || !place) return [];
  const summary = place.build?.ok === true ? place.build.summary : null;
  const built = summary ? addedVolume(summary) : null;
  const drawn = view.edited ? drawnFor(view.placement) : null;
  const addedMm3 = built ?? (view.edited ? (drawn && place.preview?.id === drawn.id ? drawn.addedMm3 : null) : (previewMm3 ?? null));
  return layoutFacts({
    placement: view.placement,
    addedMm3: view.placement.items.length === 0 ? null : addedMm3,
    // A red hook's sentence is the row's small print. A problem of the whole layout (no hooks left, feet alone, too
    // many) is said once, by the panel's status line (`issueLines`): the row says No and does not repeat it.
    ...(view.blocked && view.reason ? { fits: { ok: false as const, reason: view.red !== null ? view.reason : null } } : {}),
    // The wide-spacing warning of the hooks as they stand (owner decision 19), as the comparison shows it: at the
    // build's Spacing once it has answered, else at the Spacing set; at the set hook width, narrowed or not (lead's default, decision 85).
    spread: spreadOf(view.placement, summary ? (summary.spread?.pct ?? 0) : s.spacing),
  });
}

/**
 * The room for a lock plug above the top hooks of the picked layout as it stands (GF14): undefined when the picked
 * layout has none (no `lockFree`); its `lockFree` while it is not edited, or while the check of the edit has not
 * answered (the line does not flicker); once it has, null when no checked item carries `lockFree` (no top hook left)
 * or any item's reasons include `no-lock-room` (whatever its first reason), else the smallest `lockFree`.
 */
export function lockRoomOf(ground: EditGround, mount: MountContext | null): number | null | undefined {
  if (ground.picked.lockFree === undefined) return undefined;
  if (!ground.edited) return ground.picked.lockFree;
  const check = mount ? checkFor(ground.placement, mount) : null;
  if (!check) return ground.picked.lockFree;
  const free = check.items.flatMap((c) => (c.lockFree === undefined ? [] : [c.lockFree]));
  if (free.length === 0 || check.items.some((c) => c.reasons.includes('no-lock-room'))) return null;
  return Math.min(...free);
}

/**
 * What the picked layout's summary and primary show once the layout is edited by hand (`HooksStep`'s `edited`): the
 * name with `, edited`, the rows of the layout as it stands, the lock line (`lockRoomOf`: null once the room is lost;
 * undefined on a layout without lock room), the primary's label while a hook is red, and whether the primary waits (a
 * red hook, none left, or the check, drawing or build input not ready). Undefined while nothing is edited.
 */
export function editSummary(
  s: ViewState & Pick<AppState, 'choice' | 'spacing'>,
  view: EditView,
): { name: string | null; rows: (previewMm3: number | undefined) => FactRow[]; lockLine: string | null | undefined; primary: string | null; blocked: boolean } | undefined {
  const ground = editGround(s);
  if (!ground?.edited || !s.place) return undefined;
  const room = lockRoomOf(ground, s.mount);
  return {
    name: editedName(layoutName(s.place.result, s.choice.system, ground.picked)),
    rows: (previewMm3) => editFacts(s, view, previewMm3),
    lockLine: room === undefined ? undefined : room === null ? null : lockRoomLine(room),
    primary: view.red !== null ? fixFirst(view.slots) : null,
    blocked: !editReady(s),
  };
}

/**
 * The lock-plug line of the picked layout as it stands (GF14): the edit's `lockLine` (`editSummary`) while it is
 * edited, else the picked layout's line; null without room. The Hooks summary and the guided hooks card both read it,
 * so they cannot differ. `view`: the edit view (`editView`), null when there is none.
 */
export function lockLineNow(s: ViewState & Pick<AppState, 'choice' | 'spacing'>, view: EditView | null): string | null {
  const edited = view ? editSummary(s, view) : undefined;
  if (edited) return edited.lockLine ?? null;
  const picked = pickedSuggestion(s);
  return picked?.lockFree === undefined ? null : lockRoomLine(picked.lockFree);
}

/**
 * The picked layout as it stands, a hand edit included, has hooks or tabs further apart than was printed
 * (`beyondPrinted`; copy/beta.ts's `apart`). The Hooks summary and the guided hooks card both read it, so they cannot
 * differ. False before a pick, while the comparison is open, and on a slot board.
 */
export function apartNow(s: Ground): boolean {
  const ground = editGround(s);
  return ground !== null && beyondPrinted(ground.placement);
}

/** A mark of the view's hole layer (`viewer/holeLayer.ts`). */
export interface HoleMark {
  site: Vec2;
  /** (x_W, z_W), mm. */
  w: Vec2;
  kind: 'free' | 'hook';
  /** A hook's state; `ok` for a free hole. */
  state: 'ok' | 'red' | 'warn';
  selected: boolean;
  /** The nearest good hole of a red hook. */
  nearest: boolean;
  /** Its name, for the pointer's line. */
  label: string;
}

/** What the view draws over the part while a layout is edited. */
export interface HoleMarks {
  /** Changes whenever what is drawn does. */
  key: string;
  /** W → M. */
  T_MW: Mat4;
  /** The part's extent in (x_W, z_W) plus one hole of margin: what the camera fits. */
  rect: Rect;
  /** The margin round the part in `rect`, mm. */
  margin: number;
  /** How far the part reaches in front of the board, mm. */
  depth: number;
  marks: HoleMark[];
  /** The next hole picked receives the selected hook. */
  moving: boolean;
  /**
   * The hook the list points at, lit (owner, 2026-12-18; TODO GF2); null for none. Not in `key`: pointing redraws
   * no mark, it only lights one.
   */
  pointed?: Vec2 | null;
  /** The line shown by the pointer over an empty hole. */
  tip: string;
  /** The camera looks from behind the board, at the back of the part (`EDIT_FROM_BEHIND`); false: from the front. */
  behind: boolean;
  /** The least distance between two marks, the larger of its x and z parts, mm; 0 with fewer than two marks. */
  gap: number;
  /**
   * The side of a mark's target, CSS px, that must not overlap its neighbour's: on a touch screen 44, and the view
   * stands near enough that `gap` is at least this wide; 0 where the pointer is fine (the nearest mark is picked).
   */
  targetPx: number;
}

/**
 * The view's marks for `view` on `mount`. `name`: a hole's name; `tip`: the pointer's line over an empty hole;
 * `targetPx`: `HoleMarks.targetPx`.
 */
/** The hook the list points at (`AppState.hookPointed`) while one stands there; null for none (TODO GF2). */
export function pointedHook(view: EditView, site: Vec2 | null | undefined): Vec2 | null {
  return site && view.hooks.some((h) => h.site[0] === site[0] && h.site[1] === site[1]) ? site : null;
}

export function holeMarks(view: EditView, mount: MountContext, name: (h: { row: number; hole: number }) => string, tip: string, targetPx = 0): HoleMarks {
  const L = latticeOf(view.placement);
  // One hole of margin: the lattice's smaller step (Skadis: the 20 mm between rows).
  const steps = L ? [Math.abs(L.a[0]), Math.abs(L.b[1])].filter((v) => v > 0) : [];
  const pitch = steps.length > 0 ? Math.min(...steps) : 20;
  const s = mount.silhouette;
  const rect: Rect = { x0: s.x0 - pitch, z0: s.z0 - pitch, x1: s.x0 + s.w * s.cell + pitch, z1: s.z0 + s.h * s.cell + pitch };
  const near = view.hooks.flatMap((h) => (h.nearest ? [h.nearest.site] : []));
  const isNear = (h: Hole): boolean => near.some((n) => same(n, h.site));
  // Past the limit, the first empty holes and every nearest-hole target: a fix the panel offers is always marked.
  const free = view.free.length <= MAX_EDIT_HOLES ? view.free : [...view.free.slice(0, MAX_EDIT_HOLES), ...view.free.slice(MAX_EDIT_HOLES).filter(isNear)];
  const marks: HoleMark[] = [
    ...free.map((h): HoleMark => ({ site: h.site, w: h.w, kind: 'free', state: 'ok', selected: false, nearest: isNear(h), label: name(h) })),
    ...view.hooks.map((h): HoleMark => ({ site: h.site, w: h.w, kind: 'hook', state: h.severity === 'error' ? 'red' : h.severity === 'warn' ? 'warn' : 'ok', selected: h.selected, nearest: false, label: name(h) })),
  ];
  const key = [view.id, view.moving ? 'm' : '', tip, view.placement.t.join(','), ...marks.map((m) => `${m.site[0]},${m.site[1]}${m.kind[0]}${m.state[0]}${m.selected ? 's' : ''}${m.nearest ? 'n' : ''}`)].join('|');
  let gap = Infinity;
  for (let i = 0; i < marks.length; i++) {
    for (let j = i + 1; j < marks.length; j++) {
      const [a, b] = [marks[i] as HoleMark, marks[j] as HoleMark];
      gap = Math.min(gap, Math.max(Math.abs(a.w[0] - b.w[0]), Math.abs(a.w[1] - b.w[1])));
    }
  }
  return { key: `${key}|${targetPx}`, T_MW: mount.frame.T_MW, rect, margin: pitch, depth: mount.size.depth, marks, moving: view.moving, tip, behind: EDIT_FROM_BEHIND, gap: Number.isFinite(gap) ? gap : 0, targetPx };
}
