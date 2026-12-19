// Fit-test coupons (DESIGN §7.7): small plates that go on the board alone, one fit each, built by the registry's own
// params and build() so that a coupon that fits means the part fits. Output in print orientation, laid out.
import type { Manifold } from 'manifold-3d';
import { RY_MINUS } from '../export/orient';
import { fromBasis, identity } from '../geom/mat4';
import { Arena, checkStatus, meshOfManifold } from '../geom/manifoldBridge';
import type { Pace } from '../geom/pace';
import type { Mat4, TriMesh, Vec2 } from '../geom/types';
import { AppError } from '../rpc/protocol';
import { boxXYZ } from '../systems/profile';
import { connectorOf, effectiveParams, systemOf } from '../systems/registry';
import { BACKER_T, slotCut, slotPctLabel, slotToleranceOf } from '../systems/multiconnect';
import { builtWidth, seat } from '../systems/skadis';
import { spacingOf, spacingSuffix, spreadX } from '../systems/spacing';
import { COUPON_LETTERS, markLabel, type CouponMark } from './couponLetters';
import { LETTER, letterSolid, type Letter } from './letters';
import type { AttachMode, ConnectorDef, ManifoldApi, MountSystem, Params, Role, SiteCtx } from '../systems/types';

export interface CouponRequest {
  systemId: string;
  connectorId: string;
  attach: AttachMode;
  /** Overrides, as a placement's: the registry's defaults fill the rest. */
  params: Params;
  /** The printer fit the set brackets (§7.1 "Printer fit"). */
  fitXy: number;
  /**
   * The pieces to build, by letter (owner decision 33: a user's Skadis download is USER_SKADIS_PIECES, A to C); in the
   * set's order whatever the order here, each named as in the full set. Absent: the whole set. A letter the set does
   * not have, or none at all, is refused.
   */
  pieces?: readonly string[];
}

export interface CouponPart {
  name: string;
  /** Print orientation, laid out on the bed: z = 0 is the bed. */
  mesh: TriMesh;
}

/** One coupon in W, as it hangs on the board, and how to turn it for printing. */
interface Coupon {
  name: string;
  solid: Manifold;
  /** T_PW: print frame ← W, before the layout's translation. */
  print: Mat4;
}

/** §7.7: the gap between plates on the bed, the Skadis plate and its notches. */
const GAP = 5;
const PLATE = { w: 14, t: 3, h: 60 };
const NOTCH = 1.5;
const NOTCH_PITCH = 3;
/** Cutting boxes reach this far past the faces they open, so no face of the cut is coplanar with the plate's. */
const PAST = 1;
/**
 * §7.7: the label pad on a Skadis plate's front (y_W < −3, away from the board), the full 14 mm from the bed side to
 * the top face as printed, so the 7 mm letter has a 7 × 9 face to stand on: y ∈ [−7, −3], z ∈ [−4.5, 4.5].
 */
const PAD = { y0: -7, z: 4.5 };

export { COUPON_LETTERS, markLabel, USER_SKADIS_PIECES, type CouponMark } from './couponLetters';

const noSite = (sW: Vec2): SiteCtx => ({
  sW,
  edgeDist: { down: Infinity, up: Infinity, left: Infinity, right: Infinity },
  silhouetteDist: { down: Infinity, up: Infinity, left: Infinity, right: Infinity },
  thickness: () => Number.NaN,
  standoff: 0,
});

/** The ends of a set get a word, tight → loose; the middle plate none. */
const end = (i: number): string => (i === 0 ? ' (tighter)' : i === 2 ? ' (looser)' : '');
const mm = (w: number): string => `${w.toFixed(2)} mm`;
export const fitLabel = (k: CouponMark, w: number, i: number): string => `${markLabel(k)} — hook ${mm(w)}${end(i)}`;
const narrower = (margin: number): string => (margin === 0 ? 'as set' : `${margin.toFixed(1)} mm narrower`);
export const supportedLabel = (k: CouponMark, w: number): string => `${markLabel(k)} — on supports, hook ${mm(w)} (${narrower(k.value)})`;
export const twoRowLabel = (k: CouponMark, w: number): string => `${markLabel(k)} — two hooks 40 mm apart, hook ${mm(w)}`;
export const wideLabel = (k: CouponMark, w: number): string => `${markLabel(k)} — two hooks ${WIDE.apart} mm apart, standing, hook ${mm(w)}`;

