// Multiconnect-compatible slot for Multiboard (25 mm) and openGrid (28 mm) boards (DESIGN §7.3), Beta. Backer only
// (owner's Friday scope, 2026-12-16): every placement gets one 6.5 mm plate on the part's back carrying the slots;
// `cut` (slots into the part itself) waits for L4a2's thickness. Clean-room geometry from published numbers (MS 2.1,
// (b)); no third-party code or mesh, no Multiboard or openGrid snap or tile.
import type { Manifold, Mat4 } from 'manifold-3d';
import { EMBED } from '../geom/tolerances';
import type { Mask2D, MountContext, Rect, Vec3 } from '../geom/types';
import { AppError } from '../rpc/protocol';
import { builtSites } from './spacing';
import { prism, type YZ } from './profile';
import type { AttachMode, ConnectorDef, ConnectorSolids, Footprint, InstallPose, ManifoldApi, MountSystem, ParamDef, Params, Placement } from './types';

/** §7.3's slot half-profile in (x, e), e the depth into the part from the board front (MS 2.1 (b), turned so the wide end is deep). */
export const SLOT_HALF: readonly YZ[] = [
  [0, 0],
  [7.65, 0],
  [7.65, 0.438],
  [10.15, 2.938],
  [10.15, 4.15],
  [0, 4.15],
];
/** The slot's half-width at its widest (its round top's radius) and its depth, at slotTolerance 1. */
export const SLOT_R = 10.15;
export const SLOT_DEPTH = 4.15;
/** The published Multiconnect head's radius at its widest (r 10 against the slot's 10.15 · s, as `slotTolerance` cites). */
export const HEAD_R = 10;
/** §7.3: the backer plate's thickness ((b), the generator's default); the board front stands this far behind the back. */
export const BACKER_T = 6.5;
/** The plate's rim beyond the slot on its top and sides (§7.3). */
export const RIM = 3;
/** Full-depth plate below the seat before the 45° chamfer of the lower edge starts: the head's wide end (r 10) stays in
 *  the undercut down to about −9, where the chamfer still reaches the channel's sides. */
export const BELOW = 6;
/** The lower edge's 45° chamfer runs from the plate's face down to the part's back: BACKER_T tall. */
export const CHAMFER = BACKER_T;
/** The cut's opening is carried this far past the plate's face, so no face of the cut lies on the plate's. */
const OPEN = 0.01;
/** Segments per full turn of the slot's round top (a cut, so the finer the closer to the true circle). */
const SEGMENTS = 96;

const num = (q: Params, key: string): number => {
  const v = q[key];
  if (v === undefined || !Number.isFinite(v)) throw new Error(`multiconnect: param ${key} is missing`);
  return v;
};
const scaleOf = (q: Params): number => num(q, 'slotTolerance');

export const SLOT_PARAMS: ParamDef[] = [
  {
    key: 'slotTolerance',
    label: 'Slot tolerance',
    unit: 'x',
    default: 1.0,
    // 0.990: the tightest step that still clears the published head (r 10 against 10.15 s at the widest; the fit test
    // holds it). The owner's print (2026-12-16): 1.000 fits best on a printed tile and snap, with a little wiggle.
    min: 0.99,
    max: 1.075,
    step: 0.005,
    evidence: 'b',
    cite: 'Uniform scale of the slot, as the Multiconnect generator offers it (1.000–1.075, MS 2.1); the head already has 0.15 mm per side. The low end 0.990 is ours: the tightest step that clears the published head in the fit test. The default 1.000 fit best in the owner’s coupon print',
    group: 'fit',
    scope: 'shareable',
  },
];

const TOLERANCE = SLOT_PARAMS[0] as ParamDef;
/**
 * Step 1's Slot fit (owner, 2026-12-16: "give the user the ability to change settings via slider/text box"): the slot
 * tolerance as a percent of nominal, in 0.5 % steps over `slotTolerance`'s range (−1.0 % to +7.5 %), default 0 %.
 */
