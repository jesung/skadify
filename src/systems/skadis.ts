// IKEA Skadis-compatible board and its hook (DESIGN §7.2, §7.2.1). Every dimension comes from the params through
// seat(); nothing is hard-coded. L4a1 builds the hook fused; the insert attach mode is L4a2's (§7.2.3).
import type { Manifold } from 'manifold-3d';
import { EMBED } from '../geom/tolerances';
import { AppError } from '../rpc/protocol';
import type { MountContext, Vec3 } from '../geom/types';
import { chamfer, extrudeYZ, prism, type YZ } from './profile';
import type { AttachMode, ConnectorDef, ConnectorSolids, Footprint, InstallPose, ManifoldApi, MountSystem, ParamDef, Params, Role } from './types';

const p = (
  key: string,
  label: string,
  d: number,
  min: number,
  max: number,
  step: number,
  evidence: ParamDef['evidence'],
  cite: string,
  group: ParamDef['group'],
  fitScaled?: boolean,
): ParamDef => ({ key, label, unit: 'mm', default: d, min, max, step, evidence, cite, group, scope: 'shareable', ...(fitScaled ? { fitScaled } : {}) });

/** §7.2's board params. */
export const SKADIS_PARAMS: ParamDef[] = [
  p('slotW', 'Slot width', 5.0, 4.8, 5.3, 0.05, 'b', 'Two generators; boards measured 5.2 (c, one person)', 'fit'),
  p('slotH', 'Slot height', 15.0, 14.5, 15.5, 0.05, 'b', 'Two generators', 'fit'),
  p('boardT', 'Board thickness', 5.0, 3.0, 6.0, 0.05, 'c', '4.82 unpainted, 5.23 painted, one designer (SC 2); measure your board', 'main'),
  p('clearW', 'Side clearance', 0.2, 0.05, 0.4, 0.01, 'c', "Owner's lettered fit-test print 2026-12-17 (Bambu Lab X2D, on the bed): 4.6 cleared without rubbing, 4.7 and 4.8 cleared with effort and scraped; owner: \"Use 4.6 and retest\" (decision 30). The coupon print of 2026-12-16 found 4.6 comfortable, 4.8 scraping. 0.15 (4.7) from 2026-12-16 to 2026-12-17; 0.20 before that", 'fit', true),
  p('clearT', 'Lip clearance', 0.3, 0.1, 1.0, 0.05, 'c', 'Weak evidence', 'fit'),
  p('rearSpace', 'Room behind the board', 6.0, 3, 30, 0.5, 'd', 'Unknown; the standoff from the wall is unpublished (SK 1.2)', 'advanced'),
];

/** §7.2.1's hook params. */
export const HOOK_PARAMS: ParamDef[] = [
  p('neckH', 'Height in the slot', 6.3, 5, 8, 0.1, 'original', 'Original: the hook\'s neck from its seat to its top; the slot above it is what a lock plug fills (7.18 mm to the slot\'s tip at 6.3 and the 4.6 mm default width). 6.5 until the 4.7 mm default width (2026-12-16); kept at 6.3 when the width went back to 4.6 (owner: keep; it is the tested height, and leaves the 4.7 test piece A its full drop)', 'main'),
  p('drop', 'Drop', 5.0, 3, 6, 0.1, 'original', 'Original (a published tab totals 12, weak; ours 11.3)', 'main'),
  p('lipT', 'Lip thickness', 4.5, 2, 5, 0.1, 'original', 'Original. Owner, 2026-12-17: "Let\'s just make it thicker." 3.4 until then: printed upright the lip root is the weak point, and 4.5 makes it about 1.75 times as strong by a hand estimate, not a test (docs/research/hook-strength-upright-2026-12-17.md). Needs clearT + lipT (4.8) behind the board, inside rearSpace 6.0, whose real value is unmeasured. 3.0 until the bed-adhesion change (2026-12-16)', 'main'),
  p('coreHole', 'Hollow core in the lip', 0.3, 0, 0.6, 0.05, 'original', 'Original. Owner decision 24, 2026-12-17: "Setting wall count speficially for this part is tricky on the Bambu slicer. A hack is to insert a small vertical hollow cylinder along the weak point to add more material." The diameter of closed vertical voids in the lip (0 = none), which a slicer wraps in walls, so the lip root prints solid at 2 walls: a slice study (PrusaSlicer 2.7.2 at Bambu-like defaults, not yet Bambu Studio) found the layers above the root 24-28 % sparse infill with none and 0 % with six 0.3 pins; it checked holes of 0.2 and up (a smaller one may close in the slicer) and widths down to about 4.3 (docs/research/hook-core-void-slice-2026-12-17.md)', 'advanced'),
  p('lipChamfer', 'Lip chamfer along the bottom', 0.5, 0, 2, 0.1, 'original', 'Original: the leg along the lip\'s bottom face; the leg up its rear face is twice it. 1.2 both ways until the bed-adhesion change (2026-12-16)', 'advanced'),
  p('tabClear', 'Tab clearance', 0.5, 0, 1, 0.05, 'original', 'Original: vertical clearance under a secondary tab', 'advanced'),
];