/** §7.7: the pieces of a Skadis plate, (z in W, role): a hook over a tab, or (the two-row plate) over a hook. */
const HOOK_TAB: readonly [number, Role][] = [
  [20, 'primary'],
  [-20, 'secondary'],
];
const TWO_ROWS: readonly [number, Role][] = [
  [20, 'primary'],
  [-20, 'primary'],
];

/**
 * The Skadis hook coupon at one fit (§7.7, D10 of L5a1): a 14 × 3 × 60 plate with a hook at the site (0, +20) and a tab
 * at (0, −20), one column, 40 mm apart. On the bed (`supported` false) the plate spans x from −w/2, so its side, the
 * hook's and the tab's are one plane, which the print rotation puts on the bed: every piece stands on its own profile.
 * Supported (§7.7 supported set, owner 2026-12-16): the plate is centred on the pieces, so on the bed they stand
 * 7 − w/2 off it and print on supports, as on a part on its side. The letter is raised on the top face as printed
 * (x = x0 + 14), on the label pad: upright as hung, read from the plate's edge. The notches, 1.5 × 1.5 through the
 * plate, 3 mm apart about its centre, are in the bottom edge on the bed and in the top edge supported, so a plate
 * whose letter printed badly still says which it is. `layout` (§7.7's two-row plate) puts a hook where the tab goes.
 */
function skadisHookCoupon(m: ManifoldApi, arena: Arena, def: ConnectorDef, q: Params, mark: CouponMark, name: string, supported = false, layout: readonly [number, Role][] = HOOK_TAB): Coupon {
  const x0 = supported ? -PLATE.w / 2 : -builtWidth(q) / 2;
  const x1 = x0 + PLATE.w;
  const plate = arena.add(boxXYZ(m, [x0, x1], [PAD.y0, 0], [-PLATE.h / 2, PLATE.h / 2]));
  const cutaway = [
    arena.add(boxXYZ(m, [x0 - 1, x1 + 1], [PAD.y0 - 1, -PLATE.t], [PAD.z, PLATE.h / 2 + 1])),
    arena.add(boxXYZ(m, [x0 - 1, x1 + 1], [PAD.y0 - 1, -PLATE.t], [-PLATE.h / 2 - 1, -PAD.z])),
  ];
  const centre = x0 + PLATE.w / 2;
  const k = mark.notches;
  for (let j = 1; j <= k; j++) {
    const cx = centre + (j - (k + 1) / 2) * NOTCH_PITCH;
    const z: [number, number] = supported ? [PLATE.h / 2 - NOTCH, PLATE.h / 2 + PAST] : [-PLATE.h / 2 - PAST, -PLATE.h / 2 + NOTCH];
    cutaway.push(arena.add(boxXYZ(m, [cx - NOTCH / 2, cx + NOTCH / 2], [-PLATE.t - PAST, PAST], z)));
  }
  const removed = arena.add(m.Manifold.union(cutaway));
  const padded = arena.add(plate.subtract(removed));
  const letter = arena.add(letterSolid(m, mark.letter, [x1, (PAD.y0 - LETTER.w) / 2, -LETTER.h / 2], [0, 1, 0], [0, 0, 1], [1, 0, 0]));
  const pieces: Manifold[] = [padded, letter];
  for (const [z, role] of layout) {
    const solids = def.build(m, q, role, 'fused', noSite([0, z]));
    for (const h of [solids.add, solids.cut, ...(solids.loose ?? []).map((l) => l.solid)]) if (h) arena.add(h);
    if (!solids.add || solids.cut || solids.loose) throw new AppError('internal', `${def.id}: a coupon takes fused pieces only.`);
    const add = solids.add;
    pieces.push(arena.add(add.translate([0, 0, z])));
    arena.free(add);
  }
  const solid = arena.add(m.Manifold.union(pieces));
  checkStatus(solid, 'coupon');
  for (const h of [plate, ...cutaway, removed, ...pieces]) arena.free(h);
  return { name, solid, print: RY_MINUS };
}

