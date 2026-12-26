// Global tolerances (DESIGN §6). Every one applies to the positions as loaded: the file's units,
// with mm applied (§6.1). A unit change rescales and never repairs again.
import { PACE_EVERY, type Pace } from './pace';
import type { TriMesh, Vec3 } from './types';
import { dot } from './vec';

/** Bounds, diagonal and largest coordinate magnitude of the vertices the triangles use. */
export interface Extent {
  min: Vec3;
  max: Vec3;
  diag: number;
  maxAbs: number;
}

// An OBJ keeps unreferenced vertices, and a dropped one is stored as 0: only used vertices count.
export async function extentOf({ positions, indices }: Pick<TriMesh, 'positions' | 'indices'>, pace: Pace): Promise<Extent> {
  let [x0, y0, z0] = [Infinity, Infinity, Infinity];
  let [x1, y1, z1] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < indices.length; i++) {
    if ((i & (PACE_EVERY - 1)) === 0) await pace();
    const v = 3 * (indices[i] ?? 0);
    const [x, y, z] = [positions[v] ?? 0, positions[v + 1] ?? 0, positions[v + 2] ?? 0];
    [x0, y0, z0] = [Math.min(x0, x), Math.min(y0, y), Math.min(z0, z)];
    [x1, y1, z1] = [Math.max(x1, x), Math.max(y1, y), Math.max(z1, z)];
  }
  const diag = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const maxAbs = Math.max(...[x0, y0, z0, x1, y1, z1].map(Math.abs));
  return { min: [x0, y0, z0], max: [x1, y1, z1], diag, maxAbs };
}

/** §6.1's L: the largest side of a bbox. Main imports it (ModelStep), so it lives here, not in src/io. */
export const maxExtent = ({ min, max }: { min: Vec3; max: Vec3 }): number =>
  Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);

/** §6 weldQ. The third term keeps a cell at least 4 float32 ulps wide at maxAbs; at 8, the rim vertices of a fine cap
 *  far from the origin merged. Noise across a cell boundary is the seam pass's (seamQ). */
export const weldQ = (diag: number, maxAbs: number): number => Math.max(2e-6 * diag, 1e-5, 2 ** -21 * maxAbs);
/** §6 seamQ: the seam pass merges open-edge vertices this close, 8 float32 ulps at maxAbs (L2a1's weld cell), so
 *  noise of up to about 4 ulps far from the origin still closes; only open edges' vertices are candidates, so a
 *  closed cap's rim, which weldQ keeps apart, is never merged. */
export const seamQ = (diag: number, maxAbs: number): number => Math.max(weldQ(diag, maxAbs), 2 ** -20 * maxAbs);
export const degArea = (diag: number): number => 1e-12 * diag * diag;
/** A triangle lower than this over its longest edge is degenerate: 4 to 8 float32 ulps at maxAbs, the scale of a
 *  needle whose apex float32 rounding put off its base (about 1 ulp high). A fine circular cap's valid slivers, only
 *  the arc's sagitta high, fail it too once the model is away from the origin: repair keeps those it cannot split
 *  (one under degArea with its connected group, when every triangle across the group's rim stays; §6.2 step 2). */
export const degHeight = (maxAbs: number): number => 2 ** -21 * maxAbs;
/** A body whose |volume| is at most this has no volume centroid (a closed zero-thickness shell). */
export const degVolume = (diag: number): number => 1e-12 * diag ** 3;
export const HOLE_MAX_EDGES = 64;
export const HOLE_PLANE_MM = 0.1;
/** §6.2 step 5's planarity bound: 0.1, or 1e-3·diag on a model under 100 across, so it scales with the file's units. */
export const holePlane = (diag: number): number => Math.min(HOLE_PLANE_MM, 1e-3 * diag);
/** A loop of 4 or more edges is filled only if its area is at most this fraction of its connected component's. */
export const HOLE_AREA_FRAC = 0.01;
/** The same bound for a 3-edge loop (one missing triangle). */
export const HOLE_TRI_AREA_FRAC = 0.5;
/** A fan is refused when its triangles' areas sum to more than 1 + this times its loop's Newell area: it bends, on
 *  average, more than about 25° off the loop's plane. This bounds the bend; it is not a fold test, though a fan
 *  folded onto itself always exceeds it. */