const num = (q: Params, key: string): number => {
  const v = q[key];
  if (v === undefined || !Number.isFinite(v)) throw new Error(`skadis: param ${key} is missing`);
  return v;
};

export interface Seat {
  w: number;
  r: number;
  dz: number;
  zSeat: number;
  zRoof: number;
  usable: number;
  G: number;
  zT: number;
}
/** §7.2's seat geometry from the current params; a negative per-side clearance is floored at 0, so w ≤ slotW. */
export function seat(q: Params): Seat {
  const slotW = num(q, 'slotW');
  const w = slotW - 2 * Math.max(0, num(q, 'clearW') + (q.fitXy ?? 0));
  const r = slotW / 2;
  const dz = Math.sqrt(Math.max(0, r * r - (w / 2) * (w / 2)));
  const zSeat = -(num(q, 'slotH') / 2 - r) - dz;
  return { w, r, dz, zSeat, zRoof: -zSeat, usable: -2 * zSeat, G: num(q, 'boardT') + num(q, 'clearT'), zT: zSeat + num(q, 'neckH') };
}

/**
 * The width a piece is built at (§6.12, §7.2.1): the seat's, less `printMargin`, an internal param, never a ParamDef
 * (set after effectiveParams, which drops it) when the build narrows the hooks for supports on their sides (owner
 * decision 32), and by the supported coupons. The seat, the hull points, the footprints and the install path stay the seat's width.
 */
export const builtWidth = (q: Params): number => seat(q).w - (q.printMargin ?? 0);

/** Room kept at the top of the slot on the lifted install pose: neckH + drop ≤ usable − 2·LIFT_ROOM. */
const LIFT_ROOM = 0.2;
const TOP_CHAMFER = 2.0;
/** The hook's edge chamfer where its sides meet its top face and the lip's rear face (§7.2.1); not on the tab. */
const EDGE_CHAMFER = 0.5;
/** The bottom-rear chamfer's leg up the rear face, per unit of `lipChamfer` (its leg along the bottom face). */
const LIP_CHAMFER_RISE = 2;
const TAB_CHAMFER = 1.0;
/**
 * Lower hooks lie at most this far below the top row (§6.8 step 3; lead default): every hook goes in on one shared
 * lift, and a lifted hook passes its slot from 0.2 below to 0.7 above the nominal lift (the fit harness), so rows whose
 * pitch differs from the board's by more than 0.9 mm bind: 0.75 % over 120 mm.
 */
const MAX_ROW_SPAN = 120;
/** The rows' pitch tolerance behind MAX_ROW_SPAN (mm): 0.2 below to 0.7 above the nominal lift. Spacing's warning reads it. */
export const ROW_PLAY = 0.9;
/** A lock plug's slot keeps at least this free above the part (AU3D's single plugs start at 2 mm; lead default). */
const LOCK_FREE_MIN = 3;
/** Under a plug that sits only in the slot the part can rise by the slot it covers: that play stays this short of drop, so the lip keeps this much behind the board. */
const LOCK_PLAY_KEEP = 1;
const TAB_BACK = 0.5;

const range = (key: string): ParamDef => HOOK_PARAMS.find((d) => d.key === key) as ParamDef;