export const SLOT_PCT = {
  min: Math.round((TOLERANCE.min - 1) * 1000) / 10,
  max: Math.round((TOLERANCE.max - 1) * 1000) / 10,
  step: 0.5,
} as const;
/** A Slot fit percent as shown: "0%", "+2.5%", "−1.0%" (a true minus sign); the coupons' names use it too. */
export const slotPctLabel = (pct: number): string => (pct === 0 ? '0%' : `${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`);
/** The `slotTolerance` a Slot fit percent builds. */
export const slotToleranceOf = (pct: number): number => Math.round((1 + pct / 100) * 1e6) / 1e6;
/** The slot's opening at the board face (mm) at a Slot fit percent: 2 · 7.65 · s. */
export const slotOpening = (pct: number): number => 2 * (SLOT_HALF[1]?.[0] ?? 0) * slotToleranceOf(pct);
/** A Slot fit percent clamped to the range and rounded to its step; a non-finite value is 0. */
export function clampSlotPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const stepped = Math.round(v / SLOT_PCT.step) * SLOT_PCT.step;
  const clamped = Math.min(SLOT_PCT.max, Math.max(SLOT_PCT.min, stepped));
  return Math.round(clamped * 10) / 10 + 0;
}
/** A typed Slot fit ("−2", "-2", "+1.5", "1.5 %", "1,5"), clamped; null when it is not a number. */
export function parseSlotPct(text: string): number | null {
  const t = text.trim().replace(/[\u2212\u2013]/g, '-').replace(',', '.').replace(/\s*%$/, '');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  return clampSlotPct(Number(t));
}

/** The slot's cross-section in (x, y) of S at scale s: y = −e, the opening carried to y = +OPEN. */
function section(s: number): YZ[] {
  const half = SLOT_HALF.map(([x, e]): YZ => [x * s, e === 0 ? -OPEN : e * s]);
  // Right side from the opening down to the floor, then the left side mirrored back up.
  const right = half.slice(1, 5);
  const left = [...right].reverse().map(([x, e]): YZ => [-x, e]);
  return [...right, ...left].map(([x, e]): YZ => [x, -e]);
}

/**
 * One slot as a cut in S (§7.3): the seat (the round top's centre) at the origin, the board front at y = 0, the part
 * side y < 0. The profile scaled by s in x and depth, extruded from the seat down `below`, plus the half-profile
 * revolved 180° about the board normal for the round top. The caller places it.
 */
export function slotCut(m: ManifoldApi, s: number, below: number): Manifold {
  const channel = prism(m, section(s), 'z', -below, 0);
  // Counter-clockwise in (X, Y) = (r, y): up the axis from the floor, out along the opening, down the outer side.
  const half = SLOT_HALF.map(([x, e]): YZ => [x * s, -(e === 0 ? -OPEN : e * s)]).reverse();
  const cs = new m.CrossSection(half.map(([u, v]) => [u, v] as [number, number]));
  let turned: Manifold | null = null;
  let top: Manifold | null = null;
  try {
    // revolve: (X, Y) → (X cos θ, X sin θ, Y), θ ∈ [0°, 180°]; then (X, Y, Z) → (−X, Z, Y), a rotation: the axis is
    // S's y, and the half-turn lies at z ≥ 0.
    turned = cs.revolve(SEGMENTS, 180);
    top = turned.transform([-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1] as Mat4);
    return channel.add(top);
  } finally {
    cs.delete();
    turned?.delete();
    top?.delete();
    channel.delete();
  }
}

/** §7.3 footprint (backer): the slot and the plate's full depth and chamfer below it, open at the bottom. */
function footprint(q: Params, attach: AttachMode): Footprint {
  if (attach !== 'backer') throw new AppError('internal', `Multiconnect slot: attach ${attach} arrives with L4a2.`);
  const s = scaleOf(q);
  return { rect: { x0: -SLOT_R * s, x1: SLOT_R * s, z0: -(BELOW + CHAMFER), z1: SLOT_R * s }, open: ['down'] };
}

/** The plate's profile in (y_W, z) about the seat row: face, full depth to −BELOW, the 45° chamfer to the back. */
function plateProfile(zTop: number, zLow: number): YZ[] {
  return [
    [-EMBED, zTop],
    [BACKER_T, zTop],
    [BACKER_T, zLow],
    [0, zLow - CHAMFER],
    [-EMBED, zLow - CHAMFER],
  ];
}

/** The plate's material for one slot, in S (y less the standoff): the convex hull holds it (§6.8 step 2's bed). */
function hullPoints(q: Params, attach: AttachMode): Vec3[] {
  if (attach !== 'backer') throw new AppError('internal', `Multiconnect slot: attach ${attach} arrives with L4a2.`);
  const w = SLOT_R * scaleOf(q) + RIM;
  return plateProfile(SLOT_R * scaleOf(q) + RIM, -BELOW).flatMap(([y, z]): Vec3[] => [
    [-w, y - BACKER_T, z],
    [w, y - BACKER_T, z],
  ]);
}

/**
 * The set cells of `mask` as rectangles (x0, z0, x1, z1) in W: each row's runs, a run carried down while the next row
 * has the same run, so a rectangular contact is one rectangle.
 */