export const HOLE_FAN_EXCESS = 0.1;

// Back-face analysis (§6.6). Lengths are mm of the positions as they are now: a unit change re-runs the analysis on the
// scaled positions. Every weight and threshold is here so that fixtures can tune them without touching an algorithm.

/** §6.6 fit probe rectangles (mm): room for one support, two abreast, two abreast and a stabiliser row. */
export const FIT_SOLO: readonly [number, number] = [8.6, 10.5];
export const FIT_PAIR: readonly [number, number] = [48.6, 10.5];
export const FIT_FULL: readonly [number, number] = [48.6, 32];
/** §6.6, §6.7: a rectangle fits where the set cells of its whole-cell window reach this fraction of its own area: looser
 *  than 98 % of the rectangle by up to a cell of rounding per side (FIT_PAIR passes on a full 46 × 11 mm contact). */
export const FIT_FILL = 0.98;
/** §6.6: the fit probe's cell is 1 mm, coarser only on a contact more than FIT_MAX_CELLS mm across. */
export const FIT_MAX_CELLS = 2048;
export const fitCell = (side: number): number => Math.max(1, side / FIT_MAX_CELLS);
/** §6.6 f, by fit 0 to 3. */
export const FIT_SCORE: readonly [number, number, number, number] = [0, 0.3, 0.67, 1];
/** §6: scores closer than this are a tie, broken by the preference order. */
export const TIE_BAND = 1e-3;
/** §6: dot products closer than this are equal in the preference order: rounding of mirrored or rotated copies moves a
 *  4 mm face's float32 normal by about 1e-6. */
export const PREFERENCE_EPS = 1e-4;
/** §6's preference order for back candidates: −Y, +Y, −X, +X, −Z, +Z of the model frame. */
export const BACK_PREFERENCE: readonly Vec3[] = [[0, -1, 0], [0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]];

/**
 * −1 when a comes before b in the preference order `axes`, 1 when after, 0 when they tie on every axis: the first axis
 * on which their dot products differ by more than PREFERENCE_EPS decides, the larger dot first.
 */
export function preferred(a: Vec3, b: Vec3, axes: readonly Vec3[]): number {
  for (const axis of axes) {
    const diff = dot(a, axis) - dot(b, axis);
    if (Math.abs(diff) > PREFERENCE_EPS) return diff > 0 ? -1 : 1;
  }
  return 0;
}

/** §6.6 contact with a hull plane: all three vertices within this of the plane (mm), the normal within HULL_CONTACT_DEG. */
export const HULL_CONTACT_DIST = 0.5;
export const HULL_CONTACT_DEG = 20;
/** §6.6: geometry further than this beyond the plane is behind it (mm). */
export const BEHIND_DIST = 0.2;
/** §6.6 h = 1 − b / MAX_BEHIND_FRACTION (L3b's hard rejects add b > MAX_BEHIND_FRACTION and hb > 30). */
export const MAX_BEHIND_FRACTION = 0.15;
/** §6.6 hull: up to this many used vertices the hull is exact; above, they are thinned by id to about as many
 *  (Manifold.hull is one unpaced call). */
export const HULL_EXACT_MAX = 25_000;
/** §6.6 hull thinning: a triangle with at least this fraction of the included area keeps its vertices (a coarse face). */
export const HULL_WHOLE_AREA = 2 ** -14;
/** §6.6 hull: a hull triangle within this of a cluster's seed normal joins it (degrees); the clusters kept. */
export const HULL_CLUSTER_DEG = 2;
export const HULL_PLANES = 12;
/** §6.6 hull: hull-triangle and cluster areas within this fraction of each other are a tie, broken by the preference
 *  order. Float32 positions moved rigidly change the area of a revolved part's strip by up to 3e-6 of it. */