/**
 * §7.7's wide test piece H (owner decisions 19 and 31): two hooks in one row at x = ±apart/2 on an L-profile piece that
 * prints standing as hung (owner, 2026-12-17: "Rework the geometry so it can be printed standing up"), so the print
 * shrinks along its 172 mm as a real part printed upright does. A backing plate 3 thick, y_W from −3 to 0 (its back
 * face on the board's front), x ±WIDE.half, z_W from WIDE.bottom to WIDE.top; a foot along its bottom front edge,
 * y_W from −WIDE.foot to −3, WIDE.footT thick, so the piece stands on a 172 × WIDE.foot footprint and cannot tip.
 * Nothing but the hooks crosses y_W = 0, so the foot never meets the board. The hooks sit at site z = 0, where a real
 * part's would, their lips WIDE.bottom − (zSeat − drop) above the bed (5.02 at the defaults; 5.15 at the 4.7 width); they print on supports.
 * The letter is raised on the front face (y_W = −3), centred above the foot, read unmirrored from the front. Fit's
 * Spacing spreads its hooks to x = ±80 · (1 + s) (systems/spacing.ts), as it spreads a part's; the piece stays 172 long.
 */
const WIDE = { apart: 160, half: 86, top: 4, bottom: -16, foot: 10, footT: 2 };
/** As hung: z_W up is the printer's +Z; couponParts puts the foot on the bed. */
const STANDING: Mat4 = identity();

function skadisWideCoupon(m: ManifoldApi, arena: Arena, def: ConnectorDef, q: Params, mark: CouponMark, name: string, spacingPct = 0): Coupon {
  const { zSeat } = seat(q);
  if (!(zSeat - (q.drop ?? Number.NaN) >= WIDE.bottom + 1)) throw new AppError('internal', `${def.id}: the wide test piece's hooks reach its foot.`);
  const plate = arena.add(boxXYZ(m, [-WIDE.half, WIDE.half], [-PLATE.t, 0], [WIDE.bottom, WIDE.top]));
  const foot = arena.add(boxXYZ(m, [-WIDE.half, WIDE.half], [-WIDE.foot, -PLATE.t + PAST], [WIDE.bottom, WIDE.bottom + WIDE.footT]));
  const lz = (WIDE.bottom + WIDE.footT + WIDE.top) / 2 - LETTER.h / 2;
  // Read from the front (−y_W), upright as hung: right is +x.
  const letter = arena.add(letterSolid(m, mark.letter, [-LETTER.w / 2, -PLATE.t, lz], [1, 0, 0], [0, 0, 1], [0, -1, 0]));
  const pieces: Manifold[] = [plate, foot, letter];
  for (const [x] of spreadX([[-WIDE.apart / 2, 0], [WIDE.apart / 2, 0]], spacingPct)) {
    const solids = def.build(m, q, 'primary', 'fused', noSite([x, 0]));
    for (const h of [solids.add, solids.cut, ...(solids.loose ?? []).map((l) => l.solid)]) if (h) arena.add(h);
    if (!solids.add || solids.cut || solids.loose) throw new AppError('internal', `${def.id}: a coupon takes fused pieces only.`);
    const add = solids.add;
    pieces.push(arena.add(add.translate([x, 0, 0])));
    arena.free(add);
  }
  const solid = arena.add(m.Manifold.union(pieces));
  checkStatus(solid, 'coupon');
  for (const h of pieces) arena.free(h);
  return { name, solid, print: STANDING };
}

/**
 * §7.7's Multiconnect slot set (coordinator, 2026-12-16: the plates of the owner's preliminary print): a plate
 * 30 × 34 × BACKER_T, x ±15, z from −22 to +12 about the seat, y_W from 0 to the board front at BACKER_T, with one slot
 * cut by the connector's own `slotCut`, running out of the lower edge; the letter raised on the front (y_W = 0, the
 * top face as printed) at its upper left, x −14 to −9, z 2.5 to 9.5 (the slot is cut from the other face, at most 4.2
 * deep); and `notches` 1.6 × 1.5 in the top edge from x = −12, 3 mm apart, 1 mm above the letter. Printed slot face down: Rx(−90°) puts y_W = BACKER_T on the bed. Re-centred on the default after the
 * owner's print (2026-12-16: 1.000 fit best, with a little wiggle, 1.025 looser): Slot fit −1.0 %, 0 % and +1.0 %
 * (coordinator, 2026-12-16: every plate a value the slider can be set to; −1.0 % is its low end). Each plate is built
 * at its own tolerance, `slotToleranceOf` as the slider's percent.
 */