export function maskRects(mask: Mask2D): [number, number, number, number][] {
  const { x0, z0, cell, w, h, data } = mask;
  const out: [number, number, number, number][] = [];
  let open = new Map<string, { a: number; b: number; j0: number }>();
  const close = (r: { a: number; b: number; j0: number }, j1: number): void =>
    void out.push([x0 + r.a * cell, z0 + r.j0 * cell, x0 + r.b * cell, z0 + j1 * cell]);
  for (let j = 0; j <= h; j++) {
    const next = new Map<string, { a: number; b: number; j0: number }>();
    if (j < h) {
      for (let i = 0; i < w; ) {
        if (data[j * w + i] !== 1) {
          i++;
          continue;
        }
        const a = i;
        while (i < w && data[j * w + i] === 1) i++;
        const key = `${a},${i}`;
        next.set(key, open.get(key) ?? { a, b: i, j0: j });
        open.delete(key);
      }
    }
    for (const r of open.values()) close(r, j);
    open = next;
  }
  return out;
}

/** The plate of a bed-face back (§7.3 as built): the contact itself, y_W ∈ [−embed, BACKER_T]. */
function contactPlate(m: ManifoldApi, mask: Mask2D): Manifold {
  const rects = maskRects(mask);
  if (rects.length === 0) throw new AppError('internal', 'Multiconnect slot: the back has no contact.');
  const section = new m.CrossSection(rects.map(([a, b, c, d]) => [[a, b], [c, b], [c, d], [a, d]] as [number, number][]));
  let solid: Manifold | null = null;
  try {
    // Extruded along Z, then (X, Y, Z) → (x = X, y = BACKER_T − Z, z = Y): a rotation and a shift.
    solid = section.extrude(BACKER_T + EMBED);
    return solid.transform([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, BACKER_T, 0, 1] as Mat4);
  } finally {
    section.delete();
    solid?.delete();
  }
}

/**
 * The slotted backer plate in W for seats (x, z), all in one row (§7.3 as built). Upright back: the bounding rectangle
 * of the slots grown by RIM on top and sides, its lower edge BELOW + CHAMFER under the seats, chamfered at 45° so it
 * prints standing with no supports, x and top clipped to `clip` (the contact rectangle). `whole` (a bed-face back's
 * contact mask): the plate is the contact itself, so the part prints standing on it as it stood on the bed. Every
 * channel runs out of the plate's lower edge; the head enters there.
 */
export function backerPlate(m: ManifoldApi, s: number, seats: readonly [number, number][], clip: Rect, whole: Mask2D | null): Manifold {
  if (seats.length === 0) throw new AppError('internal', 'Multiconnect slot: a plate needs a slot.');
  const xs = seats.map(([x]) => x);
  const zs = seats.map(([, z]) => z);
  // One row: each corner of the plate then lies in some slot's hull prism, so the per-slot bed test covers the plate.
  if (Math.max(...zs) - Math.min(...zs) > 1e-6) throw new AppError('internal', 'Multiconnect slot: the slots of a plate share one row.');
  const r = SLOT_R * s;
  let plate: Manifold;
  let bottom: number;
  if (whole) {
    plate = contactPlate(m, whole);
    bottom = Math.min(clip.z0, whole.z0);
  } else {
    const x0 = Math.max(clip.x0, Math.min(...xs) - r - RIM);
    const x1 = Math.min(clip.x1, Math.max(...xs) + r + RIM);
    const zTop = Math.min(clip.z1, Math.max(...zs) + r + RIM);
    const zLow = Math.min(...zs) - BELOW;
    plate = prism(m, plateProfile(zTop, zLow), 'x', x0, x1);
    bottom = zLow - CHAMFER;
  }
  const temps: Manifold[] = [];
  try {
    const cuts = seats.map(([x, z]) => {
      const cut = slotCut(m, s, z - bottom + 1);
      temps.push(cut);
      const moved = cut.translate([x, BACKER_T, z]);
      temps.push(moved);
      return moved;
    });
    const all = m.Manifold.union(cuts);
    temps.push(all);
    return plate.subtract(all);
  } finally {
    for (const h of temps) h.delete();
    plate.delete();
  }
}

const ATTACH: AttachMode[] = ['backer'];

/** §7.3's lattice at pitch p: a square grid. */
const latticeOf = (p: number): MountSystem['lattice'] => ({ kind: 'points', a: [p, 0], b: [0, p], domain: [p, p] });