export const HULL_AREA_TIE = 1e-4;
/** §6.6 minimum-area rectangle: areas within this fraction are a tie, broken by the smaller perimeter. */
export const RECT_AREA_TIE = 1e-4;
/** §6.6 S_back's weights. */
export const BACK_WEIGHTS: Readonly<Record<'a' | 'h' | 'dth' | 'c' | 'f' | 'bed', number>> = { a: 0.35, h: 0.15, dth: 0.15, c: 0.05, f: 0.2, bed: 0.1 };
/** §6.6 bed: n within this of −Z_M (degrees). */
export const BED_DEG = 5;
/** §6.6 bedMul: a bed face whose contact fills less than this of the part's projected footprint (it prints standing
 *  up) keeps contact / footprint / BED_FILL of its score (owner's print-in-place holder: 0.25; a plate back-down ≈ 1). */
export const BED_FILL = 0.5;
/** §6.6 twin: a normal within this of −n of the winner (degrees). */
export const TWIN_DEG = 1;
/** §6.6 confidence = clamp((S₁ − S₂) / BACK_CONFIDENCE_SPAN, 0, 1). */
export const BACK_CONFIDENCE_SPAN = 0.15;
/** §6.6: the candidates returned. */
export const BACK_CANDIDATES = 4;

// The opening analysis and the seat (§6.6): which way a container opens, and the walls it hangs by.

/** §6.6: surface points sampled for the opening analysis, area-weighted by triangle id (mulberry32, CAVITY_SEED). */
export const CAVITY_SAMPLES = 2000;
export const CAVITY_SEED = 1;
/** §6.6: samples between pace points; each casts up to 24 rays. */
export const CAVITY_PACE = 32;
/** §6.6 rayEps = CAVITY_RAY_EPS · diag: a sample's rays start this far off its triangle, along the normal. */
export const CAVITY_RAY_EPS = 1e-4;
/** §6.6: a direction d with d·n under this starts into the sample's own material: blocked without a ray. */
export const CAVITY_INTO = -0.05;
/** §6.6: a sample's shelter weight counts the directions that leave its surface at d·n of at least this. */
export const CAVITY_GRAZE = 0.2;
/** §6.6: below this K (the samples' mean shelter weight) the part has no cavity, and every E and open is 0. */
export const CAVITY_K_MIN = 0.03;
/** §6.6: a direction the cavity sees out of by at most this share is closed: a wall, and the sides of an enclosed opening. */
export const CAVITY_CLOSED = 0.25;
/** §6.6: an opening is a direction d with open(d) = E(d) − E(−d) of at least this. */
export const OPEN_MIN = 0.5;
/** §6.6: openings within this of the best are tied; the file's +Z, then UP_PREFERENCE, orders them. */
export const OPEN_TIE = 0.15;
/** §6.6: tied openings within this of each other (degrees) are one opening seen through neighbouring hull normals. */
export const OPEN_SAME_DEG = 35;
/** §6.6: a wall of an opening d has |n·d| ≤ sin of this (degrees), as does a direction that is sideways to d; an
 *  opening within it of the file's +Z is the one the file stands by, and one within it of ⟂ +Z lies sideways. */
export const OPEN_SIDE_DEG = 20;
/** §6.6: the bottom of an opening o is the hull plane with n·o under this (within 20° of −o). */
export const OPEN_BOTTOM = -0.94;
/** §6.6 cubby rule: deep when the extent along the opening is at least this × the shorter side of the bottom's contact
 *  rectangle; the bottom rivals the best wall when its contact area is at least CUBBY_SHARE of the wall's. */
export const CUBBY_DEEP = 0.5;
export const CUBBY_SHARE = 0.67;
/** §6.6 openMul = max(OPEN_MUL_MIN, 1 − |o·n|): a face the opening points out of keeps this share of its S_back. */
export const OPEN_MUL_MIN = 0.05;

// Up inference and the mount context (§6.7).