/** §7.2.1's constraints: neckH + drop ≤ usable − 0.4 (drop clamped first, then neckH), and lipChamfer ≤ lipT − 0.5. */
function constrain(q: Params): { params: Params; clamped: string[] } {
  const out = { ...q };
  const clamped: string[] = [];
  const room = seat(out).usable - 2 * LIFT_ROOM;
  const set = (key: string, v: number): void => {
    if (v < num(out, key)) {
      out[key] = v;
      clamped.push(key);
    }
  };
  if (num(out, 'neckH') + num(out, 'drop') > room) set('drop', Math.max(range('drop').min, room - num(out, 'neckH')));
  // 1e-9: drop = room − neckH can sum back to one ulp over room.
  if (num(out, 'neckH') + num(out, 'drop') > room + 1e-9) set('neckH', Math.max(range('neckH').min, room - num(out, 'drop')));
  set('lipChamfer', Math.max(0, Math.min(num(out, 'lipChamfer'), num(out, 'lipT') - 0.5)));
  return { params: out, clamped };
}

/** The hook's profile in (y, z) of S (§7.2.1). */
export function hookProfile(q: Params): YZ[] {
  const { zSeat, G, zT } = seat(q);
  const drop = num(q, 'drop');
  const lipT = num(q, 'lipT');
  const bottom = zSeat - drop;
  const lip: YZ[] = [
    [-EMBED, zSeat],
    [G, zSeat],
    [G, bottom],
    [G + lipT, bottom],
    [G + lipT, zT],
    [-EMBED, zT],
  ];
  // The lip's top-rear corner, then its bottom-rear corner (index 3 stays valid after the later vertex): lipChamfer
  // along the bottom face, twice it up the rear face. Within the ranges the rear face is neckH + drop ≥ 8 long and
  // the legs on it are at most TOP_CHAMFER 2 + 2 · 2 = 6, so they never meet.
  const c = num(q, 'lipChamfer');
  return chamfer(chamfer(lip, 4, TOP_CHAMFER), 3, c, LIP_CHAMFER_RISE * c);
}

/** The tab's profile (§7.2.1): inside the board's thickness, both rear corners chamfered. */
export function tabProfile(q: Params): YZ[] {
  const { zSeat, zT } = seat(q);
  const back = num(q, 'boardT') - TAB_BACK;
  const z0 = zSeat + num(q, 'tabClear');
  const rect: YZ[] = [
    [-EMBED, z0],
    [back, z0],
    [back, zT],
    [-EMBED, zT],
  ];
  return chamfer(chamfer(rect, 2, TAB_CHAMFER), 1, TAB_CHAMFER);
}

/** The core pins' skin (mm): at least this much material between a pin and the lip's front face and its sides. */
const CORE_SKIN = 0.55;
/** A pin stops this far, measured along z, from the hook's top and bottom faces (and their chamfers) above and below it. */
const CORE_CAP = 1.0;
/** The pins' column offset from the hook's centre line, and the most room between two rows (the slice study's). */
const CORE_X = 0.8;
const CORE_ROW_GAP = 1.3;
/** The rear row's centre keeps this plus its radius from the lip's rear face (1.2 at the study's 0.3). */
const CORE_REAR = 1.05;
const CORE_SEGMENTS = 16;

export interface CorePin {
  x: number;
  y: number;
  r: number;
  z0: number;
  z1: number;
}

/**
 * The hollow core of the hook's lip (owner decision 24, §7.2.1): closed vertical round voids, `coreHole` across, that a
 * slicer wraps in walls, so the lip root prints solid at a slicer's default walls. Two columns at x = ±0.8 (closer in
 * on a narrow hook, to keep CORE_SKIN to the sides; one at 0 if the two would come within CORE_SKIN of each other).
 * Rows from CORE_SKIN + r behind the lip's front face (y = G) to CORE_REAR + r in front of its rear face, at most
 * CORE_ROW_GAP apart but CORE_SKIN clear of each other (G + 0.7, 2.0 and 3.3 at the defaults). Each runs from CORE_CAP
 * above the lip's bottom face to CORE_CAP below the top face, each measured above and below the pin's rear edge, where
 * the rear chamfers come closest. Fully inside the solid: the outer surface does not change. [] at 0,
 * and [] when the lip is too thin for both the front skin and the rear keep.
 */