const SLOT_PLATE = { w: 30, below: 22, above: 12 };
/** The slot plate's letter box, lower-left corner (x, z) on the front face. */
const SLOT_LETTER: Vec2 = [-14, 2.5];
const SLOT_NOTCH = { w: 1.6, deep: 1.5, x0: -12, pitch: 3 };
/** Rx(−90°): x' = x, y' = z, z' = −y (column-major). */
const SLOT_FACE_DOWN: Mat4 = fromBasis([1, 0, 0], [0, 0, -1], [0, 1, 0], [0, 0, 0]);
export const slotLabel = (k: CouponMark, i: number): string => `${markLabel(k)} — Slot fit ${slotPctLabel(k.value)}${end(i)}`;

function slotCoupon(m: ManifoldApi, arena: Arena, mark: CouponMark, i: number): Coupon {
  const s = slotToleranceOf(mark.value);
  const { w, below, above } = SLOT_PLATE;
  const plate = arena.add(boxXYZ(m, [-w / 2, w / 2], [0, BACKER_T], [-below, above]));
  const cut = arena.add(slotCut(m, s, below + 1));
  const placed = arena.add(cut.translate([0, BACKER_T, 0]));
  arena.free(cut);
  const cuts: Manifold[] = [placed];
  for (let n = 0; n < mark.notches; n++) {
    const x = SLOT_NOTCH.x0 + n * SLOT_NOTCH.pitch;
    cuts.push(arena.add(boxXYZ(m, [x, x + SLOT_NOTCH.w], [-PAST, BACKER_T + PAST], [above - SLOT_NOTCH.deep, above + PAST])));
  }
  const all = arena.add(m.Manifold.union(cuts));
  const slotted = arena.add(plate.subtract(all));
  const letter = arena.add(letterSolid(m, mark.letter, [SLOT_LETTER[0], 0, SLOT_LETTER[1]], [1, 0, 0], [0, 0, 1], [0, -1, 0]));
  const solid = arena.add(slotted.add(letter));
  checkStatus(solid, 'coupon');
  for (const h of [plate, ...cuts, all, slotted, letter]) arena.free(h);
  return { name: slotLabel(mark, i), solid, print: SLOT_FACE_DOWN };
}

const slotSet: CouponSet = (m, arena, _s, _d, req) => COUPON_LETTERS.slotFit.flatMap((k, i) => (wanted(req, k) ? [slotCoupon(m, arena, k, i)] : []));

/** Whether `req` asks for the piece marked `k` (all when it names none). */
const wanted = (req: CouponRequest, k: CouponMark): boolean => req.pieces === undefined || req.pieces.includes(k.letter);

/** The letters of each connector's set (§7.7), for checking a request's `pieces`. */
const LETTERS_OF: Record<string, readonly string[]> = {
  'multiboard.slot': COUPON_LETTERS.slotFit.map((k) => k.letter),
  'opengrid.slot': COUPON_LETTERS.slotFit.map((k) => k.letter),
  'skadis.hook': [...COUPON_LETTERS.skadisFit, ...COUPON_LETTERS.skadisSupported, ...COUPON_LETTERS.skadisTwoRows, ...COUPON_LETTERS.skadisWide].map((k) => k.letter),
};

type CouponSet = (m: ManifoldApi, arena: Arena, system: MountSystem, def: ConnectorDef, req: CouponRequest) => Coupon[];