/** §6.7: the used vertices projected for the up candidates' rectangle, at most; every k-th by id above. */
export const UP_SAMPLE = 20_000;
/** §6.7: a projection of +Z_M (or +Y_M) on the back plane longer than this is the file's own up. */
export const UP_PRIOR_MIN = 0.5;
/** §6.7 S_up's weights. */
export const UP_WEIGHTS: Readonly<Record<'gOpen' | 'gPrior' | 'gLow' | 'gWide', number>> = { gOpen: 0.45, gPrior: 0.3, gLow: 0.15, gWide: 0.1 };
/** §6.7 gWide: extents within this fraction of each other are equal, so a square part is wide in any pose. */
export const UP_WIDE_TIE = 1e-4;
/** §6.7 confidence = clamp((S₁ − S₂) / UP_CONFIDENCE_SPAN, 0, 1). */
export const UP_CONFIDENCE_SPAN = 0.25;
/** §6's preference order for up candidates: +Z, +Y, +X of the model frame. */
export const UP_PREFERENCE: readonly Vec3[] = [[0, 0, 1], [0, 1, 0], [1, 0, 0]];
/** §6.7, after a removal: the removed lips name a candidate when their top is within this of it. The four are 90°
 *  apart, so within 30° one is named without doubt; from 30° to 45° (lips on a diagonal of the part's own edges) the
 *  order is left alone. */
export const UP_LIPS_DEG = 30;
/** §6 maskCell = max(MASK_CELL_MIN, maxExtent / MASK_MAX_CELLS): the mount context's raster cell (mm). */
export const MASK_CELL_MIN = 0.25;
export const MASK_MAX_CELLS = 4096;
export const maskCell = (maxExtent: number): number => Math.max(MASK_CELL_MIN, maxExtent / MASK_MAX_CELLS);

// Placement (§6, §6.8). Lengths are mm in the mount frame W.

/** §6 offsetStep: the lattice offset grid's step. */
export const OFFSET_STEP = 0.5;
/** §6 edgeMargin and minWall: the user settings' defaults (GLOBAL_PARAMS carries them). */
export const EDGE_MARGIN = 2.0;
export const MIN_WALL = 1.2;
/** §6 embed: how far fused solids reach into the part, so that unions are robust. */
export const EMBED = 0.6;
/** §6.8 step 4: S_place's weights. */
export const PLACE_WEIGHTS: Readonly<Record<'span' | 'lever' | 'com' | 'margin' | 'sym' | 'count', number>> = {
  span: 0.25,
  lever: 0.2,
  com: 0.2,
  margin: 0.15,
  sym: 0.1,
  count: 0.1,
};
/** span's caps: min(Wc − 2m, 160) and min(Hc − 2m, 120). */
export const SPAN_X_CAP = 160;
export const SPAN_Z_CAP = 120;
/** lever's max(rowGap, 10); a single row counts as a gap of 10. */
export const LEVER_GAP_MIN = 10;
/** com's exp(−dist / 20). */
export const COM_DECAY = 20;
/** margin = min(1, clearance / 4). */
export const MARGIN_SAT = 4;
/**
 * §6.8 step 5 (styles): top rows within this of a pattern's highest one count as that row, so a wider top-row span a
 * little lower (rounded or chamfered top corners) wins over a narrower one at the very top. Below the row pitch (20).
 */
export const TOP_BAND = 4;
/** §6.8 step 4: scores closer than this are a tie. */
export const PLACE_TIE = 1e-9;
/** §6.8 step 3: the highest rows tried for primaries, the lowest for secondaries; step 5: suggestions returned. */
export const PRIMARY_ROWS = 3;
export const SECONDARY_ROWS = 2;
export const SUGGESTIONS = 5;
/** §6.8 step 7: lever-high when |comW.y| / rowGap exceeds this; wider-than-board above this width. */
export const LEVER_HIGH = 3;
export const BOARD_MAX_W = 360;
/** §5, §6.8, §6.12: connector material may reach this far below the print bed (the part's lowest point as the file
 *  stands): the search refuses sites beyond it, and fused solids beyond it make the default orientation on-side. */
export const BELOW_BODY = 0.2;
/** §6.12: printability at or above this needs no recommendation. */
export const PRINTABLE = 0.9;
/** §6.12 supports (P2): the part prints as it hangs when up on the bed is within 1° of Z_W. */
export const HANGS = Math.cos((1 * Math.PI) / 180);
/** §6.12 width warning: a connector's width faces stand upright when up on the bed lies within 1° of their plane
 *  (|up · width axis| ≤ sin 1°); otherwise supports touch one and can widen the printed connector. */