export function corePins(q: Params): CorePin[] {
  const d = num(q, 'coreHole');
  if (!(d > 0)) return [];
  const { zSeat, G, zT } = seat(q);
  const r = d / 2;
  const lipT = num(q, 'lipT');
  const yR = G + lipT;
  const zB = zSeat - num(q, 'drop');
  const c = num(q, 'lipChamfer');
  const x = Math.min(CORE_X, builtWidth(q) / 2 - CORE_SKIN - r);
  const xs = x - r >= CORE_SKIN / 2 ? [-x, x] : [0];
  const yFront = G + CORE_SKIN + r;
  const yRear = yR - CORE_REAR - r;
  const span = yRear - yFront;
  // A lip too thin to keep both skins gets none: at lipT 2 and coreHole above 0.2, say; its walls nearly fill it anyway.
  if (span < 0) return [];
  let rows = 1 + Math.ceil(span / CORE_ROW_GAP - 1e-9);
  // Rows keep CORE_SKIN between them, even if that leaves them more than CORE_ROW_GAP apart.
  while (rows > 1 && span / (rows - 1) < 2 * r + CORE_SKIN) rows--;
  const pins: CorePin[] = [];
  for (let k = 0; k < rows; k++) {
    const y = rows === 1 ? yFront : yFront + (span * k) / (rows - 1);
    const edge = y + r;
    const top = Math.min(zT, zT - (edge - (yR - TOP_CHAMFER))) - CORE_CAP;
    const bottom = Math.max(zB, zB + LIP_CHAMFER_RISE * (edge - (yR - c))) + CORE_CAP;
    if (top - bottom < 1) continue;
    for (const px of xs) pins.push({ x: px, y, r, z0: bottom, z1: top });
  }
  return pins;
}

/**
 * The hook: its profile extruded across x = ±builtWidth/2, then cut by two prisms that chamfer by EDGE_CHAMFER the edges where
 * the sides meet the top face (z = zT) and the lip's rear face (y = G + lipT). Each prism reaches 1 beyond the
 * solid at its sides and away from its chamfered face, the chamfer line carried on, so no face of it lies on one of
 * the hook's. Only z > zT −
 * EDGE_CHAMFER and y > G + lipT − EDGE_CHAMFER lose material: the neck's underside and the lip's front face stay flat.
 */
function hookSolid(m: ManifoldApi, q: Params): Manifold {
  const { zSeat, G, zT } = seat(q);
  const h = builtWidth(q) / 2;
  const c = EDGE_CHAMFER;
  const yR = G + num(q, 'lipT');
  const zB = zSeat - num(q, 'drop');
  // The kept side of a 45° line through (±h, top − c) and (±(h − c), top), carried 1 out past ±h and 1 over the top.
  const capped = (top: number, low: number): YZ[] => [
    [low, -h - 1],
    [top - c - 1, -h - 1],
    [top + 1, -h + c + 1],
    [top + 1, h - c - 1],
    [top - c - 1, h + 1],
    [low, h + 1],
  ];
  const temps: Manifold[] = [];
  const keep = (solid: Manifold): Manifold => (temps.push(solid), solid);
  try {
    const body = keep(extrudeYZ(m, hookProfile(q), -h, h));
    // Section (z, x) along y; section (x, y) along z, the same shape with its two coordinates swapped.
    const top = keep(prism(m, capped(zT, zB - 1), 'y', -EMBED - 1, yR + 1));
    const back = keep(prism(m, capped(yR, -EMBED - 1).map(([u, x]): YZ => [x, u]), 'z', zB - 1, zT + 1));
    const outer = keep(body.intersect(top)).intersect(back);
    const pins = corePins(q);
    if (pins.length === 0) return outer;
    keep(outer);
    const voids = pins.map((p) => keep(keep(m.Manifold.cylinder(p.z1 - p.z0, p.r, p.r, CORE_SEGMENTS)).translate([p.x, p.y, p.z0])));
    return outer.subtract(keep(m.Manifold.union(voids)));
  } finally {
    for (const solid of temps) solid.delete();
  }
}