function slotConnector(id: string, pitch: number, lattice: MountSystem['lattice']): ConnectorDef {
  const def: ConnectorDef = {
    id,
    name: 'Multiconnect slot',
    status: 'beta',
    attach: ATTACH,
    autoAttach: () => [...ATTACH],
    roles: [{ role: 'primary', id: 'slot', label: 'Slot', footprint, requiredDepth: () => 0, hullPoints }],
    patterns: [
      { id: 'one', label: 'One slot', primary: 1, secondary: 0, stability: 1, minWidth: 0 },
      { id: 'two', label: 'Two slots', primary: 2, secondary: 0, stability: 2, minWidth: pitch + 21 },
      { id: 'three', label: 'Three slots', primary: 3, secondary: 0, stability: 3, minWidth: 2 * pitch + 21 },
    ],
    rules: { min: 1, max: 4, recommended: { min: 1, max: 2 }, minRowGap: 0, maxSpacing: 4 * pitch, maxSecondaryOffset: 0, oneRow: true },
    params: SLOT_PARAMS,
    printRule: 'any',
    printAdvice:
      'The backing plate needs no supports with the part printed upright (its lower edge is cut at 45°), on its back or on its front. Printed any other way, its edges overhang.',
    rearDepth: () => 0,
    standoff: (_q, attach) => (attach === 'backer' ? BACKER_T : 0),
    constrain: (q) => ({ params: { ...q }, clamped: [] }),
    build(_m, _q, _role, attach): ConnectorSolids {
      if (attach !== 'backer') throw new AppError('internal', `${id}: attach ${attach} arrives with L4a2.`);
      // The slots are cut into the plate by buildShared, which alone knows the plate.
      return {};
    },
    buildShared(m, q, placement: Placement, ctx: MountContext): ConnectorSolids {
      if (placement.attach !== 'backer') throw new AppError('internal', `${id}: attach ${placement.attach} arrives with L4a2.`);
      if (lattice.kind !== 'points') throw new AppError('internal', `${id}: no point lattice.`);
      const L = lattice;
      // Spacing (owner decision 19) spreads the slots in the plate; the search and the checks used the lattice's seats.
      const seats = builtSites(L, placement).map(([x, z]): [number, number] => [x, z]);
      return { add: backerPlate(m, scaleOf(q), seats, ctx.contactRect, ctx.backIsBedFace ? ctx.contact : null) };
    },
    // From 1 mm below the plate's lower edge straight up the channel to the round top (§7.3 as built).
    install(): InstallPose[] {
      return [
        { dy: 0, dz: BELOW + CHAMFER + SLOT_R + 1, tiltDeg: 0, pivot: [0, 0] },
        { dy: 0, dz: 0, tiltDeg: 0, pivot: [0, 0] },
      ];
    },
  };
  return def;
}

const ATTRIBUTION =
  'The slot is compatible with Multiconnect by David D; its dimensions come from the Multiconnect generator by BlackjackDuck (QuackWorks), numbers only, no code or files.';

const MB_LATTICE = latticeOf(25);
const OG_LATTICE = latticeOf(28);
/** The pitches of the boards a Multiconnect slot hangs on (mm), Multiboard's then openGrid's, read from their lattices. */
export const MULTICONNECT_PITCHES: readonly number[] = [MB_LATTICE, OG_LATTICE].flatMap((L) => (L.kind === 'points' ? [L.a[0]] : []));
export const MULTIBOARD_SLOT = slotConnector('multiboard.slot', 25, MB_LATTICE);
export const OPENGRID_SLOT = slotConnector('opengrid.slot', 28, OG_LATTICE);

export const MULTIBOARD: MountSystem = {
  id: 'multiboard',
  name: 'Multiboard, 25 mm',
  status: 'beta',
  attribution: `${ATTRIBUTION} For Multiboard with Multiconnect snaps; skadify makes no Multiboard snaps or tiles and is not affiliated with Multiboard.`,
  lattice: MB_LATTICE,
  // The view's opening (owner decision 43): large octagonal holes with small holes between. Multiboard publishes no
  // hole sizes (docs/research/mounting-systems.md §2.3: "UNKNOWN"), so these are the start page's picture to scale
  // (ui/Guided.tsx BoardPicture: apothem 13 and dot r 4 at a 40 px pitch, times 25/40), not a dimension.
  board: { thickness: 6.8, hole: 'head', holeW: 20, holeH: 20, sizes: [], opening: { shape: 'octagon', size: 16.25, small: 5 } },
  params: [],
  connectors: [MULTIBOARD_SLOT],
};

export const OPENGRID: MountSystem = {
  id: 'opengrid',
  name: 'openGrid, 28 mm',
  status: 'beta',
  attribution: `${ATTRIBUTION} For openGrid (by David D) with Multiconnect snaps; skadify makes no openGrid snaps or tiles and is not affiliated with openGrid.`,
  lattice: OG_LATTICE,
  // The view's opening (owner decision 43): openGrid's 25 mm square cell (its own openGrid.scad, 28 mm tile minus 3;
  // docs/research/mounting-systems.md §2.2), corners rounded as the start page's picture (rx 6 of 40), to scale.
  board: { thickness: 6.8, hole: 'head', holeW: 20, holeH: 20, sizes: [], opening: { shape: 'square', size: 25, round: 3.75 } },
  params: [],
  connectors: [OPENGRID_SLOT],
};