export const WIDTH_FACE_VERTICAL = Math.sin((1 * Math.PI) / 180);
/**
 * §6.12, owner decision 32 (2026-12-17): mm off the connectors' whole width for a print whose supports touch their
 * width faces (`supportsWiden`; `build/margin.ts`'s `supportMargin`), 4.6 → 4.2 at the default. The owner: "4.6 will
 * clear comfortably if the piece is printed upright but not if it's raised and on the side." Evidence, the owner's
 * prints on a Bambu Lab X2D: decision 30's set, flat 4.7 scraped and 4.6 cleared clean (a 0.1 step from scraping to
 * clean), on supports 4.7 did not fit and 4.6 and 4.5 scraped; the retest, "Test cards B and G fit fine. F barely
 * scraped by and E would not fit. We need to reduce the width even further on prints with sideways supports." (B 4.6
 * flat, G two hooks 4.6 flat, E 4.4 and F 4.3 on supports, as relayed). 4.3 barely scraping makes 4.2 the first width
 * expected clean. Confirmed by the confirmation print (2026-12-17, on supports): E 4.2 and F 4.1, "both E and F go
 * in clean". 0.4 is the smallest narrowing printed clean, so it stands (0.5 also clears; not needed).
 */
export const SUPPORT_MARGIN = 0.4;
/** §6.12 supports (P2): up on the bed leans at most this (its Y_W part) toward the back, so a line down stays behind it. */
export const BACK_UPRIGHT = 1e-4;
/** §6.12 supports (P2): material reaching this far behind the back plane (mm) may stand under a lip. */
export const BEHIND_BACK = 0.2;
/** §6.11's ± 0.1 % on the volume check, D5's threshold for reporting a union of shells, and §8.3's on the two halves
 *  of a cut: a share of the volume, not a length. */
export const VOLUME_TOL = 1e-3;
/** §5 on-side: a triangle touches the bed when its three vertices are within this of min z and it faces down within 1°. */
export const BED_EPS = 0.05;
export const BED_FACING = Math.cos((1 * Math.PI) / 180);

// Removing the connectors a part already has (§8.3). Lengths are mm of the positions as they are now.

/** §8.3 the marked wall: a triangle belongs to it when its normal is within this of the wall's (degrees)… */
export const WALL_DEG = 2;
/** …and its three vertices are within this of the wall's fitted plane (mm). A connector's stub left by the cut is at
 *  most twice this, under BEHIND_DIST. */
export const WALL_DIST = 0.05;
/** §8.3: a marked wall smaller than this (mm²) is no surface: the spot is not on a flat one. */
export const MIN_WALL_AREA = 9;
/** §8.3 the card's list: triangles of one normal are levelled by their offset in steps of this (mm). */
export const SURFACE_LEVEL = 0.1;
/** §8.3 the card's list: the heaviest normal directions tried; the surfaces returned. */
export const SURFACE_NORMALS = 12;
export const SURFACES = 4;
/** §8.3 the card's list: a surface is listed when something stands at least this far out of it (mm; §8.1's `unknown`). */
export const SURFACE_MIN_DEPTH = 2;
/** §8.3: a cut that takes less than this (mm³) removes nothing. */
export const REMOVE_MIN_VOLUME = 1;
/** §8.3 too-much: a cut that takes more than this share of the included volume goes through the part itself. */
export const MAX_REMOVED_FRACTION = 0.5;
/** §8.3: a vertex within this of the cut plane (mm) lies on it: the cut's cap, and the kept half's highest point. */
export const FLAT_EPS = 1e-3;

// Finding the connectors a part already has (§8.1). Lengths are mm of the positions as they are now; each value is
// given with what it was measured against (the fixtures of §11.1).