/** The piece's profile extruded across x = ±w/2: its vertices, whose hull holds the fused solid (§6.8 step 2). */
function hullPointsOf(role: 'hook' | 'tab') {
  return (q: Params, attach: AttachMode): Vec3[] => {
    if (attach !== 'fused') throw new AppError('internal', `skadis.hook: attach ${attach} arrives in L4a2.`);
    const { w } = seat(q);
    return (role === 'hook' ? hookProfile(q) : tabProfile(q)).flatMap(([y, z]): Vec3[] => [
      [-w / 2, y, z],
      [w / 2, y, z],
    ]);
  };
}

function footprintOf(role: 'hook' | 'tab') {
  return (q: Params, attach: AttachMode): Footprint => {
    if (attach !== 'fused') throw new AppError('internal', `skadis.hook: attach ${attach} arrives in L4a2.`);
    const { w, zSeat, zT } = seat(q);
    const z0 = role === 'hook' ? zSeat : zSeat + num(q, 'tabClear');
    return { rect: { x0: -w / 2, z0, x1: w / 2, z1: zT } };
  };
}

export const HOOK: ConnectorDef = {
  id: 'skadis.hook',
  name: 'Skadis hook',
  status: 'stable',
  attach: ['fused'],
  autoAttach(ctx: MountContext): AttachMode[] {
    const order: AttachMode[] = ctx.backIsBedFace ? ['insert', 'fused'] : ['fused', 'insert'];
    return order.filter((a) => HOOK.attach.includes(a));
  },
  roles: [
    { role: 'primary', id: 'hook', label: 'Hook', footprint: footprintOf('hook'), requiredDepth: () => 0, hullPoints: hullPointsOf('hook') },
    { role: 'secondary', id: 'tab', label: 'Tab', footprint: footprintOf('tab'), requiredDepth: () => 0, hullPoints: hullPointsOf('tab') },
  ],
  // §7.2.1's styles (owner, 2026-12-16), in card order; stability by what holds the part's lower end: nothing 1, tabs
  // (braced, not held) 2, hooks (held against a pull) 3. None holds against a lift but a lock plug.
  styles: [
    { id: 'balanced', label: 'Balanced', line: 'Hooks in the top row and a lower row: the lower part can’t be pulled away from the board.' },
    { id: 'hook-tab', label: 'Hook + tab', line: 'Tabs below keep it from swinging sideways; its lower part can still be pulled away.' },
    { id: 'all-rows', label: 'All rows', line: `Hooks in the same columns in each row that fits, down to ${MAX_ROW_SPAN} mm below the top ones: more of the part is held against the board.` },
    { id: 'top', label: 'Top only', line: 'Fewest pieces and the easiest to hang; the lower part only rests against the board.' },
  ],
  // §7.2.1's shapes (§6.8 step 3 with styles): each pattern is one count shape of its style; positions come from the
  // rank (owner, 2026-12-17, "Before Friday"). `wide` keeps its id as Hook + tab's last resort.
  patterns: [
    { id: 'balanced', label: 'Two hooks top, two below', primary: 2, secondary: 0, stability: 3, minWidth: 49, style: 'balanced', below: 2 },
    { id: 'balanced-2-1', label: 'Two hooks top, one below', primary: 2, secondary: 0, stability: 3, minWidth: 49, style: 'balanced', below: 1 },
    { id: 'balanced-tri', label: 'One hook top, two below, spread wide', primary: 1, secondary: 0, stability: 3, minWidth: 49, style: 'balanced', below: 2 },
    { id: 'balanced-1', label: 'One hook top, one below', primary: 1, secondary: 0, stability: 3, minWidth: 0, style: 'balanced', below: 1 },
    { id: 'sturdy', label: 'Two hooks, two tabs', primary: 2, secondary: 2, stability: 2, minWidth: 49, style: 'hook-tab' },
    { id: 'standard', label: 'Two hooks, one tab', primary: 2, secondary: 1, stability: 2, minWidth: 49, style: 'hook-tab' },
    { id: 'single-2', label: 'One hook, two tabs', primary: 1, secondary: 2, stability: 2, minWidth: 49, style: 'hook-tab' },
    { id: 'single', label: 'One hook, one tab', primary: 1, secondary: 1, stability: 2, minWidth: 0, style: 'hook-tab' },
    { id: 'wide', label: 'Three hooks, two tabs', primary: 3, secondary: 2, stability: 2, minWidth: 200, style: 'hook-tab', lastResort: true },
    { id: 'rows', label: `Two hooks in each row that fits, to ${MAX_ROW_SPAN} mm down`, primary: 2, secondary: 0, stability: 3, minWidth: 49, style: 'all-rows', below: 'all' },
    { id: 'rows-1', label: `One hook in each row that fits, to ${MAX_ROW_SPAN} mm down`, primary: 1, secondary: 0, stability: 3, minWidth: 0, style: 'all-rows', below: 'all' },
    { id: 'trio', label: 'Three hooks', primary: 3, secondary: 0, stability: 1, minWidth: 200, style: 'top' },
    { id: 'pair', label: 'Two hooks', primary: 2, secondary: 0, stability: 1, minWidth: 49, style: 'top' },
    { id: 'solo', label: 'One hook', primary: 1, secondary: 0, stability: 1, minWidth: 0, style: 'top' },
  ],
  rules: { min: 1, max: 8, recommended: { min: 2, max: 4 }, minRowGap: 20, maxSpacing: 160, maxSecondaryOffset: 20, maxRowSpan: MAX_ROW_SPAN },
  lock: {
    zone: (q) => ({ x0: -num(q, 'slotW') / 2, x1: num(q, 'slotW') / 2, z0: seat(q).zT, z1: num(q, 'slotH') / 2 }),
    minFree: (q) => Math.max(LOCK_FREE_MIN, num(q, 'slotH') / 2 - seat(q).zT - (num(q, 'drop') - LOCK_PLAY_KEEP)),
  },
  params: HOOK_PARAMS,
  printRule: 'profile-flat',
  // No wall count (owner decision 24): the lip's hollow core makes a slicer's default walls print it solid.
  printAdvice: 'Strongest printed on its side. Printed upright, the hook can snap at a layer line.',
  profileNormal: 'x',
  rearDepth: (q) => seat(q).G + num(q, 'lipT'),
  constrain,
  build(m, q, role: Role, attach): ConnectorSolids {
    if (attach !== 'fused') throw new AppError('internal', `skadis.hook: attach ${attach} arrives in L4a2.`);
    const w = builtWidth(q);
    if (role !== 'primary') return { add: extrudeYZ(m, tabProfile(q), -w / 2, w / 2) };
    return { add: hookSolid(m, q) };
  },
  // Lift by drop + 0.2 in front of the board, push through, drop (§7.2.1). The first pose starts the lip 3.7 mm in
  // front of the board whatever rearDepth is.
  install(q): InstallPose[] {
    const lift = num(q, 'drop') + LIFT_ROOM;
    return [
      { dy: -(HOOK.rearDepth(q) + 3.7), dz: lift, tiltDeg: 0, pivot: [0, 0] },
      { dy: 0, dz: lift, tiltDeg: 0, pivot: [0, 0] },
      { dy: 0, dz: 0, tiltDeg: 0, pivot: [0, 0] },
    ];
  },
};

export const SKADIS: MountSystem = {
  id: 'skadis',
  name: 'Skadis-compatible pegboard',
  status: 'stable',
  attribution: 'Compatible with IKEA SKÅDIS pegboards; not affiliated with IKEA.',
  lattice: { kind: 'points', a: [40, 0], b: [20, 20], domain: [40, 20] },
  board: {
    thickness: 5.0,
    hole: 'stadium',
    holeW: 5.0,
    holeH: 15.0,
    sizes: [
      { label: '56 × 56 cm', w: 560, h: 560 },
      { label: '36 × 56 cm', w: 360, h: 560 },
      { label: '76 × 56 cm', w: 760, h: 560 },
    ],
  },
  params: SKADIS_PARAMS,
  connectors: [HOOK],
};