/** The coupon sets by connector id (§7.7). L5b adds the clip's, L7 the other systems'. */
const SETS: Record<string, CouponSet> = {
  'multiboard.slot': (...a) => slotSet(...a),
  'opengrid.slot': (...a) => slotSet(...a),
  'skadis.hook': (m, arena, system, def, req) => {
    const atFit = (f: number): Params => effectiveParams(system, def, { ...req.params, fitXy: f }).params;
    return [
      ...COUPON_LETTERS.skadisFit.flatMap((k, i) => {
        if (!wanted(req, k)) return [];
        const params = atFit(req.fitXy + k.value);
        return [skadisHookCoupon(m, arena, def, params, k, fitLabel(k, builtWidth(params), i))];
      }),
      // The supported set: the set's fit, printMargin after effectiveParams (which drops it) (§6.12).
      ...COUPON_LETTERS.skadisSupported.filter((k) => wanted(req, k)).map((k) => {
        const q = { ...atFit(req.fitXy), printMargin: k.value };
        return skadisHookCoupon(m, arena, def, q, k, supportedLabel(k, builtWidth(q)), true);
      }),
      // The two-row plate (owner, 2026-12-16; §6.8 Balanced, All rows): two hooks in one column, 40 mm apart, at the
      // set's fit, as the first set's plates lie. Does a part with hooks in two rows go on a real board?
      ...COUPON_LETTERS.skadisTwoRows.filter((k) => wanted(req, k)).map((k) => {
        const params = atFit(req.fitXy + k.value);
        return skadisHookCoupon(m, arena, def, params, k, twoRowLabel(k, builtWidth(params)), false, TWO_ROWS);
      }),
      // The wide test piece (owner decisions 19, 31): two hooks 160 mm apart in one row, at the set's fit, printed standing.
      // Spacing (owner decision 19) spreads its two hooks as it spreads a part's, and is named on it; the other test
      // pieces have every piece at x = 0, which Spacing does not move.
      ...COUPON_LETTERS.skadisWide.filter((k) => wanted(req, k)).map((k) => {
        const params = atFit(req.fitXy + k.value);
        const pct = spacingOf(req.params);
        return skadisWideCoupon(m, arena, def, params, k, `${wideLabel(k, builtWidth(params))}${spacingSuffix(pct)}`, pct);
      }),
    ];
  },
};

/**
 * The coupons of `req` in W, as they hang: each is a separate part that goes on the board alone. The handles are in
 * `arena`. For the tests' swept install paths and for couponParts.
 */
export function couponSolids(m: ManifoldApi, arena: Arena, req: CouponRequest): Coupon[] {
  const system = systemOf(req.systemId);
  const def = system && connectorOf(system, req.connectorId);
  const set = SETS[req.connectorId];
  if (!system || !def || !set) throw new AppError('internal', `No coupons for ${req.systemId}/${req.connectorId}.`);
  if (!def.attach.includes(req.attach) || req.attach === 'insert') throw new AppError('internal', 'Insert coupons arrive with L4a2.');
  if (req.pieces !== undefined) {
    const letters = LETTERS_OF[req.connectorId] ?? [];
    const unknown = req.pieces.filter((p) => !letters.includes(p));
    if (req.pieces.length === 0 || unknown.length > 0) throw new AppError('internal', `No test pieces ${unknown.join(', ') || '(none asked)'} in the ${req.connectorId} set.`);
  }
  return set(m, arena, system, def, req);
}

/** The coupons in print orientation, each on the bed (min z = 0), centred on x = 0, laid out along +y 5 mm apart. */
export async function couponParts(m: ManifoldApi, req: CouponRequest, pace: Pace): Promise<CouponPart[]> {
  const arena = new Arena();
  try {
    const coupons = couponSolids(m, arena, req);
    const parts: CouponPart[] = [];
    let y = 0;
    for (const { name, solid, print } of coupons) {
      await pace();
      const turned = arena.add(solid.transform(Array.from(print) as Parameters<Manifold['transform']>[0]));
      const { min, max } = turned.boundingBox();
      const placed = arena.add(turned.translate([-(min[0] + max[0]) / 2, y - min[1], -min[2]]));
      parts.push({ name, mesh: meshOfManifold(placed) });
      y += max[1] - min[1] + GAP;
      for (const h of [turned, placed, solid]) arena.free(h);
    }
    return parts;
  } finally {
    arena.dispose();
  }
}