/** §8.1: every comparison of a measure with a bound of these bands gives this much (mm), and the sections for the lip
 *  are cut this much above their heights (DETECT_HEAD), and what stands above the section at DETECT_NECK is told this
 *  much above it, so a ledge drawn on the quarter is under the section wherever the part lies. A width drawn at 4.2 is stored as 4.1999969 where the
 *  difference of two float32 coordinates falls under it, and a section drawn at 5 as 4.9999996: without it one drawn
 *  size answers both ways by where on the part it is drawn (`hooksOnTheBound`; plain pegs 4.95 wide at x = ±20 and at
 *  x = ±40). Ten times a three-decimal STL's rounding, a thousand times the float noise measured, a tenth of the 0.05
 *  steps the bands are written in. */
export const DETECT_SLACK = 0.005;
/** §8.1, the plain band: a piece with or without a lip is of slot width when its narrowest width is in this band (mm).
 *  The Skadis slot is 5.0 wide (boards 4.8–5.3). Measured 4.60 on every connector fixture, tilted or not; pegs 3.0 and
 *  5.2 wide on lattice sites are not matched. The high end is not 4.995: with the slack that is 5.000, a float knife
 *  edge at the most common drawn size, and 5 mm pins, bosses and ribs 40 apart are common. */
export const DETECT_WIDTH: readonly [number, number] = [4.2, 4.95];
/** §8.1, the lip band: under a lip of DETECT_LIP_STRONG or more a piece may be this wide (mm). The low end is the
 *  narrowest hook skadify builds (4.4 from Adjust, less SUPPORT_MARGIN 0.4: `withSkadisHooks(0.1, 0.4)` reads 4.0);
 *  the high end takes hooks drawn as wide as the slot (4.9927 measured on a third-party part, `hooksMeasuredWidths`;
 *  `hooksSlotWide` at 4.99, 5 and 5.05). 5.1 and 3.9 are not matched. */
export const DETECT_LIP_WIDTH: readonly [number, number] = [4.0, 5.05];
/** §8.1 step 5b: skadify's own Skadis hook and tab as the scan measures them (mm): how far each stands out of its
 *  wall (`Piece.depth`) and its section's length (`Measures.neck`). The hook: boardT + clearT + lipT and neckH; the tab:
 *  boardT less its 0.5 back and neckH less tabClear, at the registry's defaults, which no screen changes
 *  (detectMount.test 46 pins the four to `hookProfile` and `tabProfile`, and fails if a screen names one of the five
 *  params). Read 9.79999 to 9.80000, 6.29999 to 6.30001, 4.5 and 5.8 on every own file measured, in every pose. */
export const DETECT_OWN_HOOK = { depth: 9.8, neck: 6.3 } as const;
export const DETECT_OWN_TAB = { depth: 4.5, neck: 5.8 } as const;
/** §8.1 step 5b: a piece is of skadify's own shape within this of both of its numbers (mm), a bound that gives
 *  DETECT_SLACK as every bound of these bands does: a piece drawn 0.05 off is own wherever on the part it is drawn,
 *  and a hook drawn 10 deep, or with a section of 6.2 or 6.4, is not. One step of the bands. */
export const DETECT_OWN_TOL = 0.05;
/** §8.1 step 5b, an own hook's mate: an own tab this wide (mm), under the plain band, counts at a lattice offset from
 *  an own hook. The low end is the narrowest tab skadify builds, the narrowest hook's width (DETECT_LIP_WIDTH's low
 *  end): on its side at Adjust's 4.4 the tab is built 4.0 wide, at 4.5 4.1. The high end is where the plain band begins. */
export const DETECT_MATE_WIDTH: readonly [number, number] = [4.0, 4.2];
/** §8.1, the lip band: under a lip of DETECT_LIP_STRONG or more the section may be this short (mm). Third-party hooks
 *  measured 4.0 and 4.75 (`hooksShortStem` at 4 and at 3.5); 3.4 is not matched. */
export const DETECT_LIP_NECK = 3.5;
/** §8.1: a lip this long (mm), and this long to one side, opens the lip band. The third-party hooks that need the band
 *  read 7.5, 7.55 and 8.0 and skadify's own narrowest hook reads 5.0, while a tab with a 1 mm head each side reads 2
 *  (`hooksShortStem(4, 3.9)` is not matched, `(4, 4)` is). To one side, because a head 2 over each end of a tab or a
 *  boss is 4 longer too and no hook (`withHeadedTabs`: silent under 4 over either end). */
export const DETECT_LIP_STRONG = 4;
/** §8.1: a piece is measured at this share of its depth above the wall (its section there, and what stands above it).
 *  `withFlaredPegs` (a 1 mm flare of 6.6 × 14 at each root) reads 4.60 × 12 there; at the root it is 6.6 wide. */
export const DETECT_NECK = 0.25;
/** §8.1: the section's length along the slot (mm). The slot is 15 tall (14.5–15.5). Measured 5.80 (our tab), 6.30 (our
 *  hook), 8 and 12 (the box fixtures), 14.4 (`withThirdPartyPegs`). The lower bound keeps round pins of slot width
 *  out: Ø 4.6 pins of 48 sides read 4.59 × 4.59. It does not keep out a pin of few sides or a near-square boss (a
 *  six-sided Ø 5.4 reads 4.68 × 5.40): a known limit. */
export const DETECT_NECK_LENGTH: readonly [number, number] = [5, 15.5];
/** §8.1: a piece longer than this along the slot (mm), lip and all, is no connector. Measured 11.30 (our hook) and
 *  19.2 (`withThirdPartyPegs`); ribs 4.6 × 40 are not matched. */
export const DETECT_MAX_LENGTH = 30;
/** §8.1: how far a connector stands out of its wall (mm). Measured 4.5 (our tab) to 12 (`withStackedTabs`). The peg
 *  tips above `withOldHooksLip`'s lip stand 2.6 and are not measured; `pegPlate`'s pegs stand 38, and two pegs
 *  4.6 × 12 on the lattice reaching 21 are not matched. */
export const DETECT_DEPTH: readonly [number, number] = [3, 20];
/** §8.1: a piece has a lip when its longest section higher up (DETECT_HEAD) is at least this much longer than its
 *  section at DETECT_NECK (mm). Our hook: 11.30 against 6.30. `withThirdPartyPegs`: 19.2 against 14.4. Box pegs: 0. A
 *  pin leaning 15° or more has a silhouette 2 longer than its section and sections of one length: 0. */
export const DETECT_LIP = 2;
/** §8.1: the shares of a piece's depth at which its sections higher up are cut for the lip. Three, because a lip may
 *  begin anywhere past the board's thickness and its tip may be rounded. Each is cut DETECT_SLACK above itself, so a
 *  lip drawn a tenth of the depth thick, whose underside lies on the top height, is cut through whatever float32
 *  made of it; a thinner lip lies above all three and is not seen. On twelve third-party hook shapes the longer
 *  section is there from 0.6 of the depth or lower. */
export const DETECT_HEAD: readonly number[] = [0.6, 0.75, 0.9];
/** §8.1: a piece is on the anchor's lattice when its offset is within this of a lattice vector, on both axes (mm).
 *  Four pegs with two moved 0.3 mm are matched as four; moved 1.0 mm, two are matched and two are others. */
export const DETECT_PITCH_TOL = 0.75;
/** §8.1: pieces are on one lattice only when their narrow axes are within this of the anchor's (degrees): WALL_DEG's
 *  size. Every fixture's pieces share one angle to 0.1°. */
export const DETECT_PARALLEL_DEG = 2;
/** §8.1: a wall with more triangles standing on it than this is a section through the part, not a back; its list
 *  stops growing there. On `bigWithPegs(1_000_000)` the hooked back has 40. It was 20 000 until hooks with fine
 *  fillets were met: about 10 000 triangles a hook, 47 890 on the wall of a third-party part with five (`hooksFine`). */
export const DETECT_MAX_TRIS = 100_000;
/** §8.1: the standing triangles measured over all walls of one part. The walls with the fewest go first, and a wall
 *  that would take the running total past this is not measured, nor any after it. Measuring costs about 1.4 ms per
 *  1 000 standing triangles and up to 24 walls are candidates: unbounded, `facetedWithBall` measured 494 362 on nine
 *  walls. The most on a third-party part was 109 206. */
export const DETECT_MAX_WORK = 200_000;
/** §8.1: a wall with more slot-like pieces than this is not fitted to the lattice. The fit is quadratic in pieces; a
 *  400 × 400 mm side has 200 Skadis sites. `pegField(500)` is found, `pegField(501)` is not. */
export const DETECT_MAX_PIECES = 500;
/** §8.1: a standing triangle leaves its wall at a shallow angle when it touches the wall and faces within this of the
 *  wall's own direction (degrees). A wall that MIN_WALL_AREA or more of such triangles leave is one facet of a rough
 *  or curved surface. On every connector fixture what touches the found wall stands at 90° to it. `withOldHooksRough`
 *  made rougher (± 0.1 to ± 1.5 mm): each facet with pieces on it has 89 mm² or more of the wall leaving it within 15°. */
export const DETECT_SHALLOW_DEG = 15;
/** §8.1: the triangles round an edge or a vertex are one flat face there when their normals are within this of one
 *  line (degrees), either way up: such a point is no corner of the surface, and only corners are measured. On the
 *  hand-made and box fixtures' flat faces, folded and cut finer, two triangles of one face are within 0.003° in the six
 *  file poses, 0.011° turned and moved 400 mm, 0.05° at 1 m, 0.23° at 6 m and 0.73° at 20 m (float32 positions); a
 *  sliver's normal is coarser (0.03° in the file poses, 0.17° at 400 mm), which only keeps a point of its face. The
 *  least real turn is a 48-sided pin's 7.5°. A round of 3 600 sides or more would have no corner left. */
export const DETECT_FLAT_DEG = 0.1;

/** §8.1, a slot cut into the part: how far a ray's hit, a floor's width or its depth may be from the template (mm). */
export const RECESS_TOL = 0.15;
/** §8.1: a run of passing stations must span this much (mm). Five stations span 5.0 and four 3.75: the gate lies on
 *  neither. */
export const RECESS_MIN_STRAIGHT = 4.5;
/** §8.1: the distance between stations along a slot's axis (mm). */
export const RECESS_STATION = 1.25;
/** §8.1: the first station is this far below the seat (mm). A station at the seat itself would fire along the mesh
 *  edge where the channel meets the revolved end. */
export const RECESS_START = 0.5;
/** §8.1: `intersect`'s `eps` for the profile's rays, so that a ray through an edge or a vertex is not lost between
 *  two triangles. */
export const RECESS_RAY_EPS = 1e-6;
/** §8.1: the slack on a floor's width against the template's range of scales (mm). A flat floor's width is exact, and
 *  the scales 0.985 and 0.99 are 0.1 mm apart. */
export const RECESS_EDGE = 0.02;
/** §8.1: a ray along the wall's normal starts this far above the floor (mm). */
export const RECESS_LIFT = 0.05;
/** §8.1: how far off the centre line a ray starts, times the slot's scale (mm). A detent on the centre line is 3
 *  across (a cone of r 1.5, §7.3). */
export const RECESS_OFF_CENTRE = 3;
/** §8.1: the floor triangles, and the band triangles, of one wall; a wall with more is left. */
export const RECESS_MAX_TRIS = 50_000;
/** §8.1: the floor groups looked at on one wall. */
export const RECESS_MAX_FLOORS = 64;
/** §8.1: the triangles round one floor group that the rays are tried against, one by one; a group with more fails. */
export const RECESS_MAX_LOCAL = 5_000;
/** §8.1: the stations tried along one candidate axis of a floor group, from the seat: 30 mm under it. Without it a
 *  floor that fails is tried along its whole length (1 600 stations on a channel 2 000 long). On every part found the
 *  run that holds starts at the first station and takes five. */
export const RECESS_MAX_STATIONS = 24;
/** §8.1: what the rays of one find may cost over all its walls, one for each triangle a ray is tried against; a find
 *  that would take more answers nothing. The rays only: the choice of a floor's triangles and the grouping of the
 *  floors are bounded by the caps above. About 1.5 s at the 75 ns a triangle measured in Node. The stations' bound
 *  alone leaves 64 floors of up to 4 axes, 24 stations of about 20 rays and RECESS_MAX_LOCAL triangles on each wall. */
export const RECESS_MAX_WORK = 20_000_000;
